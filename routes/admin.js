import express from "express";
import { db } from "../server.js";

const router = express.Router();

// Admin Dashboard Stats
router.get("/stats", async (req, res) => {
  try {
    const users = await db.execute("SELECT COUNT(*) as total FROM users");
    const orders = await db.execute("SELECT COUNT(*) as total FROM orders");
    const revenue = await db.execute("SELECT SUM(amount) as total FROM payments WHERE status = 'Approved'");
    const profit = await db.execute("SELECT SUM(profit) as total FROM orders WHERE status = 'Completed'");
    res.json({
      success: true,
      total_users: users.rows[0].total || 0,
      total_orders: orders.rows[0].total || 0,
      total_revenue: revenue.rows[0].total || 0,
      total_profit: profit.rows[0].total || 0
    });
  } catch (e) {
    res.json({ success: false, total_users: 0, total_orders: 0, total_revenue: 0, total_profit: 0 });
  }
});

// Get All Users - For Admin
router.get("/users", async (req, res) => {
  try {
    const result = await db.execute("SELECT id, username, email, mobile, balance, referral_code, is_blocked, created_at FROM users ORDER BY created_at DESC");
    res.json({ success: true, users: result.rows });
  } catch (e) {
    res.json({ success: false, users: [] });
  }
});

// Add Balance - Admin can add balance manually
router.post("/add-balance", async (req, res) => {
  try {
    const { user_id, amount } = req.body;
    await db.execute({
      sql: "UPDATE users SET balance = balance + ? WHERE id = ?",
      args: [amount, user_id]
    });
    res.json({ success: true, message: "Balance Added" });
  } catch (e) {
    res.json({ success: false, message: "Failed" });
  }
});

// Block / Unblock User
router.post("/block-user", async (req, res) => {
  try {
    const { user_id, block } = req.body;
    await db.execute({
      sql: "UPDATE users SET is_blocked = ? WHERE id = ?",
      args: [block ? 1 : 0, user_id]
    });
    res.json({ success: true, message: block ? "User Blocked" : "User Unblocked" });
  } catch (e) {
    res.json({ success: false, message: "Failed" });
  }
});

// Get Settings
router.get("/settings", async (req, res) => {
  try {
    const result = await db.execute("SELECT * FROM settings LIMIT 1");
    res.json({ success: true, settings: result.rows[0] || {} });
  } catch (e) {
    res.json({ success: false, settings: {} });
  }
});

// Update Settings
router.post("/settings", async (req, res) => {
  try {
    const { panel_name, upi_id, whatsapp, notice } = req.body;
    await db.execute({
      sql: "UPDATE settings SET panel_name = ?, upi_id = ?, whatsapp = ?, notice = ? WHERE id = 1",
      args: [panel_name || "SERAVYN", upi_id || "", whatsapp || "", notice || ""]
    });
    res.json({ success: true, message: "Settings Saved" });
  } catch (e) {
    res.json({ success: false, message: "Save Failed" });
  }
});

export default router;
