import {
  DebitChargeStatus,
  DebitMedio,
  PaymentStatus,
  Prisma,
  RegEstado,
  SubscriptionActivation,
  SubscriptionStatus,
} from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { sendEmail, emailSolicitudAprobada } from '@/lib/email'
import {
  createCardDebitRequest,
  createCbuDebitRequest,
  formatDueDate,
  getCardAdhesion,
  getCardDebitRequest,
  getCbuAdhesion,
  getCbuDebitRequest,
} from '@/lib/pagos360/client'

export async function getBillingSettings() {
  const settings = await prisma.settings.upsert({
    where: { id: 'singleton' },
    update: {},
    create: { id: 'singleton' },
  })

  return settings
}

export function computeNextDebitAt(diaCobro: number, from = new Date()): Date {
  const day = Math.min(Math.max(diaCobro, 1), 28)
  const candidate = new Date(from.getFullYear(), from.getMonth(), day, 12, 0, 0)
  if (candidate <= from) {
    return new Date(from.getFullYear(), from.getMonth() + 1, day, 12, 0, 0)
  }
  return candidate
}

export function periodFromDate(date: Date) {
  return { mes: date.getMonth() + 1, anio: date.getFullYear() }
}

async function approveMembership(params: {
  userId: string
  registrationId: string
  nombreCompleto: string
  documento: string
  email: string
}) {
  await prisma.registrationRequest.update({
    where: { id: params.registrationId },
    data: { estado: RegEstado.APROBADO },
  })

  await prisma.credential.upsert({
    where: { userId: params.userId },
    update: {
      estado: RegEstado.APROBADO,
      qrPayload: params.registrationId,
    },
    create: {
      userId: params.userId,
      estado: RegEstado.APROBADO,
      numeroSocio: `SOC-${Date.now()}`,
      qrPayload: params.registrationId,
    },
  })

  const credencialUrl = `${process.env.NEXTAUTH_URL || process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000'}/credencial?doc=${encodeURIComponent(params.documento)}&email=${encodeURIComponent(params.email)}`
  const emailTemplate = emailSolicitudAprobada(params.nombreCompleto, credencialUrl)

  await sendEmail({
    to: params.email,
    subject: emailTemplate.subject,
    html: emailTemplate.html,
  })
}

async function inhabilitarMembership(userId: string, registrationId: string) {
  await prisma.registrationRequest.update({
    where: { id: registrationId },
    data: {
      estado: RegEstado.INHABILITADO,
      comentarioAdmin: 'Suscripción vencida por débitos rechazados',
    },
  })

  await prisma.credential.updateMany({
    where: { userId },
    data: { estado: RegEstado.INHABILITADO },
  })
}

export async function createDebitForSubscription(
  subscriptionId: string,
  options?: { forcePeriod?: { mes: number; anio: number }; dueDate?: Date }
) {
  const subscription = await prisma.subscription.findUnique({
    where: { id: subscriptionId },
  })

  if (!subscription || !subscription.adhesionId) {
    throw new Error('Suscripción sin adhesión válida')
  }

  if (
    subscription.estado !== SubscriptionStatus.FIRMADA &&
    subscription.estado !== SubscriptionStatus.ACTIVA
  ) {
    throw new Error(`No se puede debitar una suscripción en estado ${subscription.estado}`)
  }

  const settings = await getBillingSettings()
  const dueDate = options?.dueDate || computeNextDebitAt(settings.suscripcionDiaCobro, new Date())
  const period = options?.forcePeriod || periodFromDate(dueDate)

  const existing = await prisma.debitCharge.findUnique({
    where: {
      subscriptionId_periodoMes_periodoAnio: {
        subscriptionId: subscription.id,
        periodoMes: period.mes,
        periodoAnio: period.anio,
      },
    },
  })

  if (existing?.debitRequestId) {
    return existing
  }

  const description = `${settings.suscripcionDescripcion} ${period.mes}/${period.anio}`
  let debitRequestId: number
  let metadata: Record<string, unknown>

  if (subscription.medio === DebitMedio.TARJETA) {
    const debit = await createCardDebitRequest({
      cardAdhesionId: subscription.adhesionId,
      month: period.mes,
      year: period.anio,
      amount: subscription.montoMensual,
      description,
      metadata: { subscriptionId: subscription.id },
    })
    debitRequestId = debit.id
    metadata = { debit }
  } else {
    const debit = await createCbuDebitRequest({
      adhesionId: subscription.adhesionId,
      firstDueDate: formatDueDate(dueDate),
      firstTotal: subscription.montoMensual,
      description,
      metadata: { subscriptionId: subscription.id },
    })
    debitRequestId = debit.id
    metadata = { debit }
  }

  const charge = await prisma.debitCharge.upsert({
    where: {
      subscriptionId_periodoMes_periodoAnio: {
        subscriptionId: subscription.id,
        periodoMes: period.mes,
        periodoAnio: period.anio,
      },
    },
    update: {
      debitRequestId,
      monto: subscription.montoMensual,
      dueDate,
      estado: DebitChargeStatus.PENDIENTE,
      metadata: JSON.stringify(metadata),
    },
    create: {
      subscriptionId: subscription.id,
      monto: subscription.montoMensual,
      periodoMes: period.mes,
      periodoAnio: period.anio,
      debitRequestId,
      dueDate,
      estado: DebitChargeStatus.PENDIENTE,
      metadata: JSON.stringify(metadata),
    },
  })

  await prisma.subscription.update({
    where: { id: subscription.id },
    data: {
      nextDebitAt: computeNextDebitAt(settings.suscripcionDiaCobro, dueDate),
    },
  })

  return charge
}

