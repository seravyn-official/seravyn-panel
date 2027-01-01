import express from "express";
import bcrypt from "bcryptjs";
import {
  createHmac,
  randomInt,
  timingSafeEqual
} from "crypto";

import { db } from "../config/database.js";
import { requireCustomer } from "../middleware/auth.js";
import { sendOtpEmail } from "../config/email.js";

const router = express.Router();

router.use(requireCustomer);

const OTP_EXPIRY_MS = 5 * 60 * 1000;
const OTP_RESEND_MS = 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const MAX_PASSWORD_CHANGES = 2;
const MAX_EMAIL_CHANGES = 1;

function hashOtp(accountId, purpose, otp) {
  const secret = process.env.JWT_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error("OTP security configuration is missing");
  }

  return createHmac("sha256", secret)
    .update(`${accountId}:${purpose}:${otp}`)
    .digest("hex");
}

function safeCompareHash(first, second) {
  const a = Buffer.from(first, "hex");
  const b = Buffer.from(second, "hex");

  return a.length === b.length && timingSafeEqual(a, b);
}

function getActionDate() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// Send a new OTP
async function issueOtp(accountId, purpose, targetEmail) {
  const now = Date.now();

  const latest = await db.execute({
    sql: `
      SELECT last_sent_at
      FROM otp_verifications
      WHERE account_type = 'customer'
        AND account_id = ?
        AND purpose = ?
      ORDER BY id DESC
      LIMIT 1
    `,
    args: [accountId, purpose]
  });

  if (latest.rows.length > 0) {
    const lastSentAt = Number(latest.rows[0].last_sent_at);
    const remaining = OTP_RESEND_MS - (now - lastSentAt);

    if (remaining > 0) {
      return {
        success: false,
        status: 429,
        message: `Please wait ${Math.ceil(remaining / 1000)} seconds before requesting another OTP`
      };
    }
  }

  const otp = String(randomInt(100000, 1000000));
  const otpHash = hashOtp(accountId, purpose, otp);

  await db.execute({
    sql: `
      UPDATE otp_verifications
      SET consumed_at = ?
      WHERE account_type = 'customer'
        AND account_id = ?
        AND purpose = ?
        AND consumed_at IS NULL
    `,
    args: [now, accountId, purpose]
  });

  const inserted = await db.execute({
    sql: `
      INSERT INTO otp_verifications (
        account_type,
        account_id,
        purpose,
        target_email,
        otp_hash,
        attempts,
        expires_at,
        last_sent_at
      )
      VALUES ('customer', ?, ?, ?, ?, 0, ?, ?)
    `,
    args: [
      accountId,
      purpose,
      targetEmail,
      otpHash,
      now + OTP_EXPIRY_MS,
      now
    ]
  });

  try {
    await sendOtpEmail(targetEmail, otp, purpose);
  } catch (error) {
    await db.execute({
      sql: `
        UPDATE otp_verifications
        SET consumed_at = ?
        WHERE id = ?
      `,
      args: [Date.now(), inserted.lastInsertRowid]
    });

    throw error;
  }

  return { success: true };
}

// Verify OTP. Pass the active transaction as executor.
async function verifyOtp(accountId, purpose, enteredOtp, executor = db) {
  if (
    typeof enteredOtp !== "string" ||
    !/^\d{6}$/.test(enteredOtp)
  ) {
    return {
      success: false,
      status: 400,
      message: "Please enter a valid 6-digit OTP"
    };
  }

  const result = await executor.execute({
    sql: `
      SELECT *
      FROM otp_verifications
      WHERE account_type = 'customer'
        AND account_id = ?
        AND purpose = ?
        AND consumed_at IS NULL
      ORDER BY id DESC
      LIMIT 1
    `,
    args: [accountId, purpose]
  });

  if (result.rows.length === 0) {
    return {
      success: false,
      status: 400,
      message: "OTP not found. Please request a new OTP"
    };
  }

  const record = result.rows[0];
  const now = Date.now();

  if (Number(record.expires_at) <= now) {
    await executor.execute({
      sql: `
        UPDATE otp_verifications
        SET consumed_at = ?
        WHERE id = ?
      `,
      args: [now, record.id]
    });

    return {
      success: false,
      status: 400,
      message: "OTP has expired. Please request a new OTP"
    };
  }

  const enteredHash = hashOtp(
    accountId,
    purpose,
    enteredOtp
  );

  if (!safeCompareHash(record.otp_hash, enteredHash)) {
    const attempts = Number(record.attempts) + 1;
    const invalidated = attempts >= MAX_OTP_ATTEMPTS;

    await executor.execute({
      sql: `
        UPDATE otp_verifications
        SET attempts = ?,
            consumed_at = ?
        WHERE id = ?
          AND consumed_at IS NULL
      `,
      args: [
        attempts,
        invalidated ? now : null,
        record.id
      ]
    });

    return {
      success: false,
      status: 400,
      message: invalidated
        ? "Too many incorrect attempts. Please request a new OTP"
        : `Incorrect OTP. ${MAX_OTP_ATTEMPTS - attempts} attempts remaining`
    };
  }

  return {
    success: true,
    record
  };
}

