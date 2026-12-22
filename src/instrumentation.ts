export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { tick } = await import('./server/runtime')
  const run = () => tick().catch((error: unknown) => console.error('Background task failed:', error instanceof Error ? error.message : error))
  setInterval(run, 5_000).unref()
}
