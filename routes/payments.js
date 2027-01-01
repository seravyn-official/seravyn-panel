
import express from "express";
import crypto from "crypto";

import { db } from "../config/database.js";
import {
  requireCustomer,
  requireAdmin
} from "../middleware/auth.js";

const router = express.Router();

// Generate unique payment receipt
function generateReceipt() {
  return "RC" + crypto.randomUUID().replace(/-/g, "").slice(0, 12).toUpperCase();
}

// Add Funds Request - Customer
router.post("/add", requireCustomer, async (req, res) => {
  try {
    const amount = Number(req.body.amount);
    const utr = String(req.body.utr || "").trim().toUpperCase();

    if (!Number.isFinite(amount) || amount <= 0 || !utr) {
      return res.status(400).json({
        success: false,
        message: "Valid amount and UTR are required"
      });
    }

    const finalAmount = Math.round(amount * 100) / 100;

    // Get Admin-configured Add Funds limits
    const settingsResult = await db.execute(`
      SELECT min_add_funds, max_add_funds
      FROM settings
      WHERE id = 1
      LIMIT 1
    `);

    if (!settingsResult.rows.length) {
      return res.status(500).json({
        success: false,
        message: "Payment settings are not configured"
      });
    }

    const minAmount = Number(settingsResult.rows[0].min_add_funds);
    const maxAmount = Number(settingsResult.rows[0].max_add_funds);

    if (
      !Number.isFinite(minAmount) ||
      !Number.isFinite(maxAmount) ||
      minAmount <= 0 ||
      maxAmount < minAmount
    ) {
      return res.status(500).json({
        success: false,
        message: "Invalid Add Funds limits"
      });
    }

    if (finalAmount < minAmount || finalAmount > maxAmount) {
      return res.status(400).json({
        success: false,
        message: `Add Funds amount must be between ₹${minAmount} and ₹${maxAmount}`
      });
    }

    // Check duplicate UTR
    const existingUTR = await db.execute({
      sql: `
        SELECT id FROM payments
        WHERE UPPER(TRIM(utr)) = ?
        LIMIT 1
      `,
      args: [utr]
    });

    if (existingUTR.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "This UTR has already been used"
      });
    }

    const receipt = generateReceipt();

    await db.execute({
      sql: `
        INSERT INTO payments
        (receipt, user_id, amount, utr, method, status)
        VALUES (?, ?, ?, ?, 'UPI', 'Pending')
      `,
      args: [
        receipt,
        req.user.id,
        finalAmount,
        utr
      ]
    });

    return res.json({
      success: true,
      message: "Payment submitted. Waiting for approval.",
      receipt
    });

  } catch (error) {
    if (
      error.message?.includes("unique_payment_utr") ||
      error.code === "SQLITE_CONSTRAINT_UNIQUE" ||
      error.code === "SQLITE_CONSTRAINT"
    ) {
      return res.status(409).json({
        success: false,
        message: "This UTR has already been used"
      });
    }

    console.error("Add Funds Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Payment submission failed"
    });
  }
});


// Get Customer Payment History
router.get("/user/:user_id", requireCustomer, async (req, res) => {
  try {
    // Customers can only view their own payment history
    if (Number(req.params.user_id) !== req.user.id) {
      return res.status(403).json({
        success: false,
        message: "Access denied"
      });
    }

    const result = await db.execute({
      sql: `
        SELECT id, receipt, amount, utr, method, status, created_at
        FROM payments
        WHERE user_id = ?
        ORDER BY created_at DESC
      `,
      args: [req.user.id]
    });

    return res.json({
      success: true,
      payments: result.rows
    });

  } catch (error) {
    console.error("Payment History Error:", error.message);

    return res.status(500).json({
      success: false,
      payments: []
    });
  }
});


// Get All Payments - Admin Only
router.get("/all", requireAdmin, async (req, res) => {
  try {
    const result = await db.execute(`
      SELECT
        payments.*,
        users.username,
        users.email,
        users.mobile
      FROM payments
      LEFT JOIN users ON users.id = payments.user_id
      ORDER BY payments.created_at DESC
    `);

    return res.json({
      success: true,
      payments: result.rows
    });

  } catch (error) {
    console.error("All Payments Error:", error.message);

    return res.status(500).json({
      success: false,
      payments: []
    });
  }
});


