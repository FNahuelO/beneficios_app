import { NextRequest, NextResponse } from 'next/server'
import { DebitMedio, RegEstado, SubscriptionStatus } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { adhesionSchema } from '@/lib/validations'
import {
  createCardAdhesion,
  createCbuAdhesion,
  isPagos360Configured,
  maskCbu,
  Pagos360Error,
  resendCardSignatureRequest,
  resendCbuSignatureRequest,
} from '@/lib/pagos360/client'
import { getBillingSettings } from '@/lib/subscriptions'

export async function POST(request: NextRequest) {
  try {
    if (!isPagos360Configured()) {
      return NextResponse.json(
        { error: 'Pagos360 no está configurado. Falta PAGOS360_API_KEY.' },
        { status: 503 }
      )
    }

    const body = await request.json()
    const data = adhesionSchema.parse(body)
    const settings = await getBillingSettings()

    if (settings.suscripcionMontoMensual <= 0) {
      return NextResponse.json(
        { error: 'La membresía aún no tiene un monto configurado. Contactá a soporte.' },
        { status: 400 }
      )
    }

    if (data.medio === 'TARJETA' && !settings.pagosDebitoTarjetaEnabled) {
      return NextResponse.json({ error: 'El débito por tarjeta no está habilitado' }, { status: 400 })
    }

    if (data.medio === 'CBU' && !settings.pagosDebitoCbuEnabled) {
      return NextResponse.json({ error: 'El débito por CBU no está habilitado' }, { status: 400 })
    }

    const registration = await prisma.registrationRequest.findUnique({
      where: { id: data.registrationId },
      include: { user: true },
    })

    if (!registration) {
      return NextResponse.json({ error: 'Solicitud de registro no encontrada' }, { status: 404 })
    }

    if (registration.estado === RegEstado.APROBADO) {
      return NextResponse.json({ error: 'El registro ya está aprobado' }, { status: 400 })
    }

    const existing = await prisma.subscription.findUnique({
      where: { userId: registration.userId },
    })

    if (existing?.estado === SubscriptionStatus.ACTIVA) {
      return NextResponse.json(
        { error: 'La suscripción ya está activa', subscriptionId: existing.id },
        { status: 409 }
      )
    }

    const adhesionesEnCurso: SubscriptionStatus[] = [
      SubscriptionStatus.PENDIENTE_FIRMA,
      SubscriptionStatus.FIRMADA,
    ]

    if (existing?.adhesionId && adhesionesEnCurso.includes(existing.estado)) {
      return NextResponse.json(
        {
          error: 'Ya existe una adhesión en curso. Revisá tu email para firmarla.',
          subscriptionId: existing.id,
          estado: existing.estado,
        },
        { status: 409 }
      )
    }

    // Tarjeta: primero hay que pagar el mes inicial
    if (data.medio === 'TARJETA') {
      if (!existing?.initialPaymentPaidAt) {
        return NextResponse.json(
          {
            error:
              'Primero tenés que pagar el primer mes. Después podés adherirte al débito automático.',
          },
          { status: 400 }
        )
      }
    }

    const externalReference = `REG-${registration.id}`
    const description = settings.suscripcionDescripcion

    let adhesionId: number
    let lastFourDigits: string | null = null
    let cardBrand: string | null = null
    let bankName: string | null = null
    let cbuMasked: string | null = null
    let holderName: string
    let metadata: Record<string, unknown>

    if (data.medio === 'TARJETA') {
      const adhesion = await createCardAdhesion({
        adhesionHolderName: data.titularNombre,
        email: registration.user.email,
        description,
        externalReference,
        cardNumber: data.numeroTarjeta,
        cardHolderName: data.nombreTitularTarjeta,
        metadata: { registrationId: registration.id, userId: registration.userId },
      })

      adhesionId = adhesion.id
      lastFourDigits = adhesion.last_four_digits
      cardBrand = adhesion.card
      holderName = data.nombreTitularTarjeta
      metadata = { adhesion }

      try {
        await resendCardSignatureRequest(registration.user.email, adhesion.id)
      } catch (error) {
        console.warn('No se pudo reenviar firma de tarjeta:', error)
      }
    } else {
      const adhesion = await createCbuAdhesion({
        adhesionHolderName: data.titularNombre,
        email: registration.user.email,
        description,
        shortDescription: settings.suscripcionShortDesc,
        externalReference,
        cbuNumber: data.cbuNumber,
        cbuHolderIdNumber: Number(data.cbuHolderIdNumber),
        cbuHolderName: data.cbuHolderName,
        metadata: { registrationId: registration.id, userId: registration.userId },
      })

      adhesionId = adhesion.id
      bankName = adhesion.bank
      cbuMasked = maskCbu(data.cbuNumber)
      holderName = data.cbuHolderName
      metadata = { adhesion }

      try {
        await resendCbuSignatureRequest(registration.user.email, adhesion.id)
      } catch (error) {
        console.warn('No se pudo reenviar firma de CBU:', error)
      }
    }

    const subscriptionData = {
      registrationId: registration.id,
      medio: data.medio as DebitMedio,
      estado: SubscriptionStatus.PENDIENTE_FIRMA,
      adhesionId,
      adhesionExternalRef: externalReference,
      lastFourDigits,
      cardBrand,
      bankName,
      cbuMasked,
      holderName,
      montoMensual: settings.suscripcionMontoMensual,
      rejectedCount: 0,
      metadata: JSON.stringify(metadata),
    }

    const subscription = existing
      ? await prisma.subscription.update({
          where: { id: existing.id },
          data: subscriptionData,
        })
      : await prisma.subscription.create({
          data: {
            userId: registration.userId,
            ...subscriptionData,
          },
        })

    return NextResponse.json({
      success: true,
      subscriptionId: subscription.id,
      adhesionId,
      estado: subscription.estado,
      montoMensual: subscription.montoMensual,
      message:
        data.medio === 'TARJETA'
          ? 'Adhesión creada. Firmala por email: al autorizar se activa tu membresía y el débito queda programado para los próximos meses.'
          : 'Adhesión creada. Firmala por email: al autorizar debitamos el primer mes y recién ahí se activa la membresía.',
    })
  } catch (error: any) {
    console.error('Error creando adhesión:', error)

    if (error.name === 'ZodError') {
      return NextResponse.json(
        { error: 'Datos de adhesión inválidos', details: error.errors },
        { status: 400 }
      )
    }

    if (error instanceof Pagos360Error) {
      return NextResponse.json(
        { error: 'Pagos360 rechazó la adhesión', details: error.body },
        { status: 502 }
      )
    }

    return NextResponse.json({ error: 'Error al crear la adhesión' }, { status: 500 })
  }
}
