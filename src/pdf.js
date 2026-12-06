// ARKADİA PDF mühərriki — Azərbaycan hərflərini dəstəkləyən Unicode şriftlə.
import { jsPDF } from 'jspdf'

const FONT = 'Arkadia'
const PAGE = { w: 210, h: 297, ml: 18, mr: 18, mt: 20, mb: 18 }
const MAX_W = PAGE.w - PAGE.ml - PAGE.mr

const INK = [26, 24, 40]
const MUTED = [112, 110, 128]
const ACCENT = [109, 40, 217]
const CYAN = [14, 116, 144]
const LINE = [226, 224, 238]
const SOFT = [246, 244, 252]

const AZ_MONTHS = [
  'yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun',
  'iyul', 'avqust', 'sentyabr', 'oktyabr', 'noyabr', 'dekabr',
]

export function formatDateAz(date = new Date()) {
  return `${date.getDate()} ${AZ_MONTHS[date.getMonth()]} ${date.getFullYear()}`
}

let fontPromise = null

function toBase64(buffer) {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
  }
  return btoa(binary)
}

function loadFonts() {
  if (!fontPromise) {
    const base = import.meta.env.BASE_URL || './'
    fontPromise = Promise.all([
      fetch(`${base}fonts/ArkadiaSans-Regular.ttf`).then((r) => {
        if (!r.ok) throw new Error('Şrift faylı yüklənmədi.')
        return r.arrayBuffer()
      }),
      fetch(`${base}fonts/ArkadiaSans-Bold.ttf`).then((r) => {
        if (!r.ok) throw new Error('Şrift faylı yüklənmədi.')
        return r.arrayBuffer()
      }),
    ]).then(([regular, bold]) => ({
      regular: toBase64(regular),
      bold: toBase64(bold),
    }))
  }
  return fontPromise
}

async function createDoc(orientation = 'portrait') {
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation, compress: true })
  const fonts = await loadFonts()
  doc.addFileToVFS('ArkadiaSans-Regular.ttf', fonts.regular)
  doc.addFont('ArkadiaSans-Regular.ttf', FONT, 'normal')
  doc.addFileToVFS('ArkadiaSans-Bold.ttf', fonts.bold)
  doc.addFont('ArkadiaSans-Bold.ttf', FONT, 'bold')
  doc.setFont(FONT, 'normal')
  doc.setFontSize(10.5)
  doc.setTextColor(...INK)
  return doc
}

