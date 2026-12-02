/**
 * Tankerkönig's answer (`creativecommons.tankerkoenig.de/json/list.php`), as
 * its documentation shows it: Germany's stations with the prices they report
 * to the Markttransparenzstelle (MTS-K). A fuel a station does not sell is
 * `false` or `null`.
 */
export interface TankerkoenigStation {
  id: string;
  name: string;
  brand: string | null;
  street?: string | null;
  houseNumber?: string | null;
  postCode?: number | string | null;
  place?: string | null;
  lat: number;
  lng: number;
  dist?: number;
  diesel?: number | false | null;
  e5?: number | false | null;
  e10?: number | false | null;
  /** Present when the list is asked for one fuel (`type=diesel`…). */
  price?: number | false | null;
  isOpen?: boolean;
}

export interface TankerkoenigList {
  ok: boolean;
  message?: string;
  stations?: TankerkoenigStation[];
}
