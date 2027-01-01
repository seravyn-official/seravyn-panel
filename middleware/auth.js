
import crypto from "crypto";
import { db } from "../config/database.js";

const TOKEN_EXPIRY = 7 * 24 * 60 * 60;

// Secret must be configured privately in Render Environment Variables.
function getSecret() {
  const secret = process.env.JWT_SECRET;

  if (!secret || secret.length < 32) {
    throw new Error("JWT_SECRET is missing or too short");
  }

  return secret;
}

// Create signed access token
export function createAccessToken(user) {
  const payload = {
    id: user.id,
    role: user.role,
    username: user.username,
    exp: Math.floor(Date.now() / 1000) + TOKEN_EXPIRY
  };

  const encodedPayload = Buffer
    .from(JSON.stringify(payload))
    .toString("base64url");

  const signature = crypto
    .createHmac("sha256", getSecret())
    .update(encodedPayload)
    .digest("base64url");

  return `${encodedPayload}.${signature}`;
}

// Verify access token
export function verifyAccessToken(token) {
  try {
    if (typeof token !== "string") {
      return null;
    }

    const parts = token.split(".");

    if (parts.length !== 2) {
      return null;
    }

    const [encodedPayload, signature] = parts;

    const expectedSignature = crypto
      .createHmac("sha256", getSecret())
      .update(encodedPayload)
      .digest();

    const actualSignature = Buffer.from(
      signature,
      "base64url"
    );

    if (
      actualSignature.length !== expectedSignature.length ||
      !crypto.timingSafeEqual(actualSignature, expectedSignature)
    ) {
      return null;
    }

    const payload = JSON.parse(
      Buffer.from(encodedPayload, "base64url").toString("utf8")
    );

    if (
      !Number.isInteger(payload.id) ||
      payload.id <= 0 ||
      !["customer", "admin"].includes(payload.role) ||
      !Number.isInteger(payload.exp) ||
      payload.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }

    return payload;

  } catch {
    return null;
  }
}

// Check account status directly from database
async function checkAccountStatus(user) {
  if (user.role === "admin") {
    const result = await db.execute({
      sql: `
        SELECT id, username, is_active
        FROM admins
        WHERE id = ?
        LIMIT 1
      `,
      args: [user.id]
    });

    const account = result.rows[0];

    if (!account || Number(account.is_active) !== 1) {
      return false;
    }

    return true;
  }

  if (user.role === "customer") {
    const result = await db.execute({
      sql: `
        SELECT id, username, is_blocked
        FROM users
        WHERE id = ?
        LIMIT 1
      `,
      args: [user.id]
    });

    const account = result.rows[0];

    if (!account || Number(account.is_blocked) === 1) {
      return false;
    }

    return true;
  }

  return false;
}

// General authentication
export async function authenticate(req, res, next) {
  const authorization = req.headers.authorization || "";

  if (!authorization.startsWith("Bearer ")) {
    return res.status(401).json({
      success: false,
      message: "Authentication required"
    });
  }

  const token = authorization.slice(7).trim();
  const user = verifyAccessToken(token);

  if (!user) {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired access token"
    });
  }

  try {
    const accountIsValid = await checkAccountStatus(user);

    if (!accountIsValid) {
      return res.status(401).json({
        success: false,
        message: "Account is unavailable. Please login again."
      });
    }

    req.user = user;
    next();

  } catch (error) {
    console.error("AUTHENTICATION DATABASE ERROR:", error);

    return res.status(503).json({
      success: false,
      message: "Authentication service temporarily unavailable"
    });
  }
}

// Customer authentication
export function requireCustomer(req, res, next) {
  authenticate(req, res, () => {
    if (req.user.role !== "customer") {
      return res.status(403).json({
        success: false,
        message: "Customer access only"
      });
    }

    next();
  });
}

// Admin authentication
export function requireAdmin(req, res, next) {
  authenticate(req, res, () => {
    if (req.user.role !== "admin") {
      return res.status(403).json({
        success: false,
        message: "Admin access only"
      });
    }

    next();
  });
}
