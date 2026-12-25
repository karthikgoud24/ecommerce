import { catalog } from '../../lib/server/db'
export async function GET() {
  const ok = await catalog().then(
    () => true,
    () => false,
  )
  return new Response(ok ? 'OK' : 'Unavailable', { status: ok ? 200 : 503 })
}
