export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { tick } = await import('./server/runtime')
  const { env } = await import('./server/env')
  const { forEachVisitor, prepareSample } = await import('./server/demo/visitors')
  if (env.publicDemo) await prepareSample()
  const work = env.publicDemo ? () => prepareSample().then(() => forEachVisitor(tick)) : tick
  const run = () => work().catch((error: unknown) => console.error('Background task failed:', error instanceof Error ? error.message : error))
  setInterval(run, 5_000).unref()
}
