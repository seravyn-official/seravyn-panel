
import express from "express";
import path from "path";
import { fileURLToPath } from "url";

import { db, checkDatabaseConnection } from "./config/database.js";
import { initializeDatabase } from "./database/schema.js";

import authRoutes from "./routes/auth.js";
import orderRoutes from "./routes/orders.js";
import paymentRoutes from "./routes/payments.js";
import serviceRoutes from "./routes/services.js";
import adminRoutes from "./routes/admin.js";
import settingsRoutes from "./routes/settings.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// Middleware
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));

// Static Files
app.use(express.static(path.join(__dirname, "public")));

// API Routes
app.use("/api/auth", authRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/services", serviceRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/settings", settingsRoutes);

// Health Check
app.get("/api/health", (req, res) => {
  res.json({ status: "SERAVYN Running" });
});

// Homepage
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

// Start Server
const PORT = process.env.PORT || 3000;

async function startServer() {
  try {
    await checkDatabaseConnection();
    await initializeDatabase();

    app.listen(PORT, () => {
      console.log("SERAVYN Running on port " + PORT);
    });
  } catch (error) {
    console.error("SERAVYN Startup Failed:", error.message);
    process.exit(1);
  }
}

startServer();

export { db };
