import { cfg, local } from './db'
export async function upload(data: ArrayBuffer) {
  let b = new Uint8Array(data),
    v = new DataView(data)
  const s = (n: number) => String.fromCharCode(...b.slice(n, n + 4))
  if (
    b.length >= 50 &&
    s(0) === 'RIFF' &&
    s(8) === 'WEBP' &&
    s(12) === 'VP8X' &&
    v.getUint32(16, true) === 10 &&
    s(30) === 'ICCP' &&
    b[20] === 32 &&
    v.getUint32(4, true) === b.length - 8
  ) {
    const offset = 38 + v.getUint32(34, true) + (v.getUint32(34, true) % 2)
    if (offset + 20 > b.length || s(offset) !== 'VP8 ') throw Error('IMAGE')
    const clean = new Uint8Array(12 + b.length - offset)
    clean.set(b.subarray(0, 12))
    clean.set(b.subarray(offset), 12)
    b = clean
    v = new DataView(clean.buffer)
    v.setUint32(4, b.length - 8, true)
    data = clean.buffer
  }
  if (
    b.length < 32 ||
    b.length > 350000 ||
    s(0) !== 'RIFF' ||
    v.getUint32(4, true) !== b.length - 8 ||
    s(8) !== 'WEBP' ||
    s(12) !== 'VP8 ' ||
    v.getUint32(16, true) + 20 + (v.getUint32(16, true) % 2) !== b.length ||
    s(23).slice(0, 3) !== '\x9d\x01\x2a' ||
    v.getUint16(26, true) > 1200 ||
    v.getUint16(28, true) > 1200 ||
    v.getUint16(26, true) < 100 ||
    v.getUint16(28, true) < 100
  )
    throw Error('IMAGE')
  const file = crypto.randomUUID() + '.webp'
  if (import.meta.env.DEV && local) {
    ;(await import('./dev')).save(file, b)
    return '/uploads/' + file
  }
  const key = cfg().SERVICE_KEY!,
    base = cfg().SUPABASE_URL + '/storage/v1/object/'
  const res = await fetch(base + 'catalogue/' + file, {
    method: 'POST',
    headers: {
      apikey: key,
      ...(key.startsWith('ey') ? { Authorization: 'Bearer ' + key } : {}),
      'Content-Type': 'image/webp',
      'Cache-Control': 'max-age=31536000',
    },
    body: data,
  })
  if (!res.ok) throw Error('IMAGE')
  return base + 'public/catalogue/' + file
}
