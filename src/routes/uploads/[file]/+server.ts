import { database, local } from '../../../lib/server/db'
import { error, type RequestHandler } from '@sveltejs/kit'
export const GET: RequestHandler = async ({ params }) => {
  if (!local && /^[\da-f-]{36}\.webp$/.test(params.file || '')) {
    const { rows } = await (
      await database()
    ).query('select image from market.images where file=$1', [params.file])
    if (rows.length)
      return new Response(new Uint8Array(rows[0].image), {
        headers: { 'content-type': 'image/webp', 'cache-control': 'public,max-age=31536000,immutable' },
      })
  }
  if (import.meta.env.DEV && local && /^[\da-f-]{36}\.webp$/.test(params.file || '')) {
    const fs = await import('node:fs')
    const path = '.local/uploads/' + params.file
    if (fs.existsSync(path))
      return new Response(new Uint8Array(fs.readFileSync(path)), {
        headers: { 'content-type': 'image/webp' },
      })
  }
  error(404, 'Image not found')
}
