
"use strict";

import express from "express";
import bcrypt from "bcryptjs";
import {
  createHmac,
  randomInt,
  timingSafeEqual
} from "node:crypto";

import { db } from "../config/database.js";
import { createAccessToken } from "../middleware/auth.js";
import { sendOtpEmail } from "../config/email.js";

const router = express.Router();

/* =====================================
   OTP CONFIGURATION
===================================== */

const OTP_EXPIRY_MS = 5 * 60 * 1000;
const OTP_RESEND_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

function getSecret() {
  const secret = process.env.JWT_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error("JWT_SECRET configuration is invalid");
  }

  return secret;
}

function hashOtp(otp) {
  return createHmac("sha256", getSecret())
    .update(otp)
    .digest("hex");
}

function safeCompareHash(a, b) {
  const first = Buffer.from(String(a), "hex");
  const second = Buffer.from(String(b), "hex");

  if (first.length !== second.length) {
    return false;
  }

  return timingSafeEqual(first, second);
}

function generateOtp() {
  return String(randomInt(100000, 1000000));
}

function isValidEmail(email) {
  return typeof email === "string" &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function isValidPassword(password) {
  return typeof password === "string" &&
    password.length >= 8 &&
    password.length <= 128;
}

/* =====================================
   ISSUE FORGOT PASSWORD OTP
===================================== */

async function issueForgotPasswordOtp(user) {
  const now = Date.now();

  const latest = await db.execute({
    sql: `
      SELECT *
      FROM otp_codes
      WHERE account_id = ?
        AND purpose = 'forgot_password'
        AND consumed_at IS NULL
      ORDER BY id DESC
      LIMIT 1
    `,
    args: [user.id]
  });

  const previous = latest.rows[0];

  if (previous) {
    const createdAt = new Date(previous.created_at).getTime();

    if (
      Number.isFinite(createdAt) &&
      now - createdAt < OTP_RESEND_MS
    ) {
      const remaining = Math.ceil(
        (OTP_RESEND_MS - (now - createdAt)) / 1000
      );

      const error = new Error(
        `আবার OTP পাঠানোর আগে ${remaining} সেকেন্ড অপেক্ষা করুন`
      );

      error.status = 429;
      throw error;
    }
  }

  const otp = generateOtp();
  const otpHash = hashOtp(otp);

  const expiresAt = new Date(
    now + OTP_EXPIRY_MS
  ).toISOString();

  await db.execute({
    sql: `
      UPDATE otp_codes
      SET consumed_at = ?
      WHERE account_id = ?
        AND purpose = 'forgot_password'
        AND consumed_at IS NULL
    `,
    args: [new Date(now).toISOString(), user.id]
  });

  const inserted = await db.execute({
    sql: `
      INSERT INTO otp_codes (
        account_id,
        purpose,
        otp_hash,
        expires_at,
        attempts,
        consumed_at
      )
      VALUES (?, 'forgot_password', ?, ?, 0, NULL)
    `,
    args: [user.id, otpHash, expiresAt]
  });

  try {
    await sendOtpEmail(
      user.email,
      otp,
      "forgot_password"
    );
  } catch (error) {
    await db.execute({
      sql: `
        UPDATE otp_codes
        SET consumed_at = ?
        WHERE id = ?
      `,
      args: [
        new Date().toISOString(),
        inserted.lastInsertRowid
      ]
    });

    throw error;
  }

  return true;
}

/* =====================================
   VERIFY FORGOT PASSWORD OTP
===================================== */

async function verifyForgotPasswordOtp(userId, enteredOtp) {
  if (
    typeof enteredOtp !== "string" ||
    !/^\d{6}$/.test(enteredOtp)
  ) {
    return {
      success: false,
      message: "সঠিক ৬ সংখ্যার OTP লিখুন"
    };
  }

  const result = await db.execute({
    sql: `
      SELECT *
      FROM otp_codes
      WHERE account_id = ?
        AND purpose = 'forgot_password'
        AND consumed_at IS NULL
      ORDER BY id DESC
      LIMIT 1
    `,
    args: [userId]
  });

  const record = result.rows[0];

  if (!record) {
    return {
      success: false,
      message: "OTP পাওয়া যায়নি। নতুন OTP নিন।"
    };
  }

  const now = Date.now();
  const expiry = new Date(record.expires_at).getTime();

  if (!Number.isFinite(expiry) || now > expiry) {
    await db.execute({
      sql: `
        UPDATE otp_codes
        SET consumed_at = ?
        WHERE id = ?
      `,
      args: [new Date(now).toISOString(), record.id]
    });

    return {
      success: false,
      message: "OTP-এর মেয়াদ শেষ হয়েছে। নতুন OTP নিন।"
    };
  }

  if (Number(record.attempts) >= OTP_MAX_ATTEMPTS) {
    await db.execute({
      sql: `
        UPDATE otp_codes
        SET consumed_at = ?
        WHERE id = ?
      `,
      args: [new Date(now).toISOString(), record.id]
    });

    return {
      success: false,
      message: "OTP বাতিল হয়েছে। নতুন OTP নিন।"
    };
  }

  const valid = safeCompareHash(
    record.otp_hash,
    hashOtp(enteredOtp)
  );

  if (!valid) {
    const attempts = Number(record.attempts) + 1;

    await db.execute({
      sql: `
        UPDATE otp_codes
        SET attempts = ?,
            consumed_at = ?
        WHERE id = ?
      `,
      args: [
        attempts,
        attempts >= OTP_MAX_ATTEMPTS
          ? new Date(now).toISOString()
          : null,
        record.id
      ]
    });

    return {
      success: false,
      message: attempts >= OTP_MAX_ATTEMPTS
        ? "৫ বার ভুল OTP দেওয়ায় এটি বাতিল হয়েছে। নতুন OTP নিন।"
        : "OTP সঠিক নয়"
    };
  }

  return {
    success: true,
    record
  };
}

/* =====================================
   CUSTOMER REGISTRATION
===================================== */

async function registerCustomer(req, res) {
  try {
    const {
      name,
      username,
      email,
      mobile,
      password
    } = req.body;

    if (
      !name ||
      !username ||
      !email ||
      !mobile ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "সব তথ্য পূরণ করুন"
      });
    }

    if (!isValidEmail(email)) {
      return res.status(400).json({
        success: false,
        message: "সঠিক Email Address দিন"
      });
    }

    if (!isValidPassword(password)) {
      return res.status(400).json({
        success: false,
        message: "পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে"
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    const existing = await db.execute({
      sql: `
        SELECT id
        FROM users
        WHERE username = ? OR email = ?
        LIMIT 1
      `,
      args: [username.trim(), normalizedEmail]
    });

    if (existing.rows.length) {
      return res.status(409).json({
        success: false,
        message: "Username অথবা Email আগে থেকেই ব্যবহার হচ্ছে"
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    await db.execute({
      sql: `
        INSERT INTO users (
          name,
          username,
          email,
          mobile,
          password_hash,
          balance
        )
        VALUES (?, ?, ?, ?, ?, 0)
      `,
      args: [
        name.trim(),
        username.trim(),
        normalizedEmail,
        String(mobile).trim(),
        passwordHash
      ]
    });

    return res.status(201).json({
      success: true,
      message: "আপনার Account সফলভাবে তৈরি হয়েছে"
    });

  } catch (error) {
    console.error("CUSTOMER REGISTRATION ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Registration সম্পন্ন হয়নি"
    });
  }
}

router.post("/signup", registerCustomer);
router.post("/register", registerCustomer);

/* =====================================
   CUSTOMER LOGIN
===================================== */

router.post("/login", async (req, res) => {
  try {
    const { username, identity, password } = req.body;

    const loginIdentity = String(
      identity || username || ""
    ).trim();

    if (!loginIdentity || !password) {
      return res.status(400).json({
        success: false,
        message: "Username/Email এবং Password দিন"
      });
    }

    const result = await db.execute({
      sql: `
        SELECT *
        FROM users
        WHERE username = ? OR email = ?
        LIMIT 1
      `,
      args: [
        loginIdentity,
        loginIdentity.toLowerCase()
      ]
    });

    const user = result.rows[0];

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Login তথ্য সঠিক নয়"
      });
    }

    if (Number(user.is_blocked) === 1) {
      return res.status(403).json({
        success: false,
        message: "আপনার Account বর্তমানে বন্ধ রয়েছে"
      });
    }

    const passwordValid = await bcrypt.compare(
      password,
      user.password_hash
    );

    if (!passwordValid) {
      return res.status(401).json({
        success: false,
        message: "Login তথ্য সঠিক নয়"
      });
    }

    const token = createAccessToken({
      id: user.id,
      role: "customer"
    });

    return res.json({
      success: true,
      message: "Login সফল হয়েছে",
      token,
      user: {
        id: user.id,
        name: user.name,
        username: user.username,
        email: user.email,
        mobile: user.mobile,
        balance: user.balance
      }
    });

  } catch (error) {
    console.error("CUSTOMER LOGIN ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Login সম্পন্ন হয়নি"
    });
  }
});