function cleanInline(text) {
  return String(text || '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/(^|[\s(])[*_]([^*_]+)[*_](?=[\s).,;:!?]|$)/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim()
}

function decorate(doc, subtitle) {
  const total = doc.getNumberOfPages()
  const date = formatDateAz()
  const width = doc.internal.pageSize.getWidth()
  const height = doc.internal.pageSize.getHeight()

  for (let i = 1; i <= total; i++) {
    doc.setPage(i)
    doc.setDrawColor(...LINE)
    doc.setLineWidth(0.2)
    doc.line(PAGE.ml, 15, width - PAGE.mr, 15)

    doc.setFont(FONT, 'bold')
    doc.setFontSize(8.5)
    doc.setTextColor(...ACCENT)
    doc.text('ARKADİA', PAGE.ml, 11)

    doc.setFont(FONT, 'normal')
    doc.setFontSize(7.2)
    doc.setTextColor(...MUTED)
    doc.text(subtitle || 'Süni intellekt dəstəyi ilə hazırlanmış akademik sənəd', width - PAGE.mr, 11, {
      align: 'right',
    })

    doc.setDrawColor(...LINE)
    doc.line(PAGE.ml, height - 10, width - PAGE.mr, height - 10)
    doc.setFontSize(7.2)
    doc.setTextColor(...MUTED)
    doc.text(date, PAGE.ml, height - 6)
    doc.text(`səhifə ${i} / ${total}`, width - PAGE.mr, height - 6, { align: 'right' })
  }
}

function newState() {
  return { y: PAGE.mt + 8 }
}

function ensure(doc, state, height) {
  if (state.y + height > PAGE.h - PAGE.mb) {
    doc.addPage()
    state.y = PAGE.mt + 6
  }
}

function richTokens(text, baseBold) {
  const segments = []
  const re = /(\*\*[^*]+\*\*|__[^_]+__)/g
  let last = 0
  let m
  while ((m = re.exec(text))) {
    if (m.index > last) segments.push({ t: text.slice(last, m.index), b: baseBold })
    segments.push({ t: m[1].replace(/^(\*\*|__)|(\*\*|__)$/g, ''), b: true })
    last = re.lastIndex
  }
  if (last < text.length) segments.push({ t: text.slice(last), b: baseBold })

  const tokens = []
  for (const seg of segments) {
    const parts = seg.t.match(/\S+\s*|\s+/g) || []
    for (const part of parts) tokens.push({ t: part, b: seg.b })
  }
  return tokens
}

function wrapRich(doc, text, width, size, baseBold = false) {
  const tokens = richTokens(text, baseBold)
  const lines = []
  let line = []
  let lineWidth = 0

  for (const token of tokens) {
    doc.setFont(FONT, token.b ? 'bold' : 'normal')
    doc.setFontSize(size)
    const w = doc.getTextWidth(token.t)
    if (lineWidth + w > width && line.length) {
      lines.push({ tokens: line, width: lineWidth })
      line = []
      lineWidth = 0
    }
    line.push({ ...token, w })
    lineWidth += w
  }
  if (line.length) lines.push({ tokens: line, width: lineWidth })
  return lines
}

function drawRichLine(doc, line, x, y, size, color) {
  let cx = x
  for (const token of line.tokens) {
    doc.setFont(FONT, token.b ? 'bold' : 'normal')
    doc.setFontSize(size)
    doc.setTextColor(...color)
    doc.text(token.t, cx, y)
    cx += token.w
  }
}

function paragraph(doc, state, text, opts = {}) {
  const size = opts.size || 10.5
  const lineH = opts.lineH || size * 0.52
  const color = opts.color || INK
  const x = opts.x || PAGE.ml
  const width = opts.width || MAX_W - (x - PAGE.ml)
  const lines = wrapRich(doc, text, width, size, Boolean(opts.bold))

  for (const line of lines) {
    ensure(doc, state, lineH)
    drawRichLine(doc, line, x, state.y, size, color)
    state.y += lineH
  }
  state.y += opts.after ?? 1.6
}

function heading(doc, state, text, level) {
  const sizes = { 1: 17, 2: 13.5, 3: 11.6, 4: 10.5 }
  const size = sizes[level] || 10.5
  ensure(doc, state, size * 0.7 + 4)
  state.y += level === 1 ? 2 : 3
  paragraph(doc, state, text, {
    size,
    bold: true,
    color: level === 1 ? INK : level === 2 ? ACCENT : INK,
    lineH: size * 0.55,
    after: 2,
  })
}

function bullet(doc, state, text, ordered, index) {
  const size = 10.5
  ensure(doc, state, 6)
  doc.setFont(FONT, ordered ? 'bold' : 'normal')
  doc.setFontSize(size)
  doc.setTextColor(...(ordered ? CYAN : ACCENT))
  const marker = ordered ? `${index}.` : '•'
  doc.text(marker, PAGE.ml + 1, state.y)
  paragraph(doc, state, text, { size, x: PAGE.ml + 6.5, width: MAX_W - 6.5, after: 0.8 })
}

function blockquote(doc, state, text) {
  const size = 10
  const lines = wrapRich(doc, text, MAX_W - 9, size)
  const height = lines.length * (size * 0.52) + 4
  ensure(doc, state, height)
  const top = state.y - 3.6
  doc.setFillColor(...SOFT)
  doc.rect(PAGE.ml, top, MAX_W, height, 'F')
  doc.setFillColor(...ACCENT)
  doc.rect(PAGE.ml, top, 1, height, 'F')
  let y = state.y
  for (const line of lines) {
    drawRichLine(doc, line, PAGE.ml + 4.5, y, size, [72, 70, 92])
    y += size * 0.52
  }
  state.y = top + height + 2.5
}

function codeBlock(doc, state, lines) {
  const size = 8.4
  const lineH = 4.2
  const wrapped = []
  for (const raw of lines) {
    const pieces = wrapRich(doc, raw || ' ', MAX_W - 6, size)
    for (const piece of pieces) wrapped.push(piece)
  }
  const height = wrapped.length * lineH + 4
  ensure(doc, state, height)
  const top = state.y - 3.4
  doc.setFillColor(243, 242, 249)
  doc.rect(PAGE.ml, top, MAX_W, height, 'F')
  let y = state.y + 0.6
  for (const line of wrapped) {
    drawRichLine(doc, line, PAGE.ml + 3, y, size, [58, 56, 78])
    y += lineH
  }
  state.y = top + height + 2.4
}

function table(doc, state, rows) {
  if (!rows.length) return
  const cols = Math.max(...rows.map((r) => r.length))
  const cellW = MAX_W / cols
  const size = 8.4
  const pad = 1.6

  for (let r = 0; r < rows.length; r++) {
    const cells = rows[r]
    const cellLines = []
    let rowLines = 1
    for (let c = 0; c < cols; c++) {
      const lines = wrapRich(doc, cells[c] || '', cellW - pad * 2, size, r === 0)
      cellLines.push(lines)
      rowLines = Math.max(rowLines, lines.length)
    }
    const rowH = rowLines * (size * 0.5) + pad * 2
    ensure(doc, state, rowH)
    const top = state.y - 3.2

    if (r === 0) {
      doc.setFillColor(...SOFT)
      doc.rect(PAGE.ml, top, MAX_W, rowH, 'F')
    }
    doc.setDrawColor(...LINE)
    doc.setLineWidth(0.15)
    doc.rect(PAGE.ml, top, MAX_W, rowH)

    for (let c = 0; c < cols; c++) {
      if (c > 0) doc.line(PAGE.ml + c * cellW, top, PAGE.ml + c * cellW, top + rowH)
      let ty = top + pad + 2.8
      for (const line of cellLines[c]) {
        drawRichLine(doc, line, PAGE.ml + c * cellW + pad, ty, size, INK)
        ty += size * 0.5
      }
    }
    state.y = top + rowH + 1.4
  }
  state.y += 1.5
}

function renderMarkdown(doc, state, markdown) {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n')
  let i = 0
  let orderedIndex = 0

  while (i < lines.length) {
    const raw = lines[i]
    const line = raw.trimEnd()

    if (/^```/.test(line.trim())) {
      const code = []
      i++
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        code.push(lines[i])
        i++
      }
      i++
      codeBlock(doc, state, code)
      continue
    }

    if (/^\|.*\|$/.test(line.trim())) {
      const rows = []
      while (i < lines.length && /^\|.*\|$/.test(lines[i].trim())) {
        const row = lines[i].trim()
        if (!/^\|[\s:|-]+\|$/.test(row)) {
          rows.push(row.replace(/^\||\|$/g, '').split('|').map((c) => cleanInline(c.trim())))
        }
        i++
      }
      table(doc, state, rows)
      continue
    }

    const headingMatch = line.match(/^(#{1,4})\s+(.*)$/)
    if (headingMatch) {
      heading(doc, state, cleanInline(headingMatch[2]), headingMatch[1].length)
      orderedIndex = 0
      i++
      continue
    }

    if (/^\s*([-*•])\s+/.test(line)) {
      bullet(doc, state, cleanInline(line.replace(/^\s*([-*•])\s+/, '')), false)
      orderedIndex = 0
      i++
      continue
    }

    if (/^\s*\d+[.)]\s+/.test(line)) {
      orderedIndex++
      bullet(doc, state, cleanInline(line.replace(/^\s*\d+[.)]\s+/, '')), true, orderedIndex)
      i++
      continue
    }

    if (/^>\s?/.test(line)) {
      const quote = []
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quote.push(lines[i].replace(/^>\s?/, ''))
        i++
      }
      blockquote(doc, state, cleanInline(quote.join(' ')))
      continue
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      ensure(doc, state, 5)
      doc.setDrawColor(...LINE)
      doc.setLineWidth(0.25)
      doc.line(PAGE.ml, state.y - 1.5, PAGE.w - PAGE.mr, state.y - 1.5)
      state.y += 3.5
      i++
      continue
    }

    if (!line.trim()) {
      state.y += 1.4
      i++
      continue
    }

    const para = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,4}\s|```|\||>\s?|[-*•]\s|\d+[.)]\s)/.test(lines[i].trim()) &&
      !/^(-{3,}|\*{3,}|_{3,})$/.test(lines[i].trim())
    ) {
      para.push(lines[i].trim())
      i++
    }
    orderedIndex = 0
    paragraph(doc, state, cleanInline(para.join(' ')), { after: 2.2 })
  }
}

