import { useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { MODEL_LABEL, getServiceStatus, streamChat } from './gemini.js'
import { dedupeByTitle, searchAll } from './scholar.js'
import { downloadText, extractText } from './files.js'

const CHAT_STORAGE = 'arkadia_chat_v1'

const TABS = [
  { id: 'studio', label: 'Stüdyo', icon: 'sparkles' },
  { id: 'research', label: 'Araştırma', icon: 'search' },
  { id: 'files', label: 'Kütüphane', icon: 'file' },
  { id: 'settings', label: 'Ayarlar', icon: 'settings' },
]

const SUGGESTIONS = [
  {
    icon: 'book',
    title: 'Literatür taraması',
    desc: 'Araştırma soruları ve temalar',
    prompt:
      'Doktora düzeyinde bir literatür taraması için araştırma soruları, ana temalar ve kaynak toplama stratejisi içeren ayrıntılı bir plan hazırla.',
  },
  {
    icon: 'target',
    title: 'Araştırma boşluğu',
    desc: 'Research gap analizi',
    prompt:
      'Akademik alanımdaki araştırma boşluklarını (research gap) tespit etmek için izleyebileceğim analitik bir çerçeve çıkar ve her adımı örnekle açıkla.',
  },
  {
    icon: 'pen',
    title: 'Giriş bölümü',
    desc: 'Yayın diline uygun taslak',
    prompt:
      'Akademik bir makale için problem durumu, amaç, önem ve araştırma sorusunu içeren akıcı bir giriş bölümü taslağı yaz. Konu: [konunuzu yazın]',
  },
  {
    icon: 'quote',
    title: 'APA 7 kaynakça',
    desc: 'Kusursuz biçimlendirme',
    prompt:
      'Seçtiğim kaynakların APA 7 formatında kaynakça listesini hazırla; eksik künye bilgilerini açıkça belirt.',
  },
]

const QUICK = [
  'Bu kaynakların ortak bulgularını sentezle',
  'Metodoloji bölümünü yapılandır',
  'Çalışmamın sınırlılıklarını yaz',
  'Özet (abstract) hazırla',
]

function uid() {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)
}

function loadChat() {
  try {
    const parsed = JSON.parse(localStorage.getItem(CHAT_STORAGE) || '[]')
    return Array.isArray(parsed) ? parsed.filter((m) => m && m.role && typeof m.text === 'string') : []
  } catch {
    return []
  }
}

