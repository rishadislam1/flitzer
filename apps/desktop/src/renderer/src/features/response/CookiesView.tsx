import type { HttpResponse, StoredCookie } from '@flitzer/contracts'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { responseCookies } from './content'
import { Table } from './Table'

export function CookiesView({ response }: { response: HttpResponse }) {
  const [jar, setJar] = useState<StoredCookie[]>([])
  const received = responseCookies(response)

  useEffect(() => {
    let current = true
    void window.flitzer.cookies.list().then((reply) => {
      if (current && reply.ok) setJar(reply.data)
    })
    return () => {
      current = false
    }
  }, [response])

  const clear = async () => {
    const reply = await window.flitzer.cookies.clear()
    if (reply.ok) setJar([])
  }

  return (
    <div className="space-y-4 p-3 text-xs">
      <section>
        <h3 className="mb-1 font-medium">Set by this response</h3>
        {received.length === 0 ? (
          <p className="text-muted">This response set no cookies.</p>
        ) : (
          <Table
            columns={['Name', 'Value', 'Attributes']}
            rows={received.map((c) => [c.name, c.value, c.attributes])}
          />
        )}
      </section>
      <section>
        <div className="mb-1 flex items-center justify-between">
          <h3 className="font-medium">Cookie jar (kept until you close the app)</h3>
          {jar.length > 0 && <Button onClick={() => void clear()}>Clear cookies</Button>}
        </div>
        {jar.length === 0 ? (
          <p className="text-muted">The jar is empty.</p>
        ) : (
          <Table
            columns={['Name', 'Value', 'Domain', 'Path']}
            rows={jar.map((c) => [c.name, c.value, c.domain, c.path])}
          />
        )}
      </section>
    </div>
  )
}
