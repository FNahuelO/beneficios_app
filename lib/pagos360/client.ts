import {
  CardAdhesion,
  CardDebitRequest,
  CbuAdhesion,
  CbuDebitRequest,
  Pagos360Env,
  Pagos360Error,
  PaymentRequest,
} from './types'

export { Pagos360Error }

function getBaseUrl(env: Pagos360Env = getEnv()): string {
  return env === 'production' ? 'https://api.pagos360.com' : 'https://api.sandbox.pagos360.com'
}

function getEnv(): Pagos360Env {
  const value = (process.env.PAGOS360_ENV || 'sandbox').toLowerCase()
  return value === 'production' ? 'production' : 'sandbox'
}

function getApiKey(): string {
  const key = process.env.PAGOS360_API_KEY
  if (!key) {
    throw new Error('Falta configurar PAGOS360_API_KEY')
  }
  return key
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${getBaseUrl()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${getApiKey()}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(init?.headers || {}),
    },
    cache: 'no-store',
  })

  const text = await response.text()
  let body: unknown = null
  if (text) {
    try {
      body = JSON.parse(text)
    } catch {
      body = text
    }
  }

  if (!response.ok) {
    throw new Pagos360Error(
      `Pagos360 ${response.status}: ${typeof body === 'string' ? body : JSON.stringify(body)}`,
      response.status,
      body
    )
  }

  return body as T
}

export function isPagos360Configured(): boolean {
  return Boolean(process.env.PAGOS360_API_KEY)
}

export async function createPaymentRequest(input: {
  description: string
  firstDueDate: string
  firstTotal: number
  payerName: string
  payerEmail?: string
  externalReference?: string
  backUrlSuccess?: string
  backUrlPending?: string
  backUrlRejected?: string
  excludedChannels?: string[]
  metadata?: Record<string, unknown>
}): Promise<PaymentRequest> {
  return request<PaymentRequest>('/payment-request', {
    method: 'POST',
    body: JSON.stringify({
      payment_request: {
        description: input.description.slice(0, 500),
        first_due_date: input.firstDueDate,
        first_total: Number(input.firstTotal.toFixed(2)),
        payer_name: input.payerName.slice(0, 255),
        payer_email: input.payerEmail?.slice(0, 255),
        external_reference: input.externalReference?.slice(0, 255),
        back_url_success: input.backUrlSuccess?.slice(0, 255),
        back_url_pending: input.backUrlPending?.slice(0, 255),
        back_url_rejected: input.backUrlRejected?.slice(0, 255),
        excluded_channels: input.excludedChannels,
        metadata: input.metadata,
      },
    }),
  })
}

export async function getPaymentRequest(id: number): Promise<PaymentRequest> {
  return request<PaymentRequest>(`/payment-request/${id}`)
}

export async function createCardAdhesion(input: {
  adhesionHolderName: string
  email: string
  description: string
  externalReference: string
  cardNumber: string
  cardHolderName: string
  metadata?: Record<string, unknown>
}): Promise<CardAdhesion> {
  return request<CardAdhesion>('/card-adhesion', {
    method: 'POST',
    body: JSON.stringify({
      card_adhesion: {
        adhesion_holder_name: input.adhesionHolderName.slice(0, 50),
        email: input.email.slice(0, 255),
        description: input.description.slice(0, 255),
        external_reference: input.externalReference.slice(0, 255),
        card_number: input.cardNumber.replace(/\s/g, ''),
        card_holder_name: input.cardHolderName.slice(0, 255),
        metadata: input.metadata,
      },
    }),
  })
}

