const fs = require("fs");
const path = require("path");
const pool = require("./pool");
const { ensureHealthPrescriptionsSchema } = require("./healthPrescriptionsSchema");

function slugify(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

async function isSeedApplied(key) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS system_seed_flags (
      key VARCHAR(100) PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  const res = await pool.query("SELECT 1 FROM system_seed_flags WHERE key = $1", [key]);
  return res.rowCount > 0;
}

async function markSeedApplied(key) {
  await pool.query(
    "INSERT INTO system_seed_flags (key) VALUES ($1) ON CONFLICT (key) DO NOTHING",
    [key]
  );
}

async function seedHealthPrescriptions() {
  await ensureHealthPrescriptionsSchema();
  if (await isSeedApplied("health_prescriptions_v2")) return { inserted: 0, skipped: "already_seeded" };
  const seedPath = path.join(__dirname, "data", "health_prescriptions_seed.json");
  if (!fs.existsSync(seedPath)) return { inserted: 0 };

  const items = JSON.parse(fs.readFileSync(seedPath, "utf8"));
  const prodRes = await pool.query(
    `SELECT id, name FROM products WHERE status = 'active' AND available_for_sale = true`
  );
  const products = prodRes.rows || [];

  let inserted = 0;
  for (const item of items) {
    const existing = await pool.query(
      "SELECT id FROM health_prescriptions WHERE LOWER(TRIM(condition_name)) = LOWER(TRIM($1)) LIMIT 1",
      [item.condition_name]
    );
    if (existing.rows.length) continue;

    // Auto-match store products by keywords
    const kwList = Array.isArray(item.match_keywords) ? item.match_keywords : [];
    const matchedIds = [];
    for (const p of products) {
      const pname = (p.name || "").toLowerCase();
      if (kwList.some((kw) => pname.includes(kw.toLowerCase()))) {
        matchedIds.push(p.id);
        if (matchedIds.length >= 10) break;
      }
    }

    await pool.query(
      `INSERT INTO health_prescriptions (
         condition_name, aliases, summary, recommended_foods, recommended_product_ids,
         foods_to_avoid, meal_suggestions, preparation_tips, safety_disclaimer, priority, is_active
       ) VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (condition_name) DO NOTHING`,
      [
        item.condition_name,
        item.aliases || "",
        item.summary || "",
        item.recommended_foods || "",
        JSON.stringify(matchedIds),
        item.foods_to_avoid || "",
        item.meal_suggestions || "",
        item.preparation_tips || "",
        item.safety_disclaimer || "",
        item.priority || 5,
        item.is_active !== false,
      ]
    );
    inserted++;
  }

  await markSeedApplied("health_prescriptions_v2");
  return { inserted };
}

async function seedNigerianMeals() {
  const seedPath = path.join(__dirname, "data", "nigerian_meals_seed.json");
  if (!fs.existsSync(seedPath)) return { insertedMeals: 0, insertedIngredients: 0 };

  // Ensure meals & meal_ingredients tables exist (matches existing schema)
  const tblCheck = await pool.query(
    `SELECT to_regclass('public.meals') AS m, to_regclass('public.meal_ingredients') AS mi`
  );
  if (!tblCheck.rows[0]?.m || !tblCheck.rows[0]?.mi) {
    return { insertedMeals: 0, insertedIngredients: 0, skipped: "meals tables not initialized" };
  }
  if (await isSeedApplied("nigerian_meals_v1")) {
    return { insertedMeals: 0, insertedIngredients: 0, skipped: "already_seeded" };
  }

  const existingRes = await pool.query("SELECT LOWER(TRIM(meal_name)) AS key FROM meals");
  const existingNames = new Set(existingRes.rows.map((r) => r.key));

  const recipes = JSON.parse(fs.readFileSync(seedPath, "utf8"));
  let insertedMeals = 0;
  let insertedIngredients = 0;

  for (const r of recipes) {
    const cleanName = String(r.meal_name || "").trim();
    if (!cleanName || existingNames.has(cleanName.toLowerCase())) continue;
    existingNames.add(cleanName.toLowerCase());

    const mealId = `meal-${slugify(cleanName)}-${r.recipe_no || insertedMeals + 1}`;
    try {
      await pool.query(
        `INSERT INTO meals (
           meal_id, meal_name, meal_category, cuisine_origin, regional_context,
           description, default_serving_size, complexity, supports_budget_mode, best_for, meal_time
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (meal_id) DO NOTHING`,
        [
          mealId,
          cleanName,
          r.meal_category || "Main Dishes",
          r.cuisine_origin || "Nigerian",
          r.regional_context || "National",
          r.description || "",
          parseInt(r.default_serving_size, 10) || 4,
          r.complexity || "Medium",
          r.supports_budget_mode !== false,
          r.best_for || r.meal_category || "",
          r.meal_time || "Lunch & Dinner",
        ]
      );
      insertedMeals++;

      if (Array.isArray(r.ingredients)) {
        for (const ing of r.ingredients) {
          if (!ing.ingredient_name?.trim()) continue;
          await pool.query(
            `INSERT INTO meal_ingredients (
               meal_id, meal_name, ingredient_name, requirement_type,
               qty_per_person, recipe_unit, role_in_meal, importance_score
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [
              mealId,
              cleanName,
              ing.ingredient_name.trim(),
              ing.requirement_type || "Essential",
              parseFloat(ing.qty_per_person) || 0.25,
              ing.recipe_unit || "unit",
              ing.role_in_meal || "Ingredient",
              parseInt(ing.importance_score, 10) || 5,
            ]
          );
          insertedIngredients++;
        }
      }
    } catch (err) {
      // Skip individual duplicate/malformed rows without aborting batch
      console.warn(`[seedNutritionData] Skipped "${cleanName}":`, err.message);
    }
  }

  await markSeedApplied("nigerian_meals_v1");
  return { insertedMeals, insertedIngredients };
}

async function seedNutritionData() {
  const hp = await seedHealthPrescriptions();
  const meals = await seedNigerianMeals();
  return { healthPrescriptions: hp, meals };
}

module.exports = { seedNutritionData, seedHealthPrescriptions, seedNigerianMeals };
