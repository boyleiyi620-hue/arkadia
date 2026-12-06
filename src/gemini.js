// ARKADİA yapay zekâ istemcisi.
// API anahtarı tarayıcıya hiç inmez: istekler /api/chat üzerinden,
// Vercel sunucusundaki GEMINI_API_KEY ortam değişkeni ile yapılır.

export const MODEL_LABEL = 'Gemini 3.5 Flash'

/**
 * Sunucudaki yapay zekâ köprüsüne mesaj gönderir ve yanıtı akıtır.
 * @param {object} opts
 * @param {Array<{role:'user'|'assistant', text:string}>} opts.messages
 * @param {Array<{name:string, text:string}>} opts.context
 * @param {(delta:string)=>void} opts.onDelta
 * @param {AbortSignal} [opts.signal]
 */
export async function streamChat({ messages, context = [], onDelta, signal }) {
  const res = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages: messages.map((m) => ({ role: m.role, text: m.text })),
      context,
    }),
    signal,
  })

  if (!res.ok || !res.body) {
    let detail = ''
    try {
      const data = await res.json()
      detail = data?.error || ''
    } catch {
      /* yoksay */
    }
    throw new Error(detail || `Yapay zekâ servisine ulaşılamadı (${res.status}).`)
  }

  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let finished = false

  while (!finished) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })

    const lines = buffer.split('\n')
    buffer = lines.pop() ?? ''

    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      const payload = line.slice(5).trim()
      if (!payload) continue
      if (payload === '[DONE]') {
        finished = true
        break
      }
      let event
      try {
        event = JSON.parse(payload)
      } catch {
        continue
      }
      if (event.error) throw new Error(event.error)
      if (event.text) onDelta(event.text)
    }
  }
}

export async function getServiceStatus() {
  try {
    const res = await fetch('/api/chat')
    if (!res.ok) return { ok: false }
    return await res.json()
  } catch {
    return { ok: false }
  }
}
