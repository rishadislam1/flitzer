import type { ExportFormat, ImportFormat } from '@flitzer/contracts'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { Choice } from '@/features/request/Choice'

const EXPORTS: Record<ExportFormat, string> = {
  flitzer: 'Flitzer',
  postman: 'Postman v2.1',
  'openapi-json': 'OpenAPI (JSON)',
  'openapi-yaml': 'OpenAPI (YAML)',
}

const HINTS: Record<ExportFormat, string> = {
  flitzer: 'Keeps everything Flitzer stores about the collection.',
  postman: 'Requests, folders, variables, scripts and examples.',
  'openapi-json': 'Describes the API. Scripts and Flitzer settings are not part of OpenAPI.',
  'openapi-yaml': 'Describes the API. Scripts and Flitzer settings are not part of OpenAPI.',
}

export function ExportDialog({
  name,
  onClose,
  onExport,
}: {
  name: string
  onClose: () => void
  onExport: (format: ExportFormat) => void
}) {
  const [format, setFormat] = useState<ExportFormat>('flitzer')
  return (
    <Modal title={`Export “${name}”`} onClose={onClose}>
      <Choice
        name="export-format"
        label="Format"
        options={EXPORTS}
        value={format}
        onChange={setFormat}
      />
      <p className="text-xs leading-5 text-muted">
        {HINTS[format]} Credentials are left out of the file.
      </p>
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" onClick={() => onExport(format)}>
          Export
        </Button>
      </div>
    </Modal>
  )
}

const SOURCES: Record<ImportFormat, string> = {
  flitzer: 'Flitzer',
  postman: 'Postman',
  openapi: 'OpenAPI 3',
  swagger: 'Swagger 2.0',
}

export function ImportReport({
  format,
  warnings,
  onClose,
}: {
  format: ImportFormat
  warnings: string[]
  onClose: () => void
}) {
  return (
    <Modal title={`Imported from ${SOURCES[format]}`} onClose={onClose}>
      {warnings.length ? (
        <>
          <p className="text-xs text-muted">
            These parts are not supported, or need your attention:
          </p>
          <ul
            aria-label="Import warnings"
            className="max-h-64 list-disc space-y-1 overflow-auto pl-4 text-xs leading-5 select-text"
          >
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-xs text-muted">Everything in the file was imported.</p>
      )}
      <div className="flex justify-end">
        <Button autoFocus onClick={onClose}>
          OK
        </Button>
      </div>
    </Modal>
  )
}
