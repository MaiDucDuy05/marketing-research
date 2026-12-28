"""
Nhóm B — Copernicus Marine Service (2025) cho vùng biển tỉnh Ninh Bình (Vịnh Bắc Bộ)
Lấy trực tiếp bằng copernicusmarine Toolbox (streaming open_dataset, không tải thừa dữ liệu toàn cầu):
  - Physics (P1M-m, ~9km): thetao (SST °C), so (độ mặn PSU), uo/vo (dòng chảy m/s), zos (mực nước m)
  - Biogeochemistry (P1M-m, ~25km): chl (Chlorophyll-a mg/m³ — proxy ngư trường)
Lưu chuẩn PostGIS Star Schema: ocean_monthly (12 tháng) & ocean_grid (lưới Polygon ~9km).
Bảo mật: đọc COPERNICUS_MARINE_USER, COPERNICUS_MARINE_PASS, DATABASE_URL từ biến môi trường.
"""

import json
import math
import os
import sys
from pathlib import Path

import copernicusmarine
import numpy as np
import psycopg2

USER = os.environ.get("COPERNICUS_MARINE_USER")
PASS = os.environ.get("COPERNICUS_MARINE_PASS")
DB_URL = os.environ.get("DATABASE_URL", "postgresql://mr_user:mr_pass@localhost:5432/ninhbinh_mr")

if not USER or not PASS:
    print("Missing COPERNICUS_MARINE_USER or COPERNICUS_MARINE_PASS", file=sys.stderr)
    sys.exit(1)

MIN_LON, MAX_LON = 106.00, 107.15
MIN_LAT, MAX_LAT = 19.40, 20.40
START_DT = "2025-01-01T00:00:00"
END_DT = "2025-12-31T23:59:59"

RAW_DIR = Path(os.environ.get("RAW_OUT_DIR", "../data/raw/copernicus"))
RAW_DIR.mkdir(parents=True, exist_ok=True)


def open_first_working(candidates, variables, **kwargs):
    last_err = None
    for ds_id in candidates:
        try:
            print(f"Trying dataset {ds_id} vars={variables}...")
            ds = copernicusmarine.open_dataset(
                dataset_id=ds_id,
                variables=variables,
                username=USER,
                password=PASS,
                minimum_longitude=MIN_LON,
                maximum_longitude=MAX_LON,
                minimum_latitude=MIN_LAT,
                maximum_latitude=MAX_LAT,
                start_datetime=START_DT,
                end_datetime=END_DT,
                **kwargs,
            )
            print(f"  -> OK: {ds_id} dims={dict(ds.sizes)}")
            return ds_id, ds
        except Exception as e:
            print(f"  -> skipped {ds_id}: {str(e)[:180]}")
            last_err = e
    raise RuntimeError(f"All candidates failed for {variables}: {last_err}")


def safe_mean(arr):
    vals = np.asarray(arr, dtype=float)
    vals = vals[np.isfinite(vals)]
    return float(np.mean(vals)) if vals.size else None


def round_opt(v, d=3):
    return round(float(v), d) if v is not None and math.isfinite(v) else None