export default function App() {
  const [tab, setTab] = useState('studio')
  const [messages, setMessages] = useState(loadChat)
  const [papers, setPapers] = useState([])
  const [selected, setSelected] = useState({})
  const [docs, setDocs] = useState([])
  const [busy, setBusy] = useState(false)
  const [online, setOnline] = useState(null)

  const controllerRef = useRef(null)
  const scrollRef = useRef(null)

  const selectedPapers = useMemo(() => papers.filter((p) => selected[p.id]), [papers, selected])

  const context = useMemo(
    () => [
      ...selectedPapers.map((p) => ({
        name: p.title,
        text: p.abstract || `${p.title}. ${(p.authors || []).join(', ')} (${p.year || 't.y.'}). ${p.citations ?? 0} atıf.`,
      })),
      ...docs,
    ],
    [selectedPapers, docs]
  )

  useEffect(() => {
    getServiceStatus().then((s) => setOnline(Boolean(s.ok)))
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(CHAT_STORAGE, JSON.stringify(messages.slice(-60)))
    } catch {
      /* kota dolu olabilir */
    }
  }, [messages])

  useEffect(() => {
    if (!messages.length) return
    const el = scrollRef.current
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }, [messages, busy, tab])

  useEffect(() => {
    function onKey(e) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        newChat()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function send(raw) {
    const text = raw.trim()
    if (!text || busy) return
    const userMsg = { id: uid(), role: 'user', text }
    const history = [...messages, userMsg]
    const aiId = uid()

    setMessages([...history, { id: aiId, role: 'assistant', text: '', pending: true }])
    setBusy(true)
    setTab('studio')

    const controller = new AbortController()
    controllerRef.current = controller

    try {
      await streamChat({
        messages: history.map(({ role, text: t }) => ({ role, text: t })),
        context: context.map((c) => ({ name: c.name, text: c.text.slice(0, 6000) })),
        signal: controller.signal,
        onDelta: (delta) =>
          setMessages((ms) =>
            ms.map((m) => (m.id === aiId ? { ...m, text: m.text + delta, pending: false } : m))
          ),
      })
    } catch (err) {
      if (err.name === 'AbortError') {
        setMessages((ms) =>
          ms.map((m) => (m.id === aiId ? { ...m, pending: false, stopped: true } : m))
        )
      } else {
        setMessages((ms) =>
          ms.map((m) =>
            m.id === aiId
              ? {
                  ...m,
                  pending: false,
                  error: true,
                  text: m.text || `Yanıt oluşturulamadı. ${err.message}`,
                }
              : m
          )
        )
      }
    } finally {
      setBusy(false)
      controllerRef.current = null
      setMessages((ms) => ms.map((m) => (m.id === aiId ? { ...m, pending: false } : m)))
    }
  }

  function stop() {
    controllerRef.current?.abort()
  }

  function newChat() {
    controllerRef.current?.abort()
    setMessages([])
    setBusy(false)
    setTab('studio')
  }

  const contextCount = context.length

  return (
    <div className="shell">
      <div className="aurora" aria-hidden="true">
        <span className="aurora-blob a" />
        <span className="aurora-blob b" />
        <span className="aurora-blob c" />
        <span className="grain" />
      </div>

      <Sidebar
        tab={tab}
        setTab={setTab}
        online={online}
        onNewChat={newChat}
        contextCount={contextCount}
      />

      <div className="workspace">
        <header className="topbar">
          <div className="mobile-brand">
            <img src="./icon.svg" alt="" width="30" height="30" />
            <span>ARKADİA</span>
          </div>
          <div className="page-title">
            <h1>{TABS.find((t) => t.id === tab)?.label}</h1>
            <p>{pageSubtitle(tab)}</p>
          </div>
          <div className="topbar-actions">
            <span className={`model-pill ${online === false ? 'off' : ''}`}>
              <span className="status-dot" />
              {MODEL_LABEL}
            </span>
            <button className="ghost-btn" onClick={newChat} title="Yeni sohbet">
              <Icon name="plus" size={16} />
              <span className="hide-sm">Yeni sohbet</span>
            </button>
          </div>
        </header>

        <main className={`main ${tab === 'studio' ? 'studio-main' : ''}`}>
          {tab === 'studio' && (
            <Studio
              messages={messages}
              busy={busy}
              online={online}
              context={context}
              contextCount={contextCount}
              scrollRef={scrollRef}
              onSend={send}
              onStop={stop}
              onSuggestion={send}
              onClearContext={() => {
                setSelected({})
                setDocs([])
              }}
              onExport={() =>
                downloadText(
                  'arkadia-makale.md',
                  messages
                    .filter((m) => m.role === 'assistant' && m.text)
                    .map((m) => m.text)
                    .join('\n\n---\n\n')
                )
              }
            />
          )}

          {tab === 'research' && (
            <Research
              papers={papers}
              setPapers={setPapers}
              selected={selected}
              setSelected={setSelected}
              onSynthesize={() => {
                if (!selectedPapers.length) {
                  send('Akademik alanımda güncel ve etkili bir literatür taraması için izleyebileceğim yöntemi adım adım anlat.')
                  return
                }
                send(
                  `Seçtiğim ${selectedPapers.length} kaynağı birlikte değerlendir: ortak temaları, yöntemsel farklılıkları, çelişkileri ve araştırma boşluklarını sentezle. Yanıtı akademik bir literatür değerlendirmesi gibi yapılandır.`
                )
              }}
            />
          )}

          {tab === 'files' && <Files docs={docs} setDocs={setDocs} />}
          {tab === 'settings' && <Settings online={online} />}
        </main>
      </div>

      <nav className="bottom-nav" aria-label="Ana menü">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={tab === t.id ? 'active' : ''}
            onClick={() => setTab(t.id)}
            aria-label={t.label}
          >
            <Icon name={t.icon} size={20} />
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  )
}

function pageSubtitle(tab) {
  if (tab === 'research') return 'Dört akademik veritabanında tek aramada kaynak bulun'
  if (tab === 'files') return 'PDF ve metin dosyalarınız yapay zekânın bağlamına eklenir'
  if (tab === 'settings') return 'Sistem durumu, gizlilik ve veri yönetimi'
  return 'Yapay zekâ destekli akademik yazım stüdyosu'
}

function Sidebar({ tab, setTab, online, onNewChat, contextCount }) {
  return (
    <aside className="rail">
      <div className="brand">
        <div className="brand-mark">
          <img src="./icon.svg" alt="ARKADİA" />
        </div>
        <div className="brand-text">
          <span className="brand-line">ARKADİA</span>
          <span className="brand-line accent">AKADEMİK ZEKÂ</span>
        </div>
      </div>

      <button className="new-chat" onClick={onNewChat}>
        <Icon name="plus" size={17} />
        Yeni sohbet
        <span className="kbd">⌘K</span>
      </button>

      <nav className="rail-nav">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={tab === t.id ? 'active' : ''}
            onClick={() => setTab(t.id)}
          >
            <span className="nav-icon">
              <Icon name={t.icon} size={18} />
            </span>
            {t.label}
            {t.id === 'research' && contextCount > 0 && <em className="nav-badge">{contextCount}</em>}
          </button>
        ))}
      </nav>

      <div className="rail-spacer" />

      <div className="rail-card">
        <div className="rail-card-title">
          <Icon name="sparkles" size={14} />
          Yapay zekâ bağlamı
        </div>
        <p>
          {contextCount > 0
            ? `${contextCount} kaynak yanıtlara dahil ediliyor.`
            : 'Henüz bağlam yok. Araştırma veya kütüphaneden kaynak ekleyin.'}
        </p>
        <div className="meter">
          <span style={{ width: `${Math.min(100, contextCount * 12)}%` }} />
        </div>
      </div>

      <div className="rail-status">
        <span className={`status-dot ${online === false ? 'bad' : ''}`} />
        <div>
          <strong>{online === false ? 'Servis çevrimdışı' : 'Yapay zekâ çevrimiçi'}</strong>
          <span>{MODEL_LABEL} · sunucu tarafı</span>
        </div>
      </div>
    </aside>
  )
}

