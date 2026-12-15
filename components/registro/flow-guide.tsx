import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export type FlowStepId = 'datos' | 'pago' | 'adhesion' | 'firma'

type StepDef = {
  id: FlowStepId
  label: string
  short: string
}

const TARJETA_STEPS: StepDef[] = [
  { id: 'datos', label: 'Tus datos', short: '1' },
  { id: 'pago', label: 'Primer mes', short: '2' },
  { id: 'adhesion', label: 'Débito automático', short: '3' },
  { id: 'firma', label: 'Activación', short: '4' },
]

const CBU_STEPS: StepDef[] = [
  { id: 'datos', label: 'Tus datos', short: '1' },
  { id: 'adhesion', label: 'Adhesión CBU', short: '2' },
  { id: 'firma', label: 'Activación', short: '3' },
]

export function getStepsForMedio(medio: 'TARJETA' | 'CBU' | null) {
  return medio === 'CBU' ? CBU_STEPS : TARJETA_STEPS
}

export function RegistrationStepper({
  medio,
  current,
}: {
  medio: 'TARJETA' | 'CBU' | null
  current: FlowStepId
}) {
  const steps = getStepsForMedio(medio)
  const currentIndex = Math.max(
    0,
    steps.findIndex((s) => s.id === current)
  )

  return (
    <nav aria-label="Progreso de activación" className="mb-8">
      <ol className="flex items-start justify-between gap-1">
        {steps.map((step, index) => {
          const done = index < currentIndex
          const active = index === currentIndex
          return (
            <li key={step.id} className="flex flex-1 flex-col items-center text-center">
              <div className="mb-2 flex w-full items-center">
                {index > 0 && (
                  <div
                    className={cn(
                      'h-0.5 flex-1',
                      done || active ? 'bg-[var(--nexo-teal)]' : 'bg-[var(--nexo-deep)]/15'
                    )}
                  />
                )}
                <span
                  className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                    done && 'bg-[var(--nexo-teal)] text-white',
                    active && 'bg-[var(--nexo-ink)] text-white',
                    !done && !active && 'bg-white text-[var(--nexo-deep)]/50 ring-1 ring-[var(--nexo-deep)]/20'
                  )}
                >
                  {done ? <Check className="h-4 w-4" /> : step.short}
                </span>
                {index < steps.length - 1 && (
                  <div
                    className={cn(
                      'h-0.5 flex-1',
                      done ? 'bg-[var(--nexo-teal)]' : 'bg-[var(--nexo-deep)]/15'
                    )}
                  />
                )}
              </div>
              <span
                className={cn(
                  'max-w-[5.5rem] text-[11px] leading-tight sm:max-w-none sm:text-xs',
                  active ? 'font-semibold text-[var(--nexo-ink)]' : 'text-[var(--nexo-deep)]/60'
                )}
              >
                {step.label}
              </span>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

export function FlowCallout({
  eyebrow,
  title,
  children,
  tone = 'info',
}: {
  eyebrow?: string
  title: string
  children: React.ReactNode
  tone?: 'info' | 'success' | 'warn'
}) {
  const tones = {
    info: 'border-[var(--nexo-aqua)]/40 bg-[var(--nexo-mint)]/60 text-[var(--nexo-deep)]',
    success: 'border-emerald-300 bg-emerald-50 text-emerald-900',
    warn: 'border-amber-300 bg-amber-50 text-amber-950',
  }

  return (
    <div className={cn('mb-6 rounded-xl border px-4 py-3 sm:px-5 sm:py-4', tones[tone])}>
      {eyebrow && (
        <p className="mb-1 text-[11px] font-bold uppercase tracking-[0.08em] opacity-80">
          {eyebrow}
        </p>
      )}
      <p className="text-sm font-semibold sm:text-base">{title}</p>
      <div className="mt-1 text-sm leading-relaxed opacity-90">{children}</div>
    </div>
  )
}
