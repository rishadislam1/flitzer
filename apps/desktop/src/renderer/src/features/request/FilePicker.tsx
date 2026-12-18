import type { FileRef } from '@flitzer/contracts'
import { Paperclip } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { formatSize } from '@/features/response/format'
import { pickFile } from './pickFile'

export function FilePicker({
  label,
  file,
  onPick,
}: {
  label: string
  file: FileRef | undefined
  onPick: (file: FileRef) => void
}) {
  return (
    <div className="flex w-full min-w-0 items-center gap-2 text-xs">
      <Button aria-label={label} onClick={() => void pickFile(onPick)}>
        <Paperclip />
        {file ? 'Change' : 'Choose file'}
      </Button>
      <span className="truncate text-muted">
        {file ? `${file.name} · ${formatSize(file.sizeBytes)}` : 'No file chosen'}
      </span>
    </div>
  )
}