function Studio({
  messages,
  busy,
  online,
  context,
  contextCount,
  scrollRef,
  onSend,
  onStop,
  onSuggestion,
  onClearContext,
  onExport,
}) {
  const [input, setInput] = useState('')
  const textareaRef = useRef(null)
  const hasMessages = messages.length > 0

  function submit(e) {
    e?.preventDefault()
    if (!input.trim() || busy) return
    onSend(input)
    setInput('')
    if (textareaRef.current) textareaRef.current.style.height = 'auto'
  }

  return (
    <section className={`chat-shell ${hasMessages ? 'has-messages' : ''}`}>
      <div className="chat-scroll" ref={scrollRef}>
        {!hasMessages ? (
          <div className="hero">
            <div className="orb-wrap" aria-hidden="true">
              <span className="orb-halo" />
              <span className="orb" />
              <span className="orb-core" />
              <span className="orb-ring" />
              <span className="orb-ring second" />
            </div>

            <p className="eyebrow">
              <span className="live-dot" /> ARKADİA · YAPAY ZEKÂ
            </p>
            <h2 className="hero-title">
              Akademik yazının <em>yeni zekâsı</em>
            </h2>
            <p className="hero-lede">
              Kaynak bulur, PDF&apos;lerinizi okur, literatürünüzü analiz eder ve makalenizi bölüm bölüm
              yazar. Tüm bunlar tek bir akademik çalışma alanında.
            </p>

            <div className="suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s.title} className="suggestion" onClick={() => onSuggestion(s.prompt)}>
                  <span className="s-icon">
                    <Icon name={s.icon} size={18} />
                  </span>
                  <span className="s-body">
                    <strong>{s.title}</strong>
                    <small>{s.desc}</small>
                  </span>
                  <Icon name="arrow" size={15} />
                </button>
              ))}
            </div>

            {online === false && (
              <p className="offline-note">
                Sunucu anahtarı bulunamadı. Vercel projesine <code>GEMINI_API_KEY</code> ekleyin.
              </p>
            )}
          </div>
        ) : (
          <div className="messages">
            {messages.map((m, i) => {
              const isLast = i === messages.length - 1
              if (busy && isLast && m.role === 'assistant' && !m.text) return null
              return (
                <Message
                  key={m.id || i}
                  message={m}
                  streaming={busy && m.role === 'assistant' && isLast}
                />
              )
            })}
            {busy && messages[messages.length - 1]?.text === '' && (
              <div className="msg assistant">
                <AssistantAvatar />
                <div className="bubble">
                  <span className="typing">
                    <i />
                    <i />
                    <i />
                  </span>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="composer-wrap">
        <div className="context-row">
          {contextCount > 0 ? (
            <span className="context-chip">
              <Icon name="link" size={13} />
              {contextCount} kaynak bağlamda
              <button onClick={onClearContext} title="Bağlamı temizle" aria-label="Bağlamı temizle">
                <Icon name="x" size={12} />
              </button>
            </span>
          ) : (
            <span className="context-chip muted">
              <Icon name="sparkles" size={13} />
              Bağlam boş — Araştırma veya Kütüphane&apos;den kaynak ekleyin
            </span>
          )}
          {messages.some((m) => m.role === 'assistant' && m.text) && (
            <button className="mini-link" onClick={onExport}>
              <Icon name="download" size={13} /> Makaleyi indir
            </button>
          )}
        </div>

        <form className="composer" onSubmit={submit}>
          <div className="composer-glow" aria-hidden="true" />
          <textarea
            ref={textareaRef}
            value={input}
            rows={1}
            placeholder="Araştırmanızı yazın, bölüm isteyin ya da bir soru sorun…"
            onChange={(e) => {
              setInput(e.target.value)
              e.target.style.height = 'auto'
              e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                submit()
              }
            }}
          />
          <div className="composer-actions">
            <span className="composer-hint">Enter gönder · Shift+Enter yeni satır</span>
            {busy ? (
              <button type="button" className="send-btn stop" onClick={onStop} title="Yanıtı durdur">
                <span className="stop-square" />
              </button>
            ) : (
              <button type="submit" className="send-btn" disabled={!input.trim()} title="Gönder">
                <Icon name="arrow-up" size={18} />
              </button>
            )}
          </div>
        </form>

        {messages.length > 0 && !busy && (
          <div className="quickrow">
            {QUICK.map((q) => (
              <button key={q} className="chip" onClick={() => onSend(q)}>
                {q}
              </button>
            ))}
          </div>
        )}
        <p className="disclaimer">
          ARKADİA yapay zekâ üretimi yanıtlar sunar. Kaynakları ve atıfları yayın öncesi doğrulayın.
        </p>
      </div>
    </section>
  )
}