// Check and record daily successful-change limit
async function checkDailyLimit(
  tx,
  accountId,
  purpose,
  maximum
) {
  const actionDate = getActionDate();

  const result = await tx.execute({
    sql: `
      SELECT successful_changes
      FROM otp_daily_limits
      WHERE account_type = 'customer'
        AND account_id = ?
        AND purpose = ?
        AND action_date = ?
    `,
    args: [accountId, purpose, actionDate]
  });

  const count = result.rows.length
    ? Number(result.rows[0].successful_changes)
    : 0;

  if (count >= maximum) {
    return false;
  }

  await tx.execute({
    sql: `
      INSERT INTO otp_daily_limits (
        account_type,
        account_id,
        purpose,
        action_date,
        successful_changes
      )
      VALUES ('customer', ?, ?, ?, 1)
      ON CONFLICT(account_type, account_id, purpose, action_date)
      DO UPDATE SET successful_changes = successful_changes + 1
    `,
    args: [accountId, purpose, actionDate]
  });

  return true;
}

// Get Customer Profile
router.get("/", async (req, res) => {
  try {
    const result = await db.execute({
      sql: `
        SELECT id, name, username, email, mobile, balance
        FROM users
        WHERE id = ?
      `,
      args: [req.user.id]
    });

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Customer account not found"
      });
    }

    res.json({
      success: true,
      profile: result.rows[0]
    });
  } catch (error) {
    console.error("Profile Fetch Error:", error.message);

    res.status(500).json({
      success: false,
      message: "Unable to load profile"
    });
  }
});

// Update Customer Profile
// Email changes must use the OTP verification process.
router.put("/", async (req, res) => {
  try {
    const { name, username, mobile, email } = req.body;

    if (
      typeof name !== "string" ||
      typeof username !== "string" ||
      typeof mobile !== "string" ||
      !name.trim() ||
      !username.trim() ||
      !mobile.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "Name, username and mobile number are required"
      });
    }

    const current = await db.execute({
      sql: "SELECT email FROM users WHERE id = ?",
      args: [req.user.id]
    });

    if (current.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Customer account not found"
      });
    }

    if (
      email !== undefined &&
      String(email).trim().toLowerCase() !==
        String(current.rows[0].email).trim().toLowerCase()
    ) {
      return res.status(400).json({
        success: false,
        message: "Please use the email change OTP verification process"
      });
    }

    const cleanName = name.trim();
    const cleanUsername = username.trim();
    const cleanMobile = mobile.trim();

    const duplicate = await db.execute({
      sql: `
        SELECT id
        FROM users
        WHERE (username = ? OR mobile = ?)
          AND id != ?
        LIMIT 1
      `,
      args: [cleanUsername, cleanMobile, req.user.id]
    });

    if (duplicate.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Username or mobile number already in use"
      });
    }

    await db.execute({
      sql: `
        UPDATE users
        SET name = ?, username = ?, mobile = ?
        WHERE id = ?
      `,
      args: [
        cleanName,
        cleanUsername,
        cleanMobile,
        req.user.id
      ]
    });

    res.json({
      success: true,
      message: "Profile updated successfully"
    });
  } catch (error) {
    console.error("Profile Update Error:", error.message);

    if (error.message?.includes("UNIQUE constraint failed")) {
      return res.status(409).json({
        success: false,
        message: "Username or mobile number already in use"
      });
    }

    res.status(500).json({
      success: false,
      message: "Unable to update profile"
    });
  }
});
// Request Password Change OTP
// OTP will be sent to the customer's registered email.
router.post("/request-password-change-otp", async (req, res) => {
  try {
    const { currentPassword } = req.body;

    if (
      typeof currentPassword !== "string" ||
      !currentPassword
    ) {
      return res.status(400).json({
        success: false,
        message: "Current password is required"
      });
    }

    const result = await db.execute({
      sql: "SELECT password, email FROM users WHERE id = ?",
      args: [req.user.id]
    });

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Customer account not found"
      });
    }

    const customer = result.rows[0];

    const valid = await bcrypt.compare(
      currentPassword,
      customer.password
    );

    if (!valid) {
      return res.status(400).json({
        success: false,
        message: "Current password is incorrect"
      });
    }

    const otpResult = await issueOtp(
      req.user.id,
      "change_password",
      customer.email
    );

    if (!otpResult.success) {
      return res.status(otpResult.status).json(otpResult);
    }

    res.json({
      success: true,
      message: "OTP sent to your registered email address"
    });
  } catch (error) {
    console.error("Password OTP Error:", error.message);

    res.status(500).json({
      success: false,
      message: "Unable to send password change OTP"
    });
  }
});

