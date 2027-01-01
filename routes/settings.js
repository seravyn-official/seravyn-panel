import express from "express";
import { db } from "../config/database.js";
import { requireAdmin } from "../middleware/auth.js";

const router = express.Router();

// Allowed website customization sections
const ALLOWED_SETTING_KEYS = [
  "header",
  "footer",
  "homepage",
  "login",
  "typography",
  "theme_light",
  "theme_dark",
  "whatsapp_button"
];

const DEFAULT_MAINTENANCE_MESSAGE =
  "We are currently performing maintenance. Please check back soon.";

const MAX_CUSTOMIZATION_SIZE = 100000;

// Validate page slug
function isValidSlug(slug) {
  return (
    typeof slug === "string" &&
    /^[a-z0-9-]{1,100}$/.test(slug)
  );
}

// Parse stored JSON safely
function parseJSON(value, fallback = {}) {
  try {
    return JSON.parse(value || "{}");
  } catch {
    return fallback;
  }
}

// Ensure main settings row exists
async function ensureSettingsRow() {
  await db.execute(`
    INSERT INTO settings (id)
    SELECT 1
    WHERE NOT EXISTS (
      SELECT 1 FROM settings WHERE id = 1
    )
  `);
}

// Validate customization content
function isValidObject(content) {
  return (
    content !== null &&
    typeof content === "object" &&
    !Array.isArray(content)
  );
}

// PUBLIC WEBSITE SETTINGS
// Customer Panel can access this endpoint
router.get("/public", async (req, res) => {
  try {
    await ensureSettingsRow();

    const settingsResult = await db.execute(`
      SELECT
        panel_name,
        upi_id,
        whatsapp,
        notice,
        logo,
        favicon,
        browser_title,
        meta_description,
        seo_keywords,
        min_add_funds,
        max_add_funds,
        maintenance_mode,
        maintenance_message
      FROM settings
      WHERE id = 1
    `);

    const customizationsResult = await db.execute(`
      SELECT setting_key, setting_value
      FROM website_settings
      WHERE setting_key IN (
        'header',
        'footer',
        'homepage',
        'login',
        'typography',
        'theme_light',
        'theme_dark',
        'whatsapp_button'
      )
    `);

    const customizations = {};

    for (const row of customizationsResult.rows) {
      customizations[row.setting_key] = parseJSON(
        row.setting_value
      );
    }

    const settings = settingsResult.rows[0] || {};

    return res.json({
      success: true,
      settings: {
        ...settings,
        maintenance_mode: Number(settings.maintenance_mode) === 1,
        maintenance_message:
          settings.maintenance_message ||
          DEFAULT_MAINTENANCE_MESSAGE
      },
      maintenance: {
        enabled: Number(settings.maintenance_mode) === 1,
        message:
          settings.maintenance_message ||
          DEFAULT_MAINTENANCE_MESSAGE
      },
      customizations
    });

  } catch (error) {
    console.error("Public Settings Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load website settings"
    });
  }
});

// GET INDIVIDUAL PUBLIC PAGE CUSTOMIZATION
router.get("/pages/:slug", async (req, res) => {
  try {
    const slug = req.params.slug;

    if (!isValidSlug(slug)) {
      return res.status(400).json({
        success: false,
        message: "Invalid page identifier"
      });
    }

    const result = await db.execute({
      sql: `
        SELECT page_slug, content_json, updated_at
        FROM page_customizations
        WHERE page_slug = ?
      `,
      args: [slug]
    });

    return res.json({
      success: true,
      page: result.rows.length
        ? {
            page_slug: result.rows[0].page_slug,
            content: parseJSON(result.rows[0].content_json),
            updated_at: result.rows[0].updated_at
          }
        : {
            page_slug: slug,
            content: {}
          }
    });

  } catch (error) {
    console.error("Public Page Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load page"
    });
  }
});

// ADMIN ONLY ROUTES
router.use("/admin", requireAdmin);

// GET ALL WEBSITE SETTINGS
router.get("/admin", async (req, res) => {
  try {
    await ensureSettingsRow();

    const settingsResult = await db.execute(
      "SELECT * FROM settings WHERE id = 1"
    );

    const customizationsResult = await db.execute(`
      SELECT setting_key, setting_value
      FROM website_settings
    `);

    const customizations = {};

    for (const row of customizationsResult.rows) {
      customizations[row.setting_key] = parseJSON(
        row.setting_value
      );
    }

    const settings = settingsResult.rows[0] || {};

    return res.json({
      success: true,
      settings: {
        ...settings,
        maintenance_mode: Number(settings.maintenance_mode) === 1,
        maintenance_message:
          settings.maintenance_message ||
          DEFAULT_MAINTENANCE_MESSAGE
      },
      customizations
    });

  } catch (error) {
    console.error("Admin Settings Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load settings"
    });
  }
});