function Message({ message, streaming }) {
  const [copied, setCopied] = useState(false)
  const isAI = message.role === 'assistant'

  async function copy() {
    try {
      await navigator.clipboard.writeText(message.text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      /* pano izni yok */
    }
  }

  return (
    <div className={`msg ${isAI ? 'assistant' : 'user'}`}>
      {isAI ? <AssistantAvatar /> : <div className="avatar user-avatar">S</div>}
      <div className="msg-body">
        <div className={`bubble ${message.error ? 'error' : ''}`}>
          {isAI ? (
            <div className="md">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.text}</ReactMarkdown>
              {streaming && <span className="caret" />}
              {message.stopped && !message.text && <em className="muted-text">Yanıt durduruldu.</em>}
            </div>
          ) : (
            <p>{message.text}</p>
          )}
        </div>
        {isAI && message.text && !message.pending && !streaming && (
          <div className="msg-tools">
            <button onClick={copy}>
              <Icon name={copied ? 'check' : 'copy'} size={13} /> {copied ? 'Kopyalandı' : 'Kopyala'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function AssistantAvatar() {
  return (
    <div className="avatar ai-avatar" aria-hidden="true">
      <span className="avatar-orb" />
      <Icon name="sparkles" size={14} />
    </div>
  )
}

function Research({ papers, setPapers, selected, setSelected, onSynthesize }) {
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const selectedCount = Object.values(selected).filter(Boolean).length

  async function runSearch(e) {
    e?.preventDefault()
    if (!q.trim() || loading) return
    setLoading(true)
    setError('')
    try {
      const results = dedupeByTitle(await searchAll(q.trim()))
      results.sort((a, b) => (b.citations ?? 0) - (a.citations ?? 0))
      setPapers(results)
      if (!results.length) setError('Sonuç bulunamadı. Farklı anahtar kelimeler deneyin.')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="page">
      <section className="search-hero">
        <div className="section-head">
          <div>
            <h2>Kaynak keşfi</h2>
            <p>OpenAlex, Semantic Scholar, arXiv ve Crossref aynı anda taranır.</p>
          </div>
          <span className="source-badges">
            <b>OpenAlex</b>
            <b>Semantic Scholar</b>
            <b>arXiv</b>
            <b>Crossref</b>
          </span>
        </div>

        <form className="searchbar" onSubmit={runSearch}>
          <Icon name="search" size={18} />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Konu, kavram veya anahtar kelime — örn: explainable AI in education"
            aria-label="Arama sorgusu"
          />
          <button type="submit" disabled={loading}>
            {loading ? <span className="spinner" /> : 'Ara'}
          </button>
        </form>

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>

      <div className="results-bar">
        <span>
          <b>{papers.length}</b> kaynak · <b>{selectedCount}</b> seçili
        </span>
        <button className="primary-btn" onClick={onSynthesize}>
          <Icon name="sparkles" size={15} />
          {selectedCount ? 'Seçilenlerle sentezle' : 'Yöntem öner'}
        </button>
      </div>

      <div className="paperlist">
        {papers.map((p) => (
          <article key={p.id} className={`paper ${selected[p.id] ? 'selected' : ''}`}>
            <label className="paper-check">
              <input
                type="checkbox"
                checked={!!selected[p.id]}
                onChange={(e) => setSelected((s) => ({ ...s, [p.id]: e.target.checked }))}
              />
              <span />
            </label>
            <div className="paper-main">
              <h3>{p.title}</h3>
              <p className="meta">
                {(p.authors || []).slice(0, 4).join(', ')}
                {p.authors?.length > 4 ? ' ve diğerleri' : ''}
                <span>·</span>
                {p.year || 't.y.'}
                {p.citations != null && (
                  <>
                    <span>·</span>
                    <b>{p.citations.toLocaleString('tr')}</b> atıf
                  </>
                )}
                <span className="badge">{p.source}</span>
              </p>
              {p.abstract && (
                <p className="abstract">
                  {p.abstract.slice(0, 280)}
                  {p.abstract.length > 280 ? '…' : ''}
                </p>
              )}
            </div>
            {p.url && (
              <a href={p.url} target="_blank" rel="noreferrer noopener" className="paper-link" title="Kaynağı aç">
                <Icon name="external" size={16} />
              </a>
            )}
          </article>
        ))}
        {!papers.length && !loading && (
          <div className="empty-panel">
            <span className="empty-icon">
              <Icon name="search" size={22} />
            </span>
            <h3>Araştırmaya hazır</h3>
            <p>Bir konu arayın; seçtiğiniz makaleler yapay zekânın bağlamına otomatik eklenir.</p>
          </div>
        )}
      </div>
    </div>
  )
}

function Files({ docs, setDocs }) {
  const [err, setErr] = useState('')
  const [reading, setReading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const inputRef = useRef(null)

  async function ingest(files) {
    setErr('')
    if (!files.length) return
    setReading(true)
    for (const f of files) {
      try {
        const text = await extractText(f)
        setDocs((d) => [...d, { name: f.name, text }])
      } catch (err2) {
        setErr(`${f.name}: ${err2.message}`)
      }
    }
    setReading(false)
  }

  return (
    <div className="page">
      <section
        className={`dropzone ${dragging ? 'dragging' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          ingest([...e.dataTransfer.files])
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => e.key === 'Enter' && inputRef.current?.click()}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          accept=".pdf,.txt,.md,.csv,.json,.bib,.tex"
          onChange={(e) => {
            ingest([...e.target.files])
            e.target.value = ''
          }}
          hidden
        />
        <span className="drop-icon">
          <Icon name={reading ? 'loader' : 'upload'} size={24} />
        </span>
        <h2>{reading ? 'Belgeler okunuyor…' : 'Belgelerinizi sürükleyin'}</h2>
        <p>veya dosya seçmek için tıklayın</p>
        <span className="file-types">PDF · TXT · MD · CSV · BIB · TEX</span>
      </section>

      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}

      <div className="section-head docs-head">
        <div>
          <h2>Kütüphane</h2>
          <p>{docs.length} belge · yapay zekâ bağlamına ekleniyor</p>
        </div>
      </div>

      <div className="doclist">
        {docs.map((d, i) => (
          <div key={`${d.name}-${i}`} className="doc">
            <span className="doc-icon">
              <Icon name="file" size={18} />
            </span>
            <div className="doc-meta">
              <strong>{d.name}</strong>
              <span>{d.text.length.toLocaleString('tr')} karakter okundu</span>
            </div>
            <div className="doc-actions">
              <button
                onClick={() => downloadText(d.name.replace(/\.pdf$/i, '.txt'), d.text, 'text/plain')}
                title="Metni indir"
              >
                <Icon name="download" size={15} />
              </button>
              <button
                className="danger"
                onClick={() => setDocs((ds) => ds.filter((_, j) => j !== i))}
                title="Kaldır"
              >
                <Icon name="trash" size={15} />
              </button>
            </div>
          </div>
        ))}
        {!docs.length && (
          <div className="empty-panel compact">
            <p>Henüz belge yok. Bir PDF yükleyerek başlayın — metin tarayıcınızda okunur.</p>
          </div>
        )}
      </div>
    </div>
  )
}

function Settings({ online }) {
  const [cleared, setCleared] = useState(false)

  function clearAll() {
    if (!confirm('Tüm yerel sohbet ve veriler silinsin mi?')) return
    localStorage.clear()
    setCleared(true)
    setTimeout(() => location.reload(), 700)
  }

  return (
    <div className="page settings">
      <section className="settings-card status-card">
        <div className="status-head">
          <span className={`big-status ${online === false ? 'bad' : ''}`} />
          <div>
            <h2>{online === false ? 'Yapay zekâ çevrimdışı' : 'Yapay zekâ çevrimiçi'}</h2>
            <p>
              {online === false
                ? 'Sunucu tarafında GEMINI_API_KEY tanımlı değil.'
                : `ARKADİA, ${MODEL_LABEL} modeliyle sunucu üzerinden güvenli biçimde çalışıyor.`}
            </p>
          </div>
        </div>
        <div className="status-grid">
          <div>
            <span>Model</span>
            <strong>{MODEL_LABEL}</strong>
          </div>
          <div>
            <span>Anahtar konumu</span>
            <strong>Sunucu (Vercel)</strong>
          </div>
          <div>
            <span>Veri saklama</span>
            <strong>Yalnızca tarayıcı</strong>
          </div>
        </div>
      </section>

      <section className="settings-card">
        <h2>Nasıl çalışır?</h2>
        <ol className="steps">
          <li>
            <b>Araştırma</b> sekmesinden konunuzu arayın ve güvenilir kaynakları seçin.
          </li>
          <li>
            Kendi PDF&apos;lerinizi <b>Kütüphane</b>&apos;ye yükleyin; metin cihazınızda çıkarılır.
          </li>
          <li>
            <b>Stüdyo</b>&apos;da bölüm yazdırın, analiz isteyin, kaynakça hazırlayın.
          </li>
          <li>Yanıtları Markdown olarak indirin ve yayın sürecinize taşıyın.</li>
        </ol>
      </section>

      <section className="settings-card">
        <h2>Gizlilik</h2>
        <p className="privacy">
          API anahtarı tarayıcıya hiçbir zaman gönderilmez; yalnızca Vercel sunucusundaki ortam
          değişkeninde saklanır. Sohbet geçmişi ve yüklediğiniz dosyalar cihazınızdan çıkmaz;
          yalnızca yanıt üretilirken seçtiğiniz bağlam modele iletilir.
        </p>
        <button className="danger-btn" onClick={clearAll}>
          <Icon name="trash" size={15} /> Yerel verileri temizle
        </button>
        {cleared && <span className="ok">Temizlendi…</span>}
      </section>
    </div>
  )
}

const ICONS = {
  sparkles: (
    <>
      <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3z" />
      <path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2z" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </>
  ),
  file: (
    <>
      <path d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h6M9 17h4" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 00.3 1.9l.1.1a2 2 0 01-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.9-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 01-4 0v-.1a1.7 1.7 0 00-1-1.5 1.7 1.7 0 00-1.9.3l-.1.1a2 2 0 01-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.9 1.7 1.7 0 00-1.5-1H3a2 2 0 010-4h.1a1.7 1.7 0 001.5-1 1.7 1.7 0 00-.3-1.9l-.1-.1a2 2 0 012.8-2.8l.1.1a1.7 1.7 0 001.9.3H9a1.7 1.7 0 001-1.5V3a2 2 0 014 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.9-.3l.1-.1a2 2 0 012.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.9V9a1.7 1.7 0 001.5 1H21a2 2 0 010 4h-.1a1.7 1.7 0 00-1.5 1z" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  'arrow-up': <path d="M12 19V5M5 12l7-7 7 7" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15V5a2 2 0 012-2h10" />
    </>
  ),
  check: <path d="M20 6L9 17l-5-5" />,
  download: (
    <>
      <path d="M12 3v12" />
      <path d="M7 10l5 5 5-5" />
      <path d="M5 21h14" />
    </>
  ),
  trash: (
    <>
      <path d="M3 6h18" />
      <path d="M8 6V4h8v2" />
      <path d="M19 6l-1 14H6L5 6" />
      <path d="M10 11v5M14 11v5" />
    </>
  ),
  upload: (
    <>
      <path d="M12 16V4" />
      <path d="M7 9l5-5 5 5" />
      <path d="M4 20h16" />
    </>
  ),
  loader: (
    <>
      <path d="M21 12a9 9 0 11-6.2-8.5" />
    </>
  ),
  external: (
    <>
      <path d="M14 4h6v6" />
      <path d="M20 4l-9 9" />
      <path d="M19 14v5a2 2 0 01-2 2H6a2 2 0 01-2-2V8a2 2 0 012-2h5" />
    </>
  ),
  link: (
    <>
      <path d="M10 13a5 5 0 007.5.5l2-2a5 5 0 00-7-7l-1 1" />
      <path d="M14 11a5 5 0 00-7.5-.5l-2 2a5 5 0 007 7l1-1" />
    </>
  ),
  x: <path d="M18 6L6 18M6 6l12 12" />,
  book: (
    <>
      <path d="M4 19.5A2.5 2.5 0 016.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 014 19.5v-15A2.5 2.5 0 016.5 2z" />
    </>
  ),
  target: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="5" />
      <circle cx="12" cy="12" r="1" />
    </>
  ),
  pen: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4L16.5 3.5z" />
    </>
  ),
  quote: (
    <>
      <path d="M7 7h4v4a4 4 0 01-4 4H6" />
      <path d="M15 7h4v4a4 4 0 01-4 4h-1" />
    </>
  ),
}

function Icon({ name, size = 18 }) {
  const glyph = ICONS[name] || ICONS.sparkles
  const spinning = name === 'loader'
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={spinning ? 'spin' : undefined}
      aria-hidden="true"
    >
      {glyph}
    </svg>
  )
}
