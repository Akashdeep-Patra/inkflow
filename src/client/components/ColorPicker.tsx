import { HexColorPicker } from 'react-colorful'
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover'
import { Input } from './ui/input'
import { Button } from './ui/button'
import { cn } from '@/client/lib/utils'

export function ColorPicker({
  value,
  onChange,
  label = 'Pick color',
  allowTransparent = false,
}: {
  value: string
  onChange: (value: string) => void
  label?: string
  allowTransparent?: boolean
}) {
  const color = /^#[0-9a-f]{6}$/i.test(value) ? value : '#ffffff'
  const isTransparent = value === 'transparent'

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'relative size-[26px] shrink-0 cursor-pointer overflow-hidden rounded-md border border-line p-0 shadow-[inset_0_0_0_1px_rgba(255,255,255,0.4)] focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
            isTransparent &&
              'bg-[repeating-conic-gradient(rgba(0,0,0,0.08)_0_25%,transparent_0_50%)] bg-[length:10px_10px]',
          )}
          title={label}
          aria-label={label}
          style={isTransparent ? undefined : { background: color }}
        >
          {isTransparent && (
            <span className="absolute inset-0 bg-[linear-gradient(to_top_right,transparent_47%,#d9534f_47%,#d9534f_53%,transparent_53%)]" />
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent sideOffset={8} align="start" className="w-auto p-3 [&_.react-colorful]:h-40 [&_.react-colorful]:w-50 [&_.react-colorful__hue]:mt-2 [&_.react-colorful__hue]:h-3.5 [&_.react-colorful__hue]:rounded-b-md [&_.react-colorful__pointer]:size-[18px] [&_.react-colorful__saturation]:rounded-t-md">
        <HexColorPicker color={color} onChange={onChange} />
        <div className="mt-2.5 flex items-center gap-2">
          <Input
            className="min-w-0 flex-1"
            value={value}
            onChange={(event) => onChange(event.target.value)}
            aria-label="Hex color"
            spellCheck={false}
          />
          <span className="text-[11.5px] text-muted">{isTransparent ? 'transparent' : color}</span>
        </div>
        {allowTransparent && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-2 w-full"
            onClick={() => onChange('transparent')}
          >
            No fill
          </Button>
        )}
      </PopoverContent>
    </Popover>
  )
}
