import {
  Select as UiSelect,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select'

export type SelectOption = { value: string; label: string }

/** App Select on the shadcn/Radix primitive. Old value/onChange API kept. */
export function Select({
  value,
  onChange,
  options,
  ariaLabel,
  disabled = false,
  className = '',
}: {
  value: string
  onChange: (value: string) => void
  options: SelectOption[]
  ariaLabel?: string
  disabled?: boolean
  className?: string
}) {
  return (
    <UiSelect value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger aria-label={ariaLabel} className={className}>
        <SelectValue placeholder="" />
      </SelectTrigger>
      <SelectContent>
        {options.map((opt) => (
          <SelectItem key={opt.value} value={opt.value}>
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </UiSelect>
  )
}
