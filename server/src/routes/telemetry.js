const router=require('express').Router();
const rateLimit=require('express-rate-limit');
const pool=require('../db/pool');
const {protect,requireRole}=require('../middleware/authMiddleware');
const {initCrmTables}=require('../db/migrate_crm_chat_broadcast');
// Identity is derived from verified authentication, never from a request payload.
const optionalAuth=(req,res,next)=>req.headers.authorization || req.cookies?.token ? protect(req,res,next) : next();
router.use(rateLimit({windowMs:60000,limit:60,standardHeaders:true,legacyHeaders:false}));

let _searchSchemaReady = null;
function ensureCustomerSearchSchema() {
  if (!_searchSchemaReady) {
    _searchSchemaReady = pool.query(`
      CREATE TABLE IF NOT EXISTS customer_search_logs (
        id BIGSERIAL PRIMARY KEY,
        query VARCHAR(200) NOT NULL,
        normalized_query VARCHAR(200) NOT NULL,
        results_count INTEGER NOT NULL DEFAULT 0,
        source VARCHAR(50) NOT NULL DEFAULT 'shop',
        user_id INTEGER NULL,
        ip_address VARCHAR(64) NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_customer_search_logs_norm ON customer_search_logs (normalized_query);
      CREATE INDEX IF NOT EXISTS idx_customer_search_logs_created ON customer_search_logs (created_at DESC);
    `).catch((err) => {
      _searchSchemaReady = null;
      throw err;
    });
  }
  return _searchSchemaReady;
}