function todaySlug() {
  return new Date().toISOString().slice(0, 10)
}

export async function exportChatPdf(messages, opts = {}) {
  const doc = await createDoc()
  const state = newState()
  const firstUserIndex = messages.findIndex((m) => m.role === 'user' && m.text?.trim())
  const firstUser = firstUserIndex >= 0 ? messages[firstUserIndex] : null
  const firstUserText = firstUser ? cleanInline(firstUser.text) : ''
  const title = firstUser ? `${firstUserText.slice(0, 95)}${firstUserText.length > 95 ? '…' : ''}` : 'Akademik sənəd'
  const skipFirstQuery = Boolean(firstUser) && firstUserText.length <= 95

  paragraph(doc, state, title, { size: 19, bold: true, lineH: 7.6, after: 1.6 })
  paragraph(
    doc,
    state,
    `ARKADİA · ${opts.model || 'Gemini'} · ${formatDateAz()}`,
    { size: 8.6, color: MUTED, after: 5 }
  )
  ensure(doc, state, 2)
  doc.setDrawColor(...LINE)
  doc.setLineWidth(0.3)
  doc.line(PAGE.ml, state.y, PAGE.w - PAGE.mr, state.y)
  state.y += 6

  for (let index = 0; index < messages.length; index++) {
    const message = messages[index]
    if (!message.text || !message.text.trim()) continue
    if (index === firstUserIndex && skipFirstQuery) continue
    if (message.role === 'user') {
      ensure(doc, state, 8)
      doc.setFont(FONT, 'bold')
      doc.setFontSize(7.2)
      doc.setTextColor(...ACCENT)
      doc.text('SORĞU', PAGE.ml, state.y)
      state.y += 4.6
      renderMarkdown(doc, state, message.text)
      state.y += 1.2
    } else {
      ensure(doc, state, 8)
      doc.setFont(FONT, 'bold')
      doc.setFontSize(7.2)
      doc.setTextColor(...CYAN)
      doc.text('ARKADİA', PAGE.ml, state.y)
      state.y += 4.6
      renderMarkdown(doc, state, message.text)
      state.y += 3.5
    }
  }

  decorate(doc, `ARKADİA · ${opts.model || 'Gemini'}`)
  doc.save(`arkadia-sened-${todaySlug()}.pdf`)
}

