export interface CanonicalIncident {
  incident_id: string;
  incident_type: 'Hot Ticket' | 'Missed Parking';
  date: string | null;
  name: string | null;
  ticket_number: string | null;
  fosse_reservation_name: string | null;
  folio: string | null;
  rate: number | null;
  tax: number | null;
  total_amount: number | null;
  operational_status: 'Unresolved' | 'Found' | 'Gone' | 'Unknown';
  /**
   * 'No Charge Due' covers park-package stays, where parking was bundled into
   * the room rate. Nothing was owed, so it is neither recovered revenue nor
   * revenue at risk — counting it as either would distort the recovery rate.
   */
  charge_status: 'Charged' | 'Not Charged' | 'No Charge Due' | 'Unknown';
  recovered_amount: number | null;
  /**
   * Still open and still collectible — the number a manager can act on.
   * A 'Gone' incident carries $0 here; its amount sits in `lost_revenue`.
   */
  outstanding_loss: number | null;
  /**
   * Realized loss: the car was never matched and the charge was never posted.
   * Kept apart from `outstanding_loss` so unrecoverable months are not
   * reported as a live, workable backlog.
   */
  lost_revenue: number | null;
  source_file: string;
}

