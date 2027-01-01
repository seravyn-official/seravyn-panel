
import express from "express";
import bcrypt from "bcryptjs";
import { db } from "../config/database.js";
import { requireCustomer } from "../middleware/auth.js";

const router = express.Router();

router.use(requireCustomer);

// Get Customer Profile
router.get("/", async (req, res) => {
  try {
    const result = await db.execute({
      sql: `
        SELECT id, name, username, email, mobile, balance
        FROM users
        WHERE id = ?
      `,
      args: [req.user.id]
    });

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Customer account not found"
      });
    }

    res.json({
      success: true,
      profile: result.rows[0]
    });
  } catch (error) {
    console.error("Profile Fetch Error:", error.message);
    res.status(500).json({
      success: false,
      message: "Unable to load profile"
    });
  }
});

// Update Customer Profile
router.put("/", async (req, res) => {
  try {
    const { name, username, email, mobile } = req.body;

    if (
      !name?.trim() ||
      !username?.trim() ||
      !email?.trim() ||
      !mobile?.trim()
    ) {
      return res.status(400).json({
        success: false,
        message: "All profile fields are required"
      });
    }

    const cleanName = name.trim();
    const cleanUsername = username.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanMobile = mobile.trim();

    const duplicate = await db.execute({
      sql: `
        SELECT id FROM users
        WHERE (username = ? OR email = ? OR mobile = ?)
        AND id != ?
        LIMIT 1
      `,
      args: [cleanUsername, cleanEmail, cleanMobile, req.user.id]
    });

    if (duplicate.rows.length > 0) {
      return res.status(409).json({
        success: false,
        message: "Username, email or mobile number already in use"
      });
    }

    const result = await db.execute({
      sql: `
        UPDATE users
        SET name = ?, username = ?, email = ?, mobile = ?
        WHERE id = ?
      `,
      args: [
        cleanName,
        cleanUsername,
        cleanEmail,
        cleanMobile,
        req.user.id
      ]
    });

    if (Number(result.rowsAffected) === 0) {
      return res.status(404).json({
        success: false,
        message: "Customer account not found"
      });
    }

    res.json({
      success: true,
      message: "Profile updated successfully"
    });
  } catch (error) {
    console.error("Profile Update Error:", error.message);

    if (
      error.message?.includes("UNIQUE constraint failed")
    ) {
      return res.status(409).json({
        success: false,
        message: "Username, email or mobile number already in use"
      });
    }

    res.status(500).json({
      success: false,
      message: "Unable to update profile"
    });
  }
});

// Change Customer Password
router.put("/change-password", async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        success: false,
        message: "Current and new passwords are required"
      });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({
        success: false,
        message: "New password must be at least 8 characters"
      });
    }

    const result = await db.execute({
      sql: "SELECT password FROM users WHERE id = ?",
      args: [req.user.id]
    });

    if (result.rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: "Customer account not found"
      });
    }

    const isPasswordValid = await bcrypt.compare(
      currentPassword,
      result.rows[0].password
    );

    if (!isPasswordValid) {
      return res.status(400).json({
        success: false,
        message: "Current password is incorrect"
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 12);

    await db.execute({
      sql: "UPDATE users SET password = ? WHERE id = ?",
      args: [hashedPassword, req.user.id]
    });

    res.json({
      success: true,
      message: "Password changed successfully"
    });
  } catch (error) {
    console.error("Password Change Error:", error.message);
    res.status(500).json({
      success: false,
      message: "Unable to change password"
    });
  }
});

export default router;
