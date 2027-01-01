
import express from "express";
import crypto from "crypto";

import { db } from "../config/database.js";
import {
  requireCustomer,
  requireAdmin
} from "../middleware/auth.js";

const router = express.Router();

// Create New Order
router.post("/", requireCustomer, async (req, res) => {
  let tx;

  try {
    const { service_name, link, quantity } = req.body;

    if (
      typeof service_name !== "string" ||
      !service_name.trim() ||
      typeof link !== "string" ||
      !link.trim() ||
      !Number.isSafeInteger(Number(quantity)) ||
      Number(quantity) <= 0
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid order information"
      });
    }

    const qty = Number(quantity);

    const customerResult = await db.execute({
      sql: "SELECT id, balance, is_blocked FROM users WHERE id = ?",
      args: [req.user.id]
    });

    const customer = customerResult.rows[0];

    if (!customer || Number(customer.is_blocked) === 1) {
      return res.status(403).json({
        success: false,
        message: "Account is unavailable"
      });
    }

    const serviceResult = await db.execute({
      sql: `SELECT name, selling_price, min_qty, max_qty
            FROM services
            WHERE name = ? AND is_active = 1
            LIMIT 1`,
      args: [service_name.trim()]
    });

    const service = serviceResult.rows[0];

    if (!service) {
      return res.status(404).json({
        success: false,
        message: "Service not available"
      });
    }

    if (
      qty < Number(service.min_qty) ||
      qty > Number(service.max_qty)
    ) {
      return res.status(400).json({
        success: false,
        message: "Quantity is outside the allowed range"
      });
    }

    const sellingPrice = Number(service.selling_price);

    if (!Number.isFinite(sellingPrice) || sellingPrice < 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid service price"
      });
    }

    const charge = Math.round(
      (sellingPrice * qty / 1000 + Number.EPSILON) * 100
    ) / 100;

    if (charge <= 0) {
      return res.status(400).json({
        success: false,
        message: "Invalid order charge"
      });
    }

    const orderId =
      "ORD" + crypto.randomBytes(8).toString("hex").toUpperCase();

    tx = await db.transaction("write");

    const deduction = await tx.execute({
      sql: `UPDATE users
            SET balance = balance - ?
            WHERE id = ?
            AND is_blocked = 0
            AND balance >= ?`,
      args: [charge, req.user.id, charge]
    });

    if (Number(deduction.rowsAffected) !== 1) {
      await tx.rollback();
      tx = null;

      return res.status(400).json({
        success: false,
        message: "Insufficient wallet balance or account unavailable"
      });
    }

    const balanceResult = await tx.execute({
      sql: "SELECT balance FROM users WHERE id = ?",
      args: [req.user.id]
    });

    const balanceAfter = Number(balanceResult.rows[0].balance);
    const balanceBefore = Math.round(
      (balanceAfter + charge + Number.EPSILON) * 100
    ) / 100;

    const orderResult = await tx.execute({
      sql: `INSERT INTO orders
            (order_id, user_id, service_name, link, quantity, charge, status)
            VALUES (?, ?, ?, ?, ?, ?, 'Pending')`,
      args: [
        orderId,
        req.user.id,
        service.name,
        link.trim(),
        qty,
        charge
      ]
    });

    await tx.execute({
      sql: `INSERT INTO wallet_transactions
            (user_id, type, amount, balance_before, balance_after,
             reference_type, reference_id)
            VALUES (?, 'order_charge', ?, ?, ?, 'order', ?)`,
      args: [
        req.user.id,
        charge,
        balanceBefore,
        balanceAfter,
        Number(orderResult.lastInsertRowid)
      ]
    });

    await tx.commit();
    tx = null;

    return res.status(201).json({
      success: true,
      message: "Order placed successfully",
      order: {
        order_id: orderId,
        service_name: service.name,
        quantity: qty,
        charge,
        status: "Pending"
      },
      balance: balanceAfter
    });

  } catch (error) {
    if (tx) {
      try {
        await tx.rollback();
      } catch {}
    }

    console.error("Create Order Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to place order"
    });
  }
});

// Customer Order History
router.get("/", requireCustomer, async (req, res) => {
  try {
    const customerResult = await db.execute({
      sql: "SELECT is_blocked FROM users WHERE id = ?",
      args: [req.user.id]
    });

    if (
      !customerResult.rows[0] ||
      Number(customerResult.rows[0].is_blocked) === 1
    ) {
      return res.status(403).json({
        success: false,
        message: "Account is unavailable"
      });
    }

    const result = await db.execute({
      sql: `SELECT
              id,
              COALESCE(
                NULLIF(main_provider_order_id, ''),
                order_id
              ) AS order_id,
              service_name,
              link,
              quantity,
              charge,
              status,
              created_at
            FROM orders
            WHERE user_id = ?
            ORDER BY id DESC`,
      args: [req.user.id]
    });

    return res.json({
      success: true,
      orders: result.rows
    });

  } catch (error) {
    console.error("Customer Order History Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load orders"
    });
  }
});

