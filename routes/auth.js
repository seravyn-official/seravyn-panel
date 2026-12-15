import express from "express";
import bcrypt from "bcryptjs";
import { db } from "../server.js";

const router = express.Router();

// Signup - New User Account
router.post("/signup", async (req, res) => {
  try {
    const { username, email, mobile, password } = req.body;
    if (!username || !email || !mobile || !password) {
      return res.json({ success: false, message: "All fields required" });
    }
    const hashed = await bcrypt.hash(password, 10);
    const referral_code = "SER" + Math.floor(1000 + Math.random() * 9000);
    await db.execute({
      sql: "INSERT INTO users (username, email, mobile, password, referral_code) VALUES (?, ?, ?, ?, ?)",
      args: [username, email, mobile, hashed, referral_code]
    });
    res.json({ success: true, message: "Account Created Successfully" });
  } catch (e) {
    res.json({ success: false, message: "Username / Email / Mobile already exists" });
  }
});

// Login - User Login
router.post("/login", async (req, res) => {
  try {
    const { username, password } = req.body;
    const result = await db.execute({
      sql: "SELECT * FROM users WHERE username = ? OR email = ?",
      args: [username, username]
    });
    const user = result.rows[0];
    if (!user) return res.json({ success: false, message: "User not found" });
    if (user.is_blocked == 1) return res.json({ success: false, message: "Account Blocked" });
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.json({ success: false, message: "Wrong Password" });
    res.json({ success: true, message: "Login Successful", user: { id: user.id, username: user.username, email: user.email, balance: user.balance } });
  } catch (e) {
    res.json({ success: false, message: "Login Failed" });
  }
});

export default router;