def main():
    # Surface physics monthly means (separate split datasets in Copernicus Marine v2024+ OR combined)
    thetao_id, ds_thetao = open_first_working(
        ["cmems_mod_glo_phy-thetao_anfc_0.083deg_P1M-m", "cmems_mod_glo_phy_anfc_0.083deg_P1M-m"],
        ["thetao"],
        minimum_depth=0.0,
        maximum_depth=2.0,
    )
    so_id, ds_so = open_first_working(
        ["cmems_mod_glo_phy-so_anfc_0.083deg_P1M-m", "cmems_mod_glo_phy_anfc_0.083deg_P1M-m"],
        ["so"],
        minimum_depth=0.0,
        maximum_depth=2.0,
    )
    cur_id, ds_cur = open_first_working(
        ["cmems_mod_glo_phy-cur_anfc_0.083deg_P1M-m", "cmems_mod_glo_phy_anfc_0.083deg_P1M-m"],
        ["uo", "vo"],
        minimum_depth=0.0,
        maximum_depth=2.0,
    )
    zos_id, ds_zos = open_first_working(
        ["cmems_mod_glo_phy_anfc_0.083deg_P1M-m"],
        ["zos"],
    )

    chl_id, ds_chl = None, None
    try:
        chl_id, ds_chl = open_first_working(
            ["cmems_mod_glo_bgc-pft_anfc_0.25deg_P1M-m", "cmems_mod_glo_bgc-bio_anfc_0.25deg_P1M-m"],
            ["chl"],
            minimum_depth=0.0,
            maximum_depth=2.0,
        )
    except Exception as e:
        print("BGC Chlorophyll optional skip:", str(e)[:180])

    # Load arrays into memory (tiny subset: ~12 x 12 x 14 floats!)
    t_arr = ds_thetao["thetao"].isel(depth=0).values if "depth" in ds_thetao.dims else ds_thetao["thetao"].values
    s_arr = ds_so["so"].isel(depth=0).values if "depth" in ds_so.dims else ds_so["so"].values
    u_arr = ds_cur["uo"].isel(depth=0).values if "depth" in ds_cur.dims else ds_cur["uo"].values
    v_arr = ds_cur["vo"].isel(depth=0).values if "depth" in ds_cur.dims else ds_cur["vo"].values
    z_arr = ds_zos["zos"].values
    times = [str(x)[:10] for x in ds_thetao["time"].values]
    lats = [float(x) for x in ds_thetao["latitude"].values]
    lons = [float(x) for x in ds_thetao["longitude"].values]

    c_arr, c_lats, c_lons = None, None, None
    if ds_chl is not None:
        c_arr = ds_chl["chl"].isel(depth=0).values if "depth" in ds_chl.dims else ds_chl["chl"].values
        c_lats = [float(x) for x in ds_chl["latitude"].values]
        c_lons = [float(x) for x in ds_chl["longitude"].values]

    # Monthly averages across the Ninh Bình sea box
    monthly_rows = []
    for i, t_str in enumerate(times):
        year = int(t_str[:4])
        month = int(t_str[5:7])
        ui = safe_mean(u_arr[i]) if i < u_arr.shape[0] else None
        vi = safe_mean(v_arr[i]) if i < v_arr.shape[0] else None
        spd = None
        if i < u_arr.shape[0] and i < v_arr.shape[0]:
            sp = np.sqrt(np.asarray(u_arr[i], dtype=float) ** 2 + np.asarray(v_arr[i], dtype=float) ** 2)
            spd = safe_mean(sp)
        monthly_rows.append({
            "year": year,
            "month": month,
            "sst_c": round_opt(safe_mean(t_arr[i]), 2),
            "salinity_psu": round_opt(safe_mean(s_arr[i]) if i < s_arr.shape[0] else None, 2),
            "current_u_ms": round_opt(ui, 3),
            "current_v_ms": round_opt(vi, 3),
            "current_speed_ms": round_opt(spd, 3),
            "ssh_m": round_opt(safe_mean(z_arr[i]) if i < z_arr.shape[0] else None, 3),
            "chlorophyll_mg_m3": round_opt(safe_mean(c_arr[i]) if (c_arr is not None and i < c_arr.shape[0]) else None, 3),
        })

    # Annual mean grid (~0.083 deg = 9.2 km)
    def nearest_chl(lat, lon):
        if c_arr is None:
            return None
        li = int(np.argmin([abs(x - lat) for x in c_lats]))
        lo = int(np.argmin([abs(x - lon) for x in c_lons]))
        return round_opt(safe_mean(c_arr[:, li, lo]), 3)

    grid_rows = []
    for li, lat in enumerate(lats):
        for lo, lon in enumerate(lons):
            sst = safe_mean(t_arr[:, li, lo])
            if sst is None:
                continue  # land cell
            sal = safe_mean(s_arr[:, li, lo]) if li < s_arr.shape[1] and lo < s_arr.shape[2] else None
            u = safe_mean(u_arr[:, li, lo]) if li < u_arr.shape[1] and lo < u_arr.shape[2] else None
            v = safe_mean(v_arr[:, li, lo]) if li < v_arr.shape[1] and lo < v_arr.shape[2] else None
            spd = math.hypot(u, v) if (u is not None and v is not None) else None
            ssh = safe_mean(z_arr[:, li, lo]) if li < z_arr.shape[1] and lo < z_arr.shape[2] else None
            chl = nearest_chl(lat, lon)
            grid_rows.append({
                "lat": round(lat, 4),
                "lon": round(lon, 4),
                "sst_c": round_opt(sst, 2),
                "salinity_psu": round_opt(sal, 2),
                "current_u_ms": round_opt(u, 3),
                "current_v_ms": round_opt(v, 3),
                "current_speed_ms": round_opt(spd, 3),
                "ssh_m": round_opt(ssh, 3),
                "chlorophyll_mg_m3": chl,
            })

    out_json = RAW_DIR / "ocean_2025.json"
    out_json.write_text(
        json.dumps({"datasets": {"thetao": thetao_id, "so": so_id, "cur": cur_id, "zos": zos_id, "chl": chl_id}, "monthly": monthly_rows, "grid": grid_rows}, indent=2),
        encoding="utf-8",
    )
    print(f"Saved cache {out_json}: {len(monthly_rows)} monthly rows, {len(grid_rows)} ocean grid cells.")

    conn = psycopg2.connect(DB_URL)
    conn.autocommit = False
    try:
        with conn.cursor() as cur:
            cur.execute("""
                CREATE TABLE IF NOT EXISTS ocean_monthly (
                    id SERIAL PRIMARY KEY,
                    year INTEGER NOT NULL,
                    month INTEGER NOT NULL,
                    sst_c DOUBLE PRECISION,
                    salinity_psu DOUBLE PRECISION,
                    current_u_ms DOUBLE PRECISION,
                    current_v_ms DOUBLE PRECISION,
                    current_speed_ms DOUBLE PRECISION,
                    ssh_m DOUBLE PRECISION,
                    chlorophyll_mg_m3 DOUBLE PRECISION,
                    source TEXT NOT NULL DEFAULT 'Copernicus Marine Service (0.083° Physics + 0.25° BGC)',
                    UNIQUE (year, month)
                );
                CREATE TABLE IF NOT EXISTS ocean_grid (
                    id SERIAL PRIMARY KEY,
                    cell_lat DOUBLE PRECISION NOT NULL,
                    cell_lng DOUBLE PRECISION NOT NULL,
                    sst_c DOUBLE PRECISION,
                    salinity_psu DOUBLE PRECISION,
                    current_u_ms DOUBLE PRECISION,
                    current_v_ms DOUBLE PRECISION,
                    current_speed_ms DOUBLE PRECISION,
                    ssh_m DOUBLE PRECISION,
                    chlorophyll_mg_m3 DOUBLE PRECISION,
                    in_province_sea BOOLEAN DEFAULT FALSE,
                    period TEXT NOT NULL DEFAULT '2025',
                    source TEXT NOT NULL DEFAULT 'Copernicus Marine Service (0.083°)',
                    geom GEOMETRY(Polygon, 4326) NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_ocean_grid_geom ON ocean_grid USING GIST (geom);
                TRUNCATE ocean_monthly RESTART IDENTITY;
                TRUNCATE ocean_grid RESTART IDENTITY;
            """)

            for r in monthly_rows:
                cur.execute(
                    """
                    INSERT INTO ocean_monthly
                        (year, month, sst_c, salinity_psu, current_u_ms, current_v_ms, current_speed_ms, ssh_m, chlorophyll_mg_m3)
                    VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)
                    ON CONFLICT (year, month) DO UPDATE SET
                        sst_c = EXCLUDED.sst_c, salinity_psu = EXCLUDED.salinity_psu,
                        current_u_ms = EXCLUDED.current_u_ms, current_v_ms = EXCLUDED.current_v_ms,
                        current_speed_ms = EXCLUDED.current_speed_ms, ssh_m = EXCLUDED.ssh_m,
                        chlorophyll_mg_m3 = EXCLUDED.chlorophyll_mg_m3;
                    """,
                    (r["year"], r["month"], r["sst_c"], r["salinity_psu"], r["current_u_ms"], r["current_v_ms"], r["current_speed_ms"], r["ssh_m"], r["chlorophyll_mg_m3"]),
                )

            half = 0.083333 / 2.0
            for g in grid_rows:
                cur.execute(
                    """
                    WITH p AS (SELECT geom FROM provinces LIMIT 1),
                         env AS (SELECT ST_MakeEnvelope(%s, %s, %s, %s, 4326) AS geom)
                    INSERT INTO ocean_grid
                        (cell_lat, cell_lng, sst_c, salinity_psu, current_u_ms, current_v_ms, current_speed_ms, ssh_m, chlorophyll_mg_m3, in_province_sea, geom)
                    SELECT %s, %s, %s, %s, %s, %s, %s, %s, %s,
                           ST_Intersects(p.geom, ST_SetSRID(ST_MakePoint(%s, %s), 4326)),
                           env.geom
                    FROM p, env;
                    """,
                    (
                        g["lon"] - half, g["lat"] - half, g["lon"] + half, g["lat"] + half,
                        g["lat"], g["lon"], g["sst_c"], g["salinity_psu"], g["current_u_ms"], g["current_v_ms"],
                        g["current_speed_ms"], g["ssh_m"], g["chlorophyll_mg_m3"], g["lon"], g["lat"],
                    ),
                )

            cur.execute("""
                COMMENT ON TABLE ocean_monthly IS 'Chỉ số hải dương học 12 tháng năm 2025 (SST, độ mặn PSU, dòng chảy, mực nước, Chlorophyll-a từ Copernicus Marine)';
                COMMENT ON TABLE ocean_grid IS 'Lưới 0.083° (~9 km) hải dương học trung bình năm 2025 vùng biển Ninh Bình – Vịnh Bắc Bộ (Copernicus Marine)';
            """)
        conn.commit()
        print("SUCCESS! Monthly summary:", json.dumps(monthly_rows[:3], ensure_ascii=False))
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


if __name__ == "__main__":
    main()
