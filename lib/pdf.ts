import { jsPDF } from 'jspdf'
import QRCode from 'qrcode'
import { readFileSync } from 'fs'
import { join } from 'path'

interface CredentialData {
  id: string
  nombreCompleto: string
  documento: string
  numeroSocio: string | null
  estado: string
}

const NEXO = {
  ink: [10, 42, 50] as [number, number, number],
  deep: [11, 79, 92] as [number, number, number],
  teal: [20, 145, 155] as [number, number, number],
  aqua: [46, 196, 182] as [number, number, number],
  mint: [216, 243, 239] as [number, number, number],
  mist: [243, 250, 248] as [number, number, number],
  sand: [247, 244, 239] as [number, number, number],
  coral: [228, 87, 46] as [number, number, number],
  white: [255, 255, 255] as [number, number, number],
  muted: [90, 110, 115] as [number, number, number],
}

function loadLogoDataUrl(): string | null {
  try {
    const logoPath = join(process.cwd(), 'public', 'nexo-logo.png')
    const buffer = readFileSync(logoPath)
    return `data:image/png;base64,${buffer.toString('base64')}`
  } catch (error) {
    console.error('No se pudo cargar nexo-logo.png:', error)
    return null
  }
}

function drawRoundedRect(
  doc: jsPDF,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  style: 'F' | 'S' | 'FD' = 'F'
) {
  doc.roundedRect(x, y, w, h, r, r, style)
}

export async function generateCredentialPDF(data: CredentialData): Promise<Buffer> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  })

  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const margin = 14

  // Fondo atmósfera nexo
  doc.setFillColor(...NEXO.mist)
  doc.rect(0, 0, pageW, pageH, 'F')

  // Franja superior ink
  doc.setFillColor(...NEXO.ink)
  doc.rect(0, 0, pageW, 8, 'F')

  // Acento aqua bajo la franja
  doc.setFillColor(...NEXO.aqua)
  doc.rect(0, 8, pageW, 2.2, 'F')

  // Tarjeta principal
  const cardX = margin
  const cardY = 22
  const cardW = pageW - margin * 2
  const cardH = 118

  doc.setFillColor(...NEXO.white)
  doc.setDrawColor(...NEXO.mint)
  doc.setLineWidth(0.4)
  drawRoundedRect(doc, cardX, cardY, cardW, cardH, 4, 'FD')

  // Barra lateral teal de la tarjeta
  doc.setFillColor(...NEXO.deep)
  doc.rect(cardX, cardY, 4, cardH, 'F')
  // Cover rounded left visually with deep strip + white corners approximation
  doc.setFillColor(...NEXO.aqua)
  doc.rect(cardX + 4, cardY, 1.2, cardH, 'F')

  // Header interno de la tarjeta
  doc.setFillColor(...NEXO.sand)
  doc.rect(cardX + 5.2, cardY, cardW - 5.2, 28, 'F')

  const logo = loadLogoDataUrl()
  if (logo) {
    // Logo ~ 48mm wide (aspect 1024/305 ≈ 3.36)
    const logoH = 12
    const logoW = logoH * (1024 / 305)
    doc.addImage(logo, 'PNG', cardX + 12, cardY + 8, logoW, logoH)
  } else {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(18)
    doc.setTextColor(...NEXO.deep)
    doc.text('nexo', cardX + 12, cardY + 17)
  }

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(...NEXO.teal)
  doc.text('CREDENCIAL DIGITAL', cardX + cardW - 12, cardY + 16, { align: 'right' })

  // Contenido
  const contentX = cardX + 14
  const contentY = cardY + 40
  const labelColor = NEXO.muted
  const valueColor = NEXO.ink

  const rows: Array<{ label: string; value: string; accent?: [number, number, number] }> = [
    { label: 'NOMBRE COMPLETO', value: data.nombreCompleto },
    { label: 'DOCUMENTO', value: data.documento },
  ]

  if (data.numeroSocio) {
    rows.push({ label: 'NÚMERO DE SOCIO', value: data.numeroSocio })
  }

  const estadoColor =
    data.estado === 'APROBADO'
      ? ([16, 140, 110] as [number, number, number])
      : data.estado === 'PENDIENTE'
        ? NEXO.teal
        : NEXO.coral

  rows.push({ label: 'ESTADO', value: data.estado, accent: estadoColor })

  let y = contentY
  for (const row of rows) {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7.5)
    doc.setTextColor(...labelColor)
    doc.text(row.label, contentX, y)

    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.setTextColor(...(row.accent || valueColor))
    doc.text(row.value, contentX, y + 6)
    y += 16
  }

  // Chip de estado
  if (data.estado === 'APROBADO') {
    const chipW = 28
    const chipH = 7
    const chipX = contentX
    const chipY = y - 2
    doc.setFillColor(...NEXO.mint)
    drawRoundedRect(doc, chipX, chipY, chipW, chipH, 2, 'F')
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(7)
    doc.setTextColor(...NEXO.deep)
    doc.text('VÁLIDA', chipX + chipW / 2, chipY + 4.7, { align: 'center' })
  }

  // Panel QR
  const qrPanelW = 58
  const qrPanelH = 72
  const qrPanelX = cardX + cardW - qrPanelW - 10
  const qrPanelY = cardY + 36

  doc.setFillColor(...NEXO.mist)
  drawRoundedRect(doc, qrPanelX, qrPanelY, qrPanelW, qrPanelH, 3, 'F')

  try {
    const qrDataUrl = await QRCode.toDataURL(data.id, {
      width: 280,
      margin: 1,
      color: {
        dark: '#0a2a32',
        light: '#f3faf8',
      },
    })

    const qrSize = 42
    const qrX = qrPanelX + (qrPanelW - qrSize) / 2
    const qrY = qrPanelY + 8
    doc.addImage(qrDataUrl, 'PNG', qrX, qrY, qrSize, qrSize)

    doc.setFont('helvetica', 'normal')
    doc.setFontSize(7)
    doc.setTextColor(...NEXO.deep)
    doc.text('Escaneá para validar', qrPanelX + qrPanelW / 2, qrPanelY + qrPanelH - 8, {
      align: 'center',
    })
  } catch (error) {
    console.error('Error generando QR:', error)
  }

  // Bloque inferior informativo
  const infoY = cardY + cardH + 12
  doc.setFillColor(...NEXO.white)
  doc.setDrawColor(...NEXO.mint)
  drawRoundedRect(doc, cardX, infoY, cardW, 28, 3, 'FD')

  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.setTextColor(...NEXO.deep)
  doc.text('nexo · Salud y Beneficios', cardX + 10, infoY + 11)

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(...NEXO.muted)
  doc.text(
    'Este documento acredita tu membresía digital. Presentalo junto al código QR.',
    cardX + 10,
    infoY + 18
  )

  // Footer
  doc.setFillColor(...NEXO.ink)
  doc.rect(0, pageH - 18, pageW, 18, 'F')
  doc.setFillColor(...NEXO.aqua)
  doc.rect(0, pageH - 18, pageW, 1.5, 'F')

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.setTextColor(...NEXO.mint)
  doc.text(
    `Generado el ${new Date().toLocaleDateString('es-AR', {
      day: '2-digit',
      month: 'long',
      year: 'numeric',
    })}`,
    pageW / 2,
    pageH - 8,
    { align: 'center' }
  )

  return Buffer.from(doc.output('arraybuffer'))
}
