
import express from "express";
import bcrypt from "bcryptjs";
import ExcelJS from "exceljs";

import { db } from "../config/database.js";
import { requireAdmin } from "../middleware/auth.js";

const router = express.Router();

router.use(requireAdmin);

/* =========================================
   HELPER FUNCTIONS
========================================= */

function validId(value) {
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function validMoney(value) {
  const amount = Number(value);
  return Number.isFinite(amount) && amount > 0 && amount <= 1000000000;
}

function sendError(res, error, message = "অনুরোধটি সম্পন্ন করা যায়নি।") {
  console.error("Admin API Error:", error);
  return res.status(500).json({
    success: false,
    message
  });
}

/* =========================================
   DASHBOARD STATISTICS
========================================= */

router.get("/stats", async (req, res) => {
  try {
    const [users, orders, revenue, profit] = await Promise.all([
      db.execute("SELECT COUNT(*) AS total FROM users"),
      db.execute("SELECT COUNT(*) AS total FROM orders"),
      db.execute(`
        SELECT COALESCE(SUM(amount), 0) AS total
        FROM payments
        WHERE LOWER(status) = 'approved'
      `),
      db.execute(`
        SELECT COALESCE(
          SUM(
            CASE
              WHEN s.id IS NOT NULL
              THEN (s.profit * o.quantity / 1000.0)
              ELSE 0
            END
          ), 0
        ) AS total
        FROM orders o
        LEFT JOIN services s ON s.id = o.service_id
        WHERE LOWER(o.status) = 'completed'
      `)
    ]);

    res.json({
      success: true,
      total_users: Number(users.rows[0].total || 0),
      total_orders: Number(orders.rows[0].total || 0),
      total_revenue: Number(revenue.rows[0].total || 0),
      total_profit: Number(profit.rows[0].total || 0)
    });
  } catch (error) {
    return sendError(res, error, "Dashboard তথ্য লোড করা যায়নি।");
  }
});

/* =========================================
   CUSTOMER LIST
========================================= */

router.get("/users", async (req, res) => {
  try {
    const result = await db.execute(`
      SELECT
        id,
        name,
        username,
        email,
        mobile,
        balance,
        is_blocked,
        created_at
      FROM users
      ORDER BY created_at DESC
    `);

    res.json({
      success: true,
      users: result.rows
    });
  } catch (error) {
    return sendError(res, error, "Customer তালিকা লোড করা যায়নি।");
  }
});

/* =========================================
   EXPORT CUSTOMERS TO EXCEL
   Register before /users/:user_id
========================================= */

router.get("/users/export", async (req, res) => {
  try {
    const format = String(req.query.format || "").toLowerCase();

    if (format !== "xlsx") {
      return res.status(400).json({
        success: false,
        message: "শুধুমাত্র Excel export সমর্থিত।"
      });
    }

    const result = await db.execute(`
      SELECT
        id,
        name,
        username,
        email,
        mobile,
        balance,
        CASE
          WHEN is_blocked = 1 THEN 'Blocked'
          ELSE 'Active'
        END AS account_status,
        created_at
      FROM users
      ORDER BY created_at DESC
    `);

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Customers");

    sheet.columns = [
      { header: "ID", key: "id", width: 10 },
      { header: "Name", key: "name", width: 24 },
      { header: "Username", key: "username", width: 22 },
      { header: "Email", key: "email", width: 32 },
      { header: "Mobile", key: "mobile", width: 18 },
      { header: "Balance (INR)", key: "balance", width: 18 },
      { header: "Status", key: "account_status", width: 16 },
      { header: "Created At", key: "created_at", width: 24 }
    ];

    sheet.addRows(result.rows.map(row => ({
      ...row,
      balance: Number(row.balance || 0)
    })));

    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: "frozen", ySplit: 1 }];

    const buffer = await workbook.xlsx.writeBuffer();

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );

    res.setHeader(
      "Content-Disposition",
      'attachment; filename="seravyn-customers.xlsx"'
    );

    res.send(Buffer.from(buffer));
  } catch (error) {
    return sendError(res, error, "Excel ফাইল তৈরি করা যায়নি।");
  }
});

