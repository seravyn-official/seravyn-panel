import express from "express";
import { db } from "../server.js";

const router = express.Router();

// Add Funds Request - User will send UTR
router.post("/add", async (req, res) => {
  try {
    const { user_id, amount, utr, method } = req.body;
    if (!amount || !utr) {
      return res.json({ success: false, message: "Amount and UTR required" });
    }
    const receipt = "RC" + Math.floor(1000 + Math.random() * 9000);
    await db.execute({
      sql: "INSERT INTO payments (receipt, user_id, amount, utr, method, status) VALUES (?, ?, ?, ?, ?, 'Pending')",
      args: [receipt, user_id, amount, utr, method || "UPI"]
    });
    res.json({ success: true, message: "Payment Submitted, Wait for Admin Approval", receipt });
  } catch (e) {
    res.json({ success: false, message: "Payment Failed" });
  }
});

// Get User Payments
router.get("/user/:user_id", async (req, res) => {
  try {
    const result = await db.execute({
      sql: "SELECT * FROM payments WHERE user_id = ? ORDER BY created_at DESC",
      args: [req.params.user_id]
    });
    res.json({ success: true, payments: result.rows });
  } catch (e) {
    res.json({ success: false, payments: [] });
  }
});

// Get All Payments - For Admin
router.get("/all", async (req, res) => {
  try {
    const result = await db.execute("SELECT * FROM payments ORDER BY created_at DESC");
    res.json({ success: true, payments: result.rows });
  } catch (e) {
    res.json({ success: false, payments: [] });
  }
});

// Approve Payment - Admin will approve and balance will add
router.post("/approve", async (req, res) => {
  try {
    const { receipt } = req.body;
    const result = await db.execute({
      sql: "SELECT * FROM payments WHERE receipt = ?",
      args: [receipt]
    });
    const pay = result.rows[0];
    if (!pay) return res.json({ success: false, message: "Payment not found" });

    await db.execute({
      sql: "UPDATE payments SET status = 'Approved' WHERE receipt = ?",
      args: [receipt]
    });

    await db.execute({
      sql: "UPDATE users SET balance = balance + ? WHERE id = ?",
      args: [pay.amount, pay.user_id]
    });

    res.json({ success: true, message: "Payment Approved & Balance Added" });
  } catch (e) {
    res.json({ success: false, message: "Approve Failed" });
  }
});

// Reject Payment
router.post("/reject", async (req, res) => {
  try {
    const { receipt } = req.body;
    await db.execute({
      sql: "UPDATE payments SET status = 'Rejected' WHERE receipt = ?",
      args: [receipt]
    });
    res.json({ success: true, message: "Payment Rejected" });
  } catch (e) {
    res.json({ success: false, message: "Reject Failed" });
  }
});

export default router;
