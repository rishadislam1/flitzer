import { ChevronDown, Layers } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

/** Offers only "No environment" until environments can be created. */
export function EnvironmentSelector() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button aria-label="Environment: No environment" className="min-w-44 justify-between">
          <span className="flex items-center gap-1.5">
            <Layers />
            No environment
          </span>
          <ChevronDown className="text-muted" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuRadioGroup value="none">
          <DropdownMenuRadioItem value="none">No environment</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <p className="border-t px-2 py-2 text-xs leading-5 text-muted">
          You have no environments yet. Creating them is coming.
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