/* =====================================
   ADMIN LOGIN
===================================== */

router.post("/admin/login", async (req, res) => {
  try {
    const { username, identity, password } = req.body;

    const loginIdentity = String(
      identity || username || ""
    ).trim();

    if (!loginIdentity || !password) {
      return res.status(400).json({
        success: false,
        message: "Login তথ্য পূরণ করুন"
      });
    }

    const result = await db.execute({
      sql: `
        SELECT *
        FROM admins
        WHERE username = ? OR email = ?
        LIMIT 1
      `,
      args: [
        loginIdentity,
        loginIdentity.toLowerCase()
      ]
    });

    const admin = result.rows[0];

    if (!admin || Number(admin.is_active) !== 1) {
      return res.status(401).json({
        success: false,
        message: "Login তথ্য সঠিক নয়"
      });
    }

    const passwordValid = await bcrypt.compare(
      password,
      admin.password_hash
    );

    if (!passwordValid) {
      return res.status(401).json({
        success: false,
        message: "Login তথ্য সঠিক নয়"
      });
    }

    const token = createAccessToken({
      id: admin.id,
      role: "admin"
    });

    return res.json({
      success: true,
      message: "Login সফল হয়েছে",
      token,
      admin: {
        id: admin.id,
        name: admin.name,
        username: admin.username,
        email: admin.email
      }
    });

  } catch (error) {
    console.error("ADMIN LOGIN ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Admin Login সম্পন্ন হয়নি"
    });
  }
});

