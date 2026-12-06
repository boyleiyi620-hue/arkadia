// ARKADİA — AI vizual generatoru (SVG infoqrafik və akademik afiş).
// Mətn modeli qəsdən yalnız SVG qaytarır; xarici resurs və skriptlər təmizlənir.

export const config = { maxDuration: 60 }

const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.5-flash']
const cache = new Map()

const BASE_RULES = `Sən peşəkar akademik infoqrafika və dizayn studiyasısan.
Yalnız təmiz, etibarlı SVG kodu qaytar. SVG-dən əvvəl və sonra heç bir mətn, markdown və ya kod bloku işarəsi YAZMA.
SVG viewBox="0 0 1200 800" olmalıdır; width və height atributları vermə.
Dizayn tünd fonda (#0a0a14), bənövşəyi (#a78bfa) və firuzəyi (#67e8f9) vurğularla müasir olsun.
Şrift: font-family="Liberation Sans, Arial, sans-serif".
Xarici şəkil, <script>, <foreignObject>, <image>, <iframe>, xarici href və filter istifadə etmə.
Bütün mətn yalnız Azərbaycan dilində, qısa və dəqiq olmalıdır; kart izahlarını 2-3 ayrı <text> sətri ilə yaz və hər sətirdə maksimum 38 simvol saxla. Uzun tək sətir yazma. ingilis sözləri işlətmə. Statistika və rəqəm uydurma; yalnız mövzudan irəli gələn ümumi ifadələr yaz. Elementləri koordinatlarla dəqiq yerləşdir; mətn kənara çıxmasın.
Bütün başlıqlar ağ (#ffffff), izah mətnləri açıq boz (#cbd5e1) olsun; tünd rəngli mətn istifadə etmə. Kart fonları #141428, konturlar #33334f olsun.
SVG 130 sətirdən çox olmasın; sadə formalar və dəqiq koordinatlar istifadə et.`

function buildPrompt(type, topic) {
  if (type === 'poster') {
    return `${BASE_RULES}

TAPŞIRIQ: Aşağıdakı mövzu üçün akademik konfrans afişi (poster) dizaynı hazırla.

MÖVZU: ${topic}

AFİŞ TƏLƏBLƏRİ:
- Yuxarıda böyük, oxunaqlı başlıq; altında bir cümləlik alt başlıq.
- Mərkəzdə abstrakt həndəsi kompozisiya (dairələr, xətlər, torlar) — süni intellekt estetikası.
- Aşağıda 3 qısa açar tezis və ya statistika bloku.
- Vizual iyerarxiya güclü olsun; dekorativ elementlər mətni örtməsin.`
  }

  return `${BASE_RULES}

TAPŞIRIQ: Aşağıdakı mövzu üçün akademik infoqrafik hazırla.

MÖVZU: ${topic}

İNFOQRAFİK TƏLƏBLƏRİ:
- Yuxarıda başlıq və bir cümləlik alt başlıq.
- Məzmunu 4 kartda (2x2 şəbəkə) və ya 4 mərhələli üfüqi axında göstər.
- Hər kartda yalnız nömrə dairəsi, qısa başlıq və 1 cümlə izah olsun; əlavə alt qeyd, etiket və ikinci mətn sətri yazma.
- Sadə həndəsi formalar, aydın boşluqlar və oxunaqlı ölçülər istifadə et; kart mətnləri minimum 14px olsun.
- Vizual olaraq tarazlı, akademik və müasir görünsün.`
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function simplify(text) {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600)
}

