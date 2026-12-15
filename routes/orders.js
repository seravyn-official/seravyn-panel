import express from "express";
import { db } from "../server.js";

const router = express.Router();

// Create New Order
router.post("/create", async (req, res) => {
  try {
    const { user_id, service_name, link, quantity, charge } = req.body;
    const order_id = "ORD" + Math.floor(100000 + Math.random() * 900000);
    await db.execute({
      sql: "INSERT INTO orders (order_id, user_id, service_name, link, quantity, charge, status) VALUES (?, ?, ?, ?, ?, ?, 'Pending')",
      args: [order_id, user_id, service_name, link, quantity, charge]
    });
    res.json({ success: true, message: "Order Placed", order_id });
  } catch (e) {
    res.json({ success: false, message: "Order Failed" });
  }
});

// Get User Orders
router.get("/user/:user_id", async (req, res) => {
  try {
    const result = await db.execute({
      sql: "SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC",
      args: [req.params.user_id]
    });
    res.json({ success: true, orders: result.rows });
  } catch (e) {
    res.json({ success: false, orders: [] });
  }
});

// Get All Orders - For Admin
router.get("/all", async (req, res) => {
  try {
    const result = await db.execute("SELECT * FROM orders ORDER BY created_at DESC");
    res.json({ success: true, orders: result.rows });
  } catch (e) {
    res.json({ success: false, orders: [] });
  }
});

// Update Order Status - For Admin
router.post("/update-status", async (req, res) => {
  try {
    const { order_id, status } = req.body;
    await db.execute({
      sql: "UPDATE orders SET status = ? WHERE order_id = ?",
      args: [status, order_id]
    });
    res.json({ success: true, message: "Order Updated" });
  } catch (e) {
    res.json({ success: false, message: "Update Failed" });
  }
});

export default router;
