import { NextRequest, NextResponse } from 'next/server'
import { DebitMedio, RegEstado, SubscriptionStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { z } from 'zod'
import {
  createPaymentRequest,
  formatDueDate,
  isPagos360Configured,
  Pagos360Error,
} from '@/lib/pagos360/client'
import { getBillingSettings } from '@/lib/subscriptions'

const schema = z.object({
  registrationId: z.string().min(1),
})

function appBaseUrl() {
  return (
    process.env.NEXTAUTH_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    'http://localhost:3000'
  ).replace(/\/$/, '')
}

export async function POST(request: NextRequest) {
  try {
    if (!isPagos360Configured()) {
      return NextResponse.json(
        { error: 'Pagos360 no está configurado. Falta PAGOS360_API_KEY.' },
        { status: 503 }
      )
    }

    const body = schema.parse(await request.json())
    const settings = await getBillingSettings()

    // El primer mes siempre se cobra por checkout con tarjeta (aunque el débito
    // recurrente después sea CBU).
    if (!settings.pagosDebitoTarjetaEnabled && !settings.pagosDebitoCbuEnabled) {
      return NextResponse.json(
        { error: 'No hay medios de cobro habilitados para la membresía' },
        { status: 400 }
      )
    }

    if (settings.suscripcionMontoMensual <= 0) {
      return NextResponse.json(
        { error: 'La membresía aún no tiene un monto configurado' },
        { status: 400 }
      )
    }

    const registration = await prisma.registrationRequest.findUnique({
      where: { id: body.registrationId },
      include: { user: true },
    })

    if (!registration) {
      return NextResponse.json({ error: 'Solicitud de registro no encontrada' }, { status: 404 })
    }

    if (registration.estado === RegEstado.APROBADO) {
      return NextResponse.json({ error: 'El registro ya está aprobado' }, { status: 400 })
    }

    let subscription = await prisma.subscription.findUnique({
      where: { userId: registration.userId },
    })

    if (subscription?.estado === SubscriptionStatus.ACTIVA) {
      return NextResponse.json({ error: 'La suscripción ya está activa' }, { status: 400 })
    }

    if (subscription?.initialPaymentPaidAt) {
      return NextResponse.json({
        success: true,
        alreadyPaid: true,
        subscriptionId: subscription.id,
        nextStep: 'adhesion',
        message: 'El primer mes ya está pago. Continuá con la adhesión al débito automático.',
      })
    }

    const base = appBaseUrl()
    const externalReference = `REG-${registration.id}`
    const due = new Date()
    due.setDate(due.getDate() + 3)

    const paymentRequest = await createPaymentRequest({
      description: `${settings.suscripcionDescripcion} — primer mes`,
      firstDueDate: formatDueDate(due),
      firstTotal: settings.suscripcionMontoMensual,
      payerName: registration.nombreCompleto.slice(0, 255),
      payerEmail: registration.user.email,
      externalReference,
      backUrlSuccess: `${base}/registro?paso=adhesion&rid=${registration.id}`,
      backUrlPending: `${base}/registro?paso=pago-pendiente&rid=${registration.id}`,
      backUrlRejected: `${base}/registro?paso=pago-rechazado&rid=${registration.id}`,
      // Flujo tarjeta: dejamos solo tarjetas en el checkout del primer mes
      excludedChannels: [
        'banelco_pmc',
        'link_pagos',
        'DEBIN',
        'wire_transfer',
        'non_banking',
        'TRIDI',
      ],
      metadata: {
        registrationId: registration.id,
        userId: registration.userId,
        type: 'primer_mes',
      },
    })

    if (subscription) {
      subscription = await prisma.subscription.update({
        where: { id: subscription.id },
        data: {
          registrationId: registration.id,
          medio: DebitMedio.TARJETA,
          estado: SubscriptionStatus.PENDIENTE_PAGO_INICIAL,
          montoMensual: settings.suscripcionMontoMensual,
          initialPaymentRequestId: paymentRequest.id,
          adhesionId: null,
          adhesionExternalRef: null,
          metadata: JSON.stringify({ paymentRequest }),
        },
      })
    } else {
      subscription = await prisma.subscription.create({
        data: {
          userId: registration.userId,
          registrationId: registration.id,
          medio: DebitMedio.TARJETA,
          estado: SubscriptionStatus.PENDIENTE_PAGO_INICIAL,
          montoMensual: settings.suscripcionMontoMensual,
          initialPaymentRequestId: paymentRequest.id,
          metadata: JSON.stringify({ paymentRequest }),
        },
      })
    }

    return NextResponse.json({
      success: true,
      subscriptionId: subscription.id,
      paymentRequestId: paymentRequest.id,
      checkoutUrl: paymentRequest.checkout_url,
      monto: settings.suscripcionMontoMensual,
    })
  } catch (error: any) {
    console.error('Error creando pago inicial:', error)

    if (error.name === 'ZodError') {
      return NextResponse.json({ error: 'Datos inválidos', details: error.errors }, { status: 400 })
    }

    if (error instanceof Pagos360Error) {
      return NextResponse.json(
        { error: 'Pagos360 rechazó la solicitud de pago', details: error.body },
        { status: 502 }
      )
    }

    return NextResponse.json({ error: 'Error al crear el pago inicial' }, { status: 500 })
  }
}