/* =========================================
   GET SINGLE CUSTOMER
========================================= */

router.get("/users/:user_id", async (req, res) => {
  try {
    const userId = validId(req.params.user_id);

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "Customer ID সঠিক নয়।"
      });
    }

    const result = await db.execute({
      sql: `
        SELECT
          id,
          name,
          username,
          email,
          mobile,
          balance,
          is_blocked,
          created_at
        FROM users
        WHERE id = ?
        LIMIT 1
      `,
      args: [userId]
    });

    if (!result.rows.length) {
      return res.status(404).json({
        success: false,
        message: "Customer পাওয়া যায়নি।"
      });
    }

    res.json({
      success: true,
      user: result.rows[0]
    });
  } catch (error) {
    return sendError(res, error, "Customer তথ্য পাওয়া যায়নি।");
  }
});

/* =========================================
   UPDATE CUSTOMER DETAILS
========================================= */

router.put("/users/:user_id", async (req, res) => {
  try {
    const userId = validId(req.params.user_id);

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "Customer ID সঠিক নয়।"
      });
    }

    const name = String(req.body.name || "").trim();
    const username = String(req.body.username || "").trim();
    const email = String(req.body.email || "").trim().toLowerCase();
    const mobile = String(req.body.mobile || "").trim();

    if (!name || !username || !email || !mobile) {
      return res.status(400).json({
        success: false,
        message: "সব Customer তথ্য পূরণ করুন।"
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({
        success: false,
        message: "সঠিক Email Address দিন।"
      });
    }

    const existing = await db.execute({
      sql: "SELECT id FROM users WHERE id = ? LIMIT 1",
      args: [userId]
    });

    if (!existing.rows.length) {
      return res.status(404).json({
        success: false,
        message: "Customer পাওয়া যায়নি।"
      });
    }

    await db.execute({
      sql: `
        UPDATE users
        SET
          name = ?,
          username = ?,
          email = ?,
          mobile = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `,
      args: [name, username, email, mobile, userId]
    });

    const updated = await db.execute({
      sql: `
        SELECT id, name, username, email, mobile, balance, is_blocked
        FROM users
        WHERE id = ?
      `,
      args: [userId]
    });

    res.json({
      success: true,
      message: "Customer তথ্য আপডেট হয়েছে।",
      user: updated.rows[0]
    });
  } catch (error) {
    if (
      error.message?.includes("UNIQUE constraint failed") ||
      error.message?.includes("unique constraint")
    ) {
      return res.status(409).json({
        success: false,
        message: "Username, Email অথবা Mobile Number আগে থেকেই ব্যবহৃত হচ্ছে।"
      });
    }

    return sendError(res, error, "Customer তথ্য আপডেট করা যায়নি।");
  }
});

/* =========================================
   RESET CUSTOMER PASSWORD
========================================= */

router.post("/users/:user_id/reset-password", async (req, res) => {
  try {
    const userId = validId(req.params.user_id);
    const password = String(req.body.password || "");

    if (!userId) {
      return res.status(400).json({
        success: false,
        message: "Customer ID সঠিক নয়।"
      });
    }

    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({
        success: false,
        message: "পাসওয়ার্ড ৮ থেকে ১২৮ অক্ষরের মধ্যে হতে হবে।"
      });
    }

    const existing = await db.execute({
      sql: "SELECT id FROM users WHERE id = ? LIMIT 1",
      args: [userId]
    });

    if (!existing.rows.length) {
      return res.status(404).json({
        success: false,
        message: "Customer পাওয়া যায়নি।"
      });
    }

    const passwordHash = await bcrypt.hash(password, 12);

    await db.execute({
      sql: `
        UPDATE users
        SET password_hash = ?, updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `,
      args: [passwordHash, userId]
    });

    res.json({
      success: true,
      message: "Customer Password পরিবর্তন হয়েছে।"
    });
  } catch (error) {
    return sendError(res, error, "Password পরিবর্তন করা যায়নি।");
  }
});

/* =========================================
   ADD CUSTOMER WALLET BALANCE
========================================= */

