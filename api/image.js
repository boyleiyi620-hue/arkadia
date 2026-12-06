// ARKADİA — AI foto/illyustrasiya generatoru.
// Google görsel modeli bu açarın pulsuz kvotasında 0 olduğu üçün
// açarsız və pulsuz Pollinations xidmətindən istifadə olunur.

export const config = { maxDuration: 60 }

const SIZES = {
  square: [1024, 1024],
  wide: [1024, 576],
  classic: [1024, 768],
  portrait: [576, 1024],
}

const cache = new Map()

const STYLE_SUFFIX =
  'professional academic illustration, editorial quality, cinematic lighting, clean composition, no text, no watermark, no logo'

export default async function handler(req, res) {
  if (req.method === 'GET') {
    json(res, 200, { ok: true, modes: ['photo'] })
    return
  }
  if (req.method !== 'POST') {
    json(res, 405, { error: 'Yalnızca POST sorğusu dəstəklənir.' })
    return
  }

  const body = typeof req.body === 'string' ? safeParse(req.body) : req.body
  const prompt = String(body?.prompt || '').replace(/\s+/g, ' ').trim().slice(0, 700)
  if (prompt.length < 4) {
    json(res, 400, { error: 'Şəkil üçün təsvir yazın.' })
    return
  }

  const [width, height] = SIZES[body?.size] || SIZES.wide
  const cacheKey = `${width}x${height}:${prompt.toLowerCase()}`

  if (cache.has(cacheKey)) {
    json(res, 200, { image: cache.get(cacheKey), width, height, cached: true })
    return
  }

  const fullPrompt = `${prompt}, ${STYLE_SUFFIX}`
  const seed = Math.floor(Math.random() * 1_000_000)
  const url =
    `https://image.pollinations.ai/prompt/${encodeURIComponent(fullPrompt)}` +
    `?width=${width}&height=${height}&nologo=true&model=flux&seed=${seed}` +
    `&referrer=arkadia-ai.vercel.app`

  let upstream
  try {
    upstream = await fetch(url, {
      headers: { Accept: 'image/jpeg,image/png' },
      signal: AbortSignal.timeout(52000),
    })
  } catch {
    json(res, 504, { error: 'Şəkil xidməti cavab vermədi. Bir az sonra yenidən cəhd edin.' })
    return
  }

  if (!upstream.ok) {
    let retryAfter = 45
    let message =
      upstream.status === 402 || upstream.status === 429
        ? 'Pulsuz şəkil limiti dolub. Təxminən 45 saniyə sonra yenidən cəhd edin.'
        : 'Şəkil yaradıla bilmədi.'
    try {
      const err = await upstream.json()
      if (err?.error?.message) message = err.error.message
      const match = String(err?.error?.message || '').match(/Retry after (\d+)s/i)
      if (match) retryAfter = Number(match[1])
    } catch {
      /* yoxsay */
    }
    json(res, 429, { error: message, retryAfter })
    return
  }

  const buffer = Buffer.from(await upstream.arrayBuffer())
  if (buffer.length < 2000) {
    json(res, 502, { error: 'Şəkil xidməti boş cavab qaytardı.' })
    return
  }

  const mime = upstream.headers.get('content-type')?.includes('png') ? 'image/png' : 'image/jpeg'
  const dataUrl = `data:${mime};base64,${buffer.toString('base64')}`

  cache.set(cacheKey, dataUrl)
  if (cache.size > 30) cache.delete(cache.keys().next().value)

  json(res, 200, { image: dataUrl, width, height })
}

function json(res, status, data) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(data))
}

function safeParse(str) {
  try {
    return JSON.parse(str)
  } catch {
    return null
  }
}
