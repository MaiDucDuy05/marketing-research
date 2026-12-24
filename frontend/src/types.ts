export type LayerKey =
  | 'province'
  | 'wards'
  | 'population'
  | 'rwiPoints'
  | 'roads'
  | 'pois'
  | 'companies'
  | 'landUse'
  | 'connectivity'
  | 'nightlights'
  | 'cellTowers';

export type PopulationMetric =
  | 'population'
  | 'population_density'
  | 'rwi_mean'
  | 'digital_score'
  | 'pop_growth_25_30_pct'
  | 'lc_built_pct'
  | 'ntl_mean_2025'
  | 'ntl_growth_22_25_pct';
export type BasemapStyle = 'osm-bright' | 'carto' | 'tomtom-night';

export interface LayerVisibility {
  province: boolean;
  wards: boolean;
  population: boolean;
  rwiPoints: boolean;
  roads: boolean;
  pois: boolean;
  companies: boolean;
  landUse: boolean;
  connectivity: boolean;
  nightlights: boolean;
  cellTowers: boolean;
}

export interface Map3DSettings {
  enabled: boolean;
  buildings: boolean;
  populationExtrusion: boolean;
  terrain: boolean;
  pitch: number;
  extrusionScale: number;
}

export interface WardProps {
  osm_id: number;
  name: string;
  name_en: string;
  unit_type: string;
  population: number;
  area_km2: number;
  population_density: number;
  pop_source: string;
  poi_count: number;
  overture_poi_count?: number;
  company_count: number;
  road_count: number;
  rwi_mean?: number | null;
  rwi_min?: number | null;
  rwi_max?: number | null;
  rwi_count?: number;
  pop_men?: number | null;
  pop_women?: number | null;
  pop_children_0_5?: number | null;
  pop_youth_15_24?: number | null;
  pop_elderly_60p?: number | null;
  pop_women_15_49?: number | null;
  demo_source?: string | null;
  mobile_dl_mbps?: number | null;
  mobile_ul_mbps?: number | null;
  mobile_lat_ms?: number | null;
  mobile_tests?: number;
  fixed_dl_mbps?: number | null;
  fixed_ul_mbps?: number | null;
  fixed_lat_ms?: number | null;
  fixed_tests?: number;
  digital_score?: number | null;
  wp_pop_2020?: number | null;
  wp_pop_2025?: number | null;
  wp_pop_2030?: number | null;
  pop_growth_20_25_pct?: number | null;
  pop_growth_25_30_pct?: number | null;
  industrial_area_ha?: number | null;
  commercial_area_ha?: number | null;
  industrial_zone_count?: number;
  lc_built_pct?: number | null;
  lc_crop_pct?: number | null;
  lc_tree_pct?: number | null;
  lc_water_pct?: number | null;
  lc_grass_pct?: number | null;
  lc_wetland_pct?: number | null;
  ntl_mean_2022?: number | null;
  ntl_mean_2025?: number | null;
  ntl_sum_2025?: number | null;
  ntl_max_2025?: number | null;
  ntl_growth_22_25_pct?: number | null;
  cell_tower_count?: number;
  cell_lte_count?: number;
  cell_samples?: number;
  poi_per_10k: number;
  company_per_10k: number;
}

export interface SummaryData {
  totals: {
    total_wards: number;
    total_population: string | number;
    total_area_km2: string | number;
    total_roads: number;
    total_pois: number;
    total_pois_overture?: number;
    total_companies: number;
    total_buildings?: number;
    total_buildings_google_25d?: number;
    total_rwi_points?: number;
    avg_rwi?: string | number | null;
    total_connectivity_tiles?: number;
    avg_digital_score?: string | number | null;
    total_industrial_zones?: number;
    total_industrial_ha?: string | number | null;
    total_ntl_cells?: number;
    avg_ntl_2025?: string | number | null;
    ntl_growth_pct?: string | number | null;
    total_cell_towers?: number;
  };
  demographics?: {
    men: string | number;
    women: string | number;
    children_0_5: string | number;
    youth_15_24: string | number;
    elderly_60p: string | number;
    women_15_49: string | number;
  };
  poi_categories: Array<{ category: string; count: number }>;
  company_industries: Array<{ industry: string; count: number }>;
  top_population_wards: Array<{
    osm_id: number;
    name: string;
    unit_type: string;
    population: number;
    area_km2: number;
    population_density: number;
    poi_count: number;
    company_count: number;
    rwi_mean?: number | null;
  }>;
  top_wealth_wards?: Array<{
    osm_id: number;
    name: string;
    unit_type: string;
    population: number;
    area_km2: number;
    poi_count: number;
    company_count: number;
    rwi_mean: number;
    rwi_count: number;
  }>;
  underserved_opportunity_wards: Array<{
    osm_id: number;
    name: string;
    unit_type: string;
    population: number;
    area_km2: number;
    poi_count: number;
    company_count: number;
    rwi_mean?: number | null;
    poi_per_10k: number;
  }>;
}

