/**
 * Open Charge Map's answer (`api.openchargemap.io/v3/poi`, `compact=false`,
 * `verbose=false`: empty fields left out), as its API reference describes it.
 */
export interface OcmConnection {
  ConnectionType?: { Title?: string | null } | null;
  PowerKW?: number | null;
  Quantity?: number | null;
}

export interface OcmPoi {
  ID: number;
  UsageCost?: string | null;
  OperatorInfo?: { Title?: string | null } | null;
  StatusType?: { IsOperational?: boolean | null } | null;
  AddressInfo: {
    Title?: string | null;
    Latitude: number;
    Longitude: number;
  };
  Connections?: OcmConnection[] | null;
}