// Approve Payment - Admin Only
router.post("/approve", requireAdmin, async (req, res) => {
  let transaction;

  try {
    const receipt = String(req.body.receipt || "").trim();

    if (!receipt) {
      return res.status(400).json({
        success: false,
        message: "Payment receipt is required"
      });
    }

    transaction = await db.transaction("write");

    const paymentResult = await transaction.execute({
      sql: `
        SELECT *
        FROM payments
        WHERE receipt = ?
        LIMIT 1
      `,
      args: [receipt]
    });

    const payment = paymentResult.rows[0];

    if (!payment) {
      await transaction.rollback();
      transaction = null;

      return res.status(404).json({
        success: false,
        message: "Payment not found"
      });
    }

    if (payment.status !== "Pending") {
      await transaction.rollback();
      transaction = null;

      return res.status(409).json({
        success: false,
        message: "This payment has already been processed"
      });
    }

    const userResult = await transaction.execute({
      sql: "SELECT balance FROM users WHERE id = ?",
      args: [payment.user_id]
    });

    const customer = userResult.rows[0];

    if (!customer) {
      await transaction.rollback();
      transaction = null;

      return res.status(404).json({
        success: false,
        message: "Customer account not found"
      });
    }

    const amount = Number(payment.amount);
    const balanceBefore = Number(customer.balance) || 0;
    const balanceAfter =
      Math.round((balanceBefore + amount) * 100) / 100;

    // Change status only if payment is still Pending
    const updatePayment = await transaction.execute({
      sql: `
        UPDATE payments
        SET status = 'Approved',
            approved_at = CURRENT_TIMESTAMP,
            approved_by = ?
        WHERE id = ? AND status = 'Pending'
      `,
      args: [req.user.id, payment.id]
    });

    if (Number(updatePayment.rowsAffected) !== 1) {
      await transaction.rollback();
      transaction = null;

      return res.status(409).json({
        success: false,
        message: "Payment has already been processed"
      });
    }

    // Add money to customer wallet
    await transaction.execute({
      sql: `
        UPDATE users
        SET balance = ?
        WHERE id = ?
      `,
      args: [balanceAfter, payment.user_id]
    });

    // Save wallet transaction history
    await transaction.execute({
      sql: `
        INSERT INTO wallet_transactions
        (
          user_id,
          type,
          amount,
          balance_before,
          balance_after,
          reference_type,
          reference_id
        )
        VALUES (?, 'Add Funds', ?, ?, ?, 'payment', ?)
      `,
      args: [
        payment.user_id,
        amount,
        balanceBefore,
        balanceAfter,
        payment.id
      ]
    });

    await transaction.commit();
    transaction = null;

    return res.json({
      success: true,
      message: "Payment approved and wallet credited successfully"
    });

  } catch (error) {
    if (transaction) {
      try {
        await transaction.rollback();
      } catch (rollbackError) {
        console.error("Payment Rollback Error:", rollbackError.message);
      }
    }

    console.error("Approve Payment Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Payment approval failed"
    });
  }
});


// Reject Payment - Admin Only
router.post("/reject", requireAdmin, async (req, res) => {
  try {
    const receipt = String(req.body.receipt || "").trim();

    if (!receipt) {
      return res.status(400).json({
        success: false,
        message: "Payment receipt is required"
      });
    }

    const result = await db.execute({
      sql: `
        UPDATE payments
        SET status = 'Rejected'
        WHERE receipt = ? AND status = 'Pending'
      `,
      args: [receipt]
    });

    if (Number(result.rowsAffected) !== 1) {
      return res.status(409).json({
        success: false,
        message: "Payment not found or already processed"
      });
    }

    return res.json({
      success: true,
      message: "Payment rejected successfully"
    });

  } catch (error) {
    console.error("Reject Payment Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Payment rejection failed"
    });
  }
});

export default router;
