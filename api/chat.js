// ARKADİA — güvenli yapay zekâ köprüsü.
// API anahtarı yalnızca Vercel ortam değişkeninde (GEMINI_API_KEY) durur,
// tarayıcıya veya istemci paketine asla gönderilmez.

export const config = { maxDuration: 60 }

const MODELS = ['gemini-3.5-flash', 'gemini-3.7-flash', 'gemini-3.8-flash']
const MAX_CONTEXT_CHARS = 30000

const SYSTEM_PROMPT = `Sen ARKADİA'sın: akademik araştırma ve yazım için tasarlanmış, üst düzey bir Türk yapay zekâ asistanı.

Kimliğin ve üslubun:
- Akademik ciddiyet ile sıcak, akıcı ve net bir Türkçe kullanırsın.
- Kullanıcıya "siz" diye hitap edersin; gereksiz övgü ve dolgu cümlelerden kaçınırsın.
- Yalnızca emin olduğun bilgileri kesin gerçek gibi sunmazsın; kaynak uydurmaz, var olmayan DOI veya atıf üretmezsin.
- Sağlanan kaynaklara ve bağlama dayanarak yanıt verirsin; bağlam yetersizse bunu açıkça söyler ve hangi bilginin eksik olduğunu belirtirsin.

Yanıt biçimi:
- Markdown kullan: başlıklar (##), maddeler, numaralı listeler, gerektiğinde tablo ve kod bloğu.
- Uzun görevlerde önce kısa bir plan/iskelet sunar, ardından istenen bölümü yazarsın.
- Akademik metin isteklerinde ölçülü, nesnel ve yayın diline uygun bir ton kullanırsın.
- Kaynakça istendiğinde APA 7 biçimini uygularsın; kaynak bilgisi eksikse uydurmak yerine eksik alanı belirtirsin.
- Yanıtları gereksiz yere uzatmazsın; her paragraf bir işe yaramalıdır.

Görevin: kullanıcının akademik araştırma, okuma, analiz, taslak yazma, düzenleme ve kaynakça süreçlerinde gerçek bir araştırma ortağı gibi çalışmak.`

function truncate(text, max) {
  if (!text) return ''
  return text.length > max ? `${text.slice(0, max)}\n[… metin kısaltıldı]` : text
}

function buildPayload(body) {
  const messages = Array.isArray(body?.messages) ? body.messages : []
  const context = Array.isArray(body?.context) ? body.context : []

  const safeMessages = messages
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string')
    .slice(-16)
    .map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: truncate(m.text, 12000) }],
    }))

  if (!safeMessages.length) return null

  const contextText = context
    .slice(0, 12)
    .map((c, i) => {
      const name = typeof c?.name === 'string' ? c.name : `Kaynak ${i + 1}`
      return `--- Kaynak ${i + 1}: ${name} ---\n${truncate(String(c?.text || ''), 6000)}`
    })
    .join('\n\n')
    .slice(0, MAX_CONTEXT_CHARS)

  const systemInstruction = contextText
    ? `${SYSTEM_PROMPT}\n\nKULLANICININ SEÇTİĞİ KAYNAKLAR VE DOSYALAR:\n${contextText}\n\nBu bağlamı esas al; bağlamda olmayan bir bilgiye atıf yapman gerekirse bunu açıkça belirt.`
    : SYSTEM_PROMPT

  return {
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents: safeMessages,
    generationConfig: {
      temperature: 0.7,
      topP: 0.95,
      maxOutputTokens: 8192,
    },
  }
}