// All Orders - Restricted Access
router.get("/all", requireAdmin, async (req, res) => {
  try {
    const result = await db.execute(`
      SELECT
        orders.*,
        users.username,
        users.email,
        users.mobile
      FROM orders
      LEFT JOIN users ON users.id = orders.user_id
      ORDER BY orders.id DESC
    `);

    return res.json({
      success: true,
      orders: result.rows
    });

  } catch (error) {
    console.error("All Orders Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load orders"
    });
  }
});

// Update Order Status and Visible Order ID
router.post("/update-status", requireAdmin, async (req, res) => {
  let tx;

  try {
    const { id, status, main_provider_order_id } = req.body;

    const allowedStatuses = [
      "Pending",
      "Processing",
      "Completed",
      "Partial",
      "Cancelled"
    ];

    if (
      !Number.isSafeInteger(Number(id)) ||
      Number(id) <= 0 ||
      !allowedStatuses.includes(status)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid order update"
      });
    }

    if (
      main_provider_order_id !== undefined &&
      (
        typeof main_provider_order_id !== "string" ||
        main_provider_order_id.length > 200
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid order ID"
      });
    }

    tx = await db.transaction("write");

    const orderResult = await tx.execute({
      sql: "SELECT * FROM orders WHERE id = ?",
      args: [Number(id)]
    });

    const order = orderResult.rows[0];

    if (!order) {
      await tx.rollback();
      tx = null;

      return res.status(404).json({
        success: false,
        message: "Order not found"
      });
    }

    const previousStatus = order.status;

    const visibleOrderId =
      main_provider_order_id !== undefined
        ? main_provider_order_id.trim()
        : order.main_provider_order_id;

    if (
      visibleOrderId &&
      visibleOrderId !== order.main_provider_order_id
    ) {
      const duplicate = await tx.execute({
        sql: `SELECT id FROM orders
              WHERE main_provider_order_id = ?
              AND id != ?
              LIMIT 1`,
        args: [visibleOrderId, Number(id)]
      });

      if (duplicate.rows.length > 0) {
        await tx.rollback();
        tx = null;

        return res.status(409).json({
          success: false,
          message: "This order ID is already in use"
        });
      }
    }

    await tx.execute({
      sql: `UPDATE orders
            SET status = ?,
                main_provider_order_id = ?,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = ?`,
      args: [
        status,
        visibleOrderId || null,
        Number(id)
      ]
    });

    // Refund only once for each cancelled order
    if (status === "Cancelled") {
      const refundCheck = await tx.execute({
        sql: `SELECT id FROM wallet_transactions
              WHERE reference_type = 'order_refund'
              AND reference_id = ?
              LIMIT 1`,
        args: [Number(id)]
      });

      if (refundCheck.rows.length === 0) {
        const refund = Number(order.charge);

        if (!Number.isFinite(refund) || refund < 0) {
          throw new Error("Invalid order refund amount");
        }

        const balanceResult = await tx.execute({
          sql: "SELECT balance FROM users WHERE id = ?",
          args: [Number(order.user_id)]
        });

        if (!balanceResult.rows[0]) {
          throw new Error("Order customer not found");
        }

        const balanceBefore = Number(
          balanceResult.rows[0].balance
        );

        await tx.execute({
          sql: `UPDATE users
                SET balance = balance + ?
                WHERE id = ?`,
          args: [refund, Number(order.user_id)]
        });

        const balanceAfter = Math.round(
          (balanceBefore + refund + Number.EPSILON) * 100
        ) / 100;

        await tx.execute({
          sql: `INSERT INTO wallet_transactions
                (user_id, type, amount, balance_before, balance_after,
                 reference_type, reference_id)
                VALUES (?, 'order_refund', ?, ?, ?, 'order_refund', ?)`,
          args: [
            Number(order.user_id),
            refund,
            balanceBefore,
            balanceAfter,
            Number(id)
          ]
        });
      }
    }

    await tx.commit();
    tx = null;

    return res.json({
      success: true,
      message: "Order updated successfully",
      order: {
        id: Number(id),
        status,
        order_id: visibleOrderId || order.order_id
      }
    });

  } catch (error) {
    if (tx) {
      try {
        await tx.rollback();
      } catch {}
    }

    console.error("Update Order Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to update order"
    });
  }
});

export default router;
