-- Internal Records extension (Kotler & Armstrong 17e, Chapter 4 — Internal Databases)
-- Connects company internal data (stores, sales/cost, inventory, CRM segments)
-- cleanly to the existing Ninh Binh Spatial Star Schema via wards(osm_id).
-- Privacy note: CRM stores only pseudonymized customer_code & segments (no raw phone/CCCD/email).
-- Idempotent migration: safe to run multiple times.

BEGIN;

CREATE TABLE IF NOT EXISTS internal_import_batches (
    id SERIAL PRIMARY KEY,
    dataset_type TEXT NOT NULL CHECK (dataset_type IN ('stores', 'sales', 'inventory', 'customers')),
    file_name TEXT,
    row_count INTEGER NOT NULL DEFAULT 0,
    matched_ward_count INTEGER NOT NULL DEFAULT 0,
    skipped_count INTEGER NOT NULL DEFAULT 0,
    is_demo BOOLEAN NOT NULL DEFAULT false,
    notes TEXT,
    uploaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS internal_stores (
    id SERIAL PRIMARY KEY,
    batch_id INTEGER NOT NULL REFERENCES internal_import_batches(id) ON DELETE CASCADE,
    store_code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    address TEXT,
    channel TEXT NOT NULL DEFAULT 'Cửa hàng',
    area_m2 DOUBLE PRECISION,
    monthly_rent NUMERIC(15, 2) DEFAULT 0,
    opened_at DATE,
    ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
    ward_name_raw TEXT,
    geom GEOMETRY(Point, 4326)
);
CREATE INDEX IF NOT EXISTS idx_internal_stores_ward ON internal_stores (ward_osm_id);
CREATE INDEX IF NOT EXISTS idx_internal_stores_batch ON internal_stores (batch_id);
CREATE INDEX IF NOT EXISTS idx_internal_stores_geom ON internal_stores USING GIST (geom);

CREATE TABLE IF NOT EXISTS internal_sales_monthly (
    id SERIAL PRIMARY KEY,
    batch_id INTEGER NOT NULL REFERENCES internal_import_batches(id) ON DELETE CASCADE,
    store_id INTEGER REFERENCES internal_stores(id) ON DELETE SET NULL,
    store_code TEXT,
    ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
    ward_name_raw TEXT,
    period_month DATE NOT NULL,
    product_category TEXT NOT NULL DEFAULT 'Tổng hợp',
    orders_count INTEGER NOT NULL DEFAULT 0,
    revenue NUMERIC(16, 2) NOT NULL DEFAULT 0,
    cogs NUMERIC(16, 2) NOT NULL DEFAULT 0,
    marketing_cost NUMERIC(16, 2) NOT NULL DEFAULT 0,
    operating_cost NUMERIC(16, 2) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_internal_sales_ward ON internal_sales_monthly (ward_osm_id);
CREATE INDEX IF NOT EXISTS idx_internal_sales_store ON internal_sales_monthly (store_id);
CREATE INDEX IF NOT EXISTS idx_internal_sales_period ON internal_sales_monthly (period_month);
CREATE INDEX IF NOT EXISTS idx_internal_sales_batch ON internal_sales_monthly (batch_id);

CREATE TABLE IF NOT EXISTS internal_inventory_monthly (
    id SERIAL PRIMARY KEY,
    batch_id INTEGER NOT NULL REFERENCES internal_import_batches(id) ON DELETE CASCADE,
    store_id INTEGER REFERENCES internal_stores(id) ON DELETE SET NULL,
    store_code TEXT,
    ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
    period_month DATE NOT NULL,
    product_category TEXT NOT NULL DEFAULT 'Tổng hợp',
    stock_qty INTEGER NOT NULL DEFAULT 0,
    stock_value NUMERIC(16, 2) NOT NULL DEFAULT 0,
    stockout_days INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_internal_inv_ward ON internal_inventory_monthly (ward_osm_id);
CREATE INDEX IF NOT EXISTS idx_internal_inv_store ON internal_inventory_monthly (store_id);
CREATE INDEX IF NOT EXISTS idx_internal_inv_period ON internal_inventory_monthly (period_month);
CREATE INDEX IF NOT EXISTS idx_internal_inv_batch ON internal_inventory_monthly (batch_id);

CREATE TABLE IF NOT EXISTS internal_customers (
    id SERIAL PRIMARY KEY,
    batch_id INTEGER NOT NULL REFERENCES internal_import_batches(id) ON DELETE CASCADE,
    customer_code TEXT NOT NULL UNIQUE,
    segment TEXT DEFAULT 'Phổ thông',
    acquired_channel TEXT DEFAULT 'Tại cửa hàng',
    first_order_at DATE,
    last_order_at DATE,
    total_orders INTEGER NOT NULL DEFAULT 0,
    total_spend NUMERIC(16, 2) NOT NULL DEFAULT 0,
    ward_osm_id BIGINT REFERENCES wards(osm_id) ON DELETE SET NULL,
    ward_name_raw TEXT
);
CREATE INDEX IF NOT EXISTS idx_internal_cust_ward ON internal_customers (ward_osm_id);
CREATE INDEX IF NOT EXISTS idx_internal_cust_batch ON internal_customers (batch_id);

-- View joining external market context (v_wards_full) with aggregated internal performance
CREATE OR REPLACE VIEW v_internal_vs_market AS
WITH st AS (
    SELECT ward_osm_id, COUNT(*)::int AS store_count,
           COALESCE(SUM(monthly_rent), 0)::double precision AS monthly_rent
    FROM internal_stores
    WHERE ward_osm_id IS NOT NULL
    GROUP BY ward_osm_id
),
sl AS (
    SELECT ward_osm_id,
           COALESCE(SUM(orders_count), 0)::int AS orders_count,
           COALESCE(SUM(revenue), 0)::double precision AS revenue,
           COALESCE(SUM(cogs), 0)::double precision AS cogs,
           COALESCE(SUM(marketing_cost), 0)::double precision AS marketing_cost,
           COALESCE(SUM(operating_cost), 0)::double precision AS operating_cost,
           COUNT(DISTINCT period_month)::int AS active_months
    FROM internal_sales_monthly
    WHERE ward_osm_id IS NOT NULL
    GROUP BY ward_osm_id
),
inv AS (
    SELECT ward_osm_id,
           COALESCE(SUM(stock_qty), 0)::int AS stock_qty,
           COALESCE(SUM(stock_value), 0)::double precision AS stock_value,
           COALESCE(SUM(stockout_days), 0)::int AS stockout_days
    FROM internal_inventory_monthly
    WHERE ward_osm_id IS NOT NULL
    GROUP BY ward_osm_id
),
cu AS (
    SELECT ward_osm_id,
           COUNT(*)::int AS customer_count,
           COALESCE(SUM(total_spend), 0)::double precision AS customer_spend,
           COALESCE(SUM(total_orders), 0)::int AS customer_orders
    FROM internal_customers
    WHERE ward_osm_id IS NOT NULL
    GROUP BY ward_osm_id
)
SELECT
    w.osm_id,
    w.name,
    w.unit_type,
    w.population,
    w.area_km2,
    w.poi_count,
    w.company_count,
    w.rwi_mean,
    w.digital_score,
    w.ntl_mean_2025,
    w.ntl_growth_22_25_pct,
    COALESCE(st.store_count, 0)::int AS store_count,
    COALESCE(st.monthly_rent, 0)::double precision AS monthly_rent,
    COALESCE(sl.orders_count, 0)::int AS orders_count,
    COALESCE(sl.revenue, 0)::double precision AS revenue,
    COALESCE(sl.cogs, 0)::double precision AS cogs,
    COALESCE(sl.marketing_cost, 0)::double precision AS marketing_cost,
    COALESCE(sl.operating_cost, 0)::double precision AS operating_cost,
    (COALESCE(sl.revenue, 0) - COALESCE(sl.cogs, 0))::double precision AS gross_profit,
    (COALESCE(sl.revenue, 0) - COALESCE(sl.cogs, 0) - COALESCE(sl.marketing_cost, 0) - COALESCE(sl.operating_cost, 0))::double precision AS net_profit,
    CASE WHEN COALESCE(sl.revenue, 0) > 0
         THEN ROUND(((sl.revenue - sl.cogs) / sl.revenue * 100)::numeric, 1)::double precision
         ELSE 0 END AS gross_margin_pct,
    CASE WHEN COALESCE(sl.marketing_cost, 0) > 0
         THEN ROUND((sl.revenue / sl.marketing_cost)::numeric, 2)::double precision
         ELSE 0 END AS roas,
    CASE WHEN w.population > 0
         THEN ROUND((COALESCE(sl.revenue, 0) / w.population * 10000)::numeric, 0)::double precision
         ELSE 0 END AS revenue_per_10k_pop,
    COALESCE(inv.stock_qty, 0)::int AS stock_qty,
    COALESCE(inv.stock_value, 0)::double precision AS stock_value,
    COALESCE(inv.stockout_days, 0)::int AS stockout_days,
    COALESCE(cu.customer_count, 0)::int AS customer_count,
    COALESCE(cu.customer_spend, 0)::double precision AS customer_spend,
    CASE WHEN COALESCE(cu.customer_count, 0) > 0
         THEN ROUND((cu.customer_spend / cu.customer_count)::numeric, 0)::double precision
         ELSE 0 END AS avg_ltv
FROM v_wards_full w
LEFT JOIN st ON st.ward_osm_id = w.osm_id
LEFT JOIN sl ON sl.ward_osm_id = w.osm_id
LEFT JOIN inv ON inv.ward_osm_id = w.osm_id
LEFT JOIN cu ON cu.ward_osm_id = w.osm_id;

COMMENT ON TABLE internal_import_batches IS 'Quản lý các đợt import dữ liệu nội bộ (hỗ trợ gắn cờ is_demo và rollback theo đợt)';
COMMENT ON TABLE internal_stores IS 'Danh sách cửa hàng / điểm bán / kho nội bộ doanh nghiệp (FK wards)';
COMMENT ON TABLE internal_sales_monthly IS 'Doanh thu, đơn hàng, giá vốn, chi phí marketing & vận hành theo tháng (FK wards, stores)';
COMMENT ON TABLE internal_inventory_monthly IS 'Tồn kho và số ngày đứt hàng theo tháng & nhóm sản phẩm (FK wards, stores)';
COMMENT ON TABLE internal_customers IS 'CRM khách hàng ẩn danh (phân khúc, kênh thu hút, số đơn, tổng chi tiêu; không lưu SĐT/CCCD)';
COMMENT ON VIEW v_internal_vs_market IS 'So sánh hiệu quả nội bộ doanh nghiệp với tiềm năng thị trường ngoài trên 129 xã/phường';

COMMIT;