function readImageSize(dataUrl) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve({ w: img.naturalWidth, h: img.naturalHeight })
    img.onerror = () => reject(new Error('Şəkil oxunmadı.'))
    img.src = dataUrl
  })
}

export async function exportImagePdf(dataUrl, prompt, meta = '') {
  const doc = await createDoc('landscape')
  const width = doc.internal.pageSize.getWidth()
  const height = doc.internal.pageSize.getHeight()
  const contentWidth = width - PAGE.ml - PAGE.mr
  let y = PAGE.mt + 10

  const cleanPrompt = prompt ? cleanInline(prompt) : 'Vizual'
  const title = cleanPrompt.length > 110 ? `${cleanPrompt.slice(0, 110)}…` : cleanPrompt

  doc.setFont(FONT, 'bold')
  doc.setFontSize(16)
  doc.setTextColor(...INK)
  const titleLines = doc.splitTextToSize(title, contentWidth).slice(0, 2)
  for (const line of titleLines) {
    doc.text(line, PAGE.ml, y)
    y += 6.8
  }

  doc.setFont(FONT, 'normal')
  doc.setFontSize(8.6)
  doc.setTextColor(...MUTED)
  doc.text(meta || 'ARKADİA vizual studiyası', PAGE.ml, y + 1)
  y += 6

  const size = await readImageSize(dataUrl)
  const maxW = contentWidth
  const maxH = height - y - 22
  const ratio = Math.min(maxW / size.w, maxH / size.h)
  const w = size.w * ratio
  const h = size.h * ratio
  const x = PAGE.ml + (contentWidth - w) / 2

  if (dataUrl.startsWith('data:image/jpeg')) {
    doc.addImage(dataUrl, 'JPEG', x, y, w, h, undefined, 'SLOW')
  } else {
    doc.addImage(dataUrl, 'PNG', x, y, w, h, undefined, 'SLOW')
  }

  doc.setDrawColor(...LINE)
  doc.setLineWidth(0.2)
  doc.rect(x, y, w, h)

  const noteY = Math.min(y + h + 5, height - 13)
  doc.setFont(FONT, 'normal')
  doc.setFontSize(7.4)
  doc.setTextColor(...MUTED)
  doc.text(
    'Süni intellekt tərəfindən yaradılmış vizualdır. Mətn və faktları istifadə etməzdən əvvəl yoxlayın.',
    PAGE.ml,
    noteY
  )

  decorate(doc, 'ARKADİA · Vizual studiya')
  doc.save(`arkadia-vizual-${todaySlug()}.pdf`)
}

