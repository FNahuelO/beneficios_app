'use client'

import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useToast } from '@/components/ui/use-toast'
import { billingSettingsSchema, type BillingSettingsFormData } from '@/lib/validations'
import { CreditCard, Download, Database, Settings, Landmark } from 'lucide-react'

export default function AjustesAdminPage() {
  const { toast } = useToast()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [configured, setConfigured] = useState(false)
  const [env, setEnv] = useState('sandbox')

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<BillingSettingsFormData>({
    resolver: zodResolver(billingSettingsSchema),
    defaultValues: {
      pagosDebitoTarjetaEnabled: true,
      pagosDebitoCbuEnabled: true,
      suscripcionMontoMensual: 0,
      suscripcionDescripcion: 'Membresía nexo',
      suscripcionShortDesc: 'NEXO',
      suscripcionActivacion: 'PRIMER_COBRO',
      suscripcionDiaCobro: 1,
      suscripcionMaxRechazos: 3,
    },
  })

  const tarjetaEnabled = watch('pagosDebitoTarjetaEnabled')
  const cbuEnabled = watch('pagosDebitoCbuEnabled')
  const activacion = watch('suscripcionActivacion')

  useEffect(() => {
    const load = async () => {
      try {
        const response = await fetch('/api/settings/pagos')
        const data = await response.json()
        setConfigured(Boolean(data.configured))
        setEnv(data.env || 'sandbox')
        setValue('pagosDebitoTarjetaEnabled', data.pagosDebitoTarjetaEnabled ?? true)
        setValue('pagosDebitoCbuEnabled', data.pagosDebitoCbuEnabled ?? true)
        setValue('suscripcionMontoMensual', data.suscripcionMontoMensual ?? 0)
        setValue('suscripcionDescripcion', data.suscripcionDescripcion || 'Membresía nexo')
        setValue('suscripcionShortDesc', data.suscripcionShortDesc || 'NEXO')
        setValue('suscripcionActivacion', data.suscripcionActivacion || 'PRIMER_COBRO')
        setValue('suscripcionDiaCobro', data.suscripcionDiaCobro ?? 1)
        setValue('suscripcionMaxRechazos', data.suscripcionMaxRechazos ?? 3)
      } catch (error) {
        console.error(error)
        toast({
          title: 'Error',
          description: 'No se pudo cargar la configuración de pagos',
          variant: 'destructive',
        })
      } finally {
        setLoading(false)
      }
    }

    load()
  }, [setValue, toast])

  const onSubmit = async (data: BillingSettingsFormData) => {
    setSaving(true)
    try {
      const response = await fetch('/api/settings/pagos', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data),
      })

      if (!response.ok) {
        const errorData = await response.json()
        throw new Error(errorData.error || 'Error al guardar')
      }

      toast({
        title: 'Guardado',
        description: 'Configuración de cobro recurrente actualizada',
      })
    } catch (error: any) {
      toast({
        title: 'Error',
        description: error.message,
        variant: 'destructive',
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Ajustes Generales</h1>
        <p className="text-muted-foreground">Configuración y herramientas administrativas</p>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <CreditCard className="h-6 w-6 text-primary" />
            <CardTitle>Cobro recurrente</CardTitle>
          </div>
          <CardDescription>
            Débitos automáticos por tarjeta y/o CBU. Los medios habilitados se muestran en el
            registro.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Cargando...</p>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
              <div className="rounded-lg border p-4 text-sm">
                <p>
                  API Key:{' '}
                  <span className={configured ? 'text-green-600 font-medium' : 'text-destructive font-medium'}>
                    {configured ? 'Configurada' : 'No configurada (PAGOS360_API_KEY)'}
                  </span>
                </p>
                <p className="text-muted-foreground mt-1">Entorno: {env}</p>
                <p className="text-muted-foreground mt-1">
                  Webhook:{' '}
                  <code className="text-xs">
                    {typeof window !== 'undefined'
                      ? `${window.location.origin}/api/webhooks/pagos360`
                      : '/api/webhooks/pagos360'}
                  </code>
                </p>
              </div>

              <div className="space-y-3">
                <Label>Medios habilitados</Label>
                <div className="flex flex-col gap-3 sm:flex-row sm:gap-6">
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={tarjetaEnabled}
                      onCheckedChange={(checked) =>
                        setValue('pagosDebitoTarjetaEnabled', Boolean(checked), {
                          shouldValidate: true,
                        })
                      }
                    />
                    <CreditCard className="h-4 w-4" />
                    Débito automático tarjeta
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={cbuEnabled}
                      onCheckedChange={(checked) =>
                        setValue('pagosDebitoCbuEnabled', Boolean(checked), {
                          shouldValidate: true,
                        })
                      }
                    />
                    <Landmark className="h-4 w-4" />
                    Débito automático CBU
                  </label>
                </div>
                {errors.pagosDebitoTarjetaEnabled && (
                  <p className="text-sm text-destructive">
                    {errors.pagosDebitoTarjetaEnabled.message}
                  </p>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="suscripcionMontoMensual">Monto mensual (ARS)</Label>
                  <Input
                    id="suscripcionMontoMensual"
                    type="number"
                    step="0.01"
                    min="0"
                    {...register('suscripcionMontoMensual', { valueAsNumber: true })}
                  />
                  {errors.suscripcionMontoMensual && (
                    <p className="text-sm text-destructive">
                      {errors.suscripcionMontoMensual.message}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="suscripcionDiaCobro">Día de cobro del mes</Label>
                  <Input
                    id="suscripcionDiaCobro"
                    type="number"
                    min={1}
                    max={28}
                    {...register('suscripcionDiaCobro', { valueAsNumber: true })}
                  />
                  {errors.suscripcionDiaCobro && (
                    <p className="text-sm text-destructive">{errors.suscripcionDiaCobro.message}</p>
                  )}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="suscripcionDescripcion">Descripción del cobro</Label>
                  <Input id="suscripcionDescripcion" {...register('suscripcionDescripcion')} />
                  {errors.suscripcionDescripcion && (
                    <p className="text-sm text-destructive">
                      {errors.suscripcionDescripcion.message}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <Label htmlFor="suscripcionShortDesc">Descripción corta CBU (máx. 10)</Label>
                  <Input
                    id="suscripcionShortDesc"
                    maxLength={10}
                    {...register('suscripcionShortDesc')}
                  />
                  {errors.suscripcionShortDesc && (
                    <p className="text-sm text-destructive">{errors.suscripcionShortDesc.message}</p>
                  )}
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label>Activación (referencia)</Label>
                  <Select
                    value={activacion}
                    onValueChange={(value) =>
                      setValue('suscripcionActivacion', value as 'FIRMA' | 'PRIMER_COBRO')
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PRIMER_COBRO">CBU: al primer cobro</SelectItem>
                      <SelectItem value="FIRMA">Tarjeta: al firmar adhesión (tras pagar)</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    Flujo real: tarjeta = pagar → adherir → activar al firmar. CBU = adherir →
                    debitar → activar al paid.
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="suscripcionMaxRechazos">Máx. rechazos antes de inhabilitar</Label>
                  <Input
                    id="suscripcionMaxRechazos"
                    type="number"
                    min={1}
                    max={12}
                    {...register('suscripcionMaxRechazos', { valueAsNumber: true })}
                  />
                  {errors.suscripcionMaxRechazos && (
                    <p className="text-sm text-destructive">
                      {errors.suscripcionMaxRechazos.message}
                    </p>
                  )}
                </div>
              </div>

              <Button type="submit" disabled={saving}>
                {saving ? 'Guardando...' : 'Guardar configuración de pagos'}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <Database className="mb-2 h-8 w-8 text-primary" />
            <CardTitle>Exportar Datos</CardTitle>
            <CardDescription>Descargar información completa del sistema</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <Button variant="outline" className="w-full" asChild>
              <a href="/api/admin/registro?format=csv">
                <Download className="mr-2 h-4 w-4" />
                Exportar Usuarios (CSV)
              </a>
            </Button>
            <Button variant="outline" className="w-full" asChild>
              <a href="/api/admin/registro?format=xlsx">
                <Download className="mr-2 h-4 w-4" />
                Exportar Usuarios (Excel)
              </a>
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <Settings className="mb-2 h-8 w-8 text-primary" />
            <CardTitle>Información del Sistema</CardTitle>
            <CardDescription>Versión y estado de la aplicación</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Versión:</dt>
                <dd className="font-medium">1.0.0</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Base de datos:</dt>
                <dd className="font-medium">PostgreSQL</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-muted-foreground">Estado:</dt>
                <dd className="font-medium text-green-600">Operativo</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
