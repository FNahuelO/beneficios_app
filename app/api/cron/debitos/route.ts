import { NextRequest, NextResponse } from 'next/server'
import { processDueDebits } from '@/lib/subscriptions'
import { isPagos360Configured } from '@/lib/pagos360/client'

function authorizeCron(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false

  const authHeader = request.headers.get('authorization')
  if (authHeader === `Bearer ${secret}`) return true

  const cronHeader = request.headers.get('x-cron-secret')
  return cronHeader === secret
}

export async function GET(request: NextRequest) {
  try {
    if (!authorizeCron(request)) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    }

    if (!isPagos360Configured()) {
      return NextResponse.json({ error: 'Pagos360 no configurado' }, { status: 503 })
    }

    const results = await processDueDebits()
    const failed = results.filter((r) => !r.ok)

    return NextResponse.json({
      processed: results.length,
      failed: failed.length,
      results,
    })
  } catch (error) {
    console.error('Error en cron de débitos:', error)
    return NextResponse.json({ error: 'Error procesando débitos' }, { status: 500 })
  }
}

export async function POST(request: NextRequest) {
  return GET(request)
}
