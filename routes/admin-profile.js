
import express from "express";
import bcrypt from "bcryptjs";
import crypto from "crypto";

import { db } from "../config/database.js";
import { requireAdmin } from "../middleware/auth.js";
import { sendOtpEmail } from "../config/email.js";

const router = express.Router();

router.use(requireAdmin);

const OTP_EXPIRY_MS = 5 * 60 * 1000;
const OTP_RESEND_MS = 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const MAX_PASSWORD_CHANGES = 2;

const OTP_PURPOSE = "admin_change_password";

// Hash OTP securely
function hashOtp(accountId, otp) {
  const secret = process.env.JWT_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error("JWT_SECRET is missing or too short");
  }

  return crypto
    .createHmac("sha256", secret)
    .update(`admin:${accountId}:${otp}`)
    .digest("hex");
}

// Compare OTP hashes safely
function compareOtpHash(savedHash, submittedHash) {
  try {
    const saved = Buffer.from(savedHash, "hex");
    const submitted = Buffer.from(submittedHash, "hex");

    return (
      saved.length === submitted.length &&
      saved.length > 0 &&
      crypto.timingSafeEqual(saved, submitted)
    );
  } catch {
    return false;
  }
}

// Get today's UTC date
function getToday() {
  return new Date().toISOString().slice(0, 10);
}

// Request password change OTP
router.post("/change-password/request-otp", async (req, res) => {
  try {
    const adminId = req.user.id;

    const adminResult = await db.execute({
      sql: `
        SELECT id, email, is_active
        FROM admins
        WHERE id = ?
        LIMIT 1
      `,
      args: [adminId]
    });

    const admin = adminResult.rows[0];

    if (!admin || Number(admin.is_active) !== 1) {
      return res.status(401).json({
        success: false,
        message: "Admin account is unavailable"
      });
    }

    if (!admin.email) {
      return res.status(400).json({
        success: false,
        message: "Admin email is not configured"
      });
    }

    const today = getToday();

    const limitResult = await db.execute({
      sql: `
        SELECT count
        FROM daily_action_limits
        WHERE account_id = ?
          AND purpose = ?
          AND action_date = ?
        LIMIT 1
      `,
      args: [adminId, OTP_PURPOSE, today]
    });

    const usedChanges = Number(
      limitResult.rows[0]?.count || 0
    );

    if (usedChanges >= MAX_PASSWORD_CHANGES) {
      return res.status(429).json({
        success: false,
        message: "Daily password change limit reached"
      });
    }

    // Check OTP resend cooldown
    const latestOtpResult = await db.execute({
      sql: `
        SELECT id, created_at
        FROM otp_codes
        WHERE account_id = ?
          AND purpose = ?
          AND consumed_at IS NULL
        ORDER BY id DESC
        LIMIT 1
      `,
      args: [adminId, OTP_PURPOSE]
    });

    const latestOtp = latestOtpResult.rows[0];

    if (latestOtp) {
      const createdAt = new Date(
        String(latestOtp.created_at).replace(" ", "T") + "Z"
      ).getTime();

      const elapsed = Date.now() - createdAt;

      if (
        Number.isFinite(createdAt) &&
        elapsed >= 0 &&
        elapsed < OTP_RESEND_MS
      ) {
        return res.status(429).json({
          success: false,
          message: "Please wait before requesting another OTP"
        });
      }
    }

    const otp = String(
      crypto.randomInt(100000, 1000000)
    );

    const otpHash = hashOtp(adminId, otp);

    // Invalidate previous unused OTPs
    await db.execute({
      sql: `
        UPDATE otp_codes
        SET consumed_at = CURRENT_TIMESTAMP
        WHERE account_id = ?
          AND purpose = ?
          AND consumed_at IS NULL
      `,
      args: [adminId, OTP_PURPOSE]
    });

    const expiresAt = new Date(
      Date.now() + OTP_EXPIRY_MS
    ).toISOString();

    await db.execute({
      sql: `
        INSERT INTO otp_codes (
          account_id,
          purpose,
          otp_hash,
          expires_at
        )
        VALUES (?, ?, ?, ?)
      `,
      args: [
        adminId,
        OTP_PURPOSE,
        otpHash,
        expiresAt
      ]
    });

    try {
      await sendOtpEmail(
        admin.email,
        otp,
        "change_password"
      );
    } catch (emailError) {
      await db.execute({
        sql: `
          UPDATE otp_codes
          SET consumed_at = CURRENT_TIMESTAMP
          WHERE account_id = ?
            AND purpose = ?
            AND consumed_at IS NULL
        `,
        args: [adminId, OTP_PURPOSE]
      });

      throw emailError;
    }

    return res.json({
      success: true,
      message: "Password change OTP sent to your registered email"
    });

  } catch (error) {
    console.error("ADMIN PASSWORD OTP ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to send password change OTP"
    });
  }
});

