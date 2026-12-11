'use client'

import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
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
import { CheckCircle, Info, CreditCard, Lock, Landmark, Mail } from 'lucide-react'

type BillingPublicConfig = {
  pagosDebitoTarjetaEnabled: boolean
  pagosDebitoCbuEnabled: boolean
  suscripcionMontoMensual: number
  suscripcionDescripcion: string
  suscripcionActivacion: 'FIRMA' | 'PRIMER_COBRO'
  configured: boolean
}

export default function RegistroPage() {
  const [loading, setLoading] = useState(false)
  const [showPago, setShowPago] = useState(false)
  const [adhesionDone, setAdhesionDone] = useState(false)
  const [registrationId, setRegistrationId] = useState<string | null>(null)
  const [pagoLoading, setPagoLoading] = useState(false)
  const [billing, setBilling] = useState<BillingPublicConfig | null>(null)
  const { toast } = useToast()

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<RegistroFormData>({
    resolver: zodResolver(registroSchema),
    defaultValues: {
      tipoDocumento: 'DNI',
    },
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
  const medio = watchAdhesion('medio')
  const numeroTarjeta = watchAdhesion('medio') === 'TARJETA' ? watchAdhesion('numeroTarjeta') : ''

  useEffect(() => {
    fetch('/api/settings/pagos')
      .then((res) => res.json())
      .then((data: BillingPublicConfig) => {
        setBilling(data)
        if (data.pagosDebitoTarjetaEnabled) {
          setValueAdhesion('medio', 'TARJETA')
        } else if (data.pagosDebitoCbuEnabled) {
          setValueAdhesion('medio', 'CBU')
        }
      })
      .catch(() => {
        toast({
          title: 'Error',
          description: 'No se pudo cargar la configuración de pagos',
          variant: 'destructive',
        })
      })
  }, [setValueAdhesion, toast])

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
      setShowPago(true)
      setValueAdhesion('registrationId', responseData.registrationId)
      setValueAdhesion('titularNombre', `${data.nombre} ${data.apellido}`.slice(0, 50))

      toast({
        title: 'Registro exitoso',
        description: 'Ahora adherí el débito automático para activar tu membresía',
      })
    } catch (err: any) {
      toast({
        title: 'Error',
        description: err.message,
        variant: 'destructive',
      })
    } finally {
      setLoading(false)
    }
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
      if (!response.ok) {
        throw new Error(responseData.error || 'Error al crear la adhesión')
      }

      setAdhesionDone(true)
      toast({
        title: 'Adhesión creada',
        description: responseData.message,
      })
    } catch (err: any) {
      toast({
        title: 'Error en la adhesión',
        description: err.message,
        variant: 'destructive',
      })
    } finally {
      setPagoLoading(false)
    }
  }

  const formatCardNumber = (value: string) => {
    const cleaned = value.replace(/\s/g, '')
    const formatted = cleaned.match(/.{1,4}/g)?.join(' ') || cleaned
    return formatted.slice(0, 19)
  }

  if (adhesionDone) {
    return (
      <div className="min-h-screen nexo-atmosphere py-12">
        <div className="container max-w-2xl px-4">
          <Card className="shadow-lg">
            <div className="h-7 rounded-t-lg bg-[var(--nexo-ink)]"></div>
            <CardHeader className="text-center">
              <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-green-100 text-green-600">
                <Mail className="h-8 w-8" />
              </div>
              <CardTitle className="text-2xl text-[var(--nexo-deep)]">Revisá tu email</CardTitle>
              <CardDescription className="text-base">
                Te enviamos la solicitud de firma de Pagos360 para autorizar el débito automático.
                Cuando la firmes, procesaremos el cobro de tu membresía.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 text-sm text-[var(--nexo-deep)]">
              <div className="flex items-start gap-2 rounded-lg bg-blue-50 p-4">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                <p>
                  {billing?.suscripcionActivacion === 'FIRMA'
                    ? 'Tu credencial se activará al firmar la adhesión.'
                    : 'Tu credencial se activará cuando se confirme el primer cobro.'}
                </p>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    )
  }

  if (showPago && registrationId) {
    const monto = billing?.suscripcionMontoMensual ?? 0

    return (
      <div className="min-h-screen nexo-atmosphere py-12">
        <div className="container max-w-2xl px-4">
          <div className="mb-8 text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-green-100 text-green-600">
              <CheckCircle className="h-8 w-8" />
            </div>
            <h1 className="mb-2 text-4xl font-bold tracking-tight text-[var(--nexo-deep)]">
              Registro Exitoso
            </h1>
            <p className="text-lg text-[var(--nexo-deep)]">
              Adherí el débito automático para activar tu membresía
            </p>
          </div>

          <Card className="shadow-lg">
            <div className="h-7 rounded-t-lg bg-[var(--nexo-ink)]"></div>
            <CardHeader>
              <div className="flex items-center gap-2">
                <CreditCard className="h-5 w-5 text-[var(--nexo-deep)]" />
                <CardTitle className="text-xl text-[var(--nexo-deep)]">Débito automático</CardTitle>
              </div>
              <CardDescription>
                <div className="mt-2 flex items-center gap-2">
                  <Lock className="h-4 w-4" />
                  <span>
                    {billing?.suscripcionDescripcion || 'Membresía'} —{' '}
                    {monto > 0
                      ? `$${monto.toLocaleString('es-AR')} ARS / mes`
                      : 'Monto a configurar'}
                  </span>
                </div>
              </CardDescription>
            </CardHeader>
            <CardContent>
              {!billing?.configured ? (
                <div className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900">
                  El cobro aún no está disponible. Intentá más tarde o contactá a soporte.
                </div>
              ) : (
                <form onSubmit={handleSubmitAdhesion(onSubmitAdhesion)} className="space-y-6">
                  <input type="hidden" {...registerAdhesion('registrationId')} />

                  <div className="space-y-2">
                    <Label className="text-[var(--nexo-deep)]">Medio de débito</Label>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {billing.pagosDebitoTarjetaEnabled && (
                        <button
                          type="button"
                          onClick={() => setValueAdhesion('medio', 'TARJETA')}
                          className={`flex items-center gap-2 rounded-lg border p-3 text-left text-sm ${
                            medio === 'TARJETA'
                              ? 'border-[var(--nexo-teal)] bg-[var(--nexo-aqua)]/20'
                              : 'border-gray-200'
                          }`}
                        >
                          <CreditCard className="h-4 w-4" />
                          Tarjeta
                        </button>
                      )}
                      {billing.pagosDebitoCbuEnabled && (
                        <button
                          type="button"
                          onClick={() => setValueAdhesion('medio', 'CBU')}
                          className={`flex items-center gap-2 rounded-lg border p-3 text-left text-sm ${
                            medio === 'CBU'
                              ? 'border-[var(--nexo-teal)] bg-[var(--nexo-aqua)]/20'
                              : 'border-gray-200'
                          }`}
                        >
                          <Landmark className="h-4 w-4" />
                          CBU
                        </button>
                      )}
                    </div>
                  </div>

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
                          placeholder="1234 5678 9012 3456"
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
                          {...registerAdhesion('nombreTitularTarjeta' as keyof AdhesionFormData)}
                          onChange={(e) =>
                            setValueAdhesion(
                              'nombreTitularTarjeta',
                              e.target.value.toUpperCase(),
                              { shouldValidate: true }
                            )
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
                          placeholder="0000000000000000000000"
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

                  <div className="flex items-start gap-2 rounded-lg bg-blue-50 p-4">
                    <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                    <p className="text-sm text-blue-800">
                      Pagos360 te va a pedir firmar/autorizar la adhesión por email. No guardamos el
                      número completo de tarjeta ni el CBU en nuestra base.
                    </p>
                  </div>

                  <Button
                    type="submit"
                    className="w-full bg-[var(--nexo-aqua)] text-[var(--nexo-ink)] hover:bg-[var(--nexo-teal)] hover:text-white"
                    size="lg"
                    disabled={pagoLoading || monto <= 0}
                  >
                    {pagoLoading ? 'Creando adhesión...' : 'Adherir débito automático'}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen nexo-atmosphere py-12">
      <div className="container max-w-4xl px-4">
        <div className="mb-8 text-center">
          <h1 className="font-display mb-2 text-4xl font-bold tracking-tight text-[var(--nexo-deep)]">
            Sumate a nexo
          </h1>
          <p className="text-lg text-[var(--nexo-deep)]">
            Completá el formulario para acceder a salud, telemedicina y beneficios
          </p>
        </div>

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
                      <Input
                        id="nombre"
                        placeholder="Juan"
                        className="border-gray-300"
                        {...register('nombre')}
                      />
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
                      {errors.tipoDocumento && (
                        <p className="text-sm text-destructive">{errors.tipoDocumento.message}</p>
                      )}
                    </div>

                    <div className="space-y-2">
                      <Label htmlFor="telefono" className="text-[var(--nexo-deep)]">
                        Teléfono
                      </Label>
                      <Input
                        id="telefono"
                        placeholder="+5234567485"
                        className="border-gray-300"
                        {...register('telefono')}
                      />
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
                      <Input
                        id="apellido"
                        placeholder="Perez"
                        className="border-gray-300"
                        {...register('apellido')}
                      />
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
                        placeholder="12345676"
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
                        placeholder="tu@email.com"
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
                  <Input
                    id="domicilio"
                    placeholder="Av. exxxxx123"
                    className="border-gray-300"
                    {...register('domicilio')}
                  />
                  {errors.domicilio && (
                    <p className="text-sm text-destructive">{errors.domicilio.message}</p>
                  )}
                </div>

                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="space-y-2">
                    <Label htmlFor="ciudad" className="text-[var(--nexo-deep)]">
                      Ciudad
                    </Label>
                    <Input
                      id="ciudad"
                      placeholder="Buenos Aires"
                      className="border-gray-300"
                      {...register('ciudad')}
                    />
                    {errors.ciudad && (
                      <p className="text-sm text-destructive">{errors.ciudad.message}</p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="provincia" className="text-[var(--nexo-deep)]">
                      Provincia
                    </Label>
                    <Input
                      id="provincia"
                      placeholder="Buenos Aires"
                      className="border-gray-300"
                      {...register('provincia')}
                    />
                    {errors.provincia && (
                      <p className="text-sm text-destructive">{errors.provincia.message}</p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="pais" className="text-[var(--nexo-deep)]">
                      País
                    </Label>
                    <Input
                      id="pais"
                      placeholder="Argentina"
                      className="border-gray-300"
                      {...register('pais')}
                    />
                    {errors.pais && (
                      <p className="text-sm text-destructive">{errors.pais.message}</p>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-start gap-2">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
                <p className="text-sm text-gray-600">
                  Luego del registro vas a adherir un débito automático (tarjeta o CBU) con Pagos360
                  para activar tu membresía.
                </p>
              </div>

              <Button
                type="submit"
                className="w-full bg-[var(--nexo-aqua)] text-[var(--nexo-ink)] hover:bg-[var(--nexo-teal)] hover:text-white"
                size="lg"
                disabled={loading}
              >
                {loading ? 'Procesando...' : 'Enviar solicitud'}
              </Button>
            </form>
          </div>
        </div>
      </div>
    </div>
  )
}
