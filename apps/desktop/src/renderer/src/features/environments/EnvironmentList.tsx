import { Check, Globe, History, Pencil, Plus, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { shareWithTeam, showHistory } from '@/features/team/open'
import { createEnvironment, editEnvironment, editGlobals } from '@/features/variables/editors'
import { cn } from '@/lib/utils'
import { useCloud } from '@/store/cloud'
import { setActiveEnvironment, useLibrary } from '@/store/library'

export function EnvironmentList() {
  const { environments, activeEnvironmentId, status } = useLibrary()
  const { account, shared } = useCloud()
  if (status !== 'ready') return null

  return (
    <div className="space-y-1 p-1.5">
      <div className="flex gap-1">
        <Button variant="ghost" onClick={() => void createEnvironment()}>
          <Plus />
          New environment
        </Button>
        <Button variant="ghost" onClick={editGlobals}>
          <Globe />
          Globals
        </Button>
      </div>
      {environments.length === 0 && (
        <p className="p-2 text-xs leading-5 text-muted">
          Environments hold variables such as base URLs and tokens, one set per target.
        </p>
      )}
      <ul aria-label="Environments">
        {environments.map((environment) => {
          const active = environment.id === activeEnvironmentId
          return (
            <li
              key={environment.id}
              className={cn('flex items-center rounded-md', active && 'bg-accent/15')}
            >
              <button
                type="button"
                aria-pressed={active}
                className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs hover:bg-elevated"
                onClick={() => setActiveEnvironment(active ? null : environment.id)}
              >
                <Check className={cn('size-3.5 text-accent', !active && 'invisible')} />
                <span className="truncate">{environment.name}</span>
              </button>
              {account && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={
                    shared[environment.id]
                      ? `Version history of ${environment.name}`
                      : `Share ${environment.name} with team`
                  }
                  onClick={() =>
                    shared[environment.id]
                      ? showHistory(shared[environment.id]!, environment.id, environment.name)
                      : shareWithTeam('environment', environment.id, environment.name)
                  }
                >
                  {shared[environment.id] ? <History /> : <Users />}
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Edit ${environment.name}`}
                onClick={() => editEnvironment(environment)}
              >
                <Pencil />
              </Button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