/* =====================================
   FORGOT PASSWORD - REQUEST OTP
===================================== */

router.post("/forgot-password/request-otp", async (req, res) => {
  try {
    const email = String(req.body.email || "")
      .trim()
      .toLowerCase();

    if (!isValidEmail(email)) {
      return res.status(400).json({
        success: false,
        message: "সঠিক Gmail Address দিন"
      });
    }

    const result = await db.execute({
      sql: `
        SELECT id, email
        FROM users
        WHERE email = ?
        LIMIT 1
      `,
      args: [email]
    });

    const user = result.rows[0];

    // একই ধরনের উত্তর দিয়ে Account Enumeration কমানো।
    if (!user) {
      return res.json({
        success: true,
        message: "এই Email নিবন্ধিত থাকলে OTP পাঠানো হবে"
      });
    }

    await issueForgotPasswordOtp(user);

    return res.json({
      success: true,
      message: "আপনার নিবন্ধিত Gmail-এ OTP পাঠানো হয়েছে"
    });

  } catch (error) {
    console.error("FORGOT PASSWORD OTP ERROR:", error);

    return res.status(error.status || 500).json({
      success: false,
      message: error.status
        ? error.message
        : "OTP পাঠানো যায়নি। Email Configuration পরীক্ষা করুন।"
    });
  }
});

/* =====================================
   FORGOT PASSWORD - VERIFY OTP
===================================== */

router.post("/forgot-password/verify-otp", async (req, res) => {
  try {
    const email = String(req.body.email || "")
      .trim()
      .toLowerCase();

    const otp = String(req.body.otp || "");
    const newPassword = req.body.new_password;

    if (!isValidEmail(email)) {
      return res.status(400).json({
        success: false,
        message: "সঠিক Email Address দিন"
      });
    }

    if (!/^\d{6}$/.test(otp)) {
      return res.status(400).json({
        success: false,
        message: "সঠিক ৬ সংখ্যার OTP দিন"
      });
    }

    if (!isValidPassword(newPassword)) {
      return res.status(400).json({
        success: false,
        message: "নতুন Password কমপক্ষে ৮ অক্ষরের হতে হবে"
      });
    }

    const result = await db.execute({
      sql: `
        SELECT id
        FROM users
        WHERE email = ?
        LIMIT 1
      `,
      args: [email]
    });

    const user = result.rows[0];

    if (!user) {
      return res.status(400).json({
        success: false,
        message: "OTP যাচাই করা যায়নি"
      });
    }

    const verification = await verifyForgotPasswordOtp(
      user.id,
      otp
    );

    if (!verification.success) {
      return res.status(400).json(verification);
    }

    const passwordHash = await bcrypt.hash(
      newPassword,
      12
    );

    const transaction = await db.transaction("write");

    try {
      const currentOtp = await transaction.execute({
        sql: `
          SELECT id, otp_hash, expires_at, attempts, consumed_at
          FROM otp_codes
          WHERE id = ?
            AND account_id = ?
            AND purpose = 'forgot_password'
          LIMIT 1
        `,
        args: [
          verification.record.id,
          user.id
        ]
      });

      const record = currentOtp.rows[0];

      if (
        !record ||
        record.consumed_at ||
        Number(record.attempts) >= OTP_MAX_ATTEMPTS ||
        Date.now() > new Date(record.expires_at).getTime() ||
        !safeCompareHash(record.otp_hash, hashOtp(otp))
      ) {
        throw new Error("OTP_INVALID");
      }

      await transaction.execute({
        sql: `
          UPDATE users
          SET password_hash = ?,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `,
        args: [passwordHash, user.id]
      });

      await transaction.execute({
        sql: `
          UPDATE otp_codes
          SET consumed_at = ?
          WHERE id = ?
        `,
        args: [
          new Date().toISOString(),
          record.id
        ]
      });

      await transaction.commit();

    } catch (error) {
      await transaction.rollback();
      throw error;
    } finally {
      transaction.close();
    }

    return res.json({
      success: true,
      message: "আপনার Password সফলভাবে পরিবর্তন হয়েছে"
    });

  } catch (error) {
    if (error.message === "OTP_INVALID") {
      return res.status(400).json({
        success: false,
        message: "OTP সঠিক নয় অথবা এর মেয়াদ শেষ হয়েছে"
      });
    }

    console.error("PASSWORD RESET ERROR:", error);

    return res.status(500).json({
      success: false,
      message: "Password পরিবর্তন করা যায়নি"
    });
  }
});

export default router;