// Verify OTP and change Admin password
router.post("/change-password/verify-otp", async (req, res) => {
  try {
    const adminId = req.user.id;

    const otp = String(req.body.otp || "").trim();
    const newPassword = req.body.newPassword;

    if (!/^\d{6}$/.test(otp)) {
      return res.status(400).json({
        success: false,
        message: "Enter a valid 6-digit OTP"
      });
    }

    if (
      typeof newPassword !== "string" ||
      newPassword.length < 8 ||
      newPassword.length > 128
    ) {
      return res.status(400).json({
        success: false,
        message: "Password must be 8 to 128 characters"
      });
    }

    const adminResult = await db.execute({
      sql: `
        SELECT id, is_active
        FROM admins
        WHERE id = ?
        LIMIT 1
      `,
      args: [adminId]
    });

    const admin = adminResult.rows[0];

    if (!admin || Number(admin.is_active) !== 1) {
      return res.status(401).json({
        success: false,
        message: "Admin account is unavailable"
      });
    }

    const today = getToday();

    const limitResult = await db.execute({
      sql: `
        SELECT count
        FROM daily_action_limits
        WHERE account_id = ?
          AND purpose = ?
          AND action_date = ?
        LIMIT 1
      `,
      args: [adminId, OTP_PURPOSE, today]
    });

    if (
      Number(limitResult.rows[0]?.count || 0) >=
      MAX_PASSWORD_CHANGES
    ) {
      return res.status(429).json({
        success: false,
        message: "Daily password change limit reached"
      });
    }

    const otpResult = await db.execute({
      sql: `
        SELECT id, otp_hash, expires_at, attempts
        FROM otp_codes
        WHERE account_id = ?
          AND purpose = ?
          AND consumed_at IS NULL
        ORDER BY id DESC
        LIMIT 1
      `,
      args: [adminId, OTP_PURPOSE]
    });

    const otpRecord = otpResult.rows[0];

    if (!otpRecord) {
      return res.status(400).json({
        success: false,
        message: "OTP is invalid or expired"
      });
    }

    if (Number(otpRecord.attempts) >= MAX_OTP_ATTEMPTS) {
      await db.execute({
        sql: `
          UPDATE otp_codes
          SET consumed_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `,
        args: [otpRecord.id]
      });

      return res.status(400).json({
        success: false,
        message: "OTP is invalid or expired"
      });
    }

    if (
      Date.parse(otpRecord.expires_at) <= Date.now()
    ) {
      await db.execute({
        sql: `
          UPDATE otp_codes
          SET consumed_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `,
        args: [otpRecord.id]
      });

      return res.status(400).json({
        success: false,
        message: "OTP is invalid or expired"
      });
    }

    const submittedHash = hashOtp(adminId, otp);

    if (
      !compareOtpHash(
        otpRecord.otp_hash,
        submittedHash
      )
    ) {
      const nextAttempts =
        Number(otpRecord.attempts) + 1;

      await db.execute({
        sql: `
          UPDATE otp_codes
          SET attempts = ?,
              consumed_at = CASE
                WHEN ? >= ? THEN CURRENT_TIMESTAMP
                ELSE consumed_at
              END
          WHERE id = ?
        `,
        args: [
          nextAttempts,
          nextAttempts,
          MAX_OTP_ATTEMPTS,
          otpRecord.id
        ]
      });

      return res.status(400).json({
        success: false,
        message: "Incorrect OTP"
      });
    }

    const passwordHash = await bcrypt.hash(
      newPassword,
      12
    );

    // Update password
    await db.execute({
      sql: `
        UPDATE admins
        SET password_hash = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `,
      args: [passwordHash, adminId]
    });

    // Consume OTP after successful password change
    await db.execute({
      sql: `
        UPDATE otp_codes
        SET consumed_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `,
      args: [otpRecord.id]
    });

    // Count successful password changes
    await db.execute({
      sql: `
        INSERT INTO daily_action_limits (
          account_id,
          purpose,
          action_date,
          count
        )
        VALUES (?, ?, ?, 1)
        ON CONFLICT(account_id, purpose, action_date)
        DO UPDATE SET count = count + 1
      `,
      args: [
        adminId,
        OTP_PURPOSE,
        today
      ]
    });

    return res.json({
      success: true,
      message: "Admin password changed successfully. Please login again."
    });

  } catch (error) {
    console.error("ADMIN PASSWORD CHANGE ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to change Admin password"
    });
  }
});

export default router;
