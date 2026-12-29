import { cn } from '@/lib/utils'

interface BrandMarkProps {
  className?: string
  showWordmark?: boolean
}

/**
 * Original geometric mark for Nekorabli (minimalist rounded emblem with subtle ear notch & play triangle).
 */
export function BrandMark({ className, showWordmark = true }: BrandMarkProps) {
  return (
    <span className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <svg
        width="30"
        height="30"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <rect x="2" y="2" width="28" height="28" rx="9" className="fill-primary" />
        <path
          d="M8.5 19.5V12.2L12.6 14.9C13.6 14.4 14.8 14.2 16 14.2C17.2 14.2 18.4 14.4 19.4 14.9L23.5 12.2V19.5C23.5 22.1 20.1 23.8 16 23.8C11.9 23.8 8.5 22.1 8.5 19.5Z"
          className="fill-primary-foreground"
        />
        <path d="M14.3 17.2L18.9 19.4L14.3 21.6V17.2Z" className="fill-primary" />
      </svg>
      {showWordmark && (
        <span className="flex items-baseline gap-1.5">
          <span className="text-[17px] font-semibold tracking-tight text-foreground">
            Nekorabli
          </span>
        </span>
      )}
    </span>
  )
}
