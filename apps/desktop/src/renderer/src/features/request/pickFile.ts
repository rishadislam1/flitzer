import type { FileRef } from '@flitzer/contracts'

/** Asks the main process to show the file dialog. */
export async function pickFile(onPicked: (file: FileRef) => void): Promise<void> {
  const reply = await window.flitzer.files.pick()
  if (reply.ok && reply.data) onPicked(reply.data)
}
