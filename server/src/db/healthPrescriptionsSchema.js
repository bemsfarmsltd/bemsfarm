const pool = require("./pool");

let _ready = null;

function ensureHealthPrescriptionsSchema() {
  if (!_ready) {
    _ready = pool
      .query(`
        CREATE TABLE IF NOT EXISTS health_prescriptions (
          id SERIAL PRIMARY KEY,
          condition_name VARCHAR(160) NOT NULL UNIQUE,
          aliases TEXT DEFAULT '',
          summary TEXT DEFAULT '',
          recommended_foods TEXT DEFAULT '',
          recommended_product_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
          foods_to_avoid TEXT DEFAULT '',
          meal_suggestions TEXT DEFAULT '',
          preparation_tips TEXT DEFAULT '',
          safety_disclaimer TEXT DEFAULT 'Chef Bems provides nutritional guidance only — always consult your doctor or registered dietitian for medical treatment.',
          priority INTEGER NOT NULL DEFAULT 5,
          is_active BOOLEAN NOT NULL DEFAULT true,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_health_prescriptions_active ON health_prescriptions (is_active, priority DESC);

        CREATE TABLE IF NOT EXISTS customer_health_prescriptions (
          id SERIAL PRIMARY KEY,
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          prescription_id INTEGER NULL REFERENCES health_prescriptions(id) ON DELETE SET NULL,
          condition_name VARCHAR(160) NOT NULL,
          recommended_foods TEXT DEFAULT '',
          recommended_product_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
          foods_to_avoid TEXT DEFAULT '',
          meal_suggestions TEXT DEFAULT '',
          preparation_tips TEXT DEFAULT '',
          ai_advice_snapshot TEXT DEFAULT '',
          source VARCHAR(30) DEFAULT 'chef_bems',
          is_active BOOLEAN NOT NULL DEFAULT true,
          last_prescribed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          UNIQUE (user_id, condition_name)
        );
        CREATE INDEX IF NOT EXISTS idx_cust_hp_user ON customer_health_prescriptions (user_id, is_active, last_prescribed_at DESC);
      `)
      .catch((err) => {
        _ready = null;
        throw err;
      });
  }
  return _ready;
}

module.exports = { ensureHealthPrescriptionsSchema };
