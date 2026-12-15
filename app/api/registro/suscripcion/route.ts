import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { getPaymentRequest, isPagos360Configured } from '@/lib/pagos360/client'
import { handleInitialPaymentPaid } from '@/lib/subscriptions'
import { SubscriptionStatus } from '@prisma/client'

export async function GET(request: NextRequest) {
  try {
    const registrationId = request.nextUrl.searchParams.get('registrationId')
    if (!registrationId) {
      return NextResponse.json({ error: 'registrationId requerido' }, { status: 400 })
    }

    const registration = await prisma.registrationRequest.findUnique({
      where: { id: registrationId },
      include: {
        user: {
          include: {
            subscription: true,
          },
        },
      },
    })

    if (!registration) {
      return NextResponse.json({ error: 'Registro no encontrado' }, { status: 404 })
    }

    let subscription = registration.user.subscription

    // Si volvió del checkout y el webhook aún no llegó, consultamos Pagos360
    if (
      subscription &&
      subscription.medio === 'TARJETA' &&
      !subscription.initialPaymentPaidAt &&
      subscription.initialPaymentRequestId &&
      isPagos360Configured()
    ) {
      try {
        const remote = await getPaymentRequest(subscription.initialPaymentRequestId)
        if (String(remote.state).toLowerCase() === 'paid') {
          await handleInitialPaymentPaid(subscription.initialPaymentRequestId)
          subscription = await prisma.subscription.findUnique({
            where: { id: subscription.id },
          })
        }
      } catch (error) {
        console.warn('No se pudo sincronizar payment_request:', error)
      }
    }

    return NextResponse.json({
      registrationId,
      registrationEstado: registration.estado,
      documento: registration.documento,
      email: registration.user.email,
      subscription: subscription
        ? {
            id: subscription.id,
            medio: subscription.medio,
            estado: subscription.estado,
            montoMensual: subscription.montoMensual,
            initialPaymentPaidAt: subscription.initialPaymentPaidAt,
            adhesionId: subscription.adhesionId,
            canAdhere:
              subscription.medio === 'CBU' ||
              Boolean(subscription.initialPaymentPaidAt) ||
              subscription.estado === SubscriptionStatus.PENDIENTE_FIRMA,
          }
        : null,
    })
  } catch (error) {
    console.error('Error consultando suscripción:', error)
    return NextResponse.json({ error: 'Error al consultar suscripción' }, { status: 500 })
  }
}
