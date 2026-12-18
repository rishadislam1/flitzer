import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { applyCloudState, cloud } from '@/store/cloud'
import { unwrap } from '@/store/library'

export function GoogleButton({ serverUrl }: { serverUrl: string }) {
  const [status, setStatus] = useState('')
  const [waiting, setWaiting] = useState(false)

  return (
    <div className="space-y-1">
      <Button
        className="w-full"
        disabled={waiting}
        onClick={async () => {
          setWaiting(true)
          setStatus('Finish signing in in your browser.')
          try {
            applyCloudState(await unwrap(cloud().signInWithGoogle({ serverUrl })))
            setStatus('')
          } catch (error) {
            setStatus(error instanceof Error ? error.message : String(error))
          }
          setWaiting(false)
        }}
      >
        <span aria-hidden className="font-bold">
          G
        </span>
        Sign in with Google
      </Button>
      <p role="status" className="text-xs text-muted">
        {status}
      </p>
    </div>
  )
}
