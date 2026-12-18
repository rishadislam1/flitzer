import { ChevronDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { HTTP_METHODS, type HttpMethod } from '@/store/workspace'
import { METHOD_COLOR } from './method'

export function MethodSelector({
  value,
  onChange,
}: {
  value: HttpMethod
  onChange: (method: HttpMethod) => void
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="md"
          aria-label={`Method: ${value}`}
          className={cn('w-28 justify-between font-mono text-xs font-bold', METHOD_COLOR[value])}
        >
          {value}
          <ChevronDown className="text-muted" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => onChange(next as HttpMethod)}
        >
          {HTTP_METHODS.map((method) => (
            <DropdownMenuRadioItem
              key={method}
              value={method}
              className={cn('font-mono font-bold', METHOD_COLOR[method])}
            >
              {method}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
