import {
  DebitChargeStatus,
  DebitMedio,
  PaymentStatus,
  Prisma,
  RegEstado,
  SubscriptionStatus,
} from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { sendEmail, emailSolicitudAprobada, emailPagoInicialConfirmado } from '@/lib/email'
import {
  createCardDebitRequest,
  createCbuDebitRequest,
  formatDueDate,
  getCardAdhesion,
  getCardDebitRequest,
  getCbuAdhesion,
  getCbuDebitRequest,
  getNextBusinessDay,
  getPaymentRequest,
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

/** Pagos360 exige mes/año de débito en tarjeta estrictamente mayor al período actual. */
export function nextMonthPeriod(from = new Date()) {
  const next = new Date(from.getFullYear(), from.getMonth() + 1, 1)
  return periodFromDate(next)
}

export function ensureCardDebitPeriod(
  period: { mes: number; anio: number },
  from = new Date()
) {
  const current = periodFromDate(from)
  const isCurrentOrPast =
    period.anio < current.anio ||
    (period.anio === current.anio && period.mes <= current.mes)

  return isCurrentOrPast ? nextMonthPeriod(from) : period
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
  let dueDate = options?.dueDate || computeNextDebitAt(settings.suscripcionDiaCobro, new Date())
  let period = options?.forcePeriod || periodFromDate(dueDate)

  // Débito en tarjeta: el período debe ser mayor al mes en curso (regla Pagos360).
  // Visa/MC liquidan días 10 y 20; hay que crear la solicitud con ≥24h de anticipación.
  if (subscription.medio === DebitMedio.TARJETA) {
    period = ensureCardDebitPeriod(period)
  } else {
    // CBU: mínimo 72hs hábiles entre hoy y first_due_date
    dueDate = await getNextBusinessDay(new Date(), 3)
    if (!options?.forcePeriod) {
      period = periodFromDate(dueDate)
    }
  }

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

async function findSubscriptionByAdhesion(params: {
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

  if (subscription) return subscription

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

  return prisma.subscription.update({
    where: { id: byRef.id },
    data: { adhesionId: params.adhesionId },
    include: {
      user: { include: { registration: true } },
    },
  })
}

/**
 * Tarjeta: pago inicial (checkout) → adhesión → al firmar se activa.
 * CBU: adhesión → al firmar se crea el primer débito → al paid se activa.
 */
export async function handleAdhesionSigned(params: {
  medio: DebitMedio
  adhesionId: number
}) {
  const subscription = await findSubscriptionByAdhesion(params)
  if (!subscription) return null

  const settings = await getBillingSettings()
  const now = new Date()

  if (params.medio === DebitMedio.TARJETA) {
    if (!subscription.initialPaymentPaidAt) {
      throw new Error(
        'La adhesión de tarjeta se firmó sin pago inicial confirmado; no se activa la membresía'
      )
    }

    const currentPeriod = periodFromDate(now)

    // Registrar el mes actual como ya abonado por el checkout (evita doble cobro)
    await prisma.debitCharge.upsert({
      where: {
        subscriptionId_periodoMes_periodoAnio: {
          subscriptionId: subscription.id,
          periodoMes: currentPeriod.mes,
          periodoAnio: currentPeriod.anio,
        },
      },
      update: {
        estado: DebitChargeStatus.PAGADO,
        paidAt: subscription.initialPaymentPaidAt,
        monto: subscription.montoMensual,
      },
      create: {
        subscriptionId: subscription.id,
        monto: subscription.montoMensual,
        periodoMes: currentPeriod.mes,
        periodoAnio: currentPeriod.anio,
        estado: DebitChargeStatus.PAGADO,
        paidAt: subscription.initialPaymentPaidAt,
        metadata: JSON.stringify({
          source: 'payment_request_inicial',
          paymentRequestId: subscription.initialPaymentRequestId,
        }),
      },
    })

    await prisma.subscription.update({
      where: { id: subscription.id },
      data: {
        estado: SubscriptionStatus.ACTIVA,
        lastPaidAt: subscription.initialPaymentPaidAt,
        nextDebitAt: computeNextDebitAt(settings.suscripcionDiaCobro, now),
        rejectedCount: 0,
      },
    })

    if (subscription.user.registration) {
      await approveMembership({
        userId: subscription.userId,
        registrationId: subscription.registrationId,
        nombreCompleto: subscription.user.registration.nombreCompleto,
        documento: subscription.user.registration.documento,
        email: subscription.user.email,
      })
    }

    // Recurrente desde el próximo mes
    await createDebitForSubscription(subscription.id, {
      forcePeriod: nextMonthPeriod(now),
      dueDate: new Date(now.getFullYear(), now.getMonth() + 1, settings.suscripcionDiaCobro, 12),
    })

    return subscription.id
  }

  // CBU: firmar + primer débito (≥72hs hábiles); activación al paid
  const cbuDue = await getNextBusinessDay(now, 3)

  await prisma.subscription.update({
    where: { id: subscription.id },
    data: {
      estado: SubscriptionStatus.FIRMADA,
      nextDebitAt: cbuDue,
    },
  })

  await createDebitForSubscription(subscription.id, {
    forcePeriod: periodFromDate(cbuDue),
    dueDate: cbuDue,
  })

  return subscription.id
}

/** Primer mes con tarjeta vía checkout (payment_request). No activa membresía. */
export async function handleInitialPaymentPaid(paymentRequestId: number) {
  let subscription = await prisma.subscription.findFirst({
    where: { initialPaymentRequestId: paymentRequestId },
    include: { user: { include: { registration: true } } },
  })

  if (!subscription) {
    const remote = await getPaymentRequest(paymentRequestId)
    if (remote.external_reference?.startsWith('REG-')) {
      const registrationId = remote.external_reference.replace(/^REG-/, '')
      subscription = await prisma.subscription.findFirst({
        where: { registrationId, medio: DebitMedio.TARJETA },
        include: { user: { include: { registration: true } } },
      })
      if (subscription) {
        await prisma.subscription.update({
          where: { id: subscription.id },
          data: { initialPaymentRequestId: paymentRequestId },
        })
      }
    }
  }

  if (!subscription) return null
  if (subscription.initialPaymentPaidAt) return subscription.id

  const existingPayment = await prisma.payment.findFirst({
    where: {
      userId: subscription.userId,
      referenciaExterna: `PR-${paymentRequestId}`,
    },
  })

  if (!existingPayment) {
    await prisma.payment.create({
      data: {
        userId: subscription.userId,
        registrationId: subscription.registrationId,
        monto: subscription.montoMensual,
        moneda: subscription.moneda,
        metodoPago: 'tarjeta_inicial',
        estado: PaymentStatus.COMPLETADO,
        referenciaExterna: `PR-${paymentRequestId}`,
        metadata: JSON.stringify({
          type: 'payment_request',
          paymentRequestId,
          subscriptionId: subscription.id,
        }),
      },
    })
  }

  await prisma.subscription.update({
    where: { id: subscription.id },
    data: {
      initialPaymentPaidAt: new Date(),
      estado: SubscriptionStatus.PENDIENTE_FIRMA,
      lastPaidAt: new Date(),
    },
  })

  const pagoMail = emailPagoInicialConfirmado(
    subscription.user.registration?.nombreCompleto || subscription.user.email,
    subscription.montoMensual
  )
  await sendEmail({
    to: subscription.user.email,
    subject: pagoMail.subject,
    html: pagoMail.html,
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
  const cardPeriod = nextMonthPeriod(now)
  const cbuPeriod = periodFromDate(now)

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
        forcePeriod: sub.medio === DebitMedio.TARJETA ? cardPeriod : cbuPeriod,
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
