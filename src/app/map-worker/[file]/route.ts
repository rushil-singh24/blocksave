import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

const FILES = new Set(['maplibre-gl-worker.mjs', 'maplibre-gl-shared.mjs'])

/** MapLibre draws in a web worker that the bundler cannot find by itself, so serve it from the installed package. */
export async function GET(_: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params
  if (!FILES.has(file)) return new Response(null, { status: 404 })
  const code = await readFile(join(process.cwd(), 'node_modules/maplibre-gl/dist', file))
  return new Response(new Uint8Array(code), {
    headers: { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  })
}
