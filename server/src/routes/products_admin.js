// server/src/routes/products_admin.js
// ─────────────────────────────────────────────────────────────────
// Admin product management routes
// Mounted at /api/admin/products in index.js
// ─────────────────────────────────────────────────────────────────

const express = require("express");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");
const multer = require("multer");
const router = express.Router();
const pool = require("../db/pool");
const { clampLimit } = require("../utils/pagination");
const { protect, requireRole } = require("../middleware/authMiddleware");
const { trackActivity } = require("../utils/aiContext");
const { notifyAdmin } = require("../services/notificationService");

router.use(protect);

let _backorderColReady = null;
function ensureAllowBackorderColumn() {
  if (!_backorderColReady) {
    _backorderColReady = pool
      .query(`ALTER TABLE products ADD COLUMN IF NOT EXISTS allow_backorder BOOLEAN DEFAULT false`)
      .catch((err) => {
        _backorderColReady = null;
        throw err;
      });
  }
  return _backorderColReady;
}

// ── PRODUCT IMAGE UPLOAD STORAGE ────────────────────────────────
function getProductImageDir() {
  const dir = fs.existsSync("/home/u649760923")
    ? "/home/u649760923/storage/products"
    : path.resolve(__dirname, "../../uploads/products");
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

const ALLOWED_IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif"]);

const productImageUpload = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, getProductImageDir()),
    filename: (req, file, cb) => {
      const ext = path.extname(file.originalname || "").toLowerCase();
      const safeExt = ALLOWED_IMAGE_EXTS.has(ext) ? ext : ".jpg";
      const rand = crypto.randomBytes(4).toString("hex");
      cb(null, `prod_${Date.now()}_${rand}${safeExt}`);
    },
  }),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase();
    const isImageMime = String(file.mimetype || "").startsWith("image/");
    if (isImageMime || ALLOWED_IMAGE_EXTS.has(ext)) {
      return cb(null, true);
    }
    return cb(new Error("Only image files (.jpg, .jpeg, .png, .webp, .gif, .avif) are accepted"));
  },
});

// ── SCHEMA MIGRATION ─────────────────────────────────────────────
let packagingSchemaEnsured = false;
async function ensurePackagingTables() {
  if (packagingSchemaEnsured) return;
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS product_packaging_units (
        id SERIAL PRIMARY KEY,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        unit_name VARCHAR(100) NOT NULL,
        multiplier NUMERIC(10,2) NOT NULL DEFAULT 1,
        price NUMERIC(12,2) NOT NULL DEFAULT 0,
        cost_price NUMERIC(12,2),
        barcode VARCHAR(100),
        sku VARCHAR(100),
        is_default BOOLEAN DEFAULT false,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_pkg_units_prod ON product_packaging_units(product_id);
      CREATE INDEX IF NOT EXISTS idx_pkg_units_barcode ON product_packaging_units(barcode);
    `);
    packagingSchemaEnsured = true;
  } catch (err) {
    console.warn("ensurePackagingTables warning:", err.message);
  }
}
ensurePackagingTables();

// ── HELPERS ──────────────────────────────────────────────────────
function calculateEan13Checksum(code12) {
  const digits = String(code12).padStart(12, "0").split("").map(Number);
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += i % 2 === 0 ? digits[i] : digits[i] * 3;
  }
  const mod = sum % 10;
  return mod === 0 ? 0 : 10 - mod;
}

async function generateUniqueBarcode(clientOrPool, categoryId) {
  const catPad = String(categoryId || 1).padStart(3, "0").slice(-3);
  for (let i = 0; i < 20; i++) {
    const rand = String(Math.floor(100000 + Math.random() * 900000));
    const code12 = `615${catPad}${rand}`;
    const check = calculateEan13Checksum(code12);
    const candidate = `${code12}${check}`;
    const dup = await clientOrPool.query(
      "SELECT id FROM products WHERE barcode = $1",
      [candidate]
    );
    if (dup.rows.length === 0) {
      return candidate;
    }
  }
  return `615000${Date.now().toString().slice(-6)}${Math.floor(Math.random() * 9)}`;
}

async function generateUniqueSKU(clientOrPool, name, categoryId) {
  const cleanName = (name || "PROD").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  const prefix = cleanName.substring(0, 4) || "ITEM";
  const cat = String(categoryId || "00").padStart(2, "0");

  for (let i = 0; i < 15; i++) {
    const rand = Math.floor(Math.random() * 9000 + 1000);
    const candidate = `${prefix}-${cat}-${rand}`;
    const check = await clientOrPool.query("SELECT id FROM products WHERE sku=$1", [candidate]);
    if (check.rows.length === 0) {
      return candidate;
    }
  }
  return `${prefix}-${cat}-${Date.now().toString().slice(-6)}`;
}

function generateSKU(name, categoryId) {
  const prefix = (name || "PROD")
    .replace(/[^a-zA-Z0-9]/g, "")
    .substring(0, 4)
    .toUpperCase();
  const suffix = String(categoryId || "00").padStart(2, "0");
  const rand = Math.floor(Math.random() * 9000 + 1000);
  return `${prefix}-${suffix}-${rand}`;
}

async function syncToCatalogue(client, product) {
  // Keep n8n catalogue in sync whenever a product is created/updated
  await client.query(
    `
    INSERT INTO catalogue (
      sku, product_name, product_category, selling_unit,
      unit_price, currency, stock_qty, availability_status,
      eligible_for_ai
    ) VALUES ($1,$2,$3,$4,$5,'NGN',$6,$7,true)
    ON CONFLICT (sku) DO UPDATE SET
      product_name        = EXCLUDED.product_name,
      product_category    = EXCLUDED.product_category,
      selling_unit        = EXCLUDED.selling_unit,
      unit_price          = EXCLUDED.unit_price,
      stock_qty           = EXCLUDED.stock_qty,
      availability_status = EXCLUDED.availability_status
  `,
    [
      product.sku,
      product.name,
      product.category_name || "",
      product.unit || "",
      product.unit_price || 0,
      product.stock || 0,
      (product.stock || 0) > 0 ? "In Stock" : "Out of Stock",
    ],
  );
}

// POST /api/admin/products/upload-image
router.post(
  "/upload-image",
  requireRole("superadmin", "manager", "admin", "kitchen_staff"),
  (req, res, next) => {
    productImageUpload.single("image")(req, res, (err) => {
      if (err instanceof multer.MulterError) {
        return res.status(400).json({ message: `Image upload error: ${err.message}` });
      }
      if (err) {
        return res.status(400).json({ message: err.message });
      }
      next();
    });
  },
  (req, res) => {
    if (!req.file) {
      return res.status(400).json({ message: "Please select or drop an image file to upload" });
    }
    const host = req.get("host") || "api.bemsfarms.com";
    const proto = String(req.headers["x-forwarded-proto"] || req.protocol || "https").split(",")[0].trim();
    const isLocal = host.includes("localhost") || host.includes("127.0.0.1");
    const baseUrl = isLocal ? `${proto}://${host}` : `https://${host}`;
    const url = `${baseUrl}/api/uploads/products/${req.file.filename}`;
    res.status(201).json({
      success: true,
      url,
      filename: req.file.filename,
      size: req.file.size,
    });
  }
);

// ── SUBCATEGORIES CRUD ──────────────────────────────────────────
router.get("/subcategories", requireRole("superadmin", "manager", "admin", "kitchen_staff"), async (req, res, next) => {
  try {
    const { category_id, search, status } = req.query;
    let query = `
      SELECT 
        s.id,
        s.category_id,
        s.name,
        s.code,
        s.description,
        COALESCE(s.status, 'active') AS status,
        s.created_at,
        c.name AS category_name,
        (SELECT COUNT(*) FROM products p WHERE (p.sub_category_id = s.id OR p.category_id = s.category_id) AND p.status NOT IN ('merged', 'archived')) AS product_count
      FROM subcategories s
      LEFT JOIN categories c ON s.category_id = c.id
      WHERE 1=1
    `;
    const params = [];

    if (category_id) {
      params.push(parseInt(category_id));
      query += ` AND s.category_id = $${params.length}`;
    }
    if (status && status !== 'all') {
      params.push(status);
      query += ` AND s.status = $${params.length}`;
    }
    if (search) {
      params.push(`%${search.trim()}%`);
      query += ` AND (s.name ILIKE $${params.length} OR s.code ILIKE $${params.length} OR s.description ILIKE $${params.length})`;
    }

    query += ` ORDER BY s.name ASC`;
    const result = await pool.query(query, params);
    res.json({ subcategories: result.rows });
  } catch (err) {
    next(err);
  }
});