export async function handleAdhesionSigned(params: {
  medio: DebitMedio
  adhesionId: number
}) {
  const subscription = await prisma.subscription.findFirst({
    where: {
      adhesionId: params.adhesionId,
      medio: params.medio,
    },
    include: {
      user: {
        include: {
          registration: true,
        },
      },
    },
  })

  if (!subscription) {
    // Fallback: sync by consulting adhesion external_reference
    const adhesion =
      params.medio === DebitMedio.TARJETA
        ? await getCardAdhesion(params.adhesionId)
        : await getCbuAdhesion(params.adhesionId)

    const byRef = await prisma.subscription.findFirst({
      where: { adhesionExternalRef: adhesion.external_reference },
      include: {
        user: { include: { registration: true } },
      },
    })

    if (!byRef) return null

    await prisma.subscription.update({
      where: { id: byRef.id },
      data: { adhesionId: params.adhesionId },
    })

    return handleAdhesionSigned(params)
  }

  const settings = await getBillingSettings()

  await prisma.subscription.update({
    where: { id: subscription.id },
    data: {
      estado:
        settings.suscripcionActivacion === SubscriptionActivation.FIRMA
          ? SubscriptionStatus.ACTIVA
          : SubscriptionStatus.FIRMADA,
      nextDebitAt: computeNextDebitAt(settings.suscripcionDiaCobro),
    },
  })

  if (
    settings.suscripcionActivacion === SubscriptionActivation.FIRMA &&
    subscription.user.registration
  ) {
    await approveMembership({
      userId: subscription.userId,
      registrationId: subscription.registrationId,
      nombreCompleto: subscription.user.registration.nombreCompleto,
      documento: subscription.user.registration.documento,
      email: subscription.user.email,
    })
  }

  // Primer débito inmediato (o del período actual)
  const now = new Date()
  await createDebitForSubscription(subscription.id, {
    forcePeriod: periodFromDate(now),
    dueDate: now,
  })

  return subscription.id
}

