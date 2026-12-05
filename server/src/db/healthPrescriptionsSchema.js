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
      `)
      .catch((err) => {
        _ready = null;
        throw err;
      });
  }
  return _ready;
}

module.exports = { ensureHealthPrescriptionsSchema };
