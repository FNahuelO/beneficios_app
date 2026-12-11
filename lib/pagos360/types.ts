export type Pagos360Env = 'sandbox' | 'production'

export type Pagos360AdhesionState = 'pending_to_sign' | 'signed' | 'canceled' | string
export type Pagos360DebitState = 'pending' | 'paid' | 'rejected' | 'canceled' | 'reverted' | 'refunded' | string

export interface PaymentRequest {
  id: number
  type: string
  state: string
  created_at: string
  external_reference?: string
  payer_name: string
  description: string
  first_due_date: string
  first_total: number
  checkout_url: string
  metadata?: Record<string, unknown>
}

export interface CardAdhesion {
  id: number
  external_reference: string
  adhesion_holder_name: string
  email: string
  card_holder_name: string
  last_four_digits: string
  card: string
  description: string
  state: Pagos360AdhesionState
  created_at: string
  metadata?: Record<string, unknown>
}

export interface CbuAdhesion {
  id: number
  external_reference: string
  adhesion_holder_name: string
  email: string
  cbu_holder_name: string
  cbu_holder_id_number: number
  cbu_number: string
  bank: string
  description: string
  short_description: string
  state: Pagos360AdhesionState
  created_at: string
  metadata?: Record<string, unknown>
}

export interface CardDebitRequest {
  id: number
  type: string
  state: Pagos360DebitState
  created_at: string
  amount: number
  month: number
  year: number
  description?: string
  card_adhesion?: CardAdhesion
  metadata?: Record<string, unknown>
}

export interface CbuDebitRequest {
  id: number
  type: string
  state: Pagos360DebitState
  created_at: string
  first_due_date: string
  first_total: number
  description?: string
  adhesion?: CbuAdhesion
  metadata?: Record<string, unknown>
}

export interface Pagos360WebhookPayload {
  entity_name:
    | 'payment_request'
    | 'adhesion'
    | 'debit_request'
    | 'card_adhesion'
    | 'card_debit_request'
    | 'settlement'
    | string
  type: string
  entity_id: number | string
  payload?: {
    id?: string | number
    request_result_id?: string | number
    external_reference?: string
    [key: string]: unknown
  }
}

export class Pagos360Error extends Error {
  status: number
  body: unknown

  constructor(message: string, status: number, body: unknown) {
    super(message)
    this.name = 'Pagos360Error'
    this.status = status
    this.body = body
  }
}