export async function handleDebitPaid(params: {
  medio: DebitMedio
  debitRequestId: number
}) {
  let charge = await prisma.debitCharge.findFirst({
    where: { debitRequestId: params.debitRequestId },
    include: {
      subscription: {
        include: {
          user: { include: { registration: true } },
        },
      },
    },
  })

  if (!charge) {
    let adhesionId: number | undefined
    let period: { mes: number; anio: number }
    let monto: number

    if (params.medio === DebitMedio.TARJETA) {
      const remote = await getCardDebitRequest(params.debitRequestId)
      adhesionId = remote.card_adhesion?.id
      period = { mes: remote.month, anio: remote.year }
      monto = remote.amount
    } else {
      const remote = await getCbuDebitRequest(params.debitRequestId)
      adhesionId = remote.adhesion?.id
      period = periodFromDate(new Date(remote.first_due_date))
      monto = remote.first_total
    }

    if (!adhesionId) return null

    const subscription = await prisma.subscription.findFirst({
      where: { adhesionId, medio: params.medio },
      include: { user: { include: { registration: true } } },
    })

    if (!subscription) return null

    charge = await prisma.debitCharge.upsert({
      where: {
        subscriptionId_periodoMes_periodoAnio: {
          subscriptionId: subscription.id,
          periodoMes: period.mes,
          periodoAnio: period.anio,
        },
      },
      update: {
        debitRequestId: params.debitRequestId,
        monto,
      },
      create: {
        subscriptionId: subscription.id,
        debitRequestId: params.debitRequestId,
        monto,
        periodoMes: period.mes,
        periodoAnio: period.anio,
        estado: DebitChargeStatus.PENDIENTE,
      },
      include: {
        subscription: {
          include: {
            user: { include: { registration: true } },
          },
        },
      },
    })
  }

  if (charge.estado === DebitChargeStatus.PAGADO) {
    return charge.id
  }

  const payment = await prisma.payment.create({
    data: {
      userId: charge.subscription.userId,
      registrationId: charge.subscription.registrationId,
      monto: charge.monto,
      moneda: charge.subscription.moneda,
      metodoPago: charge.subscription.medio === DebitMedio.TARJETA ? 'tarjeta' : 'cbu',
      numeroTarjeta: charge.subscription.lastFourDigits,
      nombreTitular: charge.subscription.holderName,
      estado: PaymentStatus.COMPLETADO,
      referenciaExterna: String(params.debitRequestId),
      metadata: JSON.stringify({
        debitChargeId: charge.id,
        periodoMes: charge.periodoMes,
        periodoAnio: charge.periodoAnio,
        medio: charge.subscription.medio,
      }),
    },
  })

  await prisma.debitCharge.update({
    where: { id: charge.id },
    data: {
      estado: DebitChargeStatus.PAGADO,
      paidAt: new Date(),
      paymentId: payment.id,
    },
  })

  const settings = await getBillingSettings()

  await prisma.subscription.update({
    where: { id: charge.subscriptionId },
    data: {
      estado: SubscriptionStatus.ACTIVA,
      lastPaidAt: new Date(),
      rejectedCount: 0,
      nextDebitAt: computeNextDebitAt(settings.suscripcionDiaCobro),
    },
  })

  if (charge.subscription.user.registration?.estado !== RegEstado.APROBADO) {
    await approveMembership({
      userId: charge.subscription.userId,
      registrationId: charge.subscription.registrationId,
      nombreCompleto: charge.subscription.user.registration!.nombreCompleto,
      documento: charge.subscription.user.registration!.documento,
      email: charge.subscription.user.email,
    })
  }

  return charge.id
}

export async function handleDebitRejected(params: {
  medio: DebitMedio
  debitRequestId: number
}) {
  const charge = await prisma.debitCharge.findFirst({
    where: { debitRequestId: params.debitRequestId },
    include: { subscription: true },
  })

  if (!charge) return null

  await prisma.debitCharge.update({
    where: { id: charge.id },
    data: { estado: DebitChargeStatus.RECHAZADO },
  })

  const settings = await getBillingSettings()
  const rejectedCount = charge.subscription.rejectedCount + 1

  const data: Prisma.SubscriptionUpdateInput = {
    rejectedCount,
  }

  if (rejectedCount >= settings.suscripcionMaxRechazos) {
    data.estado = SubscriptionStatus.VENCIDA
    await inhabilitarMembership(charge.subscription.userId, charge.subscription.registrationId)
  }

  await prisma.subscription.update({
    where: { id: charge.subscriptionId },
    data,
  })

  return charge.id
}

export async function handleAdhesionCanceled(params: {
  medio: DebitMedio
  adhesionId: number
}) {
  const subscription = await prisma.subscription.findFirst({
    where: { adhesionId: params.adhesionId, medio: params.medio },
  })

  if (!subscription) return null

  await prisma.subscription.update({
    where: { id: subscription.id },
    data: { estado: SubscriptionStatus.CANCELADA },
  })

  await inhabilitarMembership(subscription.userId, subscription.registrationId)
  return subscription.id
}

export async function processDueDebits() {
  const now = new Date()
  const currentPeriod = periodFromDate(now)

  const subscriptions = await prisma.subscription.findMany({
    where: {
      estado: { in: [SubscriptionStatus.ACTIVA, SubscriptionStatus.FIRMADA] },
      OR: [{ nextDebitAt: { lte: now } }, { nextDebitAt: null }],
    },
  })

  const results: Array<{ subscriptionId: string; ok: boolean; error?: string }> = []

  for (const sub of subscriptions) {
    try {
      await createDebitForSubscription(sub.id, {
        forcePeriod: currentPeriod,
        dueDate: now,
      })
      results.push({ subscriptionId: sub.id, ok: true })
    } catch (error: any) {
      results.push({
        subscriptionId: sub.id,
        ok: false,
        error: error?.message || 'Error desconocido',
      })
    }
  }

  return results
}