router.post("/add-balance", async (req, res) => {
  try {
    const userId = validId(req.body.user_id);
    const amount = Number(req.body.amount);

    if (!userId || !validMoney(amount)) {
      return res.status(400).json({
        success: false,
        message: "Customer ID অথবা Amount সঠিক নয়।"
      });
    }

    const result = await db.execute({
      sql: `
        UPDATE users
        SET balance = COALESCE(balance, 0) + ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `,
      args: [amount, userId]
    });

    if (Number(result.rowsAffected) === 0) {
      return res.status(404).json({
        success: false,
        message: "Customer পাওয়া যায়নি।"
      });
    }

    res.json({
      success: true,
      message: "Customer Wallet Balance যোগ হয়েছে।"
    });
  } catch (error) {
    return sendError(res, error, "Balance যোগ করা যায়নি।");
  }
});

/* =========================================
   DEDUCT CUSTOMER WALLET BALANCE
========================================= */

router.post("/deduct-balance", async (req, res) => {
  try {
    const userId = validId(req.body.user_id);
    const amount = Number(req.body.amount);

    if (!userId || !validMoney(amount)) {
      return res.status(400).json({
        success: false,
        message: "Customer ID অথবা Amount সঠিক নয়।"
      });
    }

    const result = await db.execute({
      sql: `
        UPDATE users
        SET balance = balance - ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
          AND COALESCE(balance, 0) >= ?
      `,
      args: [amount, userId, amount]
    });

    if (Number(result.rowsAffected) === 0) {
      const user = await db.execute({
        sql: "SELECT id, balance FROM users WHERE id = ? LIMIT 1",
        args: [userId]
      });

      if (!user.rows.length) {
        return res.status(404).json({
          success: false,
          message: "Customer পাওয়া যায়নি।"
        });
      }

      return res.status(400).json({
        success: false,
        message: "Customer-এর Wallet-এ পর্যাপ্ত Balance নেই।"
      });
    }

    res.json({
      success: true,
      message: "Customer Wallet Balance কেটে নেওয়া হয়েছে।"
    });
  } catch (error) {
    return sendError(res, error, "Balance কাটা যায়নি।");
  }
});

/* =========================================
   BLOCK / UNBLOCK CUSTOMER
========================================= */

router.post("/block-user", async (req, res) => {
  try {
    const userId = validId(req.body.user_id);

    if (!userId || typeof req.body.block !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "সঠিক Customer ID এবং Block Status দিন।"
      });
    }

    const result = await db.execute({
      sql: `
        UPDATE users
        SET is_blocked = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `,
      args: [req.body.block ? 1 : 0, userId]
    });

    if (Number(result.rowsAffected) === 0) {
      return res.status(404).json({
        success: false,
        message: "Customer পাওয়া যায়নি।"
      });
    }

    res.json({
      success: true,
      message: req.body.block
        ? "Customer Account Block করা হয়েছে।"
        : "Customer Account Unblock করা হয়েছে।"
    });
  } catch (error) {
    return sendError(res, error, "Account Status পরিবর্তন করা যায়নি।");
  }
});

/* =========================================
   PERMANENTLY DELETE CUSTOMER
   Deletes all customer-related records.
========================================= */

