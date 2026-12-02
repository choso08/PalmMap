/**
 * Mapillary's Graph API answers (`graph.mapillary.com`), the fields asked for
 * and as its API reference describes them.
 */
export interface MapillaryImage {
  id: string;
  thumb_2048_url?: string;
  thumb_1024_url?: string;
  thumb_256_url?: string;
  geometry?: { type: 'Point'; coordinates: [number, number] };
  computed_geometry?: { type: 'Point'; coordinates: [number, number] };
  /** ms since 1970 */
  captured_at?: number;
  is_pano?: boolean;
  compass_angle?: number;
  computed_compass_angle?: number;
  creator?: { username?: string; id?: string };
  sequence?: string;
}

export interface MapillaryList<T> {
  data?: T[];
}
