
import express from "express";
import bcrypt from "bcryptjs";

import { db } from "../config/database.js";
import { createAccessToken } from "../middleware/auth.js";

const router = express.Router();

// Customer Signup
router.post("/signup", async (req, res) => {
  try {
    const { username, email, mobile, password } = req.body;

    if (!username || !email || !mobile || !password) {
      return res.status(400).json({
        success: false,
        message: "All fields are required"
      });
    }

    if (typeof password !== "string" || password.length < 8) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters"
      });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    await db.execute({
      sql: `INSERT INTO users
        (username, email, mobile, password)
        VALUES (?, ?, ?, ?)`,
      args: [
        username.trim(),
        email.trim().toLowerCase(),
        mobile.trim(),
        hashedPassword
      ]
    });

    return res.status(201).json({
      success: true,
      message: "Account created successfully"
    });

  } catch (error) {
    console.error("Customer Signup Error:", error.message);

    return res.status(400).json({
      success: false,
      message: "Username, email or mobile already exists"
    });
  }
});

// Customer Login
router.post("/login", async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({
        success: false,
        message: "Username and password are required"
      });
    }

    const result = await db.execute({
      sql: `SELECT id, username, email, password, balance, is_blocked
            FROM users
            WHERE username = ? OR email = ?
            LIMIT 1`,
      args: [
        username.trim(),
        username.trim().toLowerCase()
      ]
    });

    const user = result.rows[0];

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid username or password"
      });
    }

    if (Number(user.is_blocked) === 1) {
      return res.status(403).json({
        success: false,
        message: "Account blocked"
      });
    }

    const passwordMatch = await bcrypt.compare(
      password,
      user.password
    );

    if (!passwordMatch) {
      return res.status(401).json({
        success: false,
        message: "Invalid username or password"
      });
    }

    const token = createAccessToken({
      id: Number(user.id),
      username: user.username,
      role: "customer"
    });

    return res.json({
      success: true,
      message: "Login successful",
      token,
      user: {
        id: Number(user.id),
        username: user.username,
        email: user.email,
        balance: Number(user.balance || 0),
        role: "customer"
      }
    });

  } catch (error) {
    console.error("Customer Login Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Login failed"
    });
  }
});

// Admin Login
router.post("/admin/login", async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return res.status(400).json({
        success: false,
        message: "Username and password are required"
      });
    }

    const result = await db.execute({
      sql: `SELECT id, username, email, password, is_active
            FROM admins
            WHERE username = ? OR email = ?
            LIMIT 1`,
      args: [
        username.trim(),
        username.trim().toLowerCase()
      ]
    });

    const admin = result.rows[0];

    if (!admin || Number(admin.is_active) !== 1) {
      return res.status(401).json({
        success: false,
        message: "Invalid admin credentials"
      });
    }

    const passwordMatch = await bcrypt.compare(
      password,
      admin.password
    );

    if (!passwordMatch) {
      return res.status(401).json({
        success: false,
        message: "Invalid admin credentials"
      });
    }

    const token = createAccessToken({
      id: Number(admin.id),
      username: admin.username,
      role: "admin"
    });

    return res.json({
      success: true,
      message: "Admin login successful",
      token,
      admin: {
        id: Number(admin.id),
        username: admin.username,
        email: admin.email,
        role: "admin"
      }
    });

  } catch (error) {
    console.error("Admin Login Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Admin login failed"
    });
  }
});

export default router;
