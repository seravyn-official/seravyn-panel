import express from "express";
import { db } from "../server.js";

const router = express.Router();

// Get All Services - For User
router.get("/all", async (req, res) => {
  try {
    const result = await db.execute("SELECT * FROM services WHERE is_active = 1 ORDER BY id ASC");
    res.json({ success: true, services: result.rows });
  } catch (e) {
    res.json({ success: false, services: [] });
  }
});

// Add Service - For Admin
router.post("/add", async (req, res) => {
  try {
    const { name, category, provider_price, selling_price, min_qty, max_qty, description } = req.body;
    const profit = selling_price - provider_price;
    await db.execute({
      sql: "INSERT INTO services (name, category, provider_price, selling_price, profit, min_qty, max_qty, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      args: [name, category || "Instagram", provider_price, selling_price, profit, min_qty || 100, max_qty || 10000, description || ""]
    });
    res.json({ success: true, message: "Service Added" });
  } catch (e) {
    res.json({ success: false, message: "Add Failed" });
  }
});

// Update Service - For Admin
router.post("/update", async (req, res) => {
  try {
    const { id, name, selling_price, provider_price } = req.body;
    const profit = selling_price - provider_price;
    await db.execute({
      sql: "UPDATE services SET name = ?, selling_price = ?, provider_price = ?, profit = ? WHERE id = ?",
      args: [name, selling_price, provider_price, profit, id]
    });
    res.json({ success: true, message: "Service Updated" });
  } catch (e) {
    res.json({ success: false, message: "Update Failed" });
  }
});

// Delete Service - For Admin
router.post("/delete", async (req, res) => {
  try {
    const { id } = req.body;
    await db.execute({
      sql: "UPDATE services SET is_active = 0 WHERE id = ?",
      args: [id]
    });
    res.json({ success: true, message: "Service Deleted" });
  } catch (e) {
    res.json({ success: false, message: "Delete Failed" });
  }
});

export default router;
