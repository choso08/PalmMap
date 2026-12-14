/**
 * The answers of the open fuel price services of France, Austria, Slovenia and
 * Croatia, as probed in December 2026 (`sondar: fuel_shapes`, `fuel_details`,
 * `fuel_eu_check`). Only the fields the app reads.
 */

/** France, data.economie.gouv.fr (Opendatasoft explore v2.1). */
export interface FranceRecord {
  id: number;
  geom: { lon: number; lat: number } | null;
  adresse?: string | null;
  ville?: string | null;
  gazole_prix?: number | null;
  gazole_maj?: string | null;
  sp95_prix?: number | null;
  sp95_maj?: string | null;
  e10_prix?: number | null;
  e10_maj?: string | null;
  sp98_prix?: number | null;
  sp98_maj?: string | null;
  gplc_prix?: number | null;
  gplc_maj?: string | null;
  e85_prix?: number | null;
  e85_maj?: string | null;
}

export interface FranceRecords {
  total_count: number;
  results: FranceRecord[];
}

/** Austria, E-Control's Spritpreisrechner. */
export interface EControlStation {
  id: number;
  name: string;
  location: { address?: string; postalCode?: string; city?: string; latitude: number; longitude: number };
  open?: boolean;
  distance?: number;
  /** Empty for all but the cheapest few around the point (the law's design). */
  prices: { fuelType: 'DIE' | 'SUP' | 'GAS'; amount: number; label: string }[];
}

/** Slovenia, goriva.si. */
export interface GorivaStation {
  pk: number;
  franchise: number;
  name: string;
  address: string;
  lat: number;
  lng: number;
  /** Keys "95", "dizel", "98", "100", "dizel-premium", "avtoplin-lpg", "hvo", "cng", "lng", "KOEL". */
  prices: Record<string, number | null>;
  distance: number;
}

export interface GorivaPage {
  count: number;
  next: string | null;
  results: GorivaStation[];
}

/** Croatia, mzoe-gor.hr's whole-country file (gzip, no Content-Encoding). */
export interface MzoeFile {
  postajas: {
    id: number;
    naziv: string;
    adresa: string;
    mjesto: string;
    obveznik_id: number;
    /** Swapped in the file: `long` is the latitude, `lat` the longitude. */
    long: string;
    lat: string;
    cjenici: { gorivo_id: number; cijena: number }[];
  }[];
  /** Each brand's fuel, with its kind (`vrsta_goriva_id`). */
  gorivos: { id: number; naziv: string; obveznik_id: number; vrsta_goriva_id: number | null }[];
  obvezniks: { id: number; naziv: string }[];
}
