import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { billingSettingsSchema } from '@/lib/validations'
import { getBillingSettings } from '@/lib/subscriptions'
import { isPagos360Configured } from '@/lib/pagos360/client'

export async function GET() {
  try {
    const settings = await getBillingSettings()
    const session = await auth()
    const isAdmin = Boolean(
      session?.user && ['ADMIN', 'COORDINATOR'].includes(session.user.role)
    )

    const publicConfig = {
      pagosDebitoTarjetaEnabled: settings.pagosDebitoTarjetaEnabled,
      pagosDebitoCbuEnabled: settings.pagosDebitoCbuEnabled,
      suscripcionMontoMensual: settings.suscripcionMontoMensual,
      suscripcionDescripcion: settings.suscripcionDescripcion,
      suscripcionActivacion: settings.suscripcionActivacion,
      configured: isPagos360Configured(),
    }

    if (!isAdmin) {
      return NextResponse.json(publicConfig)
    }

    return NextResponse.json({
      ...publicConfig,
      suscripcionShortDesc: settings.suscripcionShortDesc,
      suscripcionDiaCobro: settings.suscripcionDiaCobro,
      suscripcionMaxRechazos: settings.suscripcionMaxRechazos,
      env: process.env.PAGOS360_ENV || 'sandbox',
    })
  } catch (error) {
    console.error('Error fetching billing settings:', error)
    return NextResponse.json({ error: 'Error al obtener configuración de pagos' }, { status: 500 })
  }
}

export async function PUT(request: NextRequest) {
  try {
    const session = await auth()

    if (!session?.user || !['ADMIN', 'COORDINATOR'].includes(session.user.role)) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    }

    const body = await request.json()
    const validated = billingSettingsSchema.parse(body)

    const settings = await prisma.settings.upsert({
      where: { id: 'singleton' },
      update: validated,
      create: {
        id: 'singleton',
        ...validated,
      },
    })

    return NextResponse.json(settings)
  } catch (error: any) {
    console.error('Error updating billing settings:', error)

    if (error.name === 'ZodError') {
      return NextResponse.json({ error: 'Datos inválidos', details: error.errors }, { status: 400 })
    }

    return NextResponse.json({ error: 'Error al actualizar configuración de pagos' }, { status: 500 })
  }
}