export async function createCbuAdhesion(input: {
  adhesionHolderName: string
  email: string
  description: string
  shortDescription: string
  externalReference: string
  cbuNumber: string
  cbuHolderIdNumber: number
  cbuHolderName: string
  metadata?: Record<string, unknown>
}): Promise<CbuAdhesion> {
  return request<CbuAdhesion>('/adhesion', {
    method: 'POST',
    body: JSON.stringify({
      adhesion: {
        adhesion_holder_name: input.adhesionHolderName.slice(0, 50),
        email: input.email.slice(0, 255),
        description: input.description.slice(0, 255),
        short_description: input.shortDescription.slice(0, 10),
        external_reference: input.externalReference.slice(0, 255),
        cbu_number: input.cbuNumber.replace(/\s/g, ''),
        cbu_holder_id_number: input.cbuHolderIdNumber,
        cbu_holder_name: input.cbuHolderName.slice(0, 255),
        metadata: input.metadata,
      },
    }),
  })
}

export async function getCardAdhesion(id: number): Promise<CardAdhesion> {
  return request<CardAdhesion>(`/card-adhesion/${id}`)
}

export async function getCbuAdhesion(id: number): Promise<CbuAdhesion> {
  return request<CbuAdhesion>(`/adhesion/${id}`)
}

export async function createCardDebitRequest(input: {
  cardAdhesionId: number
  month: number
  year: number
  amount: number
  description?: string
  metadata?: Record<string, unknown>
}): Promise<CardDebitRequest> {
  return request<CardDebitRequest>('/card-debit-request', {
    method: 'POST',
    body: JSON.stringify({
      card_debit_request: {
        card_adhesion_id: input.cardAdhesionId,
        month: input.month,
        year: input.year,
        amount: Number(input.amount.toFixed(2)),
        description: input.description?.slice(0, 255),
        metadata: input.metadata,
      },
    }),
  })
}

export async function createCbuDebitRequest(input: {
  adhesionId: number
  firstDueDate: string // dd-mm-yyyy
  firstTotal: number
  description?: string
  metadata?: Record<string, unknown>
}): Promise<CbuDebitRequest> {
  return request<CbuDebitRequest>('/debit-request', {
    method: 'POST',
    body: JSON.stringify({
      debit_request: {
        adhesion_id: input.adhesionId,
        first_due_date: input.firstDueDate,
        first_total: Number(input.firstTotal.toFixed(2)),
        description: input.description?.slice(0, 255),
        metadata: input.metadata,
      },
    }),
  })
}

export async function getCardDebitRequest(id: number): Promise<CardDebitRequest> {
  return request<CardDebitRequest>(`/card-debit-request/${id}`)
}

export async function getCbuDebitRequest(id: number): Promise<CbuDebitRequest> {
  return request<CbuDebitRequest>(`/debit-request/${id}`)
}

export async function resendCardSignatureRequest(email: string, entityId: number) {
  return request<{ status_code: number; message: string }>('/card-adhesion/send-signature-request', {
    method: 'POST',
    body: JSON.stringify({
      send_signature: {
        email,
        entity_id: entityId,
      },
    }),
  })
}

export async function resendCbuSignatureRequest(email: string, entityId: number) {
  return request<{ status_code: number; message: string }>('/adhesion/send-signature-request', {
    method: 'POST',
    body: JSON.stringify({
      send_signature: {
        email,
        entity_id: entityId,
      },
    }),
  })
}

export function maskCbu(cbu: string): string {
  const cleaned = cbu.replace(/\s/g, '')
  if (cleaned.length < 4) return '****'
  return `************${cleaned.slice(-4)}`
}

export function formatDueDate(date: Date): string {
  const dd = String(date.getDate()).padStart(2, '0')
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const yyyy = date.getFullYear()
  return `${dd}-${mm}-${yyyy}`
}

/** Pagos360: mínimo ~72hs hábiles para first_due_date de débitos CBU. */
export async function getNextBusinessDay(from: Date, days = 3): Promise<Date> {
  const result = await request<string>('/validator/next-business-day', {
    method: 'POST',
    body: JSON.stringify({
      next_business_day: {
        date: formatDueDate(from),
        days,
      },
    }),
  })

  const parsed = new Date(result)
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Fecha hábil inválida desde Pagos360: ${result}`)
  }
  return parsed
}