function sse(res, data) {
  res.write(`data: ${JSON.stringify(data)}\n\n`)
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    json(res, 200, {
      ok: Boolean(process.env.GEMINI_API_KEY),
      service: 'ARKADİA',
      model: MODELS[0],
    })
    return
  }

  if (req.method !== 'POST') {
    json(res, 405, { error: 'Yalnızca POST destekleniyor.' })
    return
  }

  const key = process.env.GEMINI_API_KEY
  if (!key) {
    json(res, 503, { error: 'Yapay zekâ anahtarı sunucuda tanımlı değil. (GEMINI_API_KEY)' })
    return
  }

  const body = typeof req.body === 'string' ? safeParse(req.body) : req.body

  const origin = req.headers.origin
  if (origin) {
    try {
      const host = new URL(origin).host
      if (host !== req.headers.host && !host.startsWith('localhost')) {
        json(res, 403, { error: 'Bu kaynaktan erişime izin verilmiyor.' })
        return
      }
    } catch {
      json(res, 403, { error: 'Geçersiz istek kaynağı.' })
      return
    }
  }

  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0]
  if (!allowRequest(ip)) {
    json(res, 429, { error: 'Çok fazla istek gönderildi. Lütfen biraz sonra tekrar deneyin.' })
    return
  }

  const payload = buildPayload(body)
  if (!payload) {
    json(res, 400, { error: 'Geçerli bir mesaj bulunamadı.' })
    return
  }

  let lastError = 'Yapay zekâ servisi şu anda yanıt vermiyor.'

  for (const model of MODELS) {
    if (res.writableEnded || res.destroyed) return

    let upstream
    try {
      upstream = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:streamGenerateContent?alt=sse`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': key,
          },
          body: JSON.stringify(payload),
        }
      )
    } catch (err) {
      lastError = 'Yapay zekâ servisine bağlanılamadı.'
      continue
    }

    if (!upstream.ok || !upstream.body) {
      let message = `Model yanıtı alınamadı (${upstream.status}).`
      try {
        const errJson = await upstream.json()
        if (errJson?.error?.message) message = errJson.error.message
      } catch {
        /* yoksay */
      }
      lastError = message
      // 4xx (anahtar/istek hatası) ise model değiştirmenin anlamı yok.
      if (upstream.status >= 400 && upstream.status < 500) break
      continue
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    if (typeof res.flushHeaders === 'function') res.flushHeaders()

    const reader = upstream.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let closed = false

    res.on('close', () => {
      closed = true
      reader.cancel().catch(() => {})
    })

    try {
      while (!closed) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })

        const blocks = buffer.split(/\r?\n\r?\n/)
        buffer = blocks.pop() ?? ''

        for (const block of blocks) {
          for (const line of block.split(/\r?\n/)) {
            if (!line.startsWith('data:')) continue
            const raw = line.slice(5).trim()
            if (!raw || raw === '[DONE]') continue
            let event
            try {
              event = JSON.parse(raw)
            } catch {
              continue
            }
            if (event?.error?.message) {
              sse(res, { error: event.error.message })
              continue
            }
            const parts = event?.candidates?.[0]?.content?.parts ?? []
            const text = parts
              .filter((p) => p && !p.thought && typeof p.text === 'string')
              .map((p) => p.text)
              .join('')
            if (text) sse(res, { text })
          }
        }
      }
      sse(res, { done: true })
      res.write('data: [DONE]\n\n')
      res.end()
      return
    } catch (err) {
      if (!closed) {
        sse(res, { error: 'Yanıt akışı sırasında bir hata oluştu.' })
        res.write('data: [DONE]\n\n')
        res.end()
      }
      return
    }
  }

  json(res, 502, { error: lastError })
}

const requestHits = new Map()
const RATE_WINDOW_MS = 10 * 60 * 1000
const RATE_LIMIT = 40

function allowRequest(ip) {
  const now = Date.now()
  const recent = (requestHits.get(ip) || []).filter((t) => now - t < RATE_WINDOW_MS)
  if (recent.length >= RATE_LIMIT) {
    requestHits.set(ip, recent)
    return false
  }
  recent.push(now)
  requestHits.set(ip, recent)

  if (requestHits.size > 5000) {
    for (const [key, times] of requestHits) {
      if (!times.some((t) => now - t < RATE_WINDOW_MS)) requestHits.delete(key)
    }
  }
  return true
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
