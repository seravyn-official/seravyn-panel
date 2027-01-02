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

const OTP_EXPIRY_MS = 5 * 60 * 1000;
const OTP_RESEND_MS = 60 * 1000;
const OTP_MAX_ATTEMPTS = 5;

/* COMMON SECURITY */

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

  if (
    first.length !== second.length ||
    first.length === 0
  ) return false;

  return timingSafeEqual(first, second);
}

function safeCompareSecret(a, b) {
  const first = Buffer.from(String(a));
  const second = Buffer.from(String(b));

  if (
    first.length !== second.length ||
    first.length === 0
  ) return false;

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

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

/* CHECK LEGACY DATABASE COLUMN */

async function hasColumn(executor, tableName, columnName) {
  if (!["users", "admins"].includes(tableName)) {
    throw new Error("INVALID_TABLE_NAME");
  }

  const result = await executor.execute(
    `PRAGMA table_info("${tableName}")`
  );

  return result.rows.some(
    row => row.name === columnName
  );
}

/* GENERIC OTP ISSUE */

async function issueOtp(accountId, email, purpose) {
  const now = Date.now();

  const latest = await db.execute({
    sql: `
      SELECT *
      FROM otp_codes
      WHERE account_id = ?
        AND purpose = ?
        AND consumed_at IS NULL
      ORDER BY id DESC
      LIMIT 1
    `,
    args: [accountId, purpose]
  });

  const previous = latest.rows[0];

  if (previous) {
    const createdAt = new Date(
      previous.created_at
    ).getTime();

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
        AND purpose = ?
        AND consumed_at IS NULL
    `,
    args: [
      new Date(now).toISOString(),
      accountId,
      purpose
    ]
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
      VALUES (?, ?, ?, ?, 0, NULL)
    `,
    args: [
      accountId,
      purpose,
      otpHash,
      expiresAt
    ]
  });

  try {
    await sendOtpEmail(email, otp, purpose);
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

/* GENERIC OTP VERIFY */

async function verifyOtp(accountId, purpose, enteredOtp) {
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
        AND purpose = ?
        AND consumed_at IS NULL
      ORDER BY id DESC
      LIMIT 1
    `,
    args: [accountId, purpose]
  });

  const record = result.rows[0];

  if (!record) {
    return {
      success: false,
      message: "OTP পাওয়া যায়নি। নতুন OTP নিন।"
    };
  }

  const now = Date.now();
  const expiry = new Date(
    record.expires_at
  ).getTime();

  if (!Number.isFinite(expiry) || now > expiry) {
    await db.execute({
      sql: `
        UPDATE otp_codes
        SET consumed_at = ?
        WHERE id = ?
      `,
      args: [
        new Date(now).toISOString(),
        record.id
      ]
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
      args: [
        new Date(now).toISOString(),
        record.id
      ]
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

/* ONE-TIME INITIAL ADMIN SETUP */

router.post("/admin/setup", async (req, res) => {
  try {
    const setupKey = process.env.INITIAL_ADMIN_SETUP_KEY;

    if (!setupKey || setupKey.length < 32) {
      return res.status(403).json({
        success: false,
        message: "Initial Admin Setup বর্তমানে অনুমোদিত নয়"
      });
    }

    const suppliedKey = String(
      req.body.setup_key || ""
    );

    if (!safeCompareSecret(suppliedKey, setupKey)) {
      return res.status(403).json({
        success: false,
        message: "Setup Key সঠিক নয়"
      });
    }

    const {
      name,
      username,
      email,
      password
    } = req.body;

    const normalizedName = String(
      name || ""
    ).trim();

    const normalizedUsername = String(
      username || ""
    ).trim();

    const normalizedEmail = normalizeEmail(email);

    if (
      !normalizedName ||
      !normalizedUsername ||
      !normalizedEmail ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "সব তথ্য পূরণ করুন"
      });
    }

    if (
      normalizedName.length > 100 ||
      normalizedUsername.length < 3 ||
      normalizedUsername.length > 50
    ) {
      return res.status(400).json({
        success: false,
        message: "Name অথবা Username সঠিক নয়"
      });
    }

    if (!isValidEmail(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: "সঠিক Email Address দিন"
      });
    }

    if (!isValidPassword(password)) {
      return res.status(400).json({
        success: false,
        message: "Password কমপক্ষে ৮ অক্ষরের হতে হবে"
      });
    }

    const passwordHash = await bcrypt.hash(
      password,
      12
    );

    const transaction = await db.transaction("write");

    try {
      const existing = await transaction.execute(
        "SELECT id FROM admins LIMIT 1"
      );

      if (existing.rows.length > 0) {
        throw new Error("INITIAL_ADMIN_ALREADY_EXISTS");
      }

      const legacyPassword = await hasColumn(
        transaction,
        "admins",
        "password"
      );

      if (legacyPassword) {
        await transaction.execute({
          sql: `
            INSERT INTO admins (
              name,
              username,
              email,
              password,
              password_hash,
              is_active
            )
            VALUES (?, ?, ?, ?, ?, 1)
          `,
          args: [
            normalizedName,
            normalizedUsername,
            normalizedEmail,
            passwordHash,
            passwordHash
          ]
        });
      } else {
        await transaction.execute({
          sql: `
            INSERT INTO admins (
              name,
              username,
              email,
              password_hash,
              is_active
            )
            VALUES (?, ?, ?, ?, 1)
          `,
          args: [
            normalizedName,
            normalizedUsername,
            normalizedEmail,
            passwordHash
          ]
        });
      }

      await transaction.commit();

    } catch (error) {
      await transaction.rollback();
      throw error;

    } finally {
      transaction.close();
    }

    return res.status(201).json({
      success: true,
      message: "Initial Admin Account সফলভাবে তৈরি হয়েছে। Render থেকে INITIAL_ADMIN_SETUP_KEY মুছে দিন।"
    });

  } catch (error) {
    if (error.message === "INITIAL_ADMIN_ALREADY_EXISTS") {
      return res.status(409).json({
        success: false,
        message: "Initial Admin Account ইতিমধ্যে তৈরি হয়েছে"
      });
    }

    console.error(
      "INITIAL ADMIN SETUP ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Initial Admin Account তৈরি করা যায়নি"
    });
  }
});
/* CUSTOMER REGISTRATION */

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

    const normalizedEmail = normalizeEmail(email);
    const normalizedUsername = String(username).trim();

    const existing = await db.execute({
      sql: `
        SELECT id
        FROM users
        WHERE username = ? OR email = ?
        LIMIT 1
      `,
      args: [
        normalizedUsername,
        normalizedEmail
      ]
    });

    if (existing.rows.length) {
      return res.status(409).json({
        success: false,
        message: "Username অথবা Email আগে থেকেই ব্যবহার হচ্ছে"
      });
    }

    const passwordHash = await bcrypt.hash(
      password,
      12
    );

    const legacyPassword = await hasColumn(
      db,
      "users",
      "password"
    );

    if (legacyPassword) {
      await db.execute({
        sql: `
          INSERT INTO users (
            name,
            username,
            email,
            mobile,
            password,
            password_hash,
            balance
          )
          VALUES (?, ?, ?, ?, ?, ?, 0)
        `,
        args: [
          String(name).trim(),
          normalizedUsername,
          normalizedEmail,
          String(mobile).trim(),
          passwordHash,
          passwordHash
        ]
      });
    } else {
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
          String(name).trim(),
          normalizedUsername,
          normalizedEmail,
          String(mobile).trim(),
          passwordHash
        ]
      });
    }

    return res.status(201).json({
      success: true,
      message: "আপনার Account সফলভাবে তৈরি হয়েছে"
    });

  } catch (error) {
    console.error(
      "CUSTOMER REGISTRATION ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Registration সম্পন্ন হয়নি"
    });
  }
}

router.post("/signup", registerCustomer);
router.post("/register", registerCustomer);

/* CUSTOMER LOGIN */

router.post("/login", async (req, res) => {
  try {
    const {
      username,
      identity,
      password
    } = req.body;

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
    console.error(
      "CUSTOMER LOGIN ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Login সম্পন্ন হয়নি"
    });
  }
});

/* ADMIN LOGIN */

router.post("/admin/login", async (req, res) => {
  try {
    const {
      username,
      identity,
      password
    } = req.body;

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
    console.error(
      "ADMIN LOGIN ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      message: "Admin Login সম্পন্ন হয়নি"
    });
  }
});

/* CUSTOMER FORGOT PASSWORD - REQUEST OTP */

router.post(
  "/forgot-password/request-otp",
  async (req, res) => {
    try {
      const email = normalizeEmail(req.body.email);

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

      if (!user) {
        return res.json({
          success: true,
          message: "এই Email নিবন্ধিত থাকলে OTP পাঠানো হবে"
        });
      }

      await issueOtp(
        user.id,
        user.email,
        "forgot_password"
      );

      return res.json({
        success: true,
        message: "আপনার নিবন্ধিত Gmail-এ OTP পাঠানো হয়েছে"
      });

    } catch (error) {
      console.error(
        "CUSTOMER FORGOT PASSWORD OTP ERROR:",
        error
      );

      return res.status(error.status || 500).json({
        success: false,
        message: error.status
          ? error.message
          : "OTP পাঠানো যায়নি। Email Configuration পরীক্ষা করুন।"
      });
    }
  }
);

/* SHARED PASSWORD RESET */

async function resetPassword(
  accountId,
  purpose,
  otp,
  newPassword,
  tableName
) {
  const verification = await verifyOtp(
    accountId,
    purpose,
    otp
  );

  if (!verification.success) {
    return verification;
  }

  const passwordHash = await bcrypt.hash(
    newPassword,
    12
  );

  const transaction = await db.transaction("write");

  try {
    const currentOtp = await transaction.execute({
      sql: `
        SELECT
          id,
          otp_hash,
          expires_at,
          attempts,
          consumed_at
        FROM otp_codes
        WHERE id = ?
          AND account_id = ?
          AND purpose = ?
        LIMIT 1
      `,
      args: [
        verification.record.id,
        accountId,
        purpose
      ]
    });

    const record = currentOtp.rows[0];

    if (
      !record ||
      record.consumed_at ||
      Number(record.attempts) >= OTP_MAX_ATTEMPTS ||
      Date.now() > new Date(record.expires_at).getTime() ||
      !safeCompareHash(
        record.otp_hash,
        hashOtp(otp)
      )
    ) {
      throw new Error("OTP_INVALID");
    }

    if (!["users", "admins"].includes(tableName)) {
      throw new Error("INVALID_ACCOUNT_TABLE");
    }

    const legacyPassword = await hasColumn(
      transaction,
      tableName,
      "password"
    );

    if (legacyPassword) {
      await transaction.execute({
        sql: `
          UPDATE ${tableName}
          SET password = ?,
              password_hash = ?,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `,
        args: [
          passwordHash,
          passwordHash,
          accountId
        ]
      });
    } else {
      await transaction.execute({
        sql: `
          UPDATE ${tableName}
          SET password_hash = ?,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = ?
        `,
        args: [
          passwordHash,
          accountId
        ]
      });
    }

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

    return {
      success: true,
      message: "আপনার Password সফলভাবে পরিবর্তন হয়েছে"
    };

  } catch (error) {
    await transaction.rollback();
    throw error;

  } finally {
    transaction.close();
  }
}
/* CUSTOMER FORGOT PASSWORD - VERIFY OTP */

router.post(
  "/forgot-password/verify-otp",
  async (req, res) => {
    try {
      const email = normalizeEmail(req.body.email);
      const otp = String(req.body.otp || "");
      const newPassword = req.body.new_password;

      if (!isValidEmail(email)) {
        return res.status(400).json({
          success: false,
          message: "সঠিক Email Address দিন"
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

      const outcome = await resetPassword(
        user.id,
        "forgot_password",
        otp,
        newPassword,
        "users"
      );

      return res
        .status(outcome.success ? 200 : 400)
        .json(outcome);

    } catch (error) {
      if (error.message === "OTP_INVALID") {
        return res.status(400).json({
          success: false,
          message: "OTP সঠিক নয় অথবা এর মেয়াদ শেষ হয়েছে"
        });
      }

      console.error(
        "CUSTOMER PASSWORD RESET ERROR:",
        error
      );

      return res.status(500).json({
        success: false,
        message: "Password পরিবর্তন করা যায়নি"
      });
    }
  }
);

/* ADMIN FORGOT PASSWORD - REQUEST OTP */

router.post(
  "/admin/forgot-password/request-otp",
  async (req, res) => {
    try {
      const email = normalizeEmail(req.body.email);

      if (!isValidEmail(email)) {
        return res.status(400).json({
          success: false,
          message: "সঠিক Email Address দিন"
        });
      }

      const result = await db.execute({
        sql: `
          SELECT id, email
          FROM admins
          WHERE email = ?
            AND is_active = 1
          LIMIT 1
        `,
        args: [email]
      });

      const admin = result.rows[0];

      if (!admin) {
        return res.json({
          success: true,
          message: "এই Email নিবন্ধিত থাকলে OTP পাঠানো হবে"
        });
      }

      await issueOtp(
        admin.id,
        admin.email,
        "admin_forgot_password"
      );

      return res.json({
        success: true,
        message: "নিবন্ধিত Email-এ OTP পাঠানো হয়েছে"
      });

    } catch (error) {
      console.error(
        "ADMIN FORGOT PASSWORD OTP ERROR:",
        error
      );

      return res.status(error.status || 500).json({
        success: false,
        message: error.status
          ? error.message
          : "OTP পাঠানো যায়নি। Email Configuration পরীক্ষা করুন।"
      });
    }
  }
);

/* ADMIN FORGOT PASSWORD - VERIFY OTP */

router.post(
  "/admin/forgot-password/verify-otp",
  async (req, res) => {
    try {
      const email = normalizeEmail(req.body.email);
      const otp = String(req.body.otp || "");
      const newPassword = req.body.new_password;

      if (!isValidEmail(email)) {
        return res.status(400).json({
          success: false,
          message: "সঠিক Email Address দিন"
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
          FROM admins
          WHERE email = ?
            AND is_active = 1
          LIMIT 1
        `,
        args: [email]
      });

      const admin = result.rows[0];

      if (!admin) {
        return res.status(400).json({
          success: false,
          message: "OTP যাচাই করা যায়নি"
        });
      }

      const outcome = await resetPassword(
        admin.id,
        "admin_forgot_password",
        otp,
        newPassword,
        "admins"
      );

      return res
        .status(outcome.success ? 200 : 400)
        .json(outcome);

    } catch (error) {
      if (error.message === "OTP_INVALID") {
        return res.status(400).json({
          success: false,
          message: "OTP সঠিক নয় অথবা এর মেয়াদ শেষ হয়েছে"
        });
      }

      console.error(
        "ADMIN PASSWORD RESET ERROR:",
        error
      );

      return res.status(500).json({
        success: false,
        message: "Password পরিবর্তন করা যায়নি"
      });
    }
  }
);

export default router;
