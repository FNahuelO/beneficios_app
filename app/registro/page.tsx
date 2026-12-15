'use client'

import { Suspense, useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useSearchParams } from 'next/navigation'
import {
  registroSchema,
  type RegistroFormData,
  adhesionSchema,
  type AdhesionFormData,
} from '@/lib/validations'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useToast } from '@/components/ui/use-toast'
import {
  CheckCircle,
  Info,
  CreditCard,
  Lock,
  Landmark,
  Mail,
  ArrowRight,
  ExternalLink,
} from 'lucide-react'
import Link from 'next/link'
import { FlowCallout, RegistrationStepper } from '@/components/registro/flow-guide'

type BillingPublicConfig = {
  pagosDebitoTarjetaEnabled: boolean
  pagosDebitoCbuEnabled: boolean
  suscripcionMontoMensual: number
  suscripcionDescripcion: string
  configured: boolean
}

type Step = 'registro' | 'elegir-medio' | 'adhesion' | 'esperando-firma' | 'pago-pendiente' | 'pago-rechazado'

function RegistroPageInner() {
  const searchParams = useSearchParams()
  const [loading, setLoading] = useState(false)
  const [step, setStep] = useState<Step>('registro')
  const [registrationId, setRegistrationId] = useState<string | null>(null)
  const [selectedMedio, setSelectedMedio] = useState<'TARJETA' | 'CBU'>('TARJETA')
  const [pagoLoading, setPagoLoading] = useState(false)
  const [billing, setBilling] = useState<BillingPublicConfig | null>(null)
  const [syncingPayment, setSyncingPayment] = useState(false)
  const [credencialLookup, setCredencialLookup] = useState<{
    documento: string
    email: string
  } | null>(null)
  const { toast } = useToast()

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<RegistroFormData>({
    resolver: zodResolver(registroSchema),
    defaultValues: { tipoDocumento: 'DNI' },
  })

  const {
    register: registerAdhesion,
    handleSubmit: handleSubmitAdhesion,
    setValue: setValueAdhesion,
    watch: watchAdhesion,
    formState: { errors: errorsAdhesion },
  } = useForm<AdhesionFormData>({
    resolver: zodResolver(adhesionSchema),
    defaultValues: {
      medio: 'TARJETA',
      titularNombre: '',
    } as AdhesionFormData,
  })

  const tipoDocumento = watch('tipoDocumento')
  const emailRegistrado = credencialLookup?.email || watch('email')
  const documentoRegistrado = credencialLookup?.documento || watch('documento')
  const medio = watchAdhesion('medio')
  const numeroTarjeta = watchAdhesion('medio') === 'TARJETA' ? watchAdhesion('numeroTarjeta') : ''

  const credencialHref =
    documentoRegistrado && emailRegistrado
      ? `/credencial?doc=${encodeURIComponent(documentoRegistrado)}&email=${encodeURIComponent(emailRegistrado)}`
      : '/credencial'

  useEffect(() => {
    fetch('/api/settings/pagos')
      .then((res) => res.json())
      .then((data: BillingPublicConfig) => {
        setBilling(data)
        const defaultMedio = data.pagosDebitoTarjetaEnabled
          ? 'TARJETA'
          : data.pagosDebitoCbuEnabled
            ? 'CBU'
            : 'TARJETA'
        setSelectedMedio(defaultMedio)
        setValueAdhesion('medio', defaultMedio)
      })
      .catch(() => {
        toast({
          title: 'Error',
          description: 'No se pudo cargar la configuración de pagos',
          variant: 'destructive',
        })
      })
  }, [setValueAdhesion, toast])

  // Retorno desde checkout Pagos360
  useEffect(() => {
    const paso = searchParams.get('paso')
    const rid = searchParams.get('rid')
    if (!rid) return

    setRegistrationId(rid)
    setValueAdhesion('registrationId', rid)

    const applyLookup = (data: { documento?: string; email?: string }) => {
      if (data.documento && data.email) {
        setCredencialLookup({ documento: data.documento, email: data.email })
      }
    }

    if (paso === 'pago-pendiente') {
      setStep('pago-pendiente')
      fetch(`/api/registro/suscripcion?registrationId=${encodeURIComponent(rid)}`)
        .then((res) => res.json())
        .then(applyLookup)
        .catch(() => {})
      return
    }
    if (paso === 'pago-rechazado') {
      setStep('pago-rechazado')
      return
    }
    if (paso === 'adhesion') {
      setSyncingPayment(true)
      setSelectedMedio('TARJETA')
      setValueAdhesion('medio', 'TARJETA')
      fetch(`/api/registro/suscripcion?registrationId=${encodeURIComponent(rid)}`)
        .then((res) => res.json())
        .then((data) => {
          applyLookup(data)
          if (data.subscription?.initialPaymentPaidAt || data.subscription?.canAdhere) {
            setStep('adhesion')
          } else {
            setStep('pago-pendiente')
          }
        })
        .catch(() => setStep('pago-pendiente'))
        .finally(() => setSyncingPayment(false))
    }
  }, [searchParams, setValueAdhesion])

  const onSubmit = async (data: RegistroFormData) => {
    setLoading(true)
    try {
      const response = await fetch('/api/registro', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Error al procesar la solicitud')
      }
      const responseData = await response.json()
      setRegistrationId(responseData.registrationId)
      setCredencialLookup({ documento: data.documento, email: data.email })
      setValueAdhesion('registrationId', responseData.registrationId)
      setValueAdhesion('titularNombre', `${data.nombre} ${data.apellido}`.slice(0, 50))
      setStep('elegir-medio')
      toast({
        title: 'Registro exitoso',
        description: 'Elegí cómo querés abonar tu membresía',
      })
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }

  const startTarjetaCheckout = async () => {
    if (!registrationId) return
    setPagoLoading(true)
    try {
      const response = await fetch('/api/registro/pago-inicial', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ registrationId }),
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error || 'Error al iniciar el pago')

      if (data.alreadyPaid) {
        setSelectedMedio('TARJETA')
        setValueAdhesion('medio', 'TARJETA')
        setStep('adhesion')
        return
      }

      if (!data.checkoutUrl) throw new Error('No se recibió URL de checkout')
      window.location.href = data.checkoutUrl
    } catch (err: any) {
      toast({ title: 'Error', description: err.message, variant: 'destructive' })
    } finally {
      setPagoLoading(false)
    }
  }

  const goToCbuAdhesion = () => {
    setSelectedMedio('CBU')
    setValueAdhesion('medio', 'CBU')
    setStep('adhesion')
  }

  const onSubmitAdhesion = async (data: AdhesionFormData) => {
    setPagoLoading(true)
    try {
      const response = await fetch('/api/registro/adhesion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })
      const responseData = await response.json()
      if (!response.ok) throw new Error(responseData.error || 'Error al crear la adhesión')
      setStep('esperando-firma')
      toast({ title: 'Adhesión creada', description: responseData.message })
    } catch (err: any) {
      toast({ title: 'Error en la adhesión', description: err.message, variant: 'destructive' })
    } finally {
      setPagoLoading(false)
    }
  }

  const formatCardNumber = (value: string) => {
    const cleaned = value.replace(/\s/g, '')
    const formatted = cleaned.match(/.{1,4}/g)?.join(' ') || cleaned
    return formatted.slice(0, 19)
  }

  const monto = billing?.suscripcionMontoMensual ?? 0

  if (syncingPayment) {
    return (
      <div className="min-h-screen nexo-atmosphere flex flex-col items-center justify-center px-4">
        <div className="w-full max-w-md text-center">
          <RegistrationStepper medio="TARJETA" current="adhesion" />
          <FlowCallout
            tone="success"
            eyebrow="Paso 2 listo"
            title="Confirmando tu pago del primer mes…"
          >
            En unos segundos vas a adherir el débito automático. Estás a un paso de activar tu
            membresía.
          </FlowCallout>
          <p className="text-sm text-[var(--nexo-deep)]/70">Esto puede demorar un momento.</p>
        </div>
      </div>
    )
  }

  if (step === 'esperando-firma') {
    return (
      <div className="min-h-screen nexo-atmosphere py-12">
        <div className="container max-w-2xl px-4">
          <RegistrationStepper medio={selectedMedio} current="firma" />
          <FlowCallout
            tone="success"
            eyebrow="Último paso"
            title="Estás a un paso de activar tu membresía"
          >
            {selectedMedio === 'TARJETA'
              ? 'Tu primer mes ya está pago. Solo falta autorizar el débito automático desde el email de Pagos360.'
              : 'Solo falta autorizar la adhesión CBU desde el email. Cuando se confirme el cobro, activamos tu membresía.'}
          </FlowCallout>
          <Card className="shadow-lg">
            <div className="h-7 rounded-t-lg bg-[var(--nexo-ink)]"></div>
            <CardHeader className="text-center">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[var(--nexo-mint)] text-[var(--nexo-teal)]">
                <Mail className="h-8 w-8" />
              </div>
              <CardTitle className="text-2xl text-[var(--nexo-deep)]">Revisá tu email</CardTitle>
              <CardDescription className="text-base text-[var(--nexo-deep)]/80">
                Buscá el correo de Pagos360 / TRABAJOYATEST con el asunto de solicitud de adhesión.
                {emailRegistrado ? (
                  <>
                    {' '}
                    Lo enviamos a <span className="font-medium text-[var(--nexo-ink)]">{emailRegistrado}</span>.
                  </>
                ) : null}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm text-[var(--nexo-deep)]">
              <ol className="list-decimal space-y-2 pl-5">
                <li>Abrí el mail de adhesión a débito automático.</li>
                <li>Tocá el enlace para confirmar / firmar.</li>
                <li>
                  {selectedMedio === 'TARJETA'
                    ? 'Al confirmar, tu membresía se activa sola (webhook).'
                    : 'Al confirmar, se programa el primer débito; cuando se acredite, se activa.'}
                </li>
              </ol>

              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-[var(--nexo-deep)]/60">
                  Abrí tu correo
                </p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <Button asChild variant="outline" className="w-full border-[var(--nexo-deep)]/20">
                    <a
                      href="https://mail.google.com/mail/u/0/#inbox"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Gmail
                      <ExternalLink className="ml-1.5 h-3.5 w-3.5 opacity-70" />
                    </a>
                  </Button>
                  <Button asChild variant="outline" className="w-full border-[var(--nexo-deep)]/20">
                    <a
                      href="https://outlook.live.com/mail/0/inbox"
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Outlook
                      <ExternalLink className="ml-1.5 h-3.5 w-3.5 opacity-70" />
                    </a>
                  </Button>
                  <Button asChild variant="outline" className="w-full border-[var(--nexo-deep)]/20">
                    <a href="mailto:" target="_blank" rel="noopener noreferrer">
                      App de correo
                      <ExternalLink className="ml-1.5 h-3.5 w-3.5 opacity-70" />
                    </a>
                  </Button>
                </div>
              </div>

              <div className="rounded-lg bg-[var(--nexo-mist)] p-4 text-[var(--nexo-deep)]/80">
                <p className="font-medium text-[var(--nexo-ink)]">¿No lo ves?</p>
                <p className="mt-1">Revisá spam o promociones. El mail puede tardar 1–2 minutos.</p>
              </div>
              <Button asChild className="w-full bg-[var(--nexo-aqua)] text-[var(--nexo-ink)] hover:bg-[var(--nexo-teal)] hover:text-white">
                <Link href={credencialHref}>Ya firmé — ir a mi credencial</Link>
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    )
  }

  if (step === 'pago-pendiente' || step === 'pago-rechazado') {
    return (
      <div className="min-h-screen nexo-atmosphere py-12">
        <div className="container max-w-2xl px-4">
          <RegistrationStepper medio="TARJETA" current="pago" />
          <FlowCallout
            tone="warn"
            eyebrow="Paso 2 de 4"
            title={
              step === 'pago-rechazado'
                ? 'El pago no se completó'
                : 'Todavía no confirmamos el pago'
            }
          >
            {step === 'pago-rechazado'
              ? 'Podés reintentar con otra tarjeta. Sin el pago del primer mes no podemos activar la membresía.'
              : 'Si ya pagaste en Pagos360, tocá “Ya pagué”. Después te pedimos adherir el débito automático.'}
          </FlowCallout>
          <Card className="shadow-lg">
            <div className="h-7 rounded-t-lg bg-[var(--nexo-ink)]"></div>
            <CardHeader>
              <CardTitle className="text-[var(--nexo-deep)]">
                {step === 'pago-rechazado' ? 'Pago rechazado' : 'Pago pendiente'}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Button
                className="w-full bg-[var(--nexo-aqua)] text-[var(--nexo-ink)] hover:bg-[var(--nexo-teal)] hover:text-white"
                disabled={pagoLoading || !registrationId}
                onClick={startTarjetaCheckout}
              >
                {pagoLoading ? 'Redirigiendo...' : 'Reintentar pago del primer mes'}
              </Button>
              {registrationId && (
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={async () => {
                    setSyncingPayment(true)
                    const res = await fetch(
                      `/api/registro/suscripcion?registrationId=${encodeURIComponent(registrationId)}`
                    )
                    const data = await res.json()
                    setSyncingPayment(false)
                    if (data.subscription?.initialPaymentPaidAt) {
                      setSelectedMedio('TARJETA')
                      setValueAdhesion('medio', 'TARJETA')
                      setStep('adhesion')
                    } else {
                      toast({
                        title: 'Aún no confirmado',
                        description: 'El pago todavía no figura como acreditado',
                      })
                    }
                  }}
                >
                  Ya pagué — verificar
                </Button>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    )
  }

  if (step === 'elegir-medio' && registrationId) {
    return (
      <div className="min-h-screen nexo-atmosphere py-12">
        <div className="container max-w-2xl px-4">
          <RegistrationStepper medio={null} current="pago" />
          <div className="mb-6 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--nexo-mint)] text-[var(--nexo-teal)]">
              <CheckCircle className="h-7 w-7" />
            </div>
            <h1 className="mb-2 text-3xl font-bold tracking-tight text-[var(--nexo-deep)]">
              Datos guardados
            </h1>
            <p className="text-[var(--nexo-deep)]/80">
              {billing?.suscripcionDescripcion || 'Membresía'} —{' '}
              {monto > 0 ? `$${monto.toLocaleString('es-AR')} ARS / mes` : 'Monto a configurar'}
            </p>
          </div>

          <FlowCallout eyebrow="Siguiente" title="Elegí cómo activar tu membresía">
            Con tarjeta pagás el primer mes ahora y después adherís el débito automático. Con CBU
            firmás una adhesión y el cobro se programa en días hábiles.
          </FlowCallout>

          <div className="grid gap-4">
            {billing?.pagosDebitoTarjetaEnabled && (
              <Card className="shadow-lg">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-[var(--nexo-deep)]">
                    <CreditCard className="h-5 w-5" />
                    Tarjeta
                  </CardTitle>
                  <CardDescription className="space-y-2 text-[var(--nexo-deep)]/75">
                    <span className="block font-medium text-[var(--nexo-ink)]">
                      Te quedan 3 pasos
                    </span>
                    <span className="block">
                      1) Pagar primer mes en Pagos360 · 2) Adherir débito · 3) Firmar por email
                    </span>
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button
                    className="w-full bg-[var(--nexo-aqua)] text-[var(--nexo-ink)] hover:bg-[var(--nexo-teal)] hover:text-white"
                    disabled={pagoLoading || !billing.configured || monto <= 0}
                    onClick={startTarjetaCheckout}
                  >
                    {pagoLoading ? 'Redirigiendo a Pagos360...' : 'Pagar primer mes'}
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                  <p className="mt-3 text-center text-xs text-[var(--nexo-deep)]/60">
                    Te vamos a llevar al checkout seguro de Pagos360 y después volvés a nexo.
                  </p>
                </CardContent>
              </Card>
            )}

            {billing?.pagosDebitoCbuEnabled && (
              <Card className="shadow-lg">
                <CardHeader>
                  <CardTitle className="flex items-center gap-2 text-[var(--nexo-deep)]">
                    <Landmark className="h-5 w-5" />
                    CBU / Débito en cuenta
                  </CardTitle>
                  <CardDescription className="space-y-2 text-[var(--nexo-deep)]/75">
                    <span className="block font-medium text-[var(--nexo-ink)]">
                      Te quedan 2 pasos
                    </span>
                    <span className="block">
                      1) Cargar CBU · 2) Firmar adhesión por email (el cobro no es inmediato)
                    </span>
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <Button
                    variant="outline"
                    className="w-full"
                    disabled={!billing.configured || monto <= 0}
                    onClick={goToCbuAdhesion}
                  >
                    Continuar con CBU
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Button>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      </div>
    )
  }

  if (step === 'adhesion' && registrationId) {
    return (
      <div className="min-h-screen nexo-atmosphere py-12">
        <div className="container max-w-2xl px-4">
          <RegistrationStepper
            medio={medio === 'CBU' ? 'CBU' : 'TARJETA'}
            current="adhesion"
          />
          <FlowCallout
            tone="success"
            eyebrow={medio === 'TARJETA' ? 'Paso 3 de 4' : 'Paso 2 de 3'}
            title={
              medio === 'TARJETA'
                ? '¡Pago confirmado! Estás a un paso de activar tu suscripción'
                : 'Cargá tu CBU para autorizar el débito automático'
            }
          >
            {medio === 'TARJETA'
              ? 'Ahora adherís la tarjeta al débito automático. Después Pagos360 te manda un email para firmar y ahí se activa la membresía.'
              : 'Con CBU no hay checkout ahora: firmás la adhesión y el primer cobro se programa con al menos 3 días hábiles.'}
          </FlowCallout>
          <Card className="shadow-lg">
            <div className="h-7 rounded-t-lg bg-[var(--nexo-ink)]"></div>
            <CardHeader>
              <div className="flex items-center gap-2">
                {medio === 'CBU' ? (
                  <Landmark className="h-5 w-5 text-[var(--nexo-deep)]" />
                ) : (
                  <CreditCard className="h-5 w-5 text-[var(--nexo-deep)]" />
                )}
                <CardTitle className="text-xl text-[var(--nexo-deep)]">
                  {medio === 'TARJETA'
                    ? 'Adherir débito automático'
                    : 'Débito automático por CBU'}
                </CardTitle>
              </div>
              <CardDescription>
                <div className="mt-2 flex items-center gap-2">
                  <Lock className="h-4 w-4" />
                  <span>
                    {medio === 'TARJETA'
                      ? 'Primer mes ya pago. Al firmar la adhesión se activa tu membresía.'
                      : 'Al firmar se programa el primer débito; la membresía se activa al acreditarse.'}
                  </span>
                </div>
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSubmitAdhesion(onSubmitAdhesion)} className="space-y-6">
                <input type="hidden" {...registerAdhesion('registrationId')} />

                <div className="space-y-2">
                  <Label htmlFor="titularNombre" className="text-[var(--nexo-deep)]">
                    Nombre del adherente
                  </Label>
                  <Input
                    id="titularNombre"
                    className="border-gray-300"
                    {...registerAdhesion('titularNombre')}
                  />
                  {errorsAdhesion.titularNombre && (
                    <p className="text-sm text-destructive">
                      {errorsAdhesion.titularNombre.message}
                    </p>
                  )}
                </div>

                {medio === 'TARJETA' && (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="numeroTarjeta" className="text-[var(--nexo-deep)]">
                        Número de tarjeta
                      </Label>
                      <Input
                        id="numeroTarjeta"
                        placeholder="5275 7100 0000 0001"
                        className="border-gray-300"
                        maxLength={19}
                        value={numeroTarjeta || ''}
                        onChange={(e) =>
                          setValueAdhesion('numeroTarjeta', formatCardNumber(e.target.value), {
                            shouldValidate: true,
                          })
                        }
                      />
                      {'numeroTarjeta' in errorsAdhesion && errorsAdhesion.numeroTarjeta && (
                        <p className="text-sm text-destructive">
                          {errorsAdhesion.numeroTarjeta.message}
                        </p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="nombreTitularTarjeta" className="text-[var(--nexo-deep)]">
                        Nombre del titular de la tarjeta
                      </Label>
                      <Input
                        id="nombreTitularTarjeta"
                        placeholder="JUAN PEREZ"
                        className="border-gray-300 uppercase"
                        onChange={(e) =>
                          setValueAdhesion('nombreTitularTarjeta', e.target.value.toUpperCase(), {
                            shouldValidate: true,
                          })
                        }
                      />
                      {'nombreTitularTarjeta' in errorsAdhesion &&
                        errorsAdhesion.nombreTitularTarjeta && (
                          <p className="text-sm text-destructive">
                            {errorsAdhesion.nombreTitularTarjeta.message}
                          </p>
                        )}
                    </div>
                  </>
                )}

                {medio === 'CBU' && (
                  <>
                    <div className="space-y-2">
                      <Label htmlFor="cbuNumber" className="text-[var(--nexo-deep)]">
                        CBU (22 dígitos)
                      </Label>
                      <Input
                        id="cbuNumber"
                        placeholder="3220001805000046360015"
                        className="border-gray-300"
                        maxLength={22}
                        {...registerAdhesion('cbuNumber' as keyof AdhesionFormData)}
                      />
                      {'cbuNumber' in errorsAdhesion && errorsAdhesion.cbuNumber && (
                        <p className="text-sm text-destructive">
                          {errorsAdhesion.cbuNumber.message}
                        </p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="cbuHolderName" className="text-[var(--nexo-deep)]">
                        Titular de la cuenta
                      </Label>
                      <Input
                        id="cbuHolderName"
                        className="border-gray-300"
                        {...registerAdhesion('cbuHolderName' as keyof AdhesionFormData)}
                      />
                      {'cbuHolderName' in errorsAdhesion && errorsAdhesion.cbuHolderName && (
                        <p className="text-sm text-destructive">
                          {errorsAdhesion.cbuHolderName.message}
                        </p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="cbuHolderIdNumber" className="text-[var(--nexo-deep)]">
                        CUIT/CUIL del titular
                      </Label>
                      <Input
                        id="cbuHolderIdNumber"
                        placeholder="20123456789"
                        className="border-gray-300"
                        {...registerAdhesion('cbuHolderIdNumber' as keyof AdhesionFormData)}
                      />
                      {'cbuHolderIdNumber' in errorsAdhesion &&
                        errorsAdhesion.cbuHolderIdNumber && (
                          <p className="text-sm text-destructive">
                            {errorsAdhesion.cbuHolderIdNumber.message}
                          </p>
                        )}
                    </div>
                  </>
                )}

                <div className="flex items-start gap-2 rounded-lg bg-[var(--nexo-mist)] p-4">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[var(--nexo-teal)]" />
                  <p className="text-sm text-[var(--nexo-deep)]">
                    Después de enviar, Pagos360 te manda un email para firmar. No guardamos el
                    número completo de tarjeta ni el CBU.
                  </p>
                </div>

                <Button
                  type="submit"
                  className="w-full bg-[var(--nexo-aqua)] text-[var(--nexo-ink)] hover:bg-[var(--nexo-teal)] hover:text-white"
                  size="lg"
                  disabled={pagoLoading}
                >
                  {pagoLoading
                    ? 'Creando adhesión...'
                    : medio === 'TARJETA'
                      ? 'Continuar — recibir email de firma'
                      : 'Continuar — adherir CBU'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen nexo-atmosphere py-12">
      <div className="container max-w-4xl px-4">
        <div className="mb-6 text-center">
          <h1 className="font-display mb-2 text-4xl font-bold tracking-tight text-[var(--nexo-deep)]">
            Sumate a nexo
          </h1>
          <p className="text-lg text-[var(--nexo-deep)]">
            Completá el formulario para acceder a salud, telemedicina y beneficios
          </p>
        </div>

        <RegistrationStepper medio={null} current="datos" />
        <FlowCallout eyebrow="Paso 1" title="Empezá con tus datos">
          Después vas a pagar el primer mes (tarjeta) o adherir un CBU, y firmar el débito
          automático. La membresía se activa al completar esos pasos.
        </FlowCallout>

        <div className="rounded-lg bg-white shadow-lg">
          <div className="h-7 rounded-t-lg bg-[var(--nexo-ink)]"></div>
          <div className="p-8">
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-8">
              <div className="space-y-4">
                <div>
                  <h2 className="text-xl font-semibold text-[var(--nexo-deep)]">Datos Personales</h2>
                  <p className="text-sm text-gray-500">Todos los campos son obligatorios</p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="nombre" className="text-[var(--nexo-deep)]">
                        Nombre
                      </Label>
                      <Input id="nombre" className="border-gray-300" {...register('nombre')} />
                      {errors.nombre && (
                        <p className="text-sm text-destructive">{errors.nombre.message}</p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="tipoDocumento" className="text-[var(--nexo-deep)]">
                        Tipo de Documento
                      </Label>
                      <Select
                        value={tipoDocumento}
                        onValueChange={(value) =>
                          setValue('tipoDocumento', value as 'DNI' | 'CUIT')
                        }
                      >
                        <SelectTrigger className="border-gray-300">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="DNI">DNI</SelectItem>
                          <SelectItem value="CUIT">CUIT</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="telefono" className="text-[var(--nexo-deep)]">
                        Teléfono
                      </Label>
                      <Input id="telefono" className="border-gray-300" {...register('telefono')} />
                      {errors.telefono && (
                        <p className="text-sm text-destructive">{errors.telefono.message}</p>
                      )}
                    </div>
                  </div>

                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label htmlFor="apellido" className="text-[var(--nexo-deep)]">
                        Apellido
                      </Label>
                      <Input id="apellido" className="border-gray-300" {...register('apellido')} />
                      {errors.apellido && (
                        <p className="text-sm text-destructive">{errors.apellido.message}</p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="documento" className="text-[var(--nexo-deep)]">
                        Número de Documento
                      </Label>
                      <Input
                        id="documento"
                        className="border-gray-300"
                        {...register('documento')}
                      />
                      {errors.documento && (
                        <p className="text-sm text-destructive">{errors.documento.message}</p>
                      )}
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="email" className="text-[var(--nexo-deep)]">
                        Email
                      </Label>
                      <Input
                        id="email"
                        type="email"
                        className="border-gray-300"
                        {...register('email')}
                      />
                      {errors.email && (
                        <p className="text-sm text-destructive">{errors.email.message}</p>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-4">
                <h2 className="text-xl font-semibold text-[var(--nexo-deep)]">Dirección</h2>
                <div className="space-y-2">
                  <Label htmlFor="domicilio" className="text-[var(--nexo-deep)]">
                    Domicilio
                  </Label>
                  <Input id="domicilio" className="border-gray-300" {...register('domicilio')} />
                  {errors.domicilio && (
                    <p className="text-sm text-destructive">{errors.domicilio.message}</p>
                  )}
                </div>
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-2">
                    <Label htmlFor="ciudad">Ciudad</Label>
                    <Input id="ciudad" className="border-gray-300" {...register('ciudad')} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="provincia">Provincia</Label>
                    <Input id="provincia" className="border-gray-300" {...register('provincia')} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="pais">País</Label>
                    <Input id="pais" className="border-gray-300" {...register('pais')} />
                  </div>
                </div>
              </div>

              <Button
                type="submit"
                className="w-full bg-[var(--nexo-aqua)] text-[var(--nexo-ink)] hover:bg-[var(--nexo-teal)] hover:text-white"
                size="lg"
                disabled={loading}
              >
                {loading ? 'Procesando...' : 'Continuar al pago'}
              </Button>
            </form>
          </div>
        </div>
      </div>
    </div>
  )
}

export default function RegistroPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen nexo-atmosphere flex items-center justify-center">
          <p>Cargando...</p>
        </div>
      }
    >
      <RegistroPageInner />
    </Suspense>
  )
}
