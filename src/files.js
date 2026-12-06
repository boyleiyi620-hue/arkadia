// Fayl yükləmə və mətn çıxarma: .txt/.md/.csv birbaşa, .pdf pdfjs-dist ilə.

import * as pdfjsLib from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl

export async function extractText(file) {
  const ext = file.name.split('.').pop().toLowerCase()
  if (['txt', 'md', 'csv', 'json', 'xml', 'bib', 'tex'].includes(ext)) {
    return await file.text()
  }
  if (ext === 'pdf') {
    return await extractPdf(file)
  }
  throw new Error(`Dəstəklənməyən fayl növü: .${ext} (txt, md, pdf, csv, json, bib, tex dəstəklənir)`)
}

async function extractPdf(file) {
  const buf = await file.arrayBuffer()
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise
  let out = ''
  const maxPages = Math.min(pdf.numPages, 60)
  for (let i = 1; i <= maxPages; i++) {
    const page = await pdf.getPage(i)
    const content = await page.getTextContent()
    out += content.items.map((it) => it.str).join(' ') + '\n\n'
  }
  return out
}

export function downloadText(filename, text, mime = 'text/markdown') {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` })
  const a = document.createElement('a')
  const url = URL.createObjectURL(blob)
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}
