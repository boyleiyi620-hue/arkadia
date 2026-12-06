// Pulsuz akademik mənbələr: OpenAlex, Semantic Scholar, arXiv, Crossref.

export async function searchOpenAlex(query, perPage = 8) {
  const url = `https://api.openalex.org/works?search=${encodeURIComponent(query)}&per-page=${perPage}&select=id,display_name,publication_year,doi,cited_by_count,authorships,open_access,primary_location`
  const res = await fetch(url)
  if (!res.ok) throw new Error('OpenAlex sorğusu uğursuz oldu')
  const data = await res.json()
  return (data.results || []).map((w) => ({
    id: w.id,
    title: w.display_name,
    year: w.publication_year,
    authors: (w.authorships || []).map((a) => a.author?.display_name).filter(Boolean),
    citations: w.cited_by_count,
    doi: w.doi,
    url: w.primary_location?.pdf_url || w.primary_location?.landing_page_url || w.doi,
    source: 'OpenAlex',
  }))
}

export async function searchSemanticScholar(query, limit = 8) {
  const url = `https://api.semanticscholar.org/graph/v1/paper/search?query=${encodeURIComponent(query)}&limit=${limit}&fields=title,year,authors,citationCount,externalIds,openAccessPdf,abstract`
  const res = await fetch(url)
  if (!res.ok) throw new Error('Semantic Scholar sorğusu uğursuz oldu')
  const data = await res.json()
  return (data.data || []).map((p) => ({
    id: p.paperId,
    title: p.title,
    year: p.year,
    authors: (p.authors || []).map((a) => a.name),
    citations: p.citationCount,
    abstract: p.abstract || '',
    doi: p.externalIds?.DOI ? `https://doi.org/${p.externalIds.DOI}` : null,
    url: p.openAccessPdf?.url || (p.externalIds?.DOI ? `https://doi.org/${p.externalIds.DOI}` : `https://www.semanticscholar.org/paper/${p.paperId}`),
    source: 'Semantic Scholar',
  }))
}

export async function searchArxiv(query, maxResults = 8) {
  const url = `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(query)}&max_results=${maxResults}`
  const res = await fetch(url)
  if (!res.ok) throw new Error('arXiv sorğusu uğursuz oldu')
  const text = await res.text()
  const doc = new DOMParser().parseFromString(text, 'text/xml')
  return [...doc.querySelectorAll('entry')].map((e) => ({
    id: e.querySelector('id')?.textContent,
    title: e.querySelector('title')?.textContent.trim().replace(/\s+/g, ' '),
    year: e.querySelector('published')?.textContent.slice(0, 4),
    authors: [...e.querySelectorAll('author name')].map((a) => a.textContent),
    citations: null,
    abstract: e.querySelector('summary')?.textContent.trim(),
    doi: null,
    url: e.querySelector('id')?.textContent,
    source: 'arXiv',
  }))
}

export async function searchCrossref(query, rows = 8) {
  const url = `https://api.crossref.org/works?query=${encodeURIComponent(query)}&rows=${rows}&select=DOI,title,author,published-print,is-referenced-by-count,URL`
  const res = await fetch(url)
  if (!res.ok) throw new Error('Crossref sorğusu uğursuz oldu')
  const data = await res.json()
  return (data.message?.items || []).map((w) => ({
    id: w.DOI,
    title: Array.isArray(w.title) ? w.title[0] : w.title,
    year: w['published-print']?.['date-parts']?.[0]?.[0],
    authors: (w.author || []).map((a) => [a.given, a.family].filter(Boolean).join(' ')),
    citations: w['is-referenced-by-count'],
    doi: `https://doi.org/${w.DOI}`,
    url: `https://doi.org/${w.DOI}`,
    source: 'Crossref',
  }))
}

export async function searchAll(query) {
  const results = await Promise.allSettled([
    searchOpenAlex(query),
    searchSemanticScholar(query),
    searchArxiv(query),
    searchCrossref(query),
  ])
  return results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
}

export function dedupeByTitle(papers) {
  const seen = new Set()
  return papers.filter((p) => {
    const k = (p.title || '').toLowerCase().replace(/[^a-z0-9ğüşöçıi ]/g, '').slice(0, 60)
    if (!k || seen.has(k)) return false
    seen.add(k)
    return true
  })
}