router.post('/search-log', optionalAuth, async (req, res, next) => {
  try {
    const rawQuery = String(req.body?.query || '').trim().slice(0, 200);
    const normalized = rawQuery.toLowerCase().replace(/\s+/g, ' ');
    if (normalized.length < 2) return res.status(204).end();
    if (req.user && req.user.role !== 'user') return res.status(204).end();

    await ensureCustomerSearchSchema();

    const resultsCount = Math.max(0, parseInt(req.body?.resultsCount ?? req.body?.results_count ?? 0, 10) || 0);
    const source = String(req.body?.source || 'shop').trim().slice(0, 50) || 'shop';
    const ip = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim().slice(0, 64) || null;
    const userId = req.user?.id || null;

    // Deduplicate identical query from the same user or IP within 2 minutes
    const recent = userId
      ? await pool.query(
          `SELECT id FROM customer_search_logs
           WHERE normalized_query = $1 AND user_id = $2 AND created_at > NOW() - INTERVAL '2 minutes'
           LIMIT 1`,
          [normalized, userId]
        )
      : await pool.query(
          `SELECT id FROM customer_search_logs
           WHERE normalized_query = $1 AND user_id IS NULL AND ip_address IS NOT DISTINCT FROM $2 AND created_at > NOW() - INTERVAL '2 minutes'
           LIMIT 1`,
          [normalized, ip]
        );

    if (!recent.rowCount) {
      await pool.query(
        `INSERT INTO customer_search_logs (query, normalized_query, results_count, source, user_id, ip_address)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [rawQuery, normalized, resultsCount, source, userId, ip]
      );
    }

    res.status(201).json({ success: true });
  } catch (e) {
    next(e);
  }
});

router.get('/search-summary', protect, requireRole('superadmin', 'admin', 'manager', 'accountant'), async (req, res, next) => {
  try {
    await ensureCustomerSearchSchema();

    const daysParam = String(req.query?.days || '30').toLowerCase();
    const days = daysParam === 'all' ? null : Math.min(365, Math.max(1, parseInt(daysParam, 10) || 30));
    const searchFilter = String(req.query?.q || '').trim().toLowerCase();

    const whereParts = [];
    const params = [];
    if (days !== null) {
      params.push(days);
      whereParts.push(`s.created_at > NOW() - ($${params.length} * INTERVAL '1 day')`);
    }
    if (searchFilter) {
      params.push(`%${searchFilter}%`);
      whereParts.push(`s.normalized_query LIKE $${params.length}`);
    }
    const whereSql = whereParts.length ? `WHERE ${whereParts.join(' AND ')}` : '';

    const [statsRes, zeroGapsRes, topRes, recentRes] = await Promise.all([
      pool.query(
        `SELECT
           COUNT(*)::int AS total_searches,
           COUNT(DISTINCT s.normalized_query)::int AS unique_queries,
           COUNT(*) FILTER (WHERE s.results_count = 0)::int AS zero_result_searches,
           COUNT(DISTINCT s.normalized_query) FILTER (WHERE s.results_count = 0)::int AS zero_result_queries
         FROM customer_search_logs s ${whereSql}`,
        params
      ),
      pool.query(
        `SELECT
           s.normalized_query,
           MAX(s.query) AS display_query,
           COUNT(*)::int AS search_count,
           COUNT(DISTINCT s.user_id)::int AS unique_customers,
           COUNT(*) FILTER (WHERE s.user_id IS NULL)::int AS guest_searches,
           MAX(s.created_at) AS last_searched_at
         FROM customer_search_logs s
         ${whereSql ? `${whereSql} AND s.results_count = 0` : 'WHERE s.results_count = 0'}
         GROUP BY s.normalized_query
         ORDER BY search_count DESC, last_searched_at DESC
         LIMIT 100`,
        params
      ),
      pool.query(
        `SELECT
           s.normalized_query,
           MAX(s.query) AS display_query,
           COUNT(*)::int AS search_count,
           COUNT(*) FILTER (WHERE s.results_count = 0)::int AS zero_result_count,
           ROUND(AVG(s.results_count))::int AS avg_results,
           COUNT(DISTINCT s.user_id)::int AS unique_customers,
           COUNT(*) FILTER (WHERE s.user_id IS NULL)::int AS guest_searches,
           MAX(s.created_at) AS last_searched_at
         FROM customer_search_logs s
         ${whereSql}
         GROUP BY s.normalized_query
         ORDER BY search_count DESC, last_searched_at DESC
         LIMIT 150`,
        params
      ),
      pool.query(
        `SELECT
           s.id,
           s.query,
           s.normalized_query,
           s.results_count,
           s.source,
           s.user_id,
           u.name AS customer_name,
           u.email AS customer_email,
           s.created_at
         FROM customer_search_logs s
         LEFT JOIN users u ON u.id = s.user_id
         ${whereSql}
         ORDER BY s.created_at DESC
         LIMIT 100`,
        params
      ),
    ]);

    res.json({
      summary: statsRes.rows[0] || {
        total_searches: 0,
        unique_queries: 0,
        zero_result_searches: 0,
        zero_result_queries: 0,
      },
      zeroResultGaps: zeroGapsRes.rows,
      topSearches: topRes.rows,
      recentSearches: recentRes.rows,
    });
  } catch (e) {
    next(e);
  }
});
router.post(['/product-click','/demand-click'],optionalAuth,async(req,res,next)=>{
  try{
    if(!Number.isSafeInteger(Number(req.body.productId)) || Number(req.body.productId)<=0) return res.status(400).json({message:'Valid product required'});
    const p=(await pool.query('SELECT id,name,stock,available_for_sale FROM products WHERE id=$1',[req.body.productId])).rows[0];
    if(!p)return res.status(404).json({message:'Product not found'});
    const demand=req.path==='/demand-click';
    if(demand && Number(p.stock)>0 && p.available_for_sale!==false)return res.status(409).json({message:'Product is currently available'});
    if(req.user && req.user.role!=='user')return res.status(204).end();
    if(!demand){
      if(req.user)await pool.query(`INSERT INTO ai_user_activity(user_id,type,entity_type,entity_id,metadata) VALUES($1,'product_viewed','product',$2,$3)`,[req.user.id,String(p.id),JSON.stringify({name:p.name})]);
      return res.json({success:true});
    }

    const db=await pool.connect();
    try{
      await db.query('BEGIN');
      // Authenticated repeat clicks within a minute do not inflate demand.
      await db.query('SELECT pg_advisory_xact_lock($1)',[p.id]);
      const recent=req.user ? await db.query("SELECT id FROM product_demand_telemetry WHERE product_id=$1 AND user_id=$2 AND created_at>NOW()-INTERVAL '1 minute'",[p.id,req.user.id]):{rowCount:0};
      if(!recent.rowCount){
        await db.query(`INSERT INTO product_demand_telemetry(product_id,product_name,source,user_id) VALUES($1,$2,$3,$4)`,[p.id,p.name,String(req.body.source||'catalog').slice(0,50),req.user?.id||null]);
        await db.query(`INSERT INTO notifications(type,title,body,is_read) SELECT 'low_stock',$1::varchar,$2::text,false WHERE NOT EXISTS
          (SELECT 1 FROM notifications WHERE type='low_stock' AND title=$1::varchar AND created_at>NOW()-INTERVAL '15 minutes')`,
          [`Out-of-stock demand: ${p.name}`.slice(0,200),'Customer demand recorded. Review Customer CRM → Product demand before purchasing.']);
      }
      await db.query('COMMIT');res.status(201).json({success:true});
    }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
  }catch(e){next(e);}
});
router.get('/demand-summary',protect,requireRole('superadmin','admin','manager','accountant'),async(req,res,next)=>{
  try{const r=await pool.query(`SELECT d.product_id,MAX(p.name) AS product_name,COUNT(*) AS demand_clicks,
    COUNT(DISTINCT d.user_id) AS unique_customers,COUNT(*) FILTER(WHERE d.user_id IS NULL) AS guest_clicks,
    MAX(d.created_at) AS last_demanded_at,MAX(p.stock) AS stock FROM product_demand_telemetry d
    LEFT JOIN products p ON p.id=d.product_id WHERE d.created_at>NOW()-INTERVAL '30 days'
    GROUP BY d.product_id ORDER BY demand_clicks DESC LIMIT 100`);res.json({demand:r.rows});}catch(e){next(e);}
});
module.exports=router;
