
import express from "express";
import path from "path";
import { fileURLToPath } from "url";

import { db, checkDatabaseConnection } from "./config/database.js";
import { initializeDatabase } from "./database/schema.js";

import authRoutes from "./routes/auth.js";
import orderRoutes from "./routes/orders.js";
import serviceRoutes from "./routes/services.js";
import paymentRoutes from "./routes/payments.js";
import adminRoutes from "./routes/admin.js";
import settingsRoutes from "./routes/settings.js";
import profileRoutes from "./routes/profile.js";
import languageRoutes from "./routes/languages.js";
import adminProfileRoutes from "./routes/admin-profile.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);

app.disable("x-powered-by");
app.set("trust proxy", 1);

app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// Health check
app.get("/api/health", async (req, res) => {
  try {
    await db.execute("SELECT 1");

    res.json({
      success: true,
      status: "SERAVYN Running"
    });
  } catch (error) {
    res.status(503).json({
      success: false,
      status: "Database Unavailable"
    });
  }
});

// Maintenance Mode middleware
async function maintenanceMiddleware(req, res, next) {
  try {
    const requestPath = req.path;

    // Authentication and recovery routes remain available.
    const allowedRoutes = [
      "/settings/public",
      "/auth/admin/login",
      "/auth/admin/setup",
      "/auth/admin/forgot-password/request-otp",
      "/auth/admin/forgot-password/verify-otp"
    ];

    if (allowedRoutes.includes(requestPath)) {
      return next();
    }

    // Admin-only API route groups.
    const adminPrefixes = [
      "/admin",
      "/admin-profile",
      "/settings/admin",
      "/languages/admin"
    ];

    if (
      adminPrefixes.some(prefix =>
        requestPath === prefix ||
        requestPath.startsWith(prefix + "/")
      )
    ) {
      return next();
    }

    // Admin order operations.
    if (
      requestPath === "/orders/all" ||
      requestPath === "/orders/update-status"
    ) {
      return next();
    }

    // Admin payment operations.
    if (
      requestPath === "/payments/all" ||
      requestPath === "/payments/approve" ||
      requestPath === "/payments/reject"
    ) {
      return next();
    }

    // Admin service operations.
    if (
      requestPath === "/services/all" ||
      requestPath === "/services/add" ||
      requestPath === "/services/update" ||
      requestPath === "/services/delete"
    ) {
      return next();
    }

    const result = await db.execute(`
      SELECT maintenance_mode, maintenance_message
      FROM settings
      WHERE id = 1
      LIMIT 1
    `);

    const settings = result.rows[0];

    if (Number(settings?.maintenance_mode) === 1) {
      return res.status(503).json({
        success: false,
        maintenance: true,
        message:
          settings.maintenance_message ||
          "আমাদের ওয়েবসাইট বর্তমানে রক্ষণাবেক্ষণের কাজ চলছে। অনুগ্রহ করে কিছুক্ষণ পরে আবার চেষ্টা করুন।"
      });
    }

    next();

  } catch (error) {
    next(error);
  }
}

// Apply maintenance protection to API routes.
app.use("/api", maintenanceMiddleware);

// API routes
app.use("/api/auth", authRoutes);
app.use("/api/orders", orderRoutes);
app.use("/api/services", serviceRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/admin", adminRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/profile", profileRoutes);
app.use("/api/languages", languageRoutes);
app.use("/api/admin-profile", adminProfileRoutes);

// Customer website
app.get("/", (req, res) => {
  res.sendFile(
    path.join(__dirname, "public", "index.html")
  );
});

// Admin Panel
app.get("/admin", (req, res) => {
  res.sendFile(
    path.join(__dirname, "public", "admin.html")
  );
});

// Static files
app.use(
  express.static(path.join(__dirname, "public"))
);

// Unknown API route
app.use("/api", (req, res) => {
  res.status(404).json({
    success: false,
    message: "API endpoint not found"
  });
});

// General 404
app.use((req, res) => {
  res.status(404).send("Page not found");
});

// Error handler
app.use((error, req, res, next) => {
  console.error("SERAVYN SERVER ERROR:", error);

  if (res.headersSent) {
    return next(error);
  }

  res.status(500).json({
    success: false,
    message: "Internal server error"
  });
});

// Start server only after database initialization.
async function startServer() {
  try {
    await checkDatabaseConnection();
    await initializeDatabase();

    app.listen(PORT, "0.0.0.0", () => {
      console.log(`SERAVYN PANEL running on port ${PORT}`);
    });

  } catch (error) {
    console.error(
      "SERAVYN STARTUP FAILED:",
      error
    );

    process.exit(1);
  }
}

startServer();

export { app, db };
