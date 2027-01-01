
import express from "express";
import bcrypt from "bcryptjs";

import { db } from "../config/database.js";
import { requireAdmin } from "../middleware/auth.js";

const router = express.Router();

// All Admin routes require Admin authentication
router.use(requireAdmin);

// Ensure customer name column exists
async function ensureCustomerNameColumn() {
  const result = await db.execute("PRAGMA table_info(users)");

  const exists = result.rows.some(
    (row) => row.name === "name"
  );

  if (!exists) {
    await db.execute(
      "ALTER TABLE users ADD COLUMN name TEXT DEFAULT ''"
    );
  }
}

// Ensure main settings row exists
async function ensureSettingsRow() {
  await db.execute(`
    INSERT INTO settings (id)
    SELECT 1
    WHERE NOT EXISTS (
      SELECT 1 FROM settings WHERE id = 1
    )
  `);
}

// Admin Dashboard Stats
router.get("/stats", async (req, res) => {
  try {
    const users = await db.execute(
      "SELECT COUNT(*) AS total FROM users"
    );

    const orders = await db.execute(
      "SELECT COUNT(*) AS total FROM orders"
    );

    const revenue = await db.execute(`
      SELECT COALESCE(SUM(amount), 0) AS total
      FROM payments
      WHERE status = 'Approved'
    `);

    const profit = await db.execute(`
      SELECT COALESCE(
        SUM(services.profit * orders.quantity / 1000),
        0
      ) AS total
      FROM orders
      INNER JOIN services
        ON services.name = orders.service_name
      WHERE orders.status = 'Completed'
    `);

    return res.json({
      success: true,
      total_users: Number(users.rows[0].total) || 0,
      total_orders: Number(orders.rows[0].total) || 0,
      total_revenue: Number(revenue.rows[0].total) || 0,
      total_profit: Number(profit.rows[0].total) || 0
    });

  } catch (error) {
    console.error("Admin Stats Error:", error.message);

    return res.status(500).json({
      success: false,
      total_users: 0,
      total_orders: 0,
      total_revenue: 0,
      total_profit: 0
    });
  }
});


// Get All Customers
router.get("/users", async (req, res) => {
  try {
    await ensureCustomerNameColumn();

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

    return res.json({
      success: true,
      users: result.rows
    });

  } catch (error) {
    console.error("Get Customers Error:", error.message);

    return res.status(500).json({
      success: false,
      users: []
    });
  }
});


