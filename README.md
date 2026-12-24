# Hệ thống Market Research Tỉnh Ninh Bình (WeMap SDK + PostGIS + MVT)

Hệ thống nghiên cứu thị trường địa lý (Geo-Market Research) cho **Tỉnh Ninh Bình** (theo cấu trúc 34 tỉnh thành Việt Nam sau sắp xếp năm 2025, sáp nhập Ninh Bình, Hà Nam, Nam Định gồm **129 đơn vị hành chính cấp xã**: 32 phường, 97 xã theo Nghị quyết 1674/NQ-UBTVQH15).

## 1. 6 Lớp dữ liệu tích hợp

| STT | Lớp dữ liệu | Nguồn dữ liệu | Lưu trữ & Hiển thị |
|---|---|---|---|
| 1 | **Địa giới hành chính tỉnh Ninh Bình** | OpenStreetMap (`vietnam-261214.osm.pbf`, relation `1900963`) | PostGIS (`provinces`) -> GeoJSON trên WeMap SDK |
| 2 | **Các xã / phường (129 đơn vị)** | OpenStreetMap (`admin_level=6`: 32 phường, 97 xã) | PostGIS (`wards`) -> GeoJSON + nhãn trên WeMap SDK |
| 3 | **Hệ thống đường phố, ngõ ngách** | OSM (`highway=*`) + Overture Maps `transportation` (`2026-12-16.0`) — **100.985** đoạn (`6.017` có tên, `4.315` `surface`, `1.542` `maxspeed`) | PostGIS (`roads`) -> Vector Tiles (`MVT`) theo mức zoom |
| 4 | **Hệ thống PoI địa bàn** | OSM + Overture Maps `places` (`2026-12-16.0`) — **32.824** điểm (`28.600` Overture, `23.843` SĐT, `28.886` địa chỉ) | PostGIS (`pois`) -> Vector Tiles (`MVT`) phân màu theo nhóm |
| 5 | **Dân số, Nhân khẩu học & Sức mua** | OSM/Wikipedia (NQ 1674: **4.412.183** người) + **WorldPop 100m** (36 dải tuổi × giới tính) + **Meta RWI** (`719` điểm lưới 2,4 km) | PostGIS (`wards`, `rwi_grid`) -> Choropleth 2D/3D + lưới điểm RWI |
| 6 | **Các công ty trong tỉnh (có tọa độ)** | Overture Maps (`1.348`) + `dulichninhbinh.com.vn` WeMap Geocoding v2 (`25`) + OSM (`23`) — **1.396** đơn vị (`1.186` SĐT, `575` website) | PostGIS (`companies`) -> GeoJSON Clustering & lọc ngành |
| 7 | **Khối nhà 3D (chế độ 3D)** | Microsoft Global ML Building Footprints (`2026-02-03`, **1.390.665** công trình) + **Google Open Buildings 2.5D Temporal** (`2023_06_30`, **924.441** chiều cao vệ tinh thật) + Terrarium DEM | PostGIS (`buildings`) -> Vector Tiles (`MVT`) + `fill-extrusion` trên WeMap SDK |

## 2. Cấu trúc thư mục

- `data-pipeline/`: Script Node.js trích xuất OSM PBF, làm giàu dân số, xử lý doanh nghiệp và nạp vào PostGIS.
- `db/init.sql`: Schema PostgreSQL + PostGIS và các index `GIST` (bao gồm `EPSG:3857` cho `ST_AsMVT`).
- `backend/`: Express REST API & Vector Tile Server (`ST_AsMVT`).
- `frontend/`: React + TypeScript + Vite + `wemap-gl-js`.
- `docker-compose.yml`: Khởi chạy trọn bộ PostGIS, Backend và Frontend.

## 3. Hướng dẫn chạy hệ thống

### Bước 1: Cấu hình WeMap Access Token
Mở file `.env` ở thư mục gốc và điền `VITE_WEMAP_TOKEN=<token_của_bạn>`.

### Bước 2: Khởi động PostgreSQL + PostGIS và nạp dữ liệu
```bash
docker compose up -d postgres
cd data-pipeline
node load-postgis.mjs
```

### Bước 3: Chạy Backend & Frontend
**Cách A (Chạy toàn bộ qua Docker):**
```bash
docker compose up -d --build
```
- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:4000/api/health`

**Cách B (Chạy dev local cho Backend & Frontend):**
```bash
# Terminal 1
cd backend && npm start

# Terminal 2
cd frontend && npm run dev
```