router.delete("/users/:user_id", async (req, res) => {
  const userId = validId(req.params.user_id);

  if (!userId) {
    return res.status(400).json({
      success: false,
      message: "Customer ID সঠিক নয়।"
    });
  }

  let transaction;

  try {
    const existing = await db.execute({
      sql: "SELECT id FROM users WHERE id = ? LIMIT 1",
      args: [userId]
    });

    if (!existing.rows.length) {
      return res.status(404).json({
        success: false,
        message: "Customer পাওয়া যায়নি।"
      });
    }

    transaction = await db.transaction("write");

    // Remove customer's OTP records.
    await transaction.execute({
      sql: "DELETE FROM otp_codes WHERE account_id = ?",
      args: [userId]
    });

    // Remove customer's daily action limits.
    await transaction.execute({
      sql: "DELETE FROM daily_action_limits WHERE account_id = ?",
      args: [userId]
    });

    // Remove wallet transaction history.
    await transaction.execute({
      sql: "DELETE FROM wallet_transactions WHERE user_id = ?",
      args: [userId]
    });

    // Remove payment records and UTR records.
    await transaction.execute({
      sql: "DELETE FROM payments WHERE user_id = ?",
      args: [userId]
    });

    // Remove all customer orders.
    await transaction.execute({
      sql: "DELETE FROM orders WHERE user_id = ?",
      args: [userId]
    });

    // Finally remove the customer account and wallet balance.
    await transaction.execute({
      sql: "DELETE FROM users WHERE id = ?",
      args: [userId]
    });

    await transaction.commit();

    res.json({
      success: true,
      message: "Customer এবং তার সমস্ত সংশ্লিষ্ট তথ্য স্থায়ীভাবে মুছে ফেলা হয়েছে।"
    });
  } catch (error) {
    if (transaction) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Customer delete rollback failed:", rollbackError);
      }
    }

    return sendError(
      res,
      error,
      "Customer Delete করা যায়নি। কোনো তথ্য মুছে ফেলা হয়েছে বলে ধরে নেবেন না।"
    );
  } finally {
    if (transaction) {
      try {
        await transaction.close();
      } catch (closeError) {
        console.error("Transaction close failed:", closeError);
      }
    }
  }
});

/* =========================================
   GET WEBSITE SETTINGS
========================================= */

router.get("/settings", async (req, res) => {
  try {
    const result = await db.execute(
      "SELECT * FROM settings WHERE id = 1 LIMIT 1"
    );

    res.json({
      success: true,
      settings: result.rows[0] || {}
    });
  } catch (error) {
    return sendError(res, error, "Website Settings লোড করা যায়নি।");
  }
});

/* =========================================
   UPDATE WEBSITE SETTINGS
========================================= */

router.post("/settings", async (req, res) => {
  try {
    const body = req.body || {};

    const panelName = String(body.panel_name ?? "SERAVYN").trim();
    const upiId = String(body.upi_id ?? "").trim();

    // Supports both existing admin form field names.
    const whatsapp = String(
      body.whatsapp ?? body.whatsapp_number ?? ""
    ).trim();

    const notice = String(body.notice ?? "");
    const logo = String(body.logo ?? "");
    const favicon = String(body.favicon ?? "");
    const browserTitle = String(body.browser_title ?? "");
    const metaDescription = String(body.meta_description ?? "");
    const seoKeywords = String(body.seo_keywords ?? "");

    const minAddFunds = Number(body.min_add_funds);
    const maxAddFunds = Number(body.max_add_funds);

    if (!panelName || panelName.length > 150) {
      return res.status(400).json({
        success: false,
        message: "Website Name সঠিক নয়।"
      });
    }

    if (
      !Number.isFinite(minAddFunds) ||
      !Number.isFinite(maxAddFunds) ||
      minAddFunds < 0 ||
      maxAddFunds < minAddFunds
    ) {
      return res.status(400).json({
        success: false,
        message: "Minimum এবং Maximum Add Funds Amount সঠিক নয়।"
      });
    }

    await db.execute({
      sql: `
        UPDATE settings
        SET
          panel_name = ?,
          upi_id = ?,
          whatsapp = ?,
          notice = ?,
          logo = ?,
          favicon = ?,
          browser_title = ?,
          meta_description = ?,
          seo_keywords = ?,
          min_add_funds = ?,
          max_add_funds = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = 1
      `,
      args: [
        panelName,
        upiId,
        whatsapp,
        notice,
        logo,
        favicon,
        browserTitle,
        metaDescription,
        seoKeywords,
        minAddFunds,
        maxAddFunds
      ]
    });

    res.json({
      success: true,
      message: "Website Settings সফলভাবে সংরক্ষণ হয়েছে।"
    });
  } catch (error) {
    return sendError(res, error, "Website Settings সংরক্ষণ করা যায়নি।");
  }
});

/* =========================================
   EXPORT ROUTER
========================================= */

export default router;
