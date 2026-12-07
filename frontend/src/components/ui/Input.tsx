import { useId, useState, type InputHTMLAttributes, type ReactNode, type Ref } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../lib/cn'

export type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string
  hint?: ReactNode
  error?: string
  suffix?: ReactNode
  /** React 19 passes ref as a prop; needed by React Hook Form's register(). */
  ref?: Ref<HTMLInputElement>
}

export function Input({
  label,
  hint,
  error,
  suffix,
  id,
  type = 'text',
  className,
  'aria-describedby': extraDescribedBy,
  ...props
}: InputProps) {
  const { t } = useTranslation()
  const autoId = useId()
  const inputId = id ?? autoId
  const own = error ? `${inputId}-error` : hint ? `${inputId}-hint` : undefined
  const describedBy = [own, extraDescribedBy].filter(Boolean).join(' ') || undefined
  const [revealed, setRevealed] = useState(false)
  const isPassword = type === 'password'

  return (
    // min-w-0: inside a grid or flex row the field shrinks to its column instead of keeping the
    // input's natural width (~20 characters) and spilling into the next one.
    <div className={cn('grid min-w-0 gap-1.5', className)}>
      <label htmlFor={inputId} className="text-text text-sm font-medium">
        {label}
      </label>
      <div
        className={cn(
          'bg-surface-2 ring-border focus-within:ring-primary flex h-12 min-w-0 items-center rounded-xl ring-1 transition-shadow ring-inset focus-within:ring-2',
          error && 'ring-danger focus-within:ring-danger',
        )}
      >
        <input
          id={inputId}
          type={isPassword && revealed ? 'text' : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className="text-text placeholder:text-muted h-full min-w-0 flex-1 bg-transparent px-4 text-base focus:outline-none"
          {...props}
        />
        {suffix && <span className="text-muted shrink-0 pr-4 text-sm">{suffix}</span>}
        {isPassword && (
          <button
            type="button"
            onClick={() => setRevealed((r) => !r)}
            className="text-muted hover:text-text grid h-11 w-11 place-items-center rounded-lg"
            aria-label={revealed ? t('common.hidePassword') : t('common.showPassword')}
          >
            {revealed ? <EyeOff className="size-5" aria-hidden /> : <Eye className="size-5" aria-hidden />}
          </button>
        )}
      </div>
      {error ? (
        <p id={`${inputId}-error`} className="text-danger text-sm">
          {error}
        </p>
      ) : hint ? (
        <p id={`${inputId}-hint`} className="text-muted text-sm">
          {hint}
        </p>
      ) : null}
    </div>
  )
}