// Verify Password Change OTP and Change Password
router.post("/verify-password-change-otp", async (req, res) => {
  let tx;

  try {
    const { otp, newPassword } = req.body;

    if (
      typeof newPassword !== "string" ||
      newPassword.length < 8
    ) {
      return res.status(400).json({
        success: false,
        message: "New password must be at least 8 characters"
      });
    }

    tx = await db.transaction("write");

    const verified = await verifyOtp(
      req.user.id,
      "change_password",
      otp,
      tx
    );

    if (!verified.success) {
      await tx.commit();

      return res.status(verified.status).json(verified);
    }

    const allowed = await checkDailyLimit(
      tx,
      req.user.id,
      "change_password",
      MAX_PASSWORD_CHANGES
    );

    if (!allowed) {
      await tx.rollback();

      return res.status(429).json({
        success: false,
        message: "Password change limit reached for today"
      });
    }

    const hashedPassword = await bcrypt.hash(
      newPassword,
      12
    );

    await tx.execute({
      sql: "UPDATE users SET password = ? WHERE id = ?",
      args: [hashedPassword, req.user.id]
    });

    await tx.execute({
      sql: `
        UPDATE otp_verifications
        SET consumed_at = ?
        WHERE id = ?
          AND consumed_at IS NULL
      `,
      args: [Date.now(), verified.record.id]
    });

    await tx.commit();

    res.json({
      success: true,
      message: "Password changed successfully"
    });
  } catch (error) {
    if (tx) {
      try {
        await tx.rollback();
      } catch {}
    }

    console.error("Password Change Error:", error.message);

    res.status(500).json({
      success: false,
      message: "Unable to change password"
    });
  }
});

// Request Gmail Change OTP
// OTP will be sent to the NEW email address.
router.post("/request-email-change-otp", async (req, res) => {
  try {
    const newEmail =
      typeof req.body.newEmail === "string"
        ? req.body.newEmail.trim().toLowerCase()
        : "";

    if (!validEmail(newEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please enter a valid new email address"
      });
    }

    const current = await db.execute({
      sql: "SELECT email FROM users WHERE id = ?",
      args: [req.user.id]
    });

    if (current.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Customer account not found"
      });
    }

    const currentEmail = String(
      current.rows[0].email
    ).trim().toLowerCase();

    if (newEmail === currentEmail) {
      return res.status(400).json({
        success: false,
        message: "New email address is the same as your current email"
      });
    }

    const duplicate = await db.execute({
      sql: `
        SELECT id
        FROM users
        WHERE LOWER(email) = ?
        LIMIT 1
      `,
      args: [newEmail]
    });

    if (duplicate.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "This email address is already in use"
      });
    }

    const otpResult = await issueOtp(
      req.user.id,
      "change_email",
      newEmail
    );

    if (!otpResult.success) {
      return res.status(otpResult.status).json(otpResult);
    }

    res.json({
      success: true,
      message: "OTP sent to your new email address"
    });
  } catch (error) {
    console.error("Email OTP Error:", error.message);

    res.status(500).json({
      success: false,
      message: "Unable to send email verification OTP"
    });
  }
});

// Verify Gmail Change OTP and Update Email
router.post("/verify-email-change-otp", async (req, res) => {
  let tx;

  try {
    const { otp } = req.body;

    tx = await db.transaction("write");

    const verified = await verifyOtp(
      req.user.id,
      "change_email",
      otp,
      tx
    );

    if (!verified.success) {
      await tx.commit();

      return res.status(verified.status).json(verified);
    }

    const newEmail = String(
      verified.record.target_email
    ).trim().toLowerCase();

    const duplicate = await tx.execute({
      sql: `
        SELECT id
        FROM users
        WHERE LOWER(email) = ?
          AND id != ?
        LIMIT 1
      `,
      args: [newEmail, req.user.id]
    });

    if (duplicate.rows.length > 0) {
      await tx.rollback();

      return res.status(409).json({
        success: false,
        message: "This email address is already in use"
      });
    }

    const allowed = await checkDailyLimit(
      tx,
      req.user.id,
      "change_email",
      MAX_EMAIL_CHANGES
    );

    if (!allowed) {
      await tx.rollback();

      return res.status(429).json({
        success: false,
        message: "Email change limit reached for today"
      });
    }

    await tx.execute({
      sql: "UPDATE users SET email = ? WHERE id = ?",
      args: [newEmail, req.user.id]
    });

    await tx.execute({
      sql: `
        UPDATE otp_verifications
        SET consumed_at = ?
        WHERE id = ?
          AND consumed_at IS NULL
      `,
      args: [Date.now(), verified.record.id]
    });

    await tx.commit();

    res.json({
      success: true,
      message: "Email address changed successfully",
      email: newEmail
    });
  } catch (error) {
    if (tx) {
      try {
        await tx.rollback();
      } catch {}
    }

    console.error("Email Change Error:", error.message);

    if (error.message?.includes("UNIQUE constraint failed")) {
      return res.status(409).json({
        success: false,
        message: "This email address is already in use"
      });
    }

    res.status(500).json({
      success: false,
      message: "Unable to change email address"
    });
  }
});

export default router;
