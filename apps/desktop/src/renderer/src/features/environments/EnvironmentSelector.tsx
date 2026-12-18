import { ChevronDown, Layers } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { activeEnvironment, setActiveEnvironment, useLibrary } from '@/store/library'

export function EnvironmentSelector() {
  const environments = useLibrary((state) => state.environments)
  const active = useLibrary(activeEnvironment)
  const label = active?.name ?? 'No environment'

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button aria-label={`Environment: ${label}`} className="min-w-44 justify-between">
          <span className="flex items-center gap-1.5">
            <Layers />
            <span className="max-w-40 truncate">{label}</span>
          </span>
          <ChevronDown className="text-muted" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuRadioGroup
          value={active?.id ?? 'none'}
          onValueChange={(id) => setActiveEnvironment(id === 'none' ? null : id)}
        >
          <DropdownMenuRadioItem value="none">No environment</DropdownMenuRadioItem>
          {environments.map((environment) => (
            <DropdownMenuRadioItem key={environment.id} value={environment.id}>
              {environment.name}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