router.post("/subcategories", requireRole("superadmin", "manager", "admin"), async (req, res, next) => {
  try {
    const { category_id, name, code, description, status = "active" } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ message: "Subcategory name is required" });
    }
    const catId = category_id ? parseInt(category_id) : null;
    const subCode = code || name.toUpperCase().replace(/[^A-Z0-9]/g, "-").slice(0, 10);

    const result = await pool.query(
      `
      INSERT INTO subcategories (category_id, name, code, description, status, created_at)
      VALUES ($1, $2, $3, $4, $5, NOW())
      RETURNING *
      `,
      [catId, name.trim(), subCode, description || "", status]
    );

    res.status(201).json({ message: "Subcategory created successfully", subcategory: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.put("/subcategories/:id", requireRole("superadmin", "manager", "admin"), async (req, res, next) => {
  try {
    const { id } = req.params;
    const { category_id, name, code, description, status } = req.body;

    const result = await pool.query(
      `
      UPDATE subcategories
      SET 
        category_id = COALESCE($1, category_id),
        name = COALESCE($2, name),
        code = COALESCE($3, code),
        description = COALESCE($4, description),
        status = COALESCE($5, status)
      WHERE id = $6
      RETURNING *
      `,
      [category_id ? parseInt(category_id) : null, name?.trim(), code, description, status, parseInt(id)]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Subcategory not found" });
    }

    res.json({ message: "Subcategory updated successfully", subcategory: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

router.delete("/subcategories/:id", requireRole("superadmin", "manager", "admin"), async (req, res, next) => {
  try {
    const { id } = req.params;
    const prodCount = await pool.query("SELECT COUNT(*) FROM products WHERE sub_category_id = $1 AND status NOT IN ('merged', 'archived')", [parseInt(id)]);
    if (parseInt(prodCount.rows[0].count) > 0) {
      return res.status(400).json({ message: `Cannot delete subcategory linked to ${prodCount.rows[0].count} product(s)` });
    }

    const result = await pool.query("DELETE FROM subcategories WHERE id = $1 RETURNING id", [parseInt(id)]);
    if (result.rows.length === 0) {
      return res.status(404).json({ message: "Subcategory not found" });
    }

    res.json({ message: "Subcategory deleted successfully" });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/admin/products ───────────────────────────────────────
// Paginated product list with filters
router.get("/", requireRole("superadmin", "manager", "admin", "kitchen_staff"), async (req, res, next) => {
  try {
    const {
      page = 1,
      limit: limitRaw = 20,
      search = "",
      category = "",
      status = "",
      stock = "", // "low" | "out" | ""
    } = req.query;
    const limit = clampLimit(limitRaw, 20, 1000);

    const offset = (parseInt(page) - 1) * parseInt(limit);
    const params = [];
    const where = ["p.status != 'archived'"];

    if (search && search.trim()) {
      const cleanSearch = search.trim();
      const rawTokens = cleanSearch
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((t) => t.length >= 2);
      const tokens = [...new Set(rawTokens)];

      if (tokens.length === 0) {
        params.push(`%${cleanSearch}%`);
        where.push(`(
          p.name ILIKE $${params.length} 
          OR p.sku ILIKE $${params.length} 
          OR p.barcode ILIKE $${params.length}
          OR p.carton_barcode ILIKE $${params.length}
          OR p.mid_barcode ILIKE $${params.length}
          OR EXISTS (SELECT 1 FROM product_packaging_units ppu WHERE ppu.product_id = p.id AND (ppu.barcode ILIKE $${params.length} OR ppu.sku ILIKE $${params.length}))
        )`);
      } else {
        const tokenConditions = [];
        tokens.forEach((t) => {
          params.push(`%${t}%`);
          const ilikeParam = `$${params.length}`;
          tokenConditions.push(`(
            p.name ILIKE ${ilikeParam}
            OR p.sku ILIKE ${ilikeParam}
            OR p.barcode ILIKE ${ilikeParam}
            OR p.carton_barcode ILIKE ${ilikeParam}
            OR p.mid_barcode ILIKE ${ilikeParam}
            OR EXISTS (SELECT 1 FROM product_packaging_units ppu WHERE ppu.product_id = p.id AND (ppu.barcode ILIKE ${ilikeParam} OR ppu.sku ILIKE ${ilikeParam}))
            OR EXISTS (SELECT 1 FROM categories c WHERE c.id = p.category_id AND c.name ILIKE ${ilikeParam})
            OR p.tags::text ILIKE ${ilikeParam}
          )`);
        });
        where.push(`(${tokenConditions.join(" AND ")})`);
      }
    }
    if (category) {
      params.push(category);
      where.push(`p.category_id = $${params.length}`);
    }
    if (status) {
      params.push(status);
      where.push(`p.status = $${params.length}`);
    } else {
      where.push("p.status != 'merged'");
    }
    if (stock === "low")
      where.push("p.stock <= p.low_stock_threshold AND p.stock > 0");
    if (stock === "out") where.push("p.stock = 0");

    const whereClause = where.length ? "WHERE " + where.join(" AND ") : "";

    const countRes = await pool.query(
      `SELECT COUNT(*) FROM products p ${whereClause}`,
      params,
    );
    const total = parseInt(countRes.rows[0].count);

    await ensureAllowBackorderColumn();
    params.push(parseInt(limit));
    params.push(offset);

    const rows = await pool.query(
      `
      SELECT
        p.id, p.name, p.sku, p.image_url, p.barcode, p.category_id,
        p.unit_price, p.cost_price, p.price,
        p.stock, p.low_stock_threshold,
        p.pcs_per_carton, p.carton_price, p.carton_barcode,
        p.carton_unit_name, p.piece_unit_name,
        p.pcs_per_mid_unit, p.mid_price, p.mid_barcode, p.mid_unit_name, p.carton_cost_price,
        p.status, p.is_featured, p.available_for_sale, p.allow_backorder,
        p.expiry_date, p.created_at, p.hsn_code, p.track_inventory,
        p.barcode_last_printed_at, p.carton_barcode_last_printed_at, p.mid_barcode_last_printed_at,
        p.carton_last_printed_copies, p.mid_last_printed_copies, p.piece_last_printed_copies,
        cat.name AS category,
        COALESCE(
          SUM(oi.subtotal) FILTER (WHERE o.status NOT IN ('cancelled','failed')),
          SUM(oi.quantity * oi.price) FILTER (WHERE o.status NOT IN ('cancelled','failed')), 0
        ) AS revenue
      FROM products p
      LEFT JOIN categories cat ON p.category_id = cat.id
      LEFT JOIN order_items oi ON oi.product_id = p.id
      LEFT JOIN orders o ON o.id = oi.order_id
      ${whereClause}
      GROUP BY p.id, cat.name
      ORDER BY p.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}
    `,
      params,
    );

    res.json({
      products: rows.rows,
      total,
      page: parseInt(page),
      pages: Math.ceil(total / parseInt(limit)),
    });
  } catch (err) {
    console.error("GET /admin/products error:", err.message);
    next(err);
  }
});

// ── POST /api/admin/products/mark-barcodes-printed ───────────────
// Records timestamp when barcode labels are printed to prevent duplicate reprints
router.post(
  "/mark-barcodes-printed",
  requireRole("superadmin", "manager", "admin", "kitchen_staff"),
  async (req, res, next) => {
    try {
      const { productIds } = req.body;
      if (!Array.isArray(productIds) || productIds.length === 0) {
        return res.status(400).json({ message: "productIds must be a non-empty array" });
      }

      const validIds = productIds
        .map((id) => parseInt(id))
        .filter((id) => !isNaN(id) && id > 0);

      if (validIds.length === 0) {
        return res.status(400).json({ message: "No valid product IDs provided" });
      }

      const now = new Date();
      const target = req.body.target || 'piece';
      const colToUpdate = target === 'carton'
        ? 'carton_barcode_last_printed_at'
        : target === 'row'
        ? 'mid_barcode_last_printed_at'
        : 'barcode_last_printed_at';

      const copiesCol = target === 'carton'
        ? 'carton_last_printed_copies'
        : target === 'row'
        ? 'mid_last_printed_copies'
        : 'piece_last_printed_copies';

      const copiesMap = req.body.copiesMap || {};

      // If copiesMap is provided, update timestamp and specific copies per item
      if (Object.keys(copiesMap).length > 0) {
        const queries = validIds.map((id) => {
          const qty = parseInt(copiesMap[id]) || 1;
          return pool.query(
            `UPDATE products 
             SET ${colToUpdate} = $1, ${copiesCol} = $2 
             WHERE id = $3`,
            [now, qty, id]
          );
        });
        await Promise.all(queries);
      } else {
        await pool.query(
          `UPDATE products 
           SET ${colToUpdate} = $1 
           WHERE id = ANY($2::int[])`,
          [now, validIds]
        );
      }

      res.json({
        success: true,
        updatedCount: validIds.length,
        printed_at: now.toISOString(),
      });
    } catch (err) {
      console.error("POST /admin/products/mark-barcodes-printed error:", err.message);
      next(err);
    }
  }
);

// ── GET /api/admin/products/form-data ────────────────────────────
// Returns categories, brands, units for dropdowns
router.get("/form-data", requireRole("superadmin", "manager", "admin", "kitchen_staff"), async (req, res, next) => {
  try {
    const [categories, subCategories, units] = await Promise.all([
      pool.query(
        "SELECT id, name, icon FROM categories WHERE status='active' ORDER BY sort_order, name",
      ),
      pool.query(
        "SELECT id, name, category_id FROM sub_categories WHERE status='active' ORDER BY name",
      ),
      pool.query(
        "SELECT id, name, short AS abbreviation, type FROM units WHERE status='active' ORDER BY type, name",
      ),
    ]);

    res.json({
      categories: categories.rows,
      sub_categories: subCategories.rows,
      units: units.rows,
    });
  } catch (err) {
    next(err);
  }
});

// ── VARIANTS ──────────────────────────────────────────────────────
// GET /api/admin/products/variants ── list all variants (optionally scoped
// to one product or filtered by a search term across variant/SKU/product name)
router.get(
  "/variants",
  requireRole("superadmin", "manager", "admin", "kitchen_staff"),
  async (req, res, next) => {
    try {
      const { product_id, search } = req.query;
      const params = [];
      const where = [];
      if (product_id) {
        params.push(product_id);
        where.push(`v.product_id = $${params.length}`);
      }
      if (search) {
        params.push(`%${search}%`);
        where.push(
          `(v.name ILIKE $${params.length} OR v.sku ILIKE $${params.length} OR p.name ILIKE $${params.length})`,
        );
      }
      const whereClause = where.length ? `WHERE ${where.join(" AND ")}` : "";
      const result = await pool.query(
        `SELECT v.*, p.name AS product_name, p.sku AS product_sku
         FROM product_variants v
         JOIN products p ON p.id = v.product_id
         ${whereClause}
         ORDER BY v.created_at DESC`,
        params,
      );
      res.json({ variants: result.rows });
    } catch (err) {
      next(err);
    }
  },
);

router.post(
  "/variants",
  requireRole("superadmin", "manager", "admin", "kitchen_staff"),
  async (req, res, next) => {
    try {
      const { product_id, name, sku, price_adjustment, stock_count, is_active } = req.body;
      if (!product_id) return res.status(400).json({ message: "Product is required" });
      if (!name?.trim()) return res.status(400).json({ message: "Variant name is required" });

      const prod = await pool.query("SELECT id FROM products WHERE id=$1", [product_id]);
      if (!prod.rows.length) return res.status(400).json({ message: "Selected product does not exist" });

      if (sku?.trim()) {
        const dup = await pool.query("SELECT id FROM product_variants WHERE sku=$1", [sku.trim()]);
        if (dup.rows.length) {
          return res.status(400).json({ message: `SKU "${sku.trim()}" is already used by another variant` });
        }
      }

      const result = await pool.query(
        `INSERT INTO product_variants (product_id, name, sku, price_adjustment, stock_count, is_active, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,NOW()) RETURNING *`,
        [
          product_id,
          name.trim(),
          sku?.trim() || null,
          price_adjustment !== undefined && price_adjustment !== "" ? parseFloat(price_adjustment) : 0,
          stock_count !== undefined && stock_count !== "" ? parseInt(stock_count) : 0,
          is_active !== false,
        ],
      );
      res.status(201).json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  },
);

router.put(
  "/variants/:id",
  requireRole("superadmin", "manager", "admin", "kitchen_staff"),
  async (req, res, next) => {
    try {
      const { product_id, name, sku, price_adjustment, stock_count, is_active } = req.body;
      if (!name?.trim()) return res.status(400).json({ message: "Variant name is required" });

      if (sku?.trim()) {
        const dup = await pool.query(
          "SELECT id FROM product_variants WHERE sku=$1 AND id != $2",
          [sku.trim(), req.params.id],
        );
        if (dup.rows.length) {
          return res.status(400).json({ message: `SKU "${sku.trim()}" is already used by another variant` });
        }
      }

      const result = await pool.query(
        `UPDATE product_variants
         SET product_id = COALESCE($1, product_id),
             name = $2,
             sku = $3,
             price_adjustment = $4,
             stock_count = $5,
             is_active = $6
         WHERE id = $7
         RETURNING *`,
        [
          product_id || null,
          name.trim(),
          sku?.trim() || null,
          price_adjustment !== undefined && price_adjustment !== "" ? parseFloat(price_adjustment) : 0,
          stock_count !== undefined && stock_count !== "" ? parseInt(stock_count) : 0,
          is_active !== false,
          req.params.id,
        ],
      );
      if (!result.rows.length) return res.status(404).json({ message: "Variant not found" });
      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/variants/:id",
  requireRole("superadmin", "manager", "admin", "kitchen_staff"),
  async (req, res, next) => {
    try {
      const result = await pool.query("DELETE FROM product_variants WHERE id=$1 RETURNING id", [req.params.id]);
      if (!result.rows.length) return res.status(404).json({ message: "Variant not found" });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

// ── PACKAGING & MULTI-UNIT TIERS ─────────────────────────────────
// GET /api/admin/products/:id/packaging-units
router.get(
  "/:id/packaging-units",
  requireRole("superadmin", "manager", "admin", "kitchen_staff", "cashier"),
  async (req, res, next) => {
    try {
      const result = await pool.query(
        `SELECT id, product_id, unit_name, multiplier, price, cost_price, barcode, sku, is_default, is_active, created_at
         FROM product_packaging_units
         WHERE product_id = $1
         ORDER BY multiplier ASC`,
        [req.params.id]
      );
      res.json({
        packaging_units: result.rows.map(u => ({
          ...u,
          multiplier: parseFloat(u.multiplier || 1),
          price: parseFloat(u.price || 0),
          cost_price: u.cost_price ? parseFloat(u.cost_price) : null
        }))
      });
    } catch (err) {
      next(err);
    }
  }
);

// POST /api/admin/products/:id/packaging-units
router.post(
  "/:id/packaging-units",
  requireRole("superadmin", "manager", "admin", "kitchen_staff"),
  async (req, res, next) => {
    try {
      const { unit_name, multiplier, price, cost_price, barcode, sku, is_default } = req.body;
      if (!unit_name?.trim()) return res.status(400).json({ message: "Packaging unit name is required (e.g. Carton, Pack, Crate)" });
      const mult = parseFloat(multiplier);
      if (isNaN(mult) || mult <= 0) return res.status(400).json({ message: "Multiplier must be greater than 0 (e.g. 40 pieces per carton)" });
      const unitPrice = parseFloat(price);
      if (isNaN(unitPrice) || unitPrice < 0) return res.status(400).json({ message: "Price must be a valid number" });

      if (barcode?.trim()) {
        const dupBc = await pool.query("SELECT id FROM product_packaging_units WHERE barcode=$1", [barcode.trim()]);
        if (dupBc.rows.length) {
          return res.status(400).json({ message: `Barcode "${barcode.trim()}" is already assigned to another packaging unit` });
        }
      }

      if (sku?.trim()) {
        const dupSku = await pool.query("SELECT id FROM product_packaging_units WHERE sku=$1", [sku.trim()]);
        if (dupSku.rows.length) {
          return res.status(400).json({ message: `SKU "${sku.trim()}" is already assigned to another packaging unit` });
        }
      }

      const result = await pool.query(
        `INSERT INTO product_packaging_units (product_id, unit_name, multiplier, price, cost_price, barcode, sku, is_default, is_active, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, NOW(), NOW())
         RETURNING *`,
        [
          req.params.id,
          unit_name.trim(),
          mult,
          unitPrice,
          cost_price ? parseFloat(cost_price) : null,
          barcode?.trim() || null,
          sku?.trim() || null,
          Boolean(is_default)
        ]
      );

      res.status(201).json({
        packaging_unit: {
          ...result.rows[0],
          multiplier: parseFloat(result.rows[0].multiplier),
          price: parseFloat(result.rows[0].price),
          cost_price: result.rows[0].cost_price ? parseFloat(result.rows[0].cost_price) : null
        }
      });
    } catch (err) {
      next(err);
    }
  }
);

// PUT /api/admin/products/packaging-units/:unitId
router.put(
  "/packaging-units/:unitId",
  requireRole("superadmin", "manager", "admin", "kitchen_staff"),
  async (req, res, next) => {
    try {
      const { unit_name, multiplier, price, cost_price, barcode, sku, is_default, is_active } = req.body;
      if (!unit_name?.trim()) return res.status(400).json({ message: "Packaging unit name is required" });
      const mult = parseFloat(multiplier);
      if (isNaN(mult) || mult <= 0) return res.status(400).json({ message: "Multiplier must be greater than 0" });
      const unitPrice = parseFloat(price);
      if (isNaN(unitPrice) || unitPrice < 0) return res.status(400).json({ message: "Price must be a valid number" });

      if (barcode?.trim()) {
        const dupBc = await pool.query("SELECT id FROM product_packaging_units WHERE barcode=$1 AND id != $2", [barcode.trim(), req.params.unitId]);
        if (dupBc.rows.length) {
          return res.status(400).json({ message: `Barcode "${barcode.trim()}" is already in use` });
        }
      }

      const result = await pool.query(
        `UPDATE product_packaging_units
         SET unit_name = $1,
             multiplier = $2,
             price = $3,
             cost_price = $4,
             barcode = $5,
             sku = $6,
             is_default = COALESCE($7, is_default),
             is_active = COALESCE($8, is_active),
             updated_at = NOW()
         WHERE id = $9
         RETURNING *`,
        [
          unit_name.trim(),
          mult,
          unitPrice,
          cost_price ? parseFloat(cost_price) : null,
          barcode?.trim() || null,
          sku?.trim() || null,
          is_default !== undefined ? Boolean(is_default) : null,
          is_active !== undefined ? Boolean(is_active) : null,
          req.params.unitId
        ]
      );

      if (!result.rows.length) return res.status(404).json({ message: "Packaging unit not found" });

      res.json({
        packaging_unit: {
          ...result.rows[0],
          multiplier: parseFloat(result.rows[0].multiplier),
          price: parseFloat(result.rows[0].price),
          cost_price: result.rows[0].cost_price ? parseFloat(result.rows[0].cost_price) : null
        }
      });
    } catch (err) {
      next(err);
    }
  }
);

// DELETE /api/admin/products/packaging-units/:unitId
router.delete(
  "/packaging-units/:unitId",
  requireRole("superadmin", "manager", "admin", "kitchen_staff"),
  async (req, res, next) => {
    try {
      const result = await pool.query("DELETE FROM product_packaging_units WHERE id=$1 RETURNING id", [req.params.unitId]);
      if (!result.rows.length) return res.status(404).json({ message: "Packaging unit not found" });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  }
);

// ── REVIEWS (moderation) ──────────────────────────────────────────
// GET /api/admin/products/reviews ── list all reviews, optionally filtered
// by status ('approved' | 'pending' | 'rejected') and/or a search term
router.get(
  "/reviews",
  requireRole("superadmin", "manager", "admin", "kitchen_staff"),
  async (req, res, next) => {
    try {
      const { status, search } = req.query;
      const params = [];
      const where = [];
      if (status && status !== "all") {
        params.push(status);
        where.push(`r.status = $${params.length}`);
      }
      if (search) {
        params.push(`%${search}%`);
        where.push(
          `(p.name ILIKE $${params.length} OR COALESCE(u.name, c.name) ILIKE $${params.length} OR r.body ILIKE $${params.length})`,
        );
      }
      const whereClause = where.length ? `WHERE ${where.join(" AND ")}` : "";
      const result = await pool.query(
        `SELECT r.*, p.name AS product_name, p.image_url AS product_image,
                COALESCE(u.name, c.name) AS customer_name,
                COALESCE(u.email, c.email) AS customer_email
         FROM product_reviews r
         JOIN products p ON p.id = r.product_id
         LEFT JOIN users u ON u.id = r.user_id
         LEFT JOIN customers c ON c.id = r.customer_id
         ${whereClause}
         ORDER BY r.created_at DESC`,
        params,
      );
      res.json({ reviews: result.rows });
    } catch (err) {
      next(err);
    }
  },
);

router.patch(
  "/reviews/:id",
  requireRole("superadmin", "manager", "admin", "kitchen_staff"),
  async (req, res, next) => {
    try {
      const { status } = req.body;
      if (!["approved", "pending", "rejected"].includes(status)) {
        return res.status(400).json({ message: "Invalid status" });
      }
      const result = await pool.query(
        "UPDATE product_reviews SET status=$1 WHERE id=$2 RETURNING *",
        [status, req.params.id],
      );
      if (!result.rows.length) return res.status(404).json({ message: "Review not found" });
      res.json(result.rows[0]);
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  "/reviews/:id",
  requireRole("superadmin", "manager", "admin", "kitchen_staff"),
  async (req, res, next) => {
    try {
      const result = await pool.query("DELETE FROM product_reviews WHERE id=$1 RETURNING id", [req.params.id]);
      if (!result.rows.length) return res.status(404).json({ message: "Review not found" });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  },
);

// ── GET /api/admin/products/:id ───────────────────────────────────
router.get("/:id", requireRole("superadmin", "manager", "admin", "kitchen_staff"), async (req, res, next) => {
  try {
    const result = await pool.query(
      `
      SELECT
        p.*,
        cat.name AS category_name,
        sub.name AS sub_category_name,
        u.name   AS unit_name, u.short AS unit_abbr
      FROM products p
      LEFT JOIN categories cat ON p.category_id = cat.id
      LEFT JOIN sub_categories sub ON p.sub_category_id = sub.id
      LEFT JOIN units u ON p.unit_of_measure_id = u.id
      WHERE p.id = $1
    `,
      [req.params.id],
    );

    if (!result.rows.length)
      return res.status(404).json({ message: "Product not found" });

    // Fetch images — aliased to the image_url/image_title field names the
    // admin edit form already expects, since the underlying columns are
    // named url/alt_text.
    const images = await pool.query(
      "SELECT id, product_id, url AS image_url, alt_text AS image_title, is_primary, sort_order, created_at FROM product_images WHERE product_id=$1 ORDER BY sort_order",
      [req.params.id],
    );

    // Sales Performance & Volume
    const salesStats = await pool.query(
      `
      SELECT
        COALESCE(SUM(oi.quantity), 0) AS total_units_sold,
        COALESCE(SUM(COALESCE(oi.subtotal, oi.quantity * oi.price)), 0) AS total_revenue,
        COUNT(DISTINCT o.id) AS total_orders
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE oi.product_id = $1 AND o.status NOT IN ('cancelled', 'failed')
    `,
      [req.params.id],
    );

    // Recent Orders featuring this product
    const recentOrders = await pool.query(
      `
      SELECT
        o.id, o.order_ref, o.customer_name, o.created_at, o.status,
        oi.quantity, oi.price, COALESCE(oi.subtotal, oi.quantity * oi.price) AS total
      FROM order_items oi
      JOIN orders o ON o.id = oi.order_id
      WHERE oi.product_id = $1
      ORDER BY o.created_at DESC
      LIMIT 8
    `,
      [req.params.id],
    );

    // Recent Stock Movements (Audit Trail)
    let recentMovements = [];
    try {
      const smRes = await pool.query(
        `SELECT sm.id, sm.type, sm.quantity, sm.before_qty, sm.after_qty, sm.reference, sm.reason, sm.created_at
         FROM stock_movements sm
         WHERE sm.product_id = $1
         ORDER BY sm.created_at DESC
         LIMIT 6`,
        [req.params.id]
      );
      recentMovements = smRes.rows;
    } catch (smErr) {
      console.warn("Product movements enrichment notice:", smErr?.message);
    }

    // Packaging & Multi-Unit Tiers (Cartons, Packs, Crates)
    let packagingUnits = [];
    try {
      const puRes = await pool.query(
        `SELECT id, product_id, unit_name, multiplier, price, cost_price, barcode, sku, is_default, is_active, created_at
         FROM product_packaging_units
         WHERE product_id = $1
         ORDER BY multiplier ASC`,
        [req.params.id]
      );
      packagingUnits = puRes.rows.map(u => ({
        ...u,
        multiplier: parseFloat(u.multiplier || 1),
        price: parseFloat(u.price || 0),
        cost_price: u.cost_price ? parseFloat(u.cost_price) : null
      }));
    } catch (puErr) {
      console.warn("Packaging units enrichment notice:", puErr?.message);
    }

    res.json({
      ...result.rows[0],
      images: images.rows,
      packaging_units: packagingUnits,
      sales_stats: salesStats.rows[0] || { total_units_sold: 0, total_revenue: 0, total_orders: 0 },
      recent_orders: recentOrders.rows || [],
      recent_movements: recentMovements,
    });
  } catch (err) {
    next(err);
  }
});

// ── POST /api/admin/products ──────────────────────────────────────
router.post(
  "/",
  requireRole("superadmin", "manager", "admin", "kitchen_staff"),
  async (req, res, next) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const {
        name,
        description,
        category_id,
        sub_category_id,
        unit_of_measure_id,
        unit,
        model_variant,
        tags,
        unit_price,
        cost_price,
        tax_rate,
        available_for_sale = true,
        allow_backorder = false,
        stock_quantity = 0,
        low_stock_threshold = 10,
        track_inventory = true,
        expiry_date,
        return_policy,
        status = "active",
        store_id,
        barcode,
        hsn_code,
        video_url,
        image_url,
        // Images
        image_title,
        image_tags,
        image_2_url,
        image_3_url,
        image_4_url,
        pcs_per_carton,
        carton_price,
        carton_barcode,
        carton_unit_name,
        piece_unit_name,
      } = req.body;

      if (!name?.trim()) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Product name required" });
      }
      if (!image_url?.trim()) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Main Product Image URL is required" });
      }

      // unit_price/cost_price/stock/low_stock_threshold/tax_rate are typed
      // as numbers by the DB but arrive as arbitrary JSON here — a garbage
      // or negative value must be rejected before it reaches parseFloat/parseInt,
      // which would otherwise silently store NaN or a negative price/stock.
      const parsedUnitPrice = parseFloat(unit_price);
      if (unit_price === undefined || unit_price === "" || isNaN(parsedUnitPrice) || parsedUnitPrice < 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Unit price must be a number that isn't negative" });
      }
      if (cost_price !== undefined && cost_price !== "" && (isNaN(parseFloat(cost_price)) || parseFloat(cost_price) < 0)) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Cost price must be a number that isn't negative" });
      }
      if (isNaN(parseInt(stock_quantity)) || parseInt(stock_quantity) < 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Stock quantity must be a whole number that isn't negative" });
      }
      if (isNaN(parseInt(low_stock_threshold)) || parseInt(low_stock_threshold) < 0) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Low stock threshold must be a whole number that isn't negative" });
      }
      if (tax_rate !== undefined && tax_rate !== "" && (isNaN(parseFloat(tax_rate)) || parseFloat(tax_rate) < 0)) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Tax rate must be a number that isn't negative" });
      }

      // Auto-generate Barcode if not provided or validate provided Barcode
      let finalBarcode = barcode?.trim();
      if (!finalBarcode) {
        finalBarcode = await generateUniqueBarcode(client, category_id);
      } else {
        const barcodeCheck = await client.query(
          "SELECT id, name FROM products WHERE barcode = $1 AND status != 'archived'",
          [finalBarcode]
        );
        if (barcodeCheck.rows.length) {
          await client.query("ROLLBACK");
          return res.status(400).json({
            message: `Barcode "${finalBarcode}" is already assigned to product "${barcodeCheck.rows[0].name}"`
          });
        }
      }

      // Fetch category name for SKU + catalogue sync
      let categoryName = "";
      if (category_id) {
        const catRow = await client.query(
          "SELECT name FROM categories WHERE id=$1",
          [category_id],
        );
        categoryName = catRow.rows[0]?.name || "";
      }

      // Auto-generate SKU if not provided or validate provided SKU
      let sku = req.body.sku?.trim();
      if (!sku) {
        sku = await generateUniqueSKU(client, name, category_id);
      } else {
        const skuCheck = await client.query(
          "SELECT id FROM products WHERE sku=$1",
          [sku],
        );
        if (skuCheck.rows.length) {
          await client.query("ROLLBACK");
          return res.status(400).json({ message: `SKU "${sku}" already exists` });
        }
      }

      // Calculate margin
      const margin =
        cost_price && unit_price
          ? (
              ((parseFloat(unit_price) - parseFloat(cost_price)) /
                parseFloat(unit_price)) *
              100
            ).toFixed(2)
          : null;

      await ensureAllowBackorderColumn();
      const result = await client.query(
        `
      INSERT INTO products (
        name, description, category_id, sub_category_id,
        unit_of_measure_id, unit, model_variant, tags,
        sku, unit_price, price, cost_price, margin_pct, tax_rate,
        available_for_sale, allow_backorder, stock, stock_quantity, low_stock_threshold,
        track_inventory, expiry_date, return_policy,
        status, store_id, barcode, hsn_code, video_url, image_url,
        pcs_per_carton, carton_price, carton_barcode, carton_unit_name, piece_unit_name,
        is_featured, created_by, created_at, updated_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10,$11,$12,$13,
        $14,$32,$15,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,
        $26,$27,$28,$29,$30,
        false,$31,NOW(),NOW()
      )
      RETURNING *
    `,
        [
          name.trim(),
          description || null,
          category_id || null,
          sub_category_id || null,
          unit_of_measure_id || null,
          unit || null,
          model_variant || null,
          tags ? JSON.stringify(tags) : null,
          sku,
          parseFloat(unit_price),
          cost_price ? parseFloat(cost_price) : null,
          margin,
          tax_rate ? parseFloat(tax_rate) : 7.5,
          available_for_sale,
          parseInt(stock_quantity),
          parseInt(low_stock_threshold),
          track_inventory,
          expiry_date || null,
          return_policy || "no_return",
          status,
          store_id || null,
          finalBarcode,
          hsn_code || null,
          video_url || null,
          image_url || null,
          parseInt(pcs_per_carton, 10) || 1,
          carton_price ? parseFloat(carton_price) : null,
          carton_barcode?.trim() || null,
          carton_unit_name?.trim() || 'Carton',
          piece_unit_name?.trim() || (unit || 'Piece'),
          req.user.id,
          Boolean(allow_backorder),
        ],
      );

      const product = result.rows[0];

      // Always auto-register batch entry in batch_management for newly created products
      const initialQty = parseInt(stock_quantity || stock || 0);
      const sessionBatchNo = `BATCH-${new Date().toISOString().slice(0, 10)}`;
      const whRes = await client.query("SELECT id FROM warehouses WHERE status = 'active' ORDER BY id ASC LIMIT 1");
      const defaultWh = whRes.rows[0]?.id || 1;
      const defaultExp = expiry_date || new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      await client.query(
        `INSERT INTO batch_management (product_id, warehouse_id, batch_no, quantity, cost_price, expiry_date, status, received_at, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'active', NOW(), NOW())`,
        [product.id, defaultWh, sessionBatchNo, initialQty, cost_price ? parseFloat(cost_price) : null, defaultExp]
      ).catch(() => {});

      // Save additional images
      const extraImages = [image_2_url, image_3_url, image_4_url].filter(
        Boolean,
      );
      if (image_url || extraImages.length) {
        const allImages = [image_url, ...extraImages].filter(Boolean);
        for (let i = 0; i < allImages.length; i++) {
          await client.query(
            `
          INSERT INTO product_images (product_id, url, alt_text, is_primary, sort_order)
          VALUES ($1,$2,$3,$4,$5)
        `,
            [
              product.id,
              allImages[i],
              image_title || null,
              i === 0,
              i + 1,
            ],
          );
        }
      }

      // Save Packaging Units (Cartons, Packs, Crates, etc.)
      const { packaging_units } = req.body;
      if (Array.isArray(packaging_units) && packaging_units.length > 0) {
        for (const unit of packaging_units) {
          if (!unit.unit_name?.trim()) continue;
          const uMult = parseFloat(unit.multiplier) || 1;
          const uPrice = parseFloat(unit.price) || 0;
          const uCost = unit.cost_price ? parseFloat(unit.cost_price) : null;
          const uBc = unit.barcode?.trim() || null;
          const uSku = unit.sku?.trim() || null;
          const uIsDef = Boolean(unit.is_default);

          await client.query(
            `INSERT INTO product_packaging_units (product_id, unit_name, multiplier, price, cost_price, barcode, sku, is_default, is_active, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, NOW(), NOW())`,
            [product.id, unit.unit_name.trim(), uMult, uPrice, uCost, uBc, uSku, uIsDef]
          );
        }

        const validUnits = packaging_units.filter(u => u.unit_name?.trim() && parseFloat(u.multiplier) > 1);
        validUnits.sort((a, b) => parseFloat(a.multiplier) - parseFloat(b.multiplier));

        let midTier = null;
        let cartonTier = null;

        if (validUnits.length === 1) {
          cartonTier = validUnits[0];
        } else if (validUnits.length >= 2) {
          midTier = validUnits[0];
          cartonTier = validUnits[validUnits.length - 1];
        }

        if (cartonTier) {
          await client.query(
            `UPDATE products
             SET pcs_per_carton = $1,
                 carton_price = $2,
                 carton_barcode = $3,
                 carton_unit_name = $4,
                 carton_cost_price = $5,
                 pcs_per_mid_unit = $6,
                 mid_price = $7,
                 mid_barcode = $8,
                 mid_unit_name = $9,
                 piece_unit_name = COALESCE($10, piece_unit_name, 'Piece')
             WHERE id = $11`,
            [
              parseFloat(cartonTier.multiplier) || 1,
              parseFloat(cartonTier.price) || null,
              cartonTier.barcode?.trim() || null,
              cartonTier.unit_name?.trim() || 'Carton',
              cartonTier.cost_price ? parseFloat(cartonTier.cost_price) : null,
              midTier ? (parseFloat(midTier.multiplier) || null) : null,
              midTier ? (parseFloat(midTier.price) || null) : null,
              midTier ? (midTier.barcode?.trim() || null) : null,
              midTier ? (midTier.unit_name?.trim() || 'Row') : null,
              unit || 'Piece',
              product.id
            ]
          );
        }
      }

      // Sync to n8n catalogue
      await syncToCatalogue(client, {
        ...product,
        category_name: categoryName,
      });

      await client.query("COMMIT");

      notifyAdmin({
        type: 'product_created',
        title: `📦 New Stock Uploaded: ${product.name}`,
        message: `${req.user?.name || 'Staff'} uploaded new product "${product.name}" (SKU: ${product.sku}, Stock: ${product.stock}, Price: ₦${Number(product.unit_price).toLocaleString()}).`,
        link: `/inventory/products`,
        severity: 'info',
        data: {
          product_id: product.id,
          product_name: product.name,
          sku: product.sku,
          stock: product.stock,
          unit_price: `₦${Number(product.unit_price).toLocaleString()}`,
          uploaded_by: req.user?.name || req.user?.email,
          role: req.user?.role,
        },
        actor: req.user,
      }).catch(() => {});

      trackActivity(req.user.id, "product_created", {
        entityType: "product",
        entityId: product.id,
        metadata: { name: product.name, price: product.unit_price, stock: product.stock }
      });

      res
        .status(201)
        .json({ product, message: "Product created successfully" });
    } catch (err) {
      await client.query("ROLLBACK");
      console.error("POST /admin/products error:", err.message);
      next(err);
    } finally {
      client.release();
    }
  },
);

// ── POST /api/admin/products/bulk-import ────────────────────────────
// Accepts rows already mapped client-side to the target field names
// (see Bems-Farms-Admin-Front-end BulkImport.jsx). Each row is inserted
// independently so one bad row doesn't roll back the rest of the batch.
// ── POST /api/admin/products/bulk-availability ────────────────────────
router.post(
  "/bulk-availability",
  requireRole("superadmin", "admin", "manager"),
  async (req, res, next) => {
    try {
      await ensureAllowBackorderColumn();
      const {
        scope = "all",
        category_id = null,
        product_ids = [],
        available_for_sale,
        allow_backorder,
        only_out_of_stock = false,
      } = req.body;

      if (available_for_sale === undefined && allow_backorder === undefined) {
        return res.status(400).json({ message: "Provide available_for_sale or allow_backorder to update" });
      }

      const sets = [];
      const params = [];

      if (available_for_sale !== undefined) {
        params.push(Boolean(available_for_sale));
        sets.push(`available_for_sale = $${params.length}`);
      }
      if (allow_backorder !== undefined) {
        params.push(Boolean(allow_backorder));
        sets.push(`allow_backorder = $${params.length}`);
      }
      sets.push("updated_at = NOW()");

      const where = ["status != 'archived'", "status != 'merged'"];

      if (scope === "category") {
        const catId = parseInt(category_id, 10);
        if (!Number.isSafeInteger(catId) || catId <= 0) {
          return res.status(400).json({ message: "Valid category_id is required for category scope" });
        }
        params.push(catId);
        where.push(`category_id = $${params.length}`);
      } else if (scope === "batch") {
        const ids = Array.isArray(product_ids)
          ? [...new Set(product_ids.map((id) => parseInt(id, 10)).filter((id) => Number.isSafeInteger(id) && id > 0))]
          : [];
        if (!ids.length) {
          return res.status(400).json({ message: "Select at least one product for batch update" });
        }
        params.push(ids);
        where.push(`id = ANY($${params.length}::int[])`);
      }

      if (only_out_of_stock) {
        where.push("COALESCE(stock, 0) <= 0");
      }

      const result = await pool.query(
        `UPDATE products SET ${sets.join(", ")} WHERE ${where.join(" AND ")}`,
        params
      );

      res.json({
        success: true,
        updated_count: result.rowCount || 0,
        message: `Updated ${result.rowCount || 0} product(s)`,
      });
    } catch (err) {
      next(err);
    }
  }
);

router.post(
  "/bulk-import",
  requireRole("superadmin", "manager", "admin", "kitchen_staff"),
  async (req, res, next) => {
    const { type, rows, update_existing = false, auto_create_categories = true } = req.body;
    if (!["products", "categories", "sub_categories"].includes(type)) {
      return res.status(400).json({ message: "Invalid import type" });
    }
    if (!Array.isArray(rows) || !rows.length) {
      return res.status(400).json({ message: "No rows to import" });
    }
    if (rows.length > 2000) {
      return res.status(400).json({ message: "Cannot import more than 2000 rows at once" });
    }
    await ensureAllowBackorderColumn();

    let imported = 0;
    let updated = 0;
    const sessionBatchNo = `BATCH-${new Date().toISOString().slice(0, 10)}`;
    const whRes = await pool.query("SELECT id FROM warehouses WHERE status = 'active' ORDER BY id ASC LIMIT 1");
    const defaultWh = whRes.rows[0]?.id || 1;

    // Cache categories, brands, and units to avoid repetitive queries & deduplicate
    const categoriesMap = new Map();
    const existingCats = await pool.query("SELECT id, name, code FROM categories");
    existingCats.rows.forEach((c) => {
      categoriesMap.set(String(c.id), c.id);
      categoriesMap.set(c.name.toLowerCase().trim(), c.id);
      if (c.code) categoriesMap.set(c.code.toLowerCase().trim(), c.id);
    });

    const brandsMap = new Map();
    const existingBrands = await pool.query("SELECT id, name FROM brands");
    existingBrands.rows.forEach((b) => {
      brandsMap.set(String(b.id), b.id);
      brandsMap.set(b.name.toLowerCase().trim(), b.id);
    });

    const unitsMap = new Map();
    const existingUnits = await pool.query("SELECT id, name, short FROM units");
    existingUnits.rows.forEach((u) => {
      unitsMap.set(String(u.id), u);
      unitsMap.set(u.name.toLowerCase().trim(), u);
      if (u.short) unitsMap.set(u.short.toLowerCase().trim(), u);
    });

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowNum = i + 2; // account for the header row in the source file
      try {
        if (type === "products") {
          if (!row.name?.trim()) throw new Error("Product name is required");

          // 1. Clean currency & numeric values for Piece Price
          const rawPrice = String(row.piece_selling_price ?? row.unit_price ?? row.price ?? "").replace(/[^0-9.]/g, "");
          if (!rawPrice || isNaN(parseFloat(rawPrice))) {
            throw new Error("piece_selling_price (or unit_price) is required and must be a valid number");
          }
          const unitPrice = parseFloat(rawPrice);

          // 2. Total Stock (Total pieces in store)
          const isAlignmentUpload = row.total_quantity_pcs !== undefined;
          const rawStock = String(row.total_quantity_pcs ?? row.quantity ?? row.stock_qty ?? row.stock ?? row.qty ?? row.count ?? 0).replace(/[^0-9]/g, "");
          const incomingStock = rawStock ? parseInt(rawStock, 10) : 0;

          // 3. Piece Details
          const pieceUnitName = row.piece_unit_name?.trim() || row.unit?.trim() || "Piece";
          const pieceBarcode = row.piece_barcode?.trim() || row.barcode?.trim() || null;

          // 4. Middle Tier (Row / Pack / Roll / Bundle)
          const midUnitName = row.mid_unit_name?.trim() || null;
          const rawPcsPerMid = String(row.pcs_per_mid_unit ?? row.pcs_per_row ?? "").replace(/[^0-9]/g, "");
          const pcsPerMidUnit = rawPcsPerMid && parseInt(rawPcsPerMid, 10) > 1 ? parseInt(rawPcsPerMid, 10) : null;
          const rawMidPrice = String(row.mid_selling_price ?? row.mid_price ?? row.row_price ?? "").replace(/[^0-9.]/g, "");
          const midPrice = (rawMidPrice && !isNaN(parseFloat(rawMidPrice))) ? parseFloat(rawMidPrice) : null;
          const midBarcode = row.mid_barcode?.trim() || row.row_barcode?.trim() || null;

          // 5. Outer Bulk Tier (Carton / Box / Bag / Crate)
          const rawPcsPerCarton = String(row.pcs_per_carton ?? "").replace(/[^0-9]/g, "");
          const pcsPerCarton = rawPcsPerCarton ? parseInt(rawPcsPerCarton, 10) : 1;
          const cartonUnitName = row.carton_unit_name?.trim() || (pcsPerCarton > 1 ? "Carton" : null);
          const rawCartonPrice = String(row.carton_selling_price ?? row.carton_price ?? "").replace(/[^0-9.]/g, "");
          const cartonPrice = rawCartonPrice && !isNaN(parseFloat(rawCartonPrice)) ? parseFloat(rawCartonPrice) : null;
          const cartonBarcode = row.carton_barcode?.trim() || null;

          // 6. Cost Prices (Option A: Explicit piece_cost_price + carton_cost_price + smart batch-cost detection)
          const rawPieceCost = String(row.piece_cost_price ?? row.piece_cost ?? "").replace(/[^0-9.]/g, "");
          let explicitPieceCost = (rawPieceCost && !isNaN(parseFloat(rawPieceCost))) ? parseFloat(rawPieceCost) : null;

          const rawCartonCost = String(row.carton_cost_price ?? row.carton_cost ?? "").replace(/[^0-9.]/g, "");
          let cartonCostPrice = (rawCartonCost && !isNaN(parseFloat(rawCartonCost))) ? parseFloat(rawCartonCost) : null;

          // If generic cost_price was passed
          if (explicitPieceCost === null && cartonCostPrice === null && row.cost_price) {
            const rawCp = String(row.cost_price).replace(/[^0-9.]/g, "");
            if (rawCp && !isNaN(parseFloat(rawCp))) {
              const cpVal = parseFloat(rawCp);
              if (pcsPerCarton > 1 && cpVal > unitPrice) {
                cartonCostPrice = cpVal;
              } else {
                explicitPieceCost = cpVal;
              }
            }
          }

          let pieceCostPrice = null;
          if (explicitPieceCost !== null) {
            pieceCostPrice = explicitPieceCost;
            if (cartonCostPrice === null && pcsPerCarton > 1) {
              cartonCostPrice = parseFloat((explicitPieceCost * pcsPerCarton).toFixed(2));
            }
          } else if (cartonCostPrice !== null) {
            if (pcsPerCarton > 1) {
              pieceCostPrice = parseFloat((cartonCostPrice / pcsPerCarton).toFixed(4));
            } else {
              // No carton defined (pcsPerCarton <= 1).
              // Smart Detection: Check if carton_cost_price is actually the total batch purchase cost
              // e.g. ₦18,000 for 4 tubs of yam sold at ₦4,800/pc (18,000 > 4,800 and 18,000 <= 4,800 * 4 * 1.5)
              if (incomingStock > 1 && unitPrice > 0 && cartonCostPrice > unitPrice && cartonCostPrice <= (unitPrice * incomingStock * 1.5)) {
                pieceCostPrice = parseFloat((cartonCostPrice / incomingStock).toFixed(4));
              } else {
                // Single piece/drum purchase cost (e.g. ₦58,000 for 25L drum sold at ₦62,000)
                pieceCostPrice = cartonCostPrice;
              }
            }
          }

          const midCostPrice = (pieceCostPrice !== null && pcsPerMidUnit && pcsPerMidUnit > 1)
            ? parseFloat((pieceCostPrice * pcsPerMidUnit).toFixed(4))
            : null;

          const lowStockAlert = row.low_stock_alert ? parseInt(String(row.low_stock_alert).replace(/[^0-9]/g, ""), 10) : 5;
          const taxInput = row.tax_percent ?? row.tax;
          const taxRate = taxInput ? parseFloat(String(taxInput).replace(/[^0-9.]/g, "")) : 0;

          const parseYesNo = (val, fallback) => {
            if (val === undefined || val === null || val === "") return fallback;
            const v = String(val).trim().toLowerCase();
            if (["no", "false", "0"].includes(v)) return false;
            if (["yes", "true", "1"].includes(v)) return true;
            return fallback;
          };
          const availableForSale = parseYesNo(row.available_for_sale, true);
          const allowBackorder = parseYesNo(row.allow_backorder, false);
          const trackInventory = true;

          const tagsArr = row.tags
            ? String(row.tags).split(",").map((t) => t.trim()).filter(Boolean)
            : null;
          const imageUrl = row.main_image_url?.trim() || row.image_url?.trim() || null;
          const expiryDate = row.expiry_date?.trim() || null;

          // 1. Resolve / Auto-create Category
          let categoryId = null;
          const catInput = String(row.category_id || row.category || "").trim();
          if (catInput) {
            const catKey = catInput.toLowerCase();
            if (categoriesMap.has(catKey)) {
              categoryId = categoriesMap.get(catKey);
            } else if (auto_create_categories) {
              const newCat = await pool.query(
                "INSERT INTO categories (name, status, created_at) VALUES ($1, 'active', NOW()) RETURNING id",
                [catInput]
              );
              categoryId = newCat.rows[0].id;
              categoriesMap.set(catKey, categoryId);
              categoriesMap.set(String(categoryId), categoryId);
            }
          }
          if (!categoryId) {
            const fallback = existingCats.rows[0]?.id || 1;
            categoryId = fallback;
          }

          // 2. Resolve / Auto-create Brand
          let brandId = null;
          const brandInput = String(row.brand || "").trim();
          if (brandInput) {
            const brandKey = brandInput.toLowerCase();
            if (brandsMap.has(brandKey)) {
              brandId = brandsMap.get(brandKey);
            } else {
              const newBrand = await pool.query(
                "INSERT INTO brands (name, status, created_at) VALUES ($1, 'active', NOW()) RETURNING id",
                [brandInput]
              );
              brandId = newBrand.rows[0].id;
              brandsMap.set(brandKey, brandId);
              brandsMap.set(String(brandId), brandId);
            }
          }

          // 3. Resolve / Auto-create Unit of Measure
          let unitOfMeasureId = null;
          let unitStr = pieceUnitName;
          const unitInput = String(row.unit || row.unit_of_measure || pieceUnitName).trim();
          if (unitInput) {
            const unitKey = unitInput.toLowerCase();
            if (unitsMap.has(unitKey)) {
              const uObj = unitsMap.get(unitKey);
              unitOfMeasureId = uObj.id;
              unitStr = uObj.short || uObj.name || unitInput;
            } else {
              const newUnit = await pool.query(
                "INSERT INTO units (name, short, type, step, status) VALUES ($1, $2, 'custom', 1.0, 'active') RETURNING id, name, short",
                [unitInput, unitInput.substring(0, 10)]
              );
              const uObj = newUnit.rows[0];
              unitOfMeasureId = uObj.id;
              unitStr = uObj.short || uObj.name;
              unitsMap.set(unitKey, uObj);
              unitsMap.set(String(uObj.id), uObj);
            }
          }

          // Duplicate avoidance & Smart Restock:
          let existingProduct = null;
          if (pieceBarcode) {
            const byBarcode = await pool.query("SELECT * FROM products WHERE barcode = $1 LIMIT 1", [pieceBarcode]);
            if (byBarcode.rows.length) existingProduct = byBarcode.rows[0];
          }
          if (!existingProduct && row.sku?.trim()) {
            const bySku = await pool.query("SELECT * FROM products WHERE sku = $1 LIMIT 1", [row.sku.trim()]);
            if (bySku.rows.length) existingProduct = bySku.rows[0];
          }
          if (!existingProduct) {
            const byName = await pool.query(
              "SELECT * FROM products WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) LIMIT 1",
              [row.name.trim()]
            );
            if (byName.rows.length) existingProduct = byName.rows[0];
          }

          if (existingProduct) {
            // Smart restock / alignment
            await pool.query(
              `UPDATE products
               SET stock = CASE WHEN $1 = true THEN $2 ELSE stock + $2 END,
                   stock_quantity = CASE WHEN $1 = true THEN $2 ELSE stock_quantity + $2 END,
                   unit_price = COALESCE($3, unit_price),
                   price = COALESCE($3, price),
                   cost_price = COALESCE($4, cost_price),
                   carton_cost_price = COALESCE($5, carton_cost_price),
                   barcode = COALESCE($6, barcode),
                   unit = COALESCE($7, unit),
                   low_stock_threshold = COALESCE($8, low_stock_threshold),
                   tax_rate = COALESCE($9, tax_rate),
                   description = COALESCE($10, description),
                   status = COALESCE($11, status),
                   available_for_sale = $12,
                   allow_backorder = COALESCE($34, allow_backorder),
                   track_inventory = $13,
                   model_variant = COALESCE($14, model_variant),
                   tags = COALESCE($15, tags),
                   image_url = COALESCE($16, image_url),
                   video_url = COALESCE($17, video_url),
                   hsn_code = COALESCE($18, hsn_code),
                   return_policy = COALESCE($19, return_policy),
                   expiry_date = COALESCE($20, expiry_date),
                   category_id = COALESCE($21, category_id),
                   brand_id = COALESCE($22, brand_id),
                   unit_of_measure_id = COALESCE($23, unit_of_measure_id),
                   pcs_per_carton = COALESCE($24, pcs_per_carton),
                   carton_price = COALESCE($25, carton_price),
                   carton_barcode = COALESCE($26, carton_barcode),
                   carton_unit_name = COALESCE($27, carton_unit_name),
                   piece_unit_name = COALESCE($28, piece_unit_name),
                   pcs_per_mid_unit = COALESCE($29, pcs_per_mid_unit),
                   mid_price = COALESCE($30, mid_price),
                   mid_barcode = COALESCE($31, mid_barcode),
                   mid_unit_name = COALESCE($32, mid_unit_name),
                   updated_at = NOW()
               WHERE id = $33`,
              [
                isAlignmentUpload,
                incomingStock,
                unitPrice,
                pieceCostPrice,
                cartonCostPrice,
                pieceBarcode,
                unitStr || row.unit?.trim() || null,
                lowStockAlert,
                taxRate,
                row.description?.trim() || null,
                row.status?.trim() || "active",
                availableForSale,
                trackInventory,
                row.model_variant?.trim() || null,
                tagsArr ? JSON.stringify(tagsArr) : null,
                imageUrl,
                row.video_url?.trim() || null,
                row.hsn_code?.trim() || null,
                row.return_policy?.trim() || null,
                expiryDate,
                categoryId,
                brandId,
                unitOfMeasureId,
                pcsPerCarton > 1 ? pcsPerCarton : null,
                cartonPrice,
                cartonBarcode,
                cartonUnitName,
                pieceUnitName,
                pcsPerMidUnit,
                midPrice,
                midBarcode,
                midUnitName,
                existingProduct.id,
                row.allow_backorder !== undefined ? allowBackorder : null,
              ]
            );

            // Sync Mid-tier Packaging Unit (Row / Pack)
            if (pcsPerMidUnit && pcsPerMidUnit > 1 && midUnitName) {
              const rowBulkPrice = midPrice || (unitPrice * pcsPerMidUnit);
              const existMid = await pool.query(
                "SELECT id FROM product_packaging_units WHERE product_id = $1 AND LOWER(TRIM(unit_name)) = LOWER(TRIM($2)) LIMIT 1",
                [existingProduct.id, midUnitName]
              );
              if (existMid.rows.length) {
                await pool.query(
                  `UPDATE product_packaging_units
                   SET multiplier = $1, price = $2, cost_price = $3, barcode = COALESCE($4, barcode), updated_at = NOW()
                   WHERE id = $5`,
                  [pcsPerMidUnit, rowBulkPrice, midCostPrice, midBarcode, existMid.rows[0].id]
                );
              } else {
                await pool.query(
                  `INSERT INTO product_packaging_units
                   (product_id, unit_name, multiplier, price, cost_price, barcode, is_default, is_active, created_at, updated_at)
                   VALUES ($1, $2, $3, $4, $5, $6, false, true, NOW(), NOW())`,
                  [existingProduct.id, midUnitName, pcsPerMidUnit, rowBulkPrice, midCostPrice, midBarcode]
                );
              }
            }

            // Sync Carton Packaging Unit
            if (pcsPerCarton > 1) {
              const bulkPrice = cartonPrice || (unitPrice * pcsPerCarton);
              const bulkUnit = cartonUnitName || "Carton";
              const existUnit = await pool.query(
                "SELECT id FROM product_packaging_units WHERE product_id = $1 AND LOWER(TRIM(unit_name)) = LOWER(TRIM($2)) LIMIT 1",
                [existingProduct.id, bulkUnit]
              );
              if (existUnit.rows.length) {
                await pool.query(
                  `UPDATE product_packaging_units
                   SET multiplier = $1, price = $2, cost_price = $3, barcode = COALESCE($4, barcode), updated_at = NOW()
                   WHERE id = $5`,
                  [pcsPerCarton, bulkPrice, cartonCostPrice, cartonBarcode, existUnit.rows[0].id]
                );
              } else {
                await pool.query(
                  `INSERT INTO product_packaging_units
                   (product_id, unit_name, multiplier, price, cost_price, barcode, is_default, is_active, created_at, updated_at)
                   VALUES ($1, $2, $3, $4, $5, $6, true, true, NOW(), NOW())`,
                  [existingProduct.id, bulkUnit, pcsPerCarton, bulkPrice, cartonCostPrice, cartonBarcode]
                );
              }
            }

            if (existingProduct.id && (incomingStock > 0 || expiryDate)) {
              const effectiveExp = expiryDate || new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
              const effectiveCost = pieceCostPrice !== null ? pieceCostPrice : existingProduct.cost_price;
              const existB = await pool.query(
                "SELECT id FROM batch_management WHERE product_id = $1 AND status = 'active' ORDER BY id DESC LIMIT 1",
                [existingProduct.id]
              );
              if (existB.rows.length) {
                await pool.query(
                  `UPDATE batch_management 
                   SET batch_no = $1, quantity = $2, cost_price = $3, expiry_date = $4, updated_at = NOW() 
                   WHERE id = $5`,
                  [sessionBatchNo, incomingStock, effectiveCost, effectiveExp, existB.rows[0].id]
                );
              } else {
                await pool.query(
                  `INSERT INTO batch_management (product_id, warehouse_id, batch_no, quantity, cost_price, expiry_date, status, received_at, created_at, updated_at)
                   VALUES ($1, $2, $3, $4, $5, $6, 'active', NOW(), NOW(), NOW())`,
                  [existingProduct.id, defaultWh, sessionBatchNo, incomingStock, effectiveCost, effectiveExp]
                );
              }
            }
            updated++;
            continue;
          }

          // New product: Auto-generate collision-proof unique SKU and Barcode
          const newSku = row.sku?.trim() || (await generateUniqueSKU(pool, row.name.trim(), categoryId));
          const newBarcode = pieceBarcode || (await generateUniqueBarcode(pool, categoryId));

          const insRes = await pool.query(
            `INSERT INTO products
               (name, sku, barcode, category_id, sub_category_id, brand_id, unit_of_measure_id,
                unit_price, price, cost_price, carton_cost_price, stock, stock_quantity, unit, low_stock_threshold,
                tax_rate, description, status, available_for_sale, allow_backorder, track_inventory, model_variant,
                tags, image_url, video_url, hsn_code, return_policy, expiry_date, created_by,
                pcs_per_carton, carton_price, carton_barcode, carton_unit_name, piece_unit_name,
                pcs_per_mid_unit, mid_price, mid_barcode, mid_unit_name,
                created_at, updated_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$8,$9,$10,$11,$11,$12,$13,$14,$15,$16,$17,$36,$18,$19,
                     $20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,NOW(),NOW())
             RETURNING id`,
            [
              row.name.trim(),
              newSku,
              newBarcode,
              categoryId,
              row.sub_category_id ? parseInt(row.sub_category_id) : null,
              brandId,
              unitOfMeasureId,
              unitPrice,
              pieceCostPrice,
              cartonCostPrice,
              incomingStock,
              unitStr || row.unit?.trim() || "piece",
              lowStockAlert,
              taxRate,
              row.description?.trim() || null,
              row.status?.trim() || "active",
              availableForSale,
              trackInventory,
              row.model_variant?.trim() || null,
              tagsArr ? JSON.stringify(tagsArr) : null,
              imageUrl,
              row.video_url?.trim() || null,
              row.hsn_code?.trim() || null,
              row.return_policy?.trim() || null,
              expiryDate,
              req.user.id,
              pcsPerCarton,
              cartonPrice,
              cartonBarcode,
              cartonUnitName,
              pieceUnitName,
              pcsPerMidUnit,
              midPrice,
              midBarcode,
              midUnitName,
              allowBackorder,
            ],
          );
          const newProdId = insRes.rows[0]?.id;

          // Auto-create Mid-tier packaging unit
          if (newProdId && pcsPerMidUnit && pcsPerMidUnit > 1 && midUnitName) {
            const rowBulkPrice = midPrice || (unitPrice * pcsPerMidUnit);
            await pool.query(
              `INSERT INTO product_packaging_units
               (product_id, unit_name, multiplier, price, cost_price, barcode, is_default, is_active, created_at, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, false, true, NOW(), NOW())`,
              [newProdId, midUnitName, pcsPerMidUnit, rowBulkPrice, midCostPrice, midBarcode]
            ).catch(err => console.error("Error creating mid packaging unit on import:", err.message));
          }

          // Auto-create packaging unit if carton multiplier > 1
          if (newProdId && pcsPerCarton > 1) {
            const bulkPrice = cartonPrice || (unitPrice * pcsPerCarton);
            const bulkUnit = cartonUnitName || "Carton";
            await pool.query(
              `INSERT INTO product_packaging_units
               (product_id, unit_name, multiplier, price, cost_price, barcode, is_default, is_active, created_at, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, true, true, NOW(), NOW())`,
              [newProdId, bulkUnit, pcsPerCarton, bulkPrice, cartonCostPrice, cartonBarcode]
            ).catch(err => console.error("Error creating packaging unit on import:", err.message));
          }

          if (newProdId && (incomingStock > 0 || expiryDate)) {
            const effectiveExp = expiryDate || new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
            await pool.query(
              `INSERT INTO batch_management (product_id, warehouse_id, batch_no, quantity, cost_price, expiry_date, status, received_at, created_at, updated_at)
               VALUES ($1, $2, $3, $4, $5, $6, 'active', NOW(), NOW(), NOW())`,
              [newProdId, defaultWh, sessionBatchNo, incomingStock, pieceCostPrice, effectiveExp]
            ).catch(() => {});
          }
          imported++;
        } else if (type === "categories") {
          if (!row.name?.trim()) throw new Error("name is required");
          await pool.query(
            `INSERT INTO categories (name, code, description, status, created_at)
             VALUES ($1,$2,$3,$4,NOW())`,
            [row.name.trim(), row.code?.trim() || null, row.description?.trim() || null, row.status?.trim() || "active"],
          );
        } else {
          if (!row.name?.trim()) throw new Error("name is required");
          if (!row.category_id) throw new Error("category_id is required");
          const catCheck = await pool.query("SELECT id FROM categories WHERE id=$1", [parseInt(row.category_id)]);
          if (!catCheck.rows.length) throw new Error(`category_id ${row.category_id} does not exist`);
          await pool.query(
            `INSERT INTO sub_categories (name, category_id, description, status, created_at)
             VALUES ($1,$2,$3,$4,NOW())`,
            [row.name.trim(), parseInt(row.category_id), row.description?.trim() || null, row.status?.trim() || "active"],
          );
        }
        imported++;
      } catch (err) {
        errors.push({ row: rowNum, message: err.message });
      }
    }

    res.status(imported > 0 || updated > 0 ? 201 : 400).json({
      imported,
      updated,
      failed: errors.length,
      total: rows.length,
      errors: errors.slice(0, 50),
      message: `${imported} imported, ${updated} updated of ${rows.length} rows${errors.length ? `, ${errors.length} failed` : ""}`,
    });
  },
);

// ── PATCH /api/admin/products/:id ────────────────────────────────
router.patch(
  "/:id",
  requireRole("superadmin", "manager", "admin", "kitchen_staff"),
  async (req, res, next) => {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const existing = await client.query(
        "SELECT * FROM products WHERE id=$1",
        [req.params.id],
      );
      if (!existing.rows.length) {
        await client.query("ROLLBACK");
        return res.status(404).json({ message: "Product not found" });
      }

      const p = existing.rows[0];
      const {
        name,
        description,
        category_id,
        sub_category_id,
        unit_of_measure_id,
        unit,
        model_variant,
        tags,
        unit_price,
        cost_price,
        tax_rate,
        available_for_sale,
        allow_backorder,
        stock_quantity,
        low_stock_threshold,
        track_inventory,
        expiry_date,
        return_policy,
        status,
        barcode,
        hsn_code,
        video_url,
        image_url,
        is_featured,
        pcs_per_carton,
        carton_price,
        carton_barcode,
        carton_unit_name,
        piece_unit_name,
        pcs_per_mid_unit,
        mid_price,
        mid_barcode,
        mid_unit_name,
        carton_cost_price,
      } = req.body;

      if (image_url !== undefined && (!image_url || !image_url.trim())) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Main Product Image URL is required" });
      }

      // Only fields actually present in the PATCH body are validated —
      // COALESCE below keeps anything omitted at its existing value.
      if (unit_price !== undefined && unit_price !== "" && (isNaN(parseFloat(unit_price)) || parseFloat(unit_price) < 0)) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Unit price must be a number that isn't negative" });
      }
      if (cost_price !== undefined && cost_price !== "" && (isNaN(parseFloat(cost_price)) || parseFloat(cost_price) < 0)) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Cost price must be a number that isn't negative" });
      }
      if (stock_quantity !== undefined && (isNaN(parseInt(stock_quantity)) || parseInt(stock_quantity) < 0)) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Stock quantity must be a whole number that isn't negative" });
      }
      if (low_stock_threshold !== undefined && (isNaN(parseInt(low_stock_threshold)) || parseInt(low_stock_threshold) < 0)) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Low stock threshold must be a whole number that isn't negative" });
      }
      if (tax_rate !== undefined && tax_rate !== "" && (isNaN(parseFloat(tax_rate)) || parseFloat(tax_rate) < 0)) {
        await client.query("ROLLBACK");
        return res.status(400).json({ message: "Tax rate must be a number that isn't negative" });
      }

      if (barcode && barcode.trim()) {
        const barcodeCheck = await client.query(
          "SELECT id, name FROM products WHERE (barcode = $1 OR mid_barcode = $1 OR carton_barcode = $1) AND id != $2 AND status != 'archived'",
          [barcode.trim(), req.params.id]
        );
        if (barcodeCheck.rows.length) {
          await client.query("ROLLBACK");
          return res.status(400).json({
            message: `Barcode "${barcode.trim()}" is already assigned to product "${barcodeCheck.rows[0].name}"`
          });
        }
      }
      if (mid_barcode && mid_barcode.trim()) {
        const midCheck = await client.query(
          "SELECT id, name FROM products WHERE (barcode = $1 OR mid_barcode = $1 OR carton_barcode = $1) AND id != $2 AND status != 'archived'",
          [mid_barcode.trim(), req.params.id]
        );
        if (midCheck.rows.length) {
          await client.query("ROLLBACK");
          return res.status(400).json({
            message: `Mid Barcode "${mid_barcode.trim()}" is already assigned to product "${midCheck.rows[0].name}"`
          });
        }
      }
      if (carton_barcode && carton_barcode.trim()) {
        const cartonCheck = await client.query(
          "SELECT id, name FROM products WHERE (barcode = $1 OR mid_barcode = $1 OR carton_barcode = $1) AND id != $2 AND status != 'archived'",
          [carton_barcode.trim(), req.params.id]
        );
        if (cartonCheck.rows.length) {
          await client.query("ROLLBACK");
          return res.status(400).json({
            message: `Carton Barcode "${carton_barcode.trim()}" is already assigned to product "${cartonCheck.rows[0].name}"`
          });
        }
      }

      await ensureAllowBackorderColumn();
      const newUnitPrice = unit_price ? parseFloat(unit_price) : p.unit_price;
      const newCostPrice = cost_price ? parseFloat(cost_price) : p.cost_price;
      const newMargin =
        newCostPrice && newUnitPrice
          ? (((newUnitPrice - newCostPrice) / newUnitPrice) * 100).toFixed(2)
          : p.margin_pct;
      const newStock =
        stock_quantity !== undefined ? parseInt(stock_quantity) : p.stock;

      await client.query(
        `
      UPDATE products SET
        name                = COALESCE($1, name),
        description         = COALESCE($2, description),
        category_id         = COALESCE($3, category_id),
        sub_category_id     = COALESCE($4, sub_category_id),
        unit_of_measure_id  = COALESCE($5, unit_of_measure_id),
        unit                = COALESCE($6, unit),
        model_variant       = COALESCE($7, model_variant),
        unit_price          = $8,
        price               = $8,
        cost_price          = $9,
        margin_pct          = $10,
        tax_rate            = COALESCE($11, tax_rate),
        available_for_sale  = COALESCE($12, available_for_sale),
        allow_backorder     = COALESCE($35, allow_backorder),
        stock               = $13,
        stock_quantity      = $13,
        low_stock_threshold = COALESCE($14, low_stock_threshold),
        track_inventory     = COALESCE($15, track_inventory),
        expiry_date         = COALESCE($16, expiry_date),
        return_policy       = COALESCE($17, return_policy),
        status              = COALESCE($18, status),
        barcode             = CASE WHEN $19 = '__CLEAR__' OR $19 = '' THEN NULL WHEN $19 IS NOT NULL THEN $19 ELSE barcode END,
        hsn_code            = CASE WHEN $20 = '__CLEAR__' OR $20 = '' THEN NULL WHEN $20 IS NOT NULL THEN $20 ELSE hsn_code END,
        video_url           = COALESCE($21, video_url),
        image_url           = COALESCE($22, image_url),
        is_featured         = COALESCE($23, is_featured),
        pcs_per_carton      = COALESCE($24, pcs_per_carton),
        carton_price        = COALESCE($25, carton_price),
        carton_barcode      = CASE WHEN $26 = '__CLEAR__' OR $26 = '' THEN NULL WHEN $26 IS NOT NULL THEN $26 ELSE carton_barcode END,
        carton_unit_name    = COALESCE($27, carton_unit_name),
        piece_unit_name     = COALESCE($28, piece_unit_name),
        pcs_per_mid_unit    = COALESCE($29, pcs_per_mid_unit),
        mid_price           = COALESCE($30, mid_price),
        mid_barcode         = CASE WHEN $31 = '__CLEAR__' OR $31 = '' THEN NULL WHEN $31 IS NOT NULL THEN $31 ELSE mid_barcode END,
        mid_unit_name       = COALESCE($32, mid_unit_name),
        carton_cost_price   = COALESCE($33, carton_cost_price),
        updated_at          = NOW()
      WHERE id = $34
      RETURNING *
    `,
        [
          name || null,
          description || null,
          category_id || null,
          sub_category_id || null,
          unit_of_measure_id || null,
          unit || null,
          model_variant || null,
          newUnitPrice,
          newCostPrice,
          newMargin,
          tax_rate ? parseFloat(tax_rate) : null,
          available_for_sale !== undefined ? available_for_sale : null,
          newStock,
          low_stock_threshold ? parseInt(low_stock_threshold) : null,
          track_inventory !== undefined ? track_inventory : null,
          expiry_date || null,
          return_policy || null,
          status || null,
          barcode !== undefined ? (barcode === null || barcode === '' ? '__CLEAR__' : String(barcode).trim()) : null,
          hsn_code !== undefined ? (hsn_code === null || hsn_code === '' ? '__CLEAR__' : String(hsn_code).trim()) : null,
          video_url || null,
          image_url || null,
          is_featured !== undefined ? is_featured : null,
          pcs_per_carton !== undefined && pcs_per_carton !== '' ? (parseInt(pcs_per_carton, 10) || 1) : null,
          carton_price !== undefined && carton_price !== '' ? (parseFloat(carton_price) || null) : null,
          carton_barcode !== undefined ? (carton_barcode === null || carton_barcode === '' ? '__CLEAR__' : String(carton_barcode).trim()) : null,
          carton_unit_name || null,
          piece_unit_name || null,
          pcs_per_mid_unit !== undefined && pcs_per_mid_unit !== '' ? (parseInt(pcs_per_mid_unit, 10) || null) : null,
          mid_price !== undefined && mid_price !== '' ? (parseFloat(mid_price) || null) : null,
          mid_barcode !== undefined ? (mid_barcode === null || mid_barcode === '' ? '__CLEAR__' : String(mid_barcode).trim()) : null,
          mid_unit_name || null,
          carton_cost_price !== undefined && carton_cost_price !== '' ? (parseFloat(carton_cost_price) || null) : null,
          req.params.id,
          allow_backorder !== undefined ? Boolean(allow_backorder) : null,
        ],
      );

      // Sync catalogue
      let categoryName = "";
      if (category_id) {
        const catRow = await client.query(
          "SELECT name FROM categories WHERE id=$1",
          [category_id],
        );
        categoryName = catRow.rows[0]?.name || "";
      }
      await syncToCatalogue(client, {
        sku: p.sku,
        name: name || p.name,
        category_name: categoryName,
        unit: unit || p.unit,
        unit_price: newUnitPrice,
        stock: newStock,
      });

      // Keep active batch in sync with edited stock, expiry date, or cost price
      if (newStock !== undefined || expiry_date !== undefined || cost_price !== undefined) {
        await client.query(`
          UPDATE batch_management
          SET quantity = COALESCE($1, quantity),
              expiry_date = COALESCE($2, expiry_date),
              cost_price = COALESCE($3, cost_price),
              updated_at = NOW()
          WHERE product_id = $4 AND status = 'active'
        `, [
          newStock !== undefined ? newStock : null,
          expiry_date || null,
          cost_price !== undefined && cost_price !== '' ? parseFloat(cost_price) : null,
          parseInt(req.params.id)
        ]);
      }

      // Update Packaging Units if provided
      const { packaging_units } = req.body;
      if (Array.isArray(packaging_units)) {
        await client.query("DELETE FROM product_packaging_units WHERE product_id = $1", [req.params.id]);
        for (const unit of packaging_units) {
          if (!unit.unit_name?.trim()) continue;
          const uMult = parseFloat(unit.multiplier) || 1;
          const uPrice = parseFloat(unit.price) || 0;
          const uCost = unit.cost_price ? parseFloat(unit.cost_price) : null;
          const uBc = unit.barcode?.trim() || null;
          const uSku = unit.sku?.trim() || null;
          const uIsDef = Boolean(unit.is_default);

          await client.query(
            `INSERT INTO product_packaging_units (product_id, unit_name, multiplier, price, cost_price, barcode, sku, is_default, is_active, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, NOW(), NOW())`,
            [req.params.id, unit.unit_name.trim(), uMult, uPrice, uCost, uBc, uSku, uIsDef]
          );
        }

        const validUnits = packaging_units.filter(u => u.unit_name?.trim() && parseFloat(u.multiplier) > 1);
        validUnits.sort((a, b) => parseFloat(a.multiplier) - parseFloat(b.multiplier));

        let midTier = null;
        let cartonTier = null;

        if (validUnits.length === 1) {
          cartonTier = validUnits[0];
        } else if (validUnits.length >= 2) {
          midTier = validUnits[0];
          cartonTier = validUnits[validUnits.length - 1];
        }

        if (cartonTier) {
          await client.query(
            `UPDATE products
             SET pcs_per_carton = $1,
                 carton_price = $2,
                 carton_barcode = $3,
                 carton_unit_name = $4,
                 carton_cost_price = $5,
                 pcs_per_mid_unit = $6,
                 mid_price = $7,
                 mid_barcode = $8,
                 mid_unit_name = $9,
                 piece_unit_name = COALESCE($10, piece_unit_name, 'Piece')
             WHERE id = $11`,
            [
              parseFloat(cartonTier.multiplier) || 1,
              parseFloat(cartonTier.price) || null,
              cartonTier.barcode?.trim() || null,
              cartonTier.unit_name?.trim() || 'Carton',
              cartonTier.cost_price ? parseFloat(cartonTier.cost_price) : null,
              midTier ? (parseFloat(midTier.multiplier) || null) : null,
              midTier ? (parseFloat(midTier.price) || null) : null,
              midTier ? (midTier.barcode?.trim() || null) : null,
              midTier ? (midTier.unit_name?.trim() || 'Row') : null,
              unit || null,
              req.params.id
            ]
          );
        }
      }

      await client.query("COMMIT");

      // Notify if product unit price was edited ("stock price edit and by who")
      if (parseFloat(p.unit_price) !== parseFloat(newUnitPrice)) {
        notifyAdmin({
          type: 'product_price_updated',
          title: `💰 Product Price Updated: ${name || p.name}`,
          message: `${req.user?.name || 'Staff'} (${req.user?.role || 'admin'}) updated price for "${name || p.name}" from ₦${Number(p.unit_price).toLocaleString()} to ₦${Number(newUnitPrice).toLocaleString()}.`,
          link: `/inventory/products`,
          severity: 'warning',
          data: {
            product_id: req.params.id,
            product_name: name || p.name,
            old_price: p.unit_price,
            new_price: newUnitPrice,
            changed_by: req.user?.name || req.user?.email,
            role: req.user?.role,
          },
          actor: req.user,
        }).catch(() => {});
      }

      // Notify if stock was changed directly on product edit
      if (parseInt(p.stock) !== parseInt(newStock)) {
        notifyAdmin({
          type: parseInt(newStock) <= 0 ? 'out_of_stock' : 'stock_adjustment',
          title: parseInt(newStock) <= 0 ? `🚨 Out of Stock: ${name || p.name}` : `📦 Stock Count Updated: ${name || p.name}`,
          message: `${req.user?.name || 'Staff'} updated stock for "${name || p.name}" from ${p.stock} to ${newStock} units.`,
          link: `/inventory/products`,
          severity: parseInt(newStock) <= 0 ? 'critical' : 'info',
          data: {
            product_id: req.params.id,
            product_name: name || p.name,
            old_stock: p.stock,
            new_stock: newStock,
            changed_by: req.user?.name || req.user?.email,
          },
          actor: req.user,
        }).catch(() => {});
      }

      trackActivity(req.user.id, "product_updated", {
        entityType: "product",
        entityId: req.params.id,
        metadata: { name: name || p.name, price: newUnitPrice, stock: newStock }
      });

      res.json({ message: "Product updated" });
    } catch (err) {
      await client.query("ROLLBACK");
      next(err);
    } finally {
      client.release();
    }
  },
);

// ── DELETE /api/admin/products/:id (soft delete) ─────────────────
router.delete(
  "/:id",
  requireRole("superadmin", "manager", "admin", "kitchen_staff"),
  async (req, res, next) => {
    try {
      await pool.query(
        "UPDATE products SET status='archived', updated_at=NOW() WHERE id=$1",
        [req.params.id],
      );
      // Mark unavailable in catalogue
      await pool.query(
        "UPDATE catalogue SET availability_status='Discontinued' WHERE sku=(SELECT sku FROM products WHERE id=$1)",
        [req.params.id],
      );

      trackActivity(req.user.id, "product_deleted", {
        entityType: "product",
        entityId: req.params.id
      });

      res.json({ message: "Product archived" });
    } catch (err) {
      next(err);
    }
  },
);

// ── PATCH /api/admin/products/:id/featured ────────────────────────
router.patch(
  "/:id/featured",
  requireRole("superadmin", "manager", "admin", "kitchen_staff"),
  async (req, res, next) => {
    try {
      const result = await pool.query(
        "UPDATE products SET is_featured = NOT is_featured, updated_at=NOW() WHERE id=$1 RETURNING is_featured",
        [req.params.id],
      );
      if (!result.rows.length) return res.status(404).json({ message: "Product not found" });
      res.json({ is_featured: result.rows[0].is_featured });
    } catch (err) {
      next(err);
    }
  },
);

module.exports = router;
