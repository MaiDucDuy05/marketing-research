export type LayerKey =
  | 'province'
  | 'wards'
  | 'population'
  | 'roads'
  | 'pois'
  | 'companies';

export interface LayerVisibility {
  province: boolean;
  wards: boolean;
  population: boolean;
  roads: boolean;
  pois: boolean;
  companies: boolean;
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
  company_count: number;
  road_count: number;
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
    total_companies: number;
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
  }>;
  underserved_opportunity_wards: Array<{
    osm_id: number;
    name: string;
    unit_type: string;
    population: number;
    area_km2: number;
    poi_count: number;
    company_count: number;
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
  }>;
}