export interface WardAnalytics {
  ward: WardProps;
  poi_breakdown: Array<{ category: string; count: number }>;
  company_breakdown: Array<{ industry: string; count: number }>;
  sample_companies: Array<{
    id: number;
    tax_code: string | null;
    name: string;
    address: string | null;
    industry: string;
    industry_detail: string | null;
    phone: string | null;
    website: string | null;
    source?: string | null;
  }>;
}

export interface ChartsData {
  wards: Array<
    WardProps & {
      road_per_km2: number;
    }
  >;
  rwi_histogram: Array<{ bin_start: number; bin_end: number; count: number }>;
  road_classes: Array<{ road_class: string; count: number }>;
  road_quality: {
    total: number;
    with_name: number;
    with_surface: number;
    with_maxspeed: number;
    with_lanes: number;
  };
  urban_rural: Array<{
    unit_type: string;
    ward_count: number;
    population: string | number;
    area_km2: number;
    poi_count: number;
    company_count: number;
    road_count: number;
    avg_rwi: number;
  }>;
  poi_categories: Array<{ category: string; count: number }>;
  poi_sources: Array<{ source: string; count: number }>;
  poi_by_ward_category: Array<{ ward_osm_id: string | number; category: string; count: number }>;
  company_industries: Array<{ industry: string; count: number }>;
  company_sources: Array<{ source: string; count: number }>;
  top_company_wards: Array<{
    osm_id: number;
    name: string;
    unit_type: string;
    population: number;
    company_count: number;
    poi_count: number;
    rwi_mean: number | null;
  }>;
  demographics: {
    total: string | number;
    men: string | number;
    women: string | number;
    children_0_5: string | number;
    youth_15_24: string | number;
    elderly_60p: string | number;
    women_15_49: string | number;
  };
  buildings: {
    total: number;
    google_25d: number;
    avg_height: number;
  };
  connectivity_summary?: Array<{
    service_type: 'mobile' | 'fixed';
    tiles: number;
    total_tests: number;
    total_devices: number;
    weighted_dl_mbps: number;
    weighted_ul_mbps: number;
    avg_lat_ms: number;
  }>;
  land_use_summary?: Array<{
    zone_class: string;
    subtype: string;
    count: number;
    total_ha: number;
  }>;
  climate_monthly?: Array<{
    hub_name: string;
    year: number;
    month: number;
    temp_avg_c: number;
    temp_max_c: number;
    precip_mm: number;
    rainy_days: number;
    wind_max_kmh: number;
  }>;
  worldpop_growth_totals?: {
    pop_2020: string | number;
    pop_2025: string | number;
    pop_2030: string | number;
  };
  worldcover_avg?: {
    built_pct: number;
    crop_pct: number;
    tree_pct: number;
    water_pct: number;
    grass_pct: number;
    wetland_pct: number;
  };
  nightlights_summary?: {
    grid_cells: number;
    avg_2022: number;
    avg_2025: number;
    sum_2022: number;
    sum_2025: number;
    peak_2025: number;
    growth_pct: number;
  };
  cell_summary?: {
    by_carrier: Array<{ carrier: string; towers: number; lte_5g: number; samples: number }>;
    by_radio: Array<{ radio: string; towers: number }>;
    total_towers: number;
    total_samples: number;
  };
}

export interface ChatStatus {
  mode: 'bedrock' | 'gemini' | 'openai' | 'local';
  model: string;
}

export interface ChatMapAction {
  type:
    | 'fly_to'
    | 'fly_to_preset'
    | 'fit_bounds'
    | 'set_layers'
    | 'set_metric'
    | 'set_poi_category'
    | 'set_company_industry'
    | 'set_3d'
    | 'set_basemap'
    | 'clear_overlays';
  lng?: number;
  lat?: number;
  zoom?: number;
  ward_osm_id?: number;
  preset?: 'province' | 'hoalu' | 'namdinh' | 'phuly' | 'trangan';
  bounds?: [[number, number], [number, number]];
  layers?: Partial<LayerVisibility>;
  metric?: PopulationMetric;
  category?: string;
  industry?: string;
  settings?: Partial<Map3DSettings>;
  basemap?: BasemapStyle;
}

export interface ChatOverlay {
  kind: 'catchment' | 'distance';
  label: string;
  center?: { name: string; lng: number; lat: number };
  radius_km?: number;
  origin?: { name: string; lng: number; lat: number };
  destination?: { name: string; lng: number; lat: number };
  geometry: any;
}

export interface ChatChartSeries {
  key: string;
  label: string;
  color?: string;
  kind?: 'bar' | 'line' | 'area';
}

export interface ChatChartSpec {
  id: string;
  chart_type:
    | 'bar'
    | 'horizontal_bar'
    | 'line'
    | 'area'
    | 'pie'
    | 'scatter'
    | 'composed'
    | 'radar';
  title: string;
  subtitle?: string;
  x_key: string;
  unit?: string;
  series: ChatChartSeries[];
  data: Array<Record<string, any>>;
  insight?: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode?: 'bedrock' | 'gemini' | 'openai' | 'local';
  toolTrace?: Array<{ name: string; args?: any }>;
  mapActions?: ChatMapAction[];
  overlays?: ChatOverlay[];
  charts?: ChatChartSpec[];
  ts: number;
}
