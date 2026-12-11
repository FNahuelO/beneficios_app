import { NextRequest, NextResponse } from 'next/server'
import { DebitMedio } from '@prisma/client'
import type { Pagos360WebhookPayload } from '@/lib/pagos360/types'
import {
  handleAdhesionCanceled,
  handleAdhesionSigned,
  handleDebitPaid,
  handleDebitRejected,
} from '@/lib/subscriptions'

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as Pagos360WebhookPayload
    const entityId = Number(body.entity_id)
    const type = String(body.type || '').toLowerCase()
    const entityName = String(body.entity_name || '').toLowerCase()

    if (!entityId || Number.isNaN(entityId)) {
      return NextResponse.json({ error: 'entity_id inválido' }, { status: 400 })
    }

    console.log('Webhook Pagos360:', { entityName, type, entityId })

    if (entityName === 'card_adhesion') {
      if (type === 'signed') {
        await handleAdhesionSigned({ medio: DebitMedio.TARJETA, adhesionId: entityId })
      } else if (type === 'canceled') {
        await handleAdhesionCanceled({ medio: DebitMedio.TARJETA, adhesionId: entityId })
      }
    }

    if (entityName === 'adhesion') {
      if (type === 'signed') {
        await handleAdhesionSigned({ medio: DebitMedio.CBU, adhesionId: entityId })
      } else if (type === 'canceled') {
        await handleAdhesionCanceled({ medio: DebitMedio.CBU, adhesionId: entityId })
      }
    }

    if (entityName === 'card_debit_request') {
      if (type === 'paid') {
        await handleDebitPaid({ medio: DebitMedio.TARJETA, debitRequestId: entityId })
      } else if (type === 'rejected') {
        await handleDebitRejected({ medio: DebitMedio.TARJETA, debitRequestId: entityId })
      }
    }

    if (entityName === 'debit_request') {
      if (type === 'paid') {
        await handleDebitPaid({ medio: DebitMedio.CBU, debitRequestId: entityId })
      } else if (type === 'rejected') {
        await handleDebitRejected({ medio: DebitMedio.CBU, debitRequestId: entityId })
      }
    }

    return NextResponse.json({ received: true })
  } catch (error) {
    console.error('Error procesando webhook Pagos360:', error)
    // Respondemos 200 para evitar reintentos infinitos por bugs internos;
    // Pagos360 reintenta en 5xx. Logueamos para depurar.
    return NextResponse.json({ received: true, warning: 'processed_with_error' }, { status: 200 })
  }
}
