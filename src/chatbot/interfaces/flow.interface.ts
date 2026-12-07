export interface FlowEncryptedRequest {
  encrypted_aes_key: string;
  encrypted_flow_data: string;
  initial_vector: string;
}

export interface FlowDecryptedPayload {
  action?: string;
  screen?: string;
  data?: Record<string, unknown>;
}

export interface FlowResponse {
  screen: string;
  data: Record<string, unknown>;
}

export interface FetchInvoicesData {
  doc_type: string;
  doc_number: string;
  action?: string;
}

export interface FetchPaymentData {
  selected_invoices: string[];
  payment_method: string;
  doc_type?: string;
  doc_number?: string;
  action?: string;
}

export interface FetchConsultationAffiliatesData {
  doc_type: string;
  doc_number: string;
  action?: string;
}

export interface FetchConsultationDoctorsData {
  contract_person_id: string;
  specialty?: string;
  doc_type?: string;
  doc_number?: string;
  action?: string;
}

export interface FetchConsultationSlotsData {
  contract_person_id: string;
  person_id: string;
  doctor_id: string;
  consultation_date: string;
  action?: string;
}

export interface ConsultationFlowCompletionData {
  flow_kind?: string;
  contract_person_id?: string;
  person_id?: string;
  doctor_id?: string;
  slot_iso?: string;
  notes?: string;
}
