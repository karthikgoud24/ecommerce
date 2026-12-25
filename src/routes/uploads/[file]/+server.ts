import { error, type RequestHandler } from '@sveltejs/kit'
export const GET: RequestHandler = async ({ params }) => {
  if (import.meta.env.DEV && /^[\da-f-]{36}\.webp$/.test(params.file || '')) {
    const fs = await import('node:fs')
    const path = '.local/uploads/' + params.file
    if (fs.existsSync(path))
      return new Response(new Uint8Array(fs.readFileSync(path)), {
        headers: { 'content-type': 'image/webp' },
      })
  }
  error(404, 'Image not found')
}