// Get Single Customer Details
router.get("/users/:user_id", async (req, res) => {
  try {
    await ensureCustomerNameColumn();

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
      `,
      args: [req.params.user_id]
    });

    if (!result.rows.length) {
      return res.status(404).json({
        success: false,
        message: "Customer not found"
      });
    }

    return res.json({
      success: true,
      user: result.rows[0]
    });

  } catch (error) {
    console.error("Get Customer Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Failed to get customer"
    });
  }
});


// Update Customer Details
router.put("/users/:user_id", async (req, res) => {
  try {
    await ensureCustomerNameColumn();

    const userId = Number(req.params.user_id);

    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid customer ID"
      });
    }

    const allowedFields = [
      "name",
      "username",
      "email",
      "mobile"
    ];

    const updates = [];
    const args = [];

    for (const field of allowedFields) {
      if (Object.hasOwn(req.body, field)) {
        const value = String(req.body[field] ?? "").trim();

        if (value.length > 255) {
          return res.status(400).json({
            success: false,
            message: `${field} is too long`
          });
        }

        if (
          ["username", "email", "mobile"].includes(field) &&
          !value
        ) {
          return res.status(400).json({
            success: false,
            message: `${field} cannot be empty`
          });
        }

        if (field === "email" && value &&
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
          return res.status(400).json({
            success: false,
            message: "Invalid email address"
          });
        }

        updates.push(`${field} = ?`);
        args.push(value);
      }
    }

    if (!updates.length) {
      return res.status(400).json({
        success: false,
        message: "No customer details provided"
      });
    }

    updates.push("updated_at = CURRENT_TIMESTAMP");
    args.push(userId);

    const result = await db.execute({
      sql: `
        UPDATE users
        SET ${updates.join(", ")}
        WHERE id = ?
      `,
      args
    });

    if (Number(result.rowsAffected) !== 1) {
      return res.status(404).json({
        success: false,
        message: "Customer not found"
      });
    }

    return res.json({
      success: true,
      message: "Customer details updated successfully"
    });

  } catch (error) {
    console.error("Update Customer Error:", error.message);

    if (
      error.code === "SQLITE_CONSTRAINT_UNIQUE" ||
      error.code === "SQLITE_CONSTRAINT"
    ) {
      return res.status(409).json({
        success: false,
        message: "Username, email or mobile number already exists"
      });
    }

    return res.status(500).json({
      success: false,
      message: "Customer update failed"
    });
  }
});


// Reset Customer Password
router.post("/users/:user_id/reset-password", async (req, res) => {
  try {
    const userId = Number(req.params.user_id);
    const password = req.body.password;

    if (!Number.isInteger(userId) || userId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid customer ID"
      });
    }

    if (typeof password !== "string" || password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must contain at least 8 characters"
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const result = await db.execute({
      sql: `
        UPDATE users
        SET password = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `,
      args: [hashedPassword, userId]
    });

    if (Number(result.rowsAffected) !== 1) {
      return res.status(404).json({
        success: false,
        message: "Customer not found"
      });
    }

    return res.json({
      success: true,
      message: "Customer password updated successfully"
    });

  } catch (error) {
    console.error("Reset Password Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Password update failed"
    });
  }
});


// Add Balance
router.post("/add-balance", async (req, res) => {
  try {
    const userId = Number(req.body.user_id);
    const amount = Number(req.body.amount);

    if (
      !Number.isInteger(userId) ||
      userId <= 0 ||
      !Number.isFinite(amount) ||
      amount <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid customer and amount are required"
      });
    }

    const finalAmount = Math.round(amount * 100) / 100;

    const result = await db.execute({
      sql: `
        UPDATE users
        SET balance = ROUND(balance + ?, 2),
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `,
      args: [finalAmount, userId]
    });

    if (Number(result.rowsAffected) !== 1) {
      return res.status(404).json({
        success: false,
        message: "Customer not found"
      });
    }

    return res.json({
      success: true,
      message: "Balance added successfully"
    });

  } catch (error) {
    console.error("Add Balance Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Balance addition failed"
    });
  }
});


// Deduct Balance
router.post("/deduct-balance", async (req, res) => {
  try {
    const userId = Number(req.body.user_id);
    const amount = Number(req.body.amount);

    if (
      !Number.isInteger(userId) ||
      userId <= 0 ||
      !Number.isFinite(amount) ||
      amount <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid customer and amount are required"
      });
    }

    const finalAmount = Math.round(amount * 100) / 100;

    const result = await db.execute({
      sql: `
        UPDATE users
        SET balance = ROUND(balance - ?, 2),
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
          AND balance >= ?
      `,
      args: [finalAmount, userId, finalAmount]
    });

    if (Number(result.rowsAffected) !== 1) {
      return res.status(400).json({
        success: false,
        message: "Customer not found or insufficient wallet balance"
      });
    }

    return res.json({
      success: true,
      message: "Balance deducted successfully"
    });

  } catch (error) {
    console.error("Deduct Balance Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Balance deduction failed"
    });
  }
});


// Block / Unblock Customer
router.post("/block-user", async (req, res) => {
  try {
    const userId = Number(req.body.user_id);
    const block = req.body.block;

    if (
      !Number.isInteger(userId) ||
      userId <= 0 ||
      typeof block !== "boolean"
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid customer ID and block status are required"
      });
    }

    const result = await db.execute({
      sql: `
        UPDATE users
        SET is_blocked = ?,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `,
      args: [block ? 1 : 0, userId]
    });

    if (Number(result.rowsAffected) !== 1) {
      return res.status(404).json({
        success: false,
        message: "Customer not found"
      });
    }

    return res.json({
      success: true,
      message: block
        ? "Customer blocked successfully"
        : "Customer unblocked successfully"
    });

  } catch (error) {
    console.error("Block Customer Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Customer status update failed"
    });
  }
});


// Get Website Settings
router.get("/settings", async (req, res) => {
  try {
    await ensureSettingsRow();

    const result = await db.execute(
      "SELECT * FROM settings WHERE id = 1"
    );

    return res.json({
      success: true,
      settings: result.rows[0] || {}
    });

  } catch (error) {
    console.error("Get Settings Error:", error.message);

    return res.status(500).json({
      success: false,
      settings: {}
    });
  }
});


// Update Website Settings
router.post("/settings", async (req, res) => {
  try {
    await ensureSettingsRow();

    const allowedFields = [
      "panel_name",
      "upi_id",
      "whatsapp",
      "notice",
      "logo",
      "favicon",
      "browser_title",
      "meta_description",
      "seo_keywords"
    ];

    const updates = [];
    const args = [];

    for (const field of allowedFields) {
      if (Object.hasOwn(req.body, field)) {
        const value = String(req.body[field] ?? "");

        if (value.length > 10000) {
          return res.status(400).json({
            success: false,
            message: `${field} is too long`
          });
        }

        updates.push(`${field} = ?`);
        args.push(value);
      }
    }

    const currentResult = await db.execute(
      "SELECT min_add_funds, max_add_funds FROM settings WHERE id = 1"
    );

    const current = currentResult.rows[0];

    const minAmount = Object.hasOwn(req.body, "min_add_funds")
      ? Number(req.body.min_add_funds)
      : Number(current.min_add_funds);

    const maxAmount = Object.hasOwn(req.body, "max_add_funds")
      ? Number(req.body.max_add_funds)
      : Number(current.max_add_funds);

    if (
      !Number.isFinite(minAmount) ||
      !Number.isFinite(maxAmount) ||
      minAmount <= 0 ||
      maxAmount < minAmount
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid minimum or maximum Add Funds limit"
      });
    }

    if (Object.hasOwn(req.body, "min_add_funds")) {
      updates.push("min_add_funds = ?");
      args.push(minAmount);
    }

    if (Object.hasOwn(req.body, "max_add_funds")) {
      updates.push("max_add_funds = ?");
      args.push(maxAmount);
    }

    if (!updates.length) {
      return res.status(400).json({
        success: false,
        message: "No settings provided"
      });
    }

    args.push(1);

    await db.execute({
      sql: `
        UPDATE settings
        SET ${updates.join(", ")}
        WHERE id = ?
      `,
      args
    });

    return res.json({
      success: true,
      message: "Website settings updated successfully"
    });

  } catch (error) {
    console.error("Update Settings Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Settings update failed"
    });
  }
});

export default router;
