export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { autoSync, tick } = await import('./server/runtime')
  const { env } = await import('./server/env')
  const { forEachVisitor, prepareSample } = await import('./server/demo/visitors')
  if (env.publicDemo) await prepareSample()
  const work = env.publicDemo ? () => prepareSample().then(() => forEachVisitor(tick)) : tick
  const every = (ms: number, task: () => Promise<unknown>) =>
    setInterval(
      () =>
        void task().catch((error: unknown) =>
          console.error('Background task failed:', error instanceof Error ? error.message : error),
        ),
      ms,
    ).unref()
  every(5_000, work)
  every(5 * 60_000, autoSync)
}
