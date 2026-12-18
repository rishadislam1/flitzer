import { cn } from '@/lib/utils'

/** A small single-choice control built on native radio buttons. */
export function Choice<T extends string>({
  name,
  label,
  options,
  value,
  onChange,
}: {
  name: string
  label: string
  options: Record<T, string>
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1">
      {(Object.keys(options) as T[]).map((option) => (
        <label
          key={option}
          className={cn(
            'cursor-pointer rounded-md border px-2.5 py-1 text-xs transition-colors has-focus-visible:outline-2 has-focus-visible:outline-accent',
            option === value ? 'border-accent bg-accent/15' : 'text-muted hover:bg-elevated',
          )}
        >
          <input
            type="radio"
            className="sr-only"
            name={name}
            checked={option === value}
            onChange={() => onChange(option)}
          />
          {options[option]}
        </label>
      ))}
    </div>
  )
}
