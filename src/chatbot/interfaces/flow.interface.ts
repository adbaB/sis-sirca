export interface FlowEncryptedRequest {
  readonly encrypted_aes_key: string;
  readonly encrypted_flow_data: string;
  readonly initial_vector: string;
}

export interface FlowDecryptedPayload {
  readonly action?: string;
  readonly screen?: string;
  readonly data?: Record<string, unknown>;
}

export interface FlowResponse {
  readonly screen: string;
  readonly data: Record<string, unknown>;
}

export interface FetchInvoicesData {
  readonly doc_type: string;
  readonly doc_number: string;
  readonly action?: string;
}

export interface FetchPaymentData {
  readonly selected_invoices: string[];
  readonly payment_method: string;
  readonly doc_type?: string;
  readonly doc_number?: string;
  readonly action?: string;
}

export interface FetchConsultationAffiliatesData {
  readonly doc_type: string;
  readonly doc_number: string;
  readonly action?: string;
}

export interface FetchConsultationSpecialtiesData {
  readonly contract_person_id: string;
  readonly doc_type?: string;
  readonly doc_number?: string;
  readonly action?: string;
}

export interface FetchConsultationDoctorsData {
  readonly contract_person_id: string;
  readonly person_id?: string;
  readonly specialty: string;
  readonly action?: string;
}

export interface FetchConsultationDatesData {
  readonly flow_mode?: 'book' | 'reschedule';
  readonly eventuality_id?: string;
  readonly contract_person_id: string;
  readonly person_id: string;
  readonly doctor_id: string;
  readonly action?: string;
}

export interface FetchConsultationSlotsData {
  readonly flow_mode?: 'book' | 'reschedule';
  readonly eventuality_id?: string;
  readonly contract_person_id: string;
  readonly person_id: string;
  readonly doctor_id: string;
  readonly consultation_date: string;
  readonly action?: string;
}

export interface ConsultationFlowCompletionData {
  readonly flow_kind?: string;
  readonly flow_mode?: 'book' | 'reschedule';
  readonly eventuality_id?: string;
  readonly contract_person_id?: string;
  readonly person_id?: string;
  readonly doctor_id?: string;
  readonly slot_iso?: string;
  readonly notes?: string;
}
