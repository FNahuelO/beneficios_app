import { Resend } from 'resend'

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null

interface EmailOptions {
  to: string
  subject: string
  html: string
}

function siteUrl() {
  return (
    process.env.NEXT_PUBLIC_SITE_URL ||
    process.env.NEXTAUTH_URL ||
    'https://nexo.ar'
  ).replace(/\/$/, '')
}

function logoUrl() {
  // Versión liviana (~35KB, 336px) para que no tarde en cargar en clientes de correo
  return `${siteUrl()}/email/nexo-logo.png`
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function nexoEmailLayout(params: {
  preheader?: string
  title: string
  bodyHtml: string
  cta?: { label: string; href: string }
}) {
  const year = new Date().getFullYear()
  const logo = logoUrl()
  const preheader = params.preheader || params.title

  return `<!DOCTYPE html>
<html lang="es">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(params.title)}</title>
  </head>
  <body style="margin:0;padding:0;background:#f3faf8;font-family:Arial,Helvetica,sans-serif;color:#0a2a32;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">
      ${escapeHtml(preheader)}
    </div>
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:#f3faf8;padding:24px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:600px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #d8f3ef;">
            <tr>
              <td style="height:8px;background:#0a2a32;font-size:0;line-height:0;">&nbsp;</td>
            </tr>
            <tr>
              <td style="height:4px;background:#2ec4b6;font-size:0;line-height:0;">&nbsp;</td>
            </tr>
            <tr>
              <td style="padding:28px 32px 12px 32px;background:#f7f4ef;" align="left">
                <img src="${logo}" alt="nexo Salud y Beneficios" width="168" height="50" style="display:block;width:168px;max-width:60%;height:auto;border:0;" />
              </td>
            </tr>
            <tr>
              <td style="padding:8px 32px 0 32px;">
                <p style="margin:0;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#14919b;font-weight:bold;">
                  ${escapeHtml(params.title)}
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 32px 8px 32px;">
                ${params.bodyHtml}
              </td>
            </tr>
            ${
              params.cta
                ? `<tr>
              <td style="padding:8px 32px 28px 32px;" align="center">
                <a href="${escapeHtml(params.cta.href)}"
                   style="display:inline-block;background:#0b4f5c;color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px;padding:14px 28px;border-radius:12px;">
                  ${escapeHtml(params.cta.label)}
                </a>
              </td>
            </tr>`
                : ''
            }
            <tr>
              <td style="padding:20px 32px;background:#0a2a32;">
                <p style="margin:0 0 6px 0;font-size:13px;color:#d8f3ef;font-weight:bold;">nexo · Salud y Beneficios</p>
                <p style="margin:0;font-size:12px;color:#9ec5c0;line-height:1.5;">
                  Este correo es automático. Si necesitás ayuda, respondé a este mensaje o escribinos desde la web.
                </p>
                <p style="margin:12px 0 0 0;font-size:11px;color:#6f9490;">© ${year} nexo. Todos los derechos reservados.</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`
}

export async function sendEmail({ to, subject, html }: EmailOptions) {
  // Si no hay RESEND_API_KEY configurado, solo logueamos el email
  if (!resend || !process.env.EMAIL_FROM) {
    console.log('📧 Email (modo desarrollo):', { to, subject })
    console.log('HTML:', html)
    return { success: true, messageId: 'dev-mode' }
  }

  try {
    const { data, error } = await resend.emails.send({
      from: process.env.EMAIL_FROM,
      to,
      subject,
      html,
    })

    if (error) {
      console.error('Error enviando email:', error)
      return { success: false, error }
    }

    return { success: true, messageId: data?.id || 'sent' }
  } catch (error) {
    console.error('Error enviando email:', error)
    return { success: false, error }
  }
}

export function emailRegistroRecibido(nombreCompleto: string) {
  const name = escapeHtml(nombreCompleto)
  return {
    subject: 'Recibimos tu solicitud — nexo',
    html: nexoEmailLayout({
      title: 'Solicitud recibida',
      preheader: `Hola ${nombreCompleto}, recibimos tu solicitud de registro en nexo.`,
      bodyHtml: `
        <p style="margin:0 0 14px 0;font-size:16px;line-height:1.6;color:#0a2a32;">
          Hola <strong>${name}</strong>,
        </p>
        <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#0b4f5c;">
          Recibimos tu solicitud de registro. El próximo paso es completar el pago / adhesión
          para activar tu membresía y acceder a tu credencial digital.
        </p>
        <p style="margin:0;font-size:15px;line-height:1.6;color:#0b4f5c;">
          Gracias por sumarte a <strong>nexo</strong>.
        </p>
      `,
    }),
  }
}

export function emailSolicitudAprobada(nombreCompleto: string, credencialUrl: string) {
  const name = escapeHtml(nombreCompleto)
  return {
    subject: 'Tu membresía nexo ya está activa',
    html: nexoEmailLayout({
      title: 'Membresía activa',
      preheader: `¡Listo ${nombreCompleto}! Ya podés usar tu credencial digital nexo.`,
      bodyHtml: `
        <p style="margin:0 0 14px 0;font-size:16px;line-height:1.6;color:#0a2a32;">
          Hola <strong>${name}</strong>,
        </p>
        <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#0b4f5c;">
          Tu membresía fue activada. Ya podés acceder a tu <strong>credencial digital</strong>
          y disfrutar de salud, telemedicina y beneficios.
        </p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:18px 0;background:#f3faf8;border-radius:12px;">
          <tr>
            <td style="padding:16px 18px;">
              <p style="margin:0;font-size:13px;color:#14919b;font-weight:bold;letter-spacing:0.04em;text-transform:uppercase;">Tip</p>
              <p style="margin:6px 0 0 0;font-size:14px;line-height:1.5;color:#0b4f5c;">
                Guardá el enlace de tu credencial para mostrarla cuando la necesites.
              </p>
            </td>
          </tr>
        </table>
      `,
      cta: {
        label: 'Ver mi credencial',
        href: credencialUrl,
      },
    }),
  }
}

export function emailSolicitudRechazada(nombreCompleto: string, comentario: string) {
  const name = escapeHtml(nombreCompleto)
  const reason = escapeHtml(comentario)
  return {
    subject: 'Actualización sobre tu solicitud — nexo',
    html: nexoEmailLayout({
      title: 'Actualización de solicitud',
      preheader: `Hola ${nombreCompleto}, tenemos una actualización sobre tu solicitud en nexo.`,
      bodyHtml: `
        <p style="margin:0 0 14px 0;font-size:16px;line-height:1.6;color:#0a2a32;">
          Hola <strong>${name}</strong>,
        </p>
        <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#0b4f5c;">
          En este momento no pudimos aprobar tu solicitud de registro.
        </p>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:8px 0 16px 0;background:#fff7f5;border-left:4px solid #e4572e;border-radius:8px;">
          <tr>
            <td style="padding:14px 16px;">
              <p style="margin:0 0 6px 0;font-size:12px;color:#e4572e;font-weight:bold;text-transform:uppercase;letter-spacing:0.04em;">Motivo</p>
              <p style="margin:0;font-size:14px;line-height:1.5;color:#0a2a32;">${reason}</p>
            </td>
          </tr>
        </table>
        <p style="margin:0;font-size:15px;line-height:1.6;color:#0b4f5c;">
          Si tenés dudas, escribinos y te ayudamos.
        </p>
      `,
    }),
  }
}

export function emailPagoInicialConfirmado(nombreCompleto: string, monto: number) {
  const name = escapeHtml(nombreCompleto)
  const montoFmt = monto.toLocaleString('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: 0,
  })
  return {
    subject: 'Pago recibido — primer mes nexo',
    html: nexoEmailLayout({
      title: 'Pago confirmado',
      preheader: `Recibimos tu pago de ${montoFmt} por el primer mes de membresía nexo.`,
      bodyHtml: `
        <p style="margin:0 0 14px 0;font-size:16px;line-height:1.6;color:#0a2a32;">
          Hola <strong>${name}</strong>,
        </p>
        <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#0b4f5c;">
          Confirmamos el pago de <strong>${escapeHtml(montoFmt)}</strong> correspondiente al
          <strong>primer mes</strong> de tu membresía.
        </p>
        <p style="margin:0;font-size:15px;line-height:1.6;color:#0b4f5c;">
          Para activarla, completá la <strong>adhesión al débito automático</strong>.
          Cuando la firmes, tu credencial quedará disponible.
        </p>
      `,
    }),
  }
}
