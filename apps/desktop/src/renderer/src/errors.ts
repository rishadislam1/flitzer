export function reportError(error: unknown): void {
  const { message, stack } = error instanceof Error ? error : new Error(String(error))
  // Reporting is best effort: a failure here must not raise another error.
  window.flitzer?.app
    .reportError({ message: message.slice(0, 2_000), stack: stack?.slice(0, 10_000) })
    .catch(() => {})
}

export function installErrorReporting(): void {
  window.addEventListener('error', (event) => reportError(event.error ?? event.message))
  window.addEventListener('unhandledrejection', (event) => reportError(event.reason))
}
