import React, { useMemo } from 'react'

const CONFETTI_LEFT_CLASSES = [
  'left-[4%]',
  'left-[10%]',
  'left-[16%]',
  'left-[22%]',
  'left-[28%]',
  'left-[34%]',
  'left-[40%]',
  'left-[46%]',
  'left-[52%]',
  'left-[58%]',
  'left-[64%]',
  'left-[70%]',
  'left-[76%]',
  'left-[82%]',
  'left-[88%]',
  'left-[94%]',
] as const

const CONFETTI_COLOR_CLASSES = [
  'bg-brand-primary',
  'bg-status-success',
  'bg-status-warning',
  'bg-status-danger',
  'bg-sky-500',
  'bg-violet-500',
] as const

const CONFETTI_DELAY_CLASSES = [
  'delay-0',
  'delay-150',
  'delay-300',
  'delay-500',
  'delay-700',
  'delay-1000',
] as const

const CONFETTI_DURATION_CLASSES = [
  'duration-1000',
  'duration-[1800ms]',
  'duration-[2200ms]',
  'duration-[2500ms]',
] as const

export const ConfettiEffect: React.FC = () => {
  const pieces = useMemo(() => {
    return Array.from({ length: 36 }).map((_, i) => ({
      id: i,
      leftClass: CONFETTI_LEFT_CLASSES[i % CONFETTI_LEFT_CLASSES.length],
      colorClass: CONFETTI_COLOR_CLASSES[i % CONFETTI_COLOR_CLASSES.length],
      delayClass: CONFETTI_DELAY_CLASSES[i % CONFETTI_DELAY_CLASSES.length],
      durationClass: CONFETTI_DURATION_CLASSES[i % CONFETTI_DURATION_CLASSES.length],
      sizeClass:
        i % 3 === 0
          ? 'w-2 h-4 rounded-xs'
          : i % 3 === 1
            ? 'w-2.5 h-2.5 rounded-full'
            : 'w-3 h-2 rounded-xs',
    }))
  }, [])

  return (
    <div
      data-testid="confetti-effect"
      aria-hidden="true"
      className="absolute inset-0 pointer-events-none overflow-hidden z-20"
    >
      {pieces.map((p) => (
        <span
          key={p.id}
          className={`absolute top-0 opacity-0 animate-[confettiDrop_2.5s_ease-out_forwards] ${p.leftClass} ${p.colorClass} ${p.delayClass} ${p.durationClass} ${p.sizeClass}`}
        />
      ))}
    </div>
  )
}
