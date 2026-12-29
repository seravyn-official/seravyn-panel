
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import { db } from "./lib/db.js";

import authRoutes from "./routes/auth.js";
import orderRoutes from "./routes/orders.js";
import paymentRoutes from "./routes/payments.js";
import serviceRoutes from "./routes/services.js";
import adminRoutes from "./routes/admin.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

// Initialize database
async function initializeDatabase() {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE,
      email TEXT UNIQUE,
      mobile TEXT UNIQUE,
      password TEXT,
      balance REAL DEFAULT 0,
      referral_code TEXT,
      is_blocked INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT,
      category TEXT,
      provider_price REAL,
      selling_price REAL,
      profit REAL,
      min_qty INTEGER,
      max_qty INTEGER,
      description TEXT,
      is_active INTEGER DEFAULT 1
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id TEXT UNIQUE,
      user_id INTEGER,
      service_name TEXT,
      link TEXT,
      quantity INTEGER,
      charge REAL,
      status TEXT DEFAULT 'Pending',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt TEXT UNIQUE,
      user_id INTEGER,
      amount REAL,
      utr TEXT,
      method TEXT,
      status TEXT DEFAULT 'Pending',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await db.execute(`
    CREATE TABLE IF NOT EXISTS settings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      panel_name TEXT DEFAULT 'SERAVYN',
      upi_id TEXT DEFAULT '',
      whatsapp TEXT DEFAULT '',
      notice TEXT DEFAULT ''
    )
  `);

  console.log("SERAVYN Database Ready");
}

// API routes
app.use("/api/auth", authRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/services", serviceRoutes);
app.use("/api/admin", adminRoutes);

// Health check
app.get("/api/health", (req, res) => {
  res.json({ status: "SERAVYN Running" });
});

// Homepage
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// Start server after database initialization
const PORT = process.env.PORT || 3000;

initializeDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log("SERAVYN Running on port " + PORT);
    });
  })
  .catch((error) => {
    console.error("Database Initialization Failed:", error);
    process.exit(1);
  });

export { db };