// ENABLE OR DISABLE MAINTENANCE MODE
router.put("/admin/maintenance", async (req, res) => {
  try {
    const { enabled, message } = req.body;

    if (typeof enabled !== "boolean") {
      return res.status(400).json({
        success: false,
        message: "Maintenance status must be true or false"
      });
    }

    if (
      message !== undefined &&
      (
        typeof message !== "string" ||
        message.trim().length === 0 ||
        message.trim().length > 1000
      )
    ) {
      return res.status(400).json({
        success: false,
        message: "Maintenance message must contain 1 to 1000 characters"
      });
    }

    const maintenanceMessage =
      message !== undefined
        ? message.trim()
        : DEFAULT_MAINTENANCE_MESSAGE;

    await ensureSettingsRow();

    await db.execute({
      sql: `
        UPDATE settings
        SET maintenance_mode = ?,
            maintenance_message = ?
        WHERE id = 1
      `,
      args: [
        enabled ? 1 : 0,
        maintenanceMessage
      ]
    });

    return res.json({
      success: true,
      message: enabled
        ? "Maintenance mode enabled successfully"
        : "Maintenance mode disabled successfully",
      maintenance: {
        enabled,
        message: maintenanceMessage
      }
    });

  } catch (error) {
    console.error("Maintenance Update Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to update maintenance settings"
    });
  }
});
// UPDATE WEBSITE CUSTOMIZATION
router.put("/admin/customization/:key", async (req, res) => {
  try {
    const key = req.params.key;

    if (!ALLOWED_SETTING_KEYS.includes(key)) {
      return res.status(400).json({
        success: false,
        message: "Invalid customization section"
      });
    }

    const content = req.body.content;

    if (!isValidObject(content)) {
      return res.status(400).json({
        success: false,
        message: "Valid customization content is required"
      });
    }

    const value = JSON.stringify(content);

    if (value.length > MAX_CUSTOMIZATION_SIZE) {
      return res.status(413).json({
        success: false,
        message: "Customization content is too large"
      });
    }

    await db.execute({
      sql: `
        INSERT INTO website_settings (
          setting_key,
          setting_value
        )
        VALUES (?, ?)
        ON CONFLICT(setting_key)
        DO UPDATE SET
          setting_value = excluded.setting_value
      `,
      args: [key, value]
    });

    return res.json({
      success: true,
      message: "Website customization saved successfully"
    });

  } catch (error) {
    console.error("Customization Update Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Customization update failed"
    });
  }
});

// GET ALL CUSTOMIZED PAGES
router.get("/admin/pages", async (req, res) => {
  try {
    const result = await db.execute(`
      SELECT page_slug, content_json, updated_at
      FROM page_customizations
      ORDER BY page_slug ASC
    `);

    const pages = result.rows.map((row) => ({
      page_slug: row.page_slug,
      content: parseJSON(row.content_json),
      updated_at: row.updated_at
    }));

    return res.json({
      success: true,
      pages
    });

  } catch (error) {
    console.error("Admin Pages Error:", error.message);

    return res.status(500).json({
      success: false,
      pages: []
    });
  }
});

// SAVE OR UPDATE INDIVIDUAL PAGE
router.put("/admin/pages/:slug", async (req, res) => {
  try {
    const slug = req.params.slug;
    const content = req.body.content;

    if (!isValidSlug(slug)) {
      return res.status(400).json({
        success: false,
        message: "Invalid page identifier"
      });
    }

    if (!isValidObject(content)) {
      return res.status(400).json({
        success: false,
        message: "Valid page content is required"
      });
    }

    const contentJSON = JSON.stringify(content);

    if (contentJSON.length > MAX_CUSTOMIZATION_SIZE) {
      return res.status(413).json({
        success: false,
        message: "Page content is too large"
      });
    }

    await db.execute({
      sql: `
        INSERT INTO page_customizations (
          page_slug,
          content_json,
          updated_at
        )
        VALUES (?, ?, CURRENT_TIMESTAMP)
        ON CONFLICT(page_slug)
        DO UPDATE SET
          content_json = excluded.content_json,
          updated_at = CURRENT_TIMESTAMP
      `,
      args: [slug, contentJSON]
    });

    return res.json({
      success: true,
      message: "Page customization saved successfully"
    });

  } catch (error) {
    console.error("Page Update Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Page customization update failed"
    });
  }
});

export default router;
