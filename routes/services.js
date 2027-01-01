
import express from "express";
import { db } from "../config/database.js";
import { requireAdmin } from "../middleware/auth.js";

const router = express.Router();

// Get Active Services - Customer
router.get("/all", async (req, res) => {
  try {
    const result = await db.execute(`
      SELECT
        id,
        name,
        category,
        selling_price,
        min_qty,
        max_qty,
        description
      FROM services
      WHERE is_active = 1
      ORDER BY id ASC
    `);

    res.json({
      success: true,
      services: result.rows
    });
  } catch (error) {
    console.error("Get Services Error:", error.message);
    res.status(500).json({
      success: false,
      services: [],
      message: "Unable to load services"
    });
  }
});

// Get Active Services - Alternative Route
router.get("/", async (req, res) => {
  try {
    const result = await db.execute(`
      SELECT
        id,
        name,
        category,
        selling_price,
        min_qty,
        max_qty,
        description
      FROM services
      WHERE is_active = 1
      ORDER BY id ASC
    `);

    res.json({
      success: true,
      services: result.rows
    });
  } catch (error) {
    console.error("Get Services Error:", error.message);
    res.status(500).json({
      success: false,
      services: [],
      message: "Unable to load services"
    });
  }
});

// Add Service - Protected
router.post("/add", requireAdmin, async (req, res) => {
  try {
    const {
      name,
      category,
      provider_price,
      selling_price,
      min_qty,
      max_qty,
      description
    } = req.body;

    const serviceName = String(name || "").trim();
    const serviceCategory = String(category || "Instagram").trim();

    const costPrice = Number(provider_price);
    const salePrice = Number(selling_price);
    const minimum = min_qty === undefined ? 100 : Number(min_qty);
    const maximum = max_qty === undefined ? 10000 : Number(max_qty);

    if (!serviceName || !serviceCategory) {
      return res.status(400).json({
        success: false,
        message: "Service name and category are required"
      });
    }

    if (
      !Number.isFinite(costPrice) ||
      !Number.isFinite(salePrice) ||
      costPrice < 0 ||
      salePrice < 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid service price"
      });
    }

    if (
      !Number.isSafeInteger(minimum) ||
      !Number.isSafeInteger(maximum) ||
      minimum < 1 ||
      maximum < minimum
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid quantity limits"
      });
    }

    const profit = Number((salePrice - costPrice).toFixed(2));

    await db.execute({
      sql: `
        INSERT INTO services
        (
          name,
          category,
          provider_price,
          selling_price,
          profit,
          min_qty,
          max_qty,
          description
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `,
      args: [
        serviceName,
        serviceCategory,
        costPrice,
        salePrice,
        profit,
        minimum,
        maximum,
        String(description || "").trim()
      ]
    });

    res.status(201).json({
      success: true,
      message: "Service Added Successfully"
    });

  } catch (error) {
    console.error("Add Service Error:", error.message);
    res.status(500).json({
      success: false,
      message: "Unable to add service"
    });
  }
});

// Update Service - Protected
router.post("/update", requireAdmin, async (req, res) => {
  try {
    const { id } = req.body;

    const serviceId = Number(id);

    if (!Number.isSafeInteger(serviceId) || serviceId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid service ID"
      });
    }

    const existing = await db.execute({
      sql: "SELECT * FROM services WHERE id = ?",
      args: [serviceId]
    });

    if (existing.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Service not found"
      });
    }

    const oldService = existing.rows[0];

    const name =
      req.body.name === undefined
        ? oldService.name
        : String(req.body.name).trim();

    const category =
      req.body.category === undefined
        ? oldService.category
        : String(req.body.category).trim();

    const providerPrice =
      req.body.provider_price === undefined
        ? Number(oldService.provider_price)
        : Number(req.body.provider_price);

    const sellingPrice =
      req.body.selling_price === undefined
        ? Number(oldService.selling_price)
        : Number(req.body.selling_price);

    const minQty =
      req.body.min_qty === undefined
        ? Number(oldService.min_qty)
        : Number(req.body.min_qty);

    const maxQty =
      req.body.max_qty === undefined
        ? Number(oldService.max_qty)
        : Number(req.body.max_qty);

    const description =
      req.body.description === undefined
        ? oldService.description
        : String(req.body.description).trim();

    if (!name || !category) {
      return res.status(400).json({
        success: false,
        message: "Service name and category are required"
      });
    }

    if (
      !Number.isFinite(providerPrice) ||
      !Number.isFinite(sellingPrice) ||
      providerPrice < 0 ||
      sellingPrice < 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid service price"
      });
    }

    if (
      !Number.isSafeInteger(minQty) ||
      !Number.isSafeInteger(maxQty) ||
      minQty < 1 ||
      maxQty < minQty
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid quantity limits"
      });
    }

    const profit = Number(
      (sellingPrice - providerPrice).toFixed(2)
    );

    await db.execute({
      sql: `
        UPDATE services
        SET
          name = ?,
          category = ?,
          provider_price = ?,
          selling_price = ?,
          profit = ?,
          min_qty = ?,
          max_qty = ?,
          description = ?
        WHERE id = ?
      `,
      args: [
        name,
        category,
        providerPrice,
        sellingPrice,
        profit,
        minQty,
        maxQty,
        description || "",
        serviceId
      ]
    });

    res.json({
      success: true,
      message: "Service Updated Successfully"
    });

  } catch (error) {
    console.error("Update Service Error:", error.message);
    res.status(500).json({
      success: false,
      message: "Unable to update service"
    });
  }
});

// Delete Service - Protected (Soft Delete)
router.post("/delete", requireAdmin, async (req, res) => {
  try {
    const serviceId = Number(req.body.id);

    if (!Number.isSafeInteger(serviceId) || serviceId <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid service ID"
      });
    }

    const result = await db.execute({
      sql: "UPDATE services SET is_active = 0 WHERE id = ? AND is_active = 1",
      args: [serviceId]
    });

    if (Number(result.rowsAffected) === 0) {
      return res.status(404).json({
        success: false,
        message: "Service not found or already inactive"
      });
    }

    res.json({
      success: true,
      message: "Service Deleted Successfully"
    });

  } catch (error) {
    console.error("Delete Service Error:", error.message);
    res.status(500).json({
      success: false,
      message: "Unable to delete service"
    });
  }
});

export default router;
