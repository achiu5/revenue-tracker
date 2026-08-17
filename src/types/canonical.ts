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
  charge_status: 'Charged' | 'Not Charged' | 'Unknown';
  recovered_amount: number | null;
  outstanding_loss: number | null;
  source_file: string;
}