function sanitizeSvg(input) {
  let svg = String(input || '')
  const start = svg.search(/<svg\b/i)
  const end = svg.toLowerCase().lastIndexOf('</svg>')
  if (start === -1 || end === -1) return null
  svg = svg.slice(start, end + 6)

  svg = svg
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '')
    .replace(/<(image|iframe|object|embed|use|audio|video)\b[\s\S]*?(\/>|>[\s\S]*?<\/\1>)/gi, '')
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, '')
    .replace(/\son\w+\s*=\s*'[^']*'/gi, '')
    .replace(/\s(?:xlink:)?href\s*=\s*"(?!#)[^"]*"/gi, '')
    .replace(/\s(?:xlink:)?href\s*=\s*'(?!#)[^']*'/gi, '')
    .replace(/url\(\s*['"]?https?:[^)]*\)/gi, 'none')
    .replace(/@import[^;]+;/gi, '')

  svg = svg.replace(/<svg\b([^>]*)>/i, (match, attrs) => {
    const cleaned = attrs
      .replace(/\s(?:width|height)\s*=\s*("[^"]*"|'[^']*')/gi, '')
      .replace(/\spreserveAspectRatio\s*=\s*("[^"]*"|'[^']*')/gi, '')
    const withXmlns = /xmlns=/.test(cleaned)
      ? cleaned
      : ' xmlns="http://www.w3.org/2000/svg"' + cleaned
    const withViewBox = /viewBox=/.test(withXmlns)
      ? withXmlns
      : ' viewBox="0 0 1200 800"' + withXmlns
    return `<svg${withViewBox} preserveAspectRatio="xMidYMid meet">`
  })

  svg = wrapSvgText(svg)
  return svg.length > 200 ? svg : null
}

function wrapSvgText(svg) {
  return svg.replace(/<text\b([^>]*)>([^<]{1,500})<\/text>/gi, (match, attrs, raw) => {
    const content = raw.trim()
    if (content.length < 66 || !/\s/.test(content)) return match
    if (/text-anchor|textLength|lengthAdjust/i.test(attrs)) return match

    const cls = (attrs.match(/class\s*=\s*["']([^"']*)["']/i) || [])[1] || ''
    if (/title|subtitle|heading|num\b/i.test(cls)) return match

    const fontMatch = attrs.match(/font-size\s*=\s*["']?([\d.]+)/i)
    const size = fontMatch ? Number(fontMatch[1]) : 14
    if (!fontMatch && !/text|body|desc|paragraph/i.test(cls)) return match
    if (!Number.isFinite(size) || size > 17) return match

    const maxChars = Math.max(24, Math.floor(300 / (size * 0.54)))
    const words = content.split(/\s+/)
    const lines = []
    let line = ''

    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word
      if (candidate.length > maxChars && line) {
        lines.push(line)
        line = word
      } else {
        line = candidate
      }
    }
    if (line) lines.push(line)
    if (lines.length < 2) return match

    const limited = lines.slice(0, 3)
    if (lines.length > 3) limited[2] = `${limited[2].replace(/[,;:.!?]+$/, '')}…`

    const yMatch = attrs.match(/\by\s*=\s*["']([\d.]+)["']/)
    const baseY = yMatch ? Number(yMatch[1]) : null
    const lineHeight = size * 1.3

    return limited
      .map((text, index) => {
        let nextAttrs = attrs
        if (index > 0 && baseY !== null) {
          nextAttrs = attrs.replace(/\by\s*=\s*["'][\d.]+["']/, `y="${(baseY + index * lineHeight).toFixed(1)}"`)
        }
        return `<text${nextAttrs}>${text}</text>`
      })
      .join('')
  })
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    json(res, 200, { ok: Boolean(process.env.GEMINI_API_KEY), modes: ['infographic', 'poster'] })
    return
  }

  if (req.method !== 'POST') {
    json(res, 405, { error: 'Yalnızca POST sorğusu dəstəklənir.' })
    return
  }

  const key = process.env.GEMINI_API_KEY
  if (!key) {
    json(res, 503, { error: 'Süni intellekt açarı serverdə təyin olunmayıb.' })
    return
  }

  const body = typeof req.body === 'string' ? safeParse(req.body) : req.body
  const type = body?.type === 'poster' ? 'poster' : 'infographic'
  const topic = simplify(body?.prompt)
  if (topic.length < 4) {
    json(res, 400, { error: 'Vizual üçün mövzu yazın.' })
    return
  }

  const cacheKey = `${type}:${topic.toLowerCase()}`
  if (cache.has(cacheKey)) {
    json(res, 200, { svg: cache.get(cacheKey), cached: true })
    return
  }

  const payload = {
    contents: [{ parts: [{ text: buildPrompt(type, topic) }] }],
    generationConfig: { temperature: 0.5, maxOutputTokens: 12000 },
  }

  const startedAt = Date.now()
  let lastError = 'Vizual hazırlana bilmədi.'

  for (let round = 0; round < 2; round++) {
    for (const model of MODELS) {
      const remaining = 48000 - (Date.now() - startedAt)
      if (remaining < 6000) break

      let response
      try {
        response = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(remaining),
          }
        )
      } catch {
        lastError = 'Vizual xidmətinə qoşulmaq mümkün olmadı.'
        continue
      }

      if (!response.ok) {
        let message = `Vizual xidməti cavab vermədi (${response.status}).`
        try {
          const err = await response.json()
          if (err?.error?.message) message = err.error.message
        } catch {
          /* yoxsay */
        }
        lastError =
          response.status === 429 || response.status === 503
            ? 'Xidmət hazırda yüklüdür. Təxminən 30 saniyə sonra yenidən cəhd edin.'
            : message
        if (response.status === 429 || response.status === 503) {
          await sleep(700)
          continue
        }
        if (response.status >= 400 && response.status < 500) break
        continue
      }

      const data = await response.json()
      const candidate = data?.candidates?.[0]
      const text = (candidate?.content?.parts || [])
        .filter((p) => p && !p.thought && typeof p.text === 'string')
        .map((p) => p.text)
        .join('')

      const svg = sanitizeSvg(text)
      if (svg) {
        cache.set(cacheKey, svg)
        if (cache.size > 60) cache.delete(cache.keys().next().value)
        json(res, 200, { svg, type })
        return
      }
      lastError = 'Model düzgün SVG yarada bilmədi.'
    }

    if (Date.now() - startedAt > 30000) break
    await sleep(1200)
  }

  json(res, 502, { error: lastError })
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
