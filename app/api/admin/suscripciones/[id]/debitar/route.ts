import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { createDebitForSubscription, nextMonthPeriod } from '@/lib/subscriptions'
import { DebitMedio } from '@prisma/client'
import { isPagos360Configured } from '@/lib/pagos360/client'

export async function POST(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await auth()
    if (!session?.user || !['ADMIN', 'COORDINATOR'].includes(session.user.role)) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    }

    if (!isPagos360Configured()) {
      return NextResponse.json({ error: 'Pagos360 no configurado' }, { status: 503 })
    }

    const { id } = await params
    const subscription = await prisma.subscription.findUnique({ where: { id } })

    if (!subscription) {
      return NextResponse.json({ error: 'Suscripción no encontrada' }, { status: 404 })
    }

    const now = new Date()
    const charge = await createDebitForSubscription(subscription.id, {
      forcePeriod:
        subscription.medio === DebitMedio.TARJETA
          ? nextMonthPeriod(now)
          : { mes: now.getMonth() + 1, anio: now.getFullYear() },
      dueDate: now,
    })

    return NextResponse.json({ success: true, charge })
  } catch (error: any) {
    console.error('Error creando débito admin:', error)
    return NextResponse.json(
      { error: error?.message || 'Error al crear débito' },
      { status: 500 }
    )
  }
}
