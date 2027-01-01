
import express from "express";
import { db } from "../config/database.js";
import { requireAdmin } from "../middleware/auth.js";

const router = express.Router();

const SUPPORTED_LANGUAGES = ["bn", "en", "hi"];

// Get translations for customers
router.get("/:language", async (req, res) => {
  try {
    const { language } = req.params;

    if (!SUPPORTED_LANGUAGES.includes(language)) {
      return res.status(400).json({
        success: false,
        message: "Unsupported language"
      });
    }

    const result = await db.execute({
      sql: `
        SELECT translation_key, translation_value
        FROM language_translations
        WHERE language_code = ?
        ORDER BY translation_key
      `,
      args: [language]
    });

    const translations = {};

    for (const row of result.rows) {
      translations[row.translation_key] = row.translation_value;
    }

    return res.json({
      success: true,
      language,
      translations
    });
  } catch (error) {
    console.error("Language Fetch Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load translations"
    });
  }
});

// Admin only: Get all translations
router.get("/admin/all", requireAdmin, async (req, res) => {
  try {
    const result = await db.execute(`
      SELECT
        language_code,
        translation_key,
        translation_value
      FROM language_translations
      ORDER BY translation_key, language_code
    `);

    return res.json({
      success: true,
      translations: result.rows
    });
  } catch (error) {
    console.error("Admin Language Fetch Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to load language translations"
    });
  }
});

// Admin only: Add or update a translation
router.put("/admin/update", requireAdmin, async (req, res) => {
  try {
    const {
      language,
      translation_key,
      translation_value
    } = req.body;

    if (
      !SUPPORTED_LANGUAGES.includes(language) ||
      typeof translation_key !== "string" ||
      !translation_key.trim() ||
      typeof translation_value !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid translation data"
      });
    }

    await db.execute({
      sql: `
        INSERT INTO language_translations (
          language_code,
          translation_key,
          translation_value
        )
        VALUES (?, ?, ?)
        ON CONFLICT(language_code, translation_key)
        DO UPDATE SET
          translation_value = excluded.translation_value
      `,
      args: [
        language,
        translation_key.trim(),
        translation_value
      ]
    });

    return res.json({
      success: true,
      message: "Translation updated successfully"
    });
  } catch (error) {
    console.error("Translation Update Error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to update translation"
    });
  }
});

export default router;
