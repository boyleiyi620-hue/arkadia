import { useEffect, useMemo, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { MODEL_LABEL, getServiceStatus, streamChat } from './gemini.js'
import { dedupeByTitle, searchAll } from './scholar.js'
import { downloadText, extractText } from './files.js'
import { exportChatPdf, exportImagePdf, formatDateAz } from './pdf.js'

const CHAT_STORAGE = 'arkadia_chat_v2'

const TABS = [
  { id: 'studio', label: 'Studiya', icon: 'sparkles' },
  { id: 'visual', label: 'Vizual', icon: 'image' },
  { id: 'research', label: 'Tədqiqat', icon: 'search' },
  { id: 'files', label: 'Kitabxana', icon: 'file' },
  { id: 'settings', label: 'Tənzimləmələr', icon: 'settings' },
]

const SUGGESTIONS = [
  {
    icon: 'book',
    title: 'Ədəbiyyat icmalı',
    desc: 'Tədqiqat sualları və temalar',
    prompt:
      'Doktorantura səviyyəsində ədəbiyyat icmalı üçün tədqiqat sualları, əsas temalar və mənbə toplama strategiyası əks olunan ətraflı plan hazırla.',
  },
  {
    icon: 'target',
    title: 'Tədqiqat boşluğu',
    desc: 'Research gap təhlili',
    prompt:
      'Akademik sahəmdə tədqiqat boşluqlarını (research gap) müəyyən etmək üçün istifadə edə biləcəyim analitik çərçivə hazırla və hər addımı nümunə ilə izah et.',
  },
  {
    icon: 'pen',
    title: 'Giriş bölməsi',
    desc: 'Nəşr dilinə uyğun layihə',
    prompt:
      'Akademik məqalə üçün problem vəziyyəti, məqsəd, əhəmiyyət və tədqiqat sualını əks etdirən axıcı giriş bölməsi layihəsi yaz. Mövzu: [mövzunuzu yazın]',
  },
  {
    icon: 'quote',
    title: 'APA 7 biblioqrafiya',
    desc: 'Dəqiq formatlaşdırma',
    prompt:
      'Seçdiyim mənbələrin APA 7 formatında biblioqrafiya siyahısını hazırla; çatışmayan künyə məlumatlarını açıq şəkildə göstər.',
  },
]

const QUICK = [
  'Bu mənbələrin ümumi nəticələrini sintez et',
  'Metodologiya bölməsini qur',
  'Tədqiqatın məhdudiyyətlərini yaz',
  'Xülasə (abstract) hazırla',
]

const VISUAL_MODES = [
  { id: 'photo', label: 'Foto / İllüstrasiya', icon: 'image' },
  { id: 'infographic', label: 'İnfoqrafik', icon: 'chart' },
  { id: 'poster', label: 'Akademik afiş', icon: 'palette' },
]

const SIZES = [
  { id: 'wide', label: '16:9' },
  { id: 'square', label: '1:1' },
  { id: 'classic', label: '4:3' },
  { id: 'portrait', label: '9:16' },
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

function svgToDataUrl(svg) {
  const bytes = new TextEncoder().encode(svg)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
  }
  return `data:image/svg+xml;base64,${btoa(binary)}`
}

function downloadDataUrl(dataUrl, filename) {
  const a = document.createElement('a')
  a.href = dataUrl
  a.download = filename
  a.click()
}

async function svgToPng(svg, scale = 2) {
  const img = new Image()
  img.src = svgToDataUrl(svg)
  if (img.decode) await img.decode()
  else await new Promise((resolve, reject) => ((img.onload = resolve), (img.onerror = reject)))
  const canvas = document.createElement('canvas')
  canvas.width = 1200 * scale
  canvas.height = 800 * scale
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#0a0a14'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

export default function App() {
  const [tab, setTab] = useState('studio')
  const [messages, setMessages] = useState(loadChat)
  const [papers, setPapers] = useState([])
  const [selected, setSelected] = useState({})
  const [docs, setDocs] = useState([])
  const [busy, setBusy] = useState(false)
  const [online, setOnline] = useState(null)
  const [exporting, setExporting] = useState(false)

  const controllerRef = useRef(null)
  const scrollRef = useRef(null)

  const selectedPapers = useMemo(() => papers.filter((p) => selected[p.id]), [papers, selected])

  const context = useMemo(
    () => [
      ...selectedPapers.map((p) => ({
        name: p.title,
        text: p.abstract || `${p.title}. ${(p.authors || []).join(', ')} (${p.year || 't.y.'}). ${p.citations ?? 0} istinad.`,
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
      /* kvota dolub */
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
                  text: m.text || `Cavab yaradıla bilmədi. ${err.message}`,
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

  async function exportPdf() {
    if (exporting || !messages.length) return
    setExporting(true)
    try {
      await exportChatPdf(messages, { model: MODEL_LABEL })
    } catch (err) {
      alert(`PDF hazırlana bilmədi: ${err.message}`)
    } finally {
      setExporting(false)
    }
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
            <button className="ghost-btn" onClick={newChat} title="Yeni söhbət">
              <Icon name="plus" size={16} />
              <span className="hide-sm">Yeni söhbət</span>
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
              exporting={exporting}
              onExportPdf={exportPdf}
              onExportMd={() =>
                downloadText(
                  'arkadia-meqale.md',
                  messages
                    .filter((m) => m.role === 'assistant' && m.text)
                    .map((m) => m.text)
                    .join('\n\n---\n\n')
                )
              }
            />
          )}

          {tab === 'visual' && <VisualStudio />}

          {tab === 'research' && (
            <Research
              papers={papers}
              setPapers={setPapers}
              selected={selected}
              setSelected={setSelected}
              onSynthesize={() => {
                if (!selectedPapers.length) {
                  send('Akademik sahəmdə güncəl və təsirli ədəbiyyat icmalı üçün istifadə edə biləcəyim metodu addım-addım izah et.')
                  return
                }
                send(
                  `Seçdiyim ${selectedPapers.length} mənbəyi birlikdə dəyərləndir: ortaq temalar, metodoloji fərqlər, ziddiyyətlər və tədqiqat boşluqlarını sintez et. Cavabı akademik ədəbiyyat dəyərləndirməsi kimi qur.`
                )
              }}
            />
          )}

          {tab === 'files' && <Files docs={docs} setDocs={setDocs} />}
          {tab === 'settings' && <Settings online={online} />}
        </main>
      </div>

      <nav className="bottom-nav" aria-label="Əsas menyu">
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
  if (tab === 'research') return 'Dörd akademik verilənlər bazasında tək axtarışla mənbə tapın'
  if (tab === 'files') return 'PDF və mətn sənədləriniz süni intellektin kontekstinə əlavə olunur'
  if (tab === 'settings') return 'Sistem vəziyyəti, məxfilik və məlumat idarəsi'
  if (tab === 'visual') return 'Süni intellektlə infoqrafik, afiş və vizual yaradın'
  return 'Süni intellekt dəstəkli akademik yazı studiyası'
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
          <span className="brand-line accent">AKADEMİK ZƏKA</span>
        </div>
      </div>

      <button className="new-chat" onClick={onNewChat}>
        <Icon name="plus" size={17} />
        Yeni söhbət
        <span className="kbd">⌘K</span>
      </button>

      <nav className="rail-nav">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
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
          Süni intellekt konteksti
        </div>
        <p>
          {contextCount > 0
            ? `${contextCount} mənbə cavablara daxil edilir.`
            : 'Hələ kontekst yoxdur. Tədqiqat və ya Kitabxanadan mənbə əlavə edin.'}
        </p>
        <div className="meter">
          <span style={{ width: `${Math.min(100, contextCount * 12)}%` }} />
        </div>
      </div>

      <div className="rail-status">
        <span className={`status-dot ${online === false ? 'bad' : ''}`} />
        <div>
          <strong>{online === false ? 'Xidmət oflayn' : 'Süni intellekt onlayn'}</strong>
          <span>{MODEL_LABEL} · server tərəfi</span>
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
  exporting,
  onExportPdf,
  onExportMd,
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
              <span className="live-dot" /> ARKADİA · SÜNİ İNTELLEKT
            </p>
            <h2 className="hero-title">
              Akademik yazının <em>yeni zəkası</em>
            </h2>
            <p className="hero-lede">
              Mənbə tapır, PDF-lərinizi oxuyur, ədəbiyyatınızı təhlil edir və məqalənizi bölmə-bölmə
              yazır. Hamısı vahid akademik iş məkanında.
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
                Server açarı tapılmadı. Vercel layihəsinə <code>GEMINI_API_KEY</code> əlavə edin.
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
              {contextCount} mənbə kontekstdə
              <button onClick={onClearContext} title="Konteksti təmizlə" aria-label="Konteksti təmizlə">
                <Icon name="x" size={12} />
              </button>
            </span>
          ) : (
            <span className="context-chip muted">
              <Icon name="sparkles" size={13} />
              Kontekst boş — Tədqiqat və ya Kitabxanadan mənbə əlavə edin
            </span>
          )}
          {messages.some((m) => m.role === 'assistant' && m.text) && (
            <div className="export-actions">
              <button className="mini-link" onClick={onExportMd} title="Markdown yüklə">
                MD
              </button>
              <button className="mini-link pdf" onClick={onExportPdf} disabled={exporting}>
                <Icon name="download" size={13} />
                {exporting ? 'PDF hazırlanır…' : 'PDF yüklə'}
              </button>
            </div>
          )}
        </div>

        <form className="composer" onSubmit={submit}>
          <div className="composer-glow" aria-hidden="true" />
          <textarea
            ref={textareaRef}
            value={input}
            rows={1}
            placeholder="Tədqiqatınızı yazın, bölmə istəyin və ya sual verin…"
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
            <span className="composer-hint">Enter göndər · Shift+Enter yeni sətir</span>
            {busy ? (
              <button type="button" className="send-btn stop" onClick={onStop} title="Cavabı dayandır">
                <span className="stop-square" />
              </button>
            ) : (
              <button type="submit" className="send-btn" disabled={!input.trim()} title="Göndər">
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
          ARKADİA süni intellekt tərəfindən yaradılmış cavablar təqdim edir. İstinadları nəşrdən əvvəl yoxlayın.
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
      /* pano icazəsi yoxdur */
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
              {message.stopped && !message.text && <em className="muted-text">Cavab dayandırıldı.</em>}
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

function VisualStudio() {
  const [mode, setMode] = useState('infographic')
  const [prompt, setPrompt] = useState('')
  const [size, setSize] = useState('wide')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [current, setCurrent] = useState(null)
  const [gallery, setGallery] = useState([])
  const [exporting, setExporting] = useState(false)
  const [cooldown, setCooldown] = useState(0)

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])

  const modeInfo = VISUAL_MODES.find((m) => m.id === mode)

  const placeholder =
    mode === 'photo'
      ? 'Təsvir edin: məsələn, gün batımında müasir universitet kitabxanası, kinematik işıq…'
      : mode === 'poster'
        ? 'Afiş mövzusu: məsələn, iqlim dəyişikliyi və şəhər dayanıqlılığı'
        : 'Mövzu: məsələn, süni intellektin akademik tədqiqatda 4 mərhələsi'

  async function generate() {
    if (busy || prompt.trim().length < 4) return
    setBusy(true)
    setError('')
    try {
      if (mode === 'photo') {
        const res = await fetch('/api/image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: prompt.trim(), size }),
        })
        const data = await res.json()
        if (!res.ok) {
          if (data.retryAfter) setCooldown(data.retryAfter)
          throw new Error(data.error || 'Şəkil yaradıla bilmədi.')
        }
        const item = {
          id: uid(),
          kind: 'photo',
          prompt: prompt.trim(),
          dataUrl: data.image,
          width: data.width,
          height: data.height,
        }
        setCurrent(item)
        setGallery((g) => [item, ...g].slice(0, 12))
      } else {
        const res = await fetch('/api/visual', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: mode, prompt: prompt.trim() }),
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Vizual yaradıla bilmədi.')
        const item = {
          id: uid(),
          kind: 'svg',
          mode,
          prompt: prompt.trim(),
          svg: data.svg,
          dataUrl: svgToDataUrl(data.svg),
        }
        setCurrent(item)
        setGallery((g) => [item, ...g].slice(0, 12))
      }
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function downloadPng() {
    if (!current) return
    try {
      const isSvg = current.kind === 'svg'
      const dataUrl = isSvg ? await svgToPng(current.svg) : current.dataUrl
      const ext = isSvg ? 'png' : dataUrl.startsWith('data:image/jpeg') ? 'jpg' : 'png'
      downloadDataUrl(dataUrl, `arkadia-vizual-${Date.now()}.${ext}`)
    } catch {
      setError('Şəkil faylı hazırlana bilmədi.')
    }
  }

  async function downloadPdf() {
    if (!current || exporting) return
    setExporting(true)
    try {
      const png = current.kind === 'svg' ? await svgToPng(current.svg) : current.dataUrl
      const meta = `ARKADİA · ${modeLabel(current)} · ${formatDateAz()}`
      await exportImagePdf(png, current.prompt, meta)
    } catch (err) {
      setError(`PDF hazırlana bilmədi: ${err.message}`)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="page visual">
      <div className="section-head">
        <div>
          <h2>Vizual studiya</h2>
          <p>Tədqiqatınız üçün infoqrafik, sxem, afiş və ya illüstrasiya yaradın.</p>
        </div>
        <span className="source-badges">
          <b>SVG infoqrafik</b>
          <b>AI foto</b>
          <b>PDF çıxış</b>
        </span>
      </div>

      <div className="visual-grid">
        <section className="gen-card">
          <div className="mode-switch">
            {VISUAL_MODES.map((m) => (
              <button
                key={m.id}
                className={mode === m.id ? 'active' : ''}
                onClick={() => {
                  setMode(m.id)
                  setError('')
                }}
              >
                <Icon name={m.icon} size={15} />
                {m.label}
              </button>
            ))}
          </div>

          <label className="field-label" htmlFor="visual-prompt">
            {modeInfo.label} üçün təsvir
          </label>
          <textarea
            id="visual-prompt"
            className="visual-prompt"
            rows={4}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={placeholder}
          />

          {mode === 'photo' && (
            <div className="size-row">
              <span className="field-label">Format</span>
              <div className="size-chips">
                {SIZES.map((s) => (
                  <button
                    key={s.id}
                    className={size === s.id ? 'active' : ''}
                    onClick={() => setSize(s.id)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            className="generate-btn"
            onClick={generate}
            disabled={busy || prompt.trim().length < 4 || cooldown > 0}
          >
            {busy ? (
              <>
                <span className="spinner" /> Yaradılır…
              </>
            ) : cooldown > 0 ? (
              `Gözləyin (${cooldown}s)`
            ) : (
              <>
                <Icon name="sparkles" size={16} /> Vizual yarat
              </>
            )}
          </button>

          <p className="gen-note">
            {mode === 'photo'
              ? 'Pulsuz foto xidməti: təxminən 45 saniyədə bir şəkil. Şəkillərə xidmət loqosu düşə bilər.'
              : 'Mətnlər süni intellekt tərəfindən yazılır. İstifadədən əvvəl məzmunu yoxlayın.'}
          </p>

          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </section>

        <section className="preview-card">
          {busy ? (
            <div className="preview-loading">
              <span className="area-orb" />
              <p>Vizual yaradılır…</p>
              <small>Bu, bir neçə saniyə çəkə bilər.</small>
            </div>
          ) : current ? (
            <div className="preview-result">
              <div className={`preview-frame ${current.kind}`}>
                <img src={current.dataUrl} alt={current.prompt} />
              </div>
              <p className="preview-caption">{current.prompt}</p>
              <div className="preview-actions">
                <button className="primary-btn" onClick={downloadPdf} disabled={exporting}>
                  <Icon name="download" size={15} />
                  {exporting ? 'PDF hazırlanır…' : 'PDF yüklə'}
                </button>
                <button className="ghost-btn" onClick={downloadPng}>
                  <Icon name="image" size={15} /> {current.kind === 'svg' ? 'PNG' : 'JPG'}
                </button>
                {current.kind === 'svg' && (
                  <button
                    className="ghost-btn"
                    onClick={() =>
                      downloadText(
                        `arkadia-vizual-${Date.now()}.svg`,
                        current.svg,
                        'image/svg+xml'
                      )
                    }
                  >
                    <Icon name="code" size={15} /> SVG
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="preview-empty">
              <span className="empty-icon">
                <Icon name="image" size={24} />
              </span>
              <h3>Vizualınız burada görünəcək</h3>
              <p>Mövzu yazın, rejim seçin və “Vizual yarat” düyməsinə basın.</p>
            </div>
          )}
        </section>
      </div>

      {gallery.length > 0 && (
        <div className="gallery-wrap">
          <div className="section-head">
            <div>
              <h2>Son vizuallar</h2>
              <p>{gallery.length} vizual · PDF və PNG formatında yükləyə bilərsiniz</p>
            </div>
          </div>
          <div className="gallery">
            {gallery.map((g) => (
              <button
                key={g.id}
                className={`gallery-item ${current?.id === g.id ? 'active' : ''}`}
                onClick={() => setCurrent(g)}
                title={g.prompt}
              >
                <img src={g.dataUrl} alt={g.prompt} />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function modeLabel(item) {
  if (item.kind === 'photo') return 'Foto / İllüstrasiya'
  return item.mode === 'poster' ? 'Akademik afiş' : 'İnfoqrafik'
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
      if (!results.length) setError('Nəticə tapılmadı. Fərqli açar sözlər yoxlayın.')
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
            <h2>Mənbə kəşfi</h2>
            <p>OpenAlex, Semantic Scholar, arXiv və Crossref eyni vaxtda axtarılır.</p>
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
            placeholder="Mövzu, anlayış və ya açar söz — məs: explainable AI in education"
            aria-label="Axtarış sorğusu"
          />
          <button type="submit" disabled={loading}>
            {loading ? <span className="spinner" /> : 'Axtar'}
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
          <b>{papers.length}</b> mənbə · <b>{selectedCount}</b> seçili
        </span>
        <button className="primary-btn" onClick={onSynthesize}>
          <Icon name="sparkles" size={15} />
          {selectedCount ? 'Seçilənlərlə sintez et' : 'Metod təklif et'}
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
                {p.authors?.length > 4 ? ' və başqaları' : ''}
                <span>·</span>
                {p.year || 't.y.'}
                {p.citations != null && (
                  <>
                    <span>·</span>
                    <b>{p.citations.toLocaleString('az')}</b> istinad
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
              <a href={p.url} target="_blank" rel="noreferrer noopener" className="paper-link" title="Mənbəni aç">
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
            <h3>Tədqiqata hazırsınız</h3>
            <p>Mövzu axtarın; seçdiyiniz məqalələr süni intellektin kontekstinə avtomatik əlavə olunur.</p>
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
        <h2>{reading ? 'Sənədlər oxunur…' : 'Sənədlərinizi sürüşdürün'}</h2>
        <p>və ya fayl seçmək üçün klikləyin</p>
        <span className="file-types">PDF · TXT · MD · CSV · BIB · TEX</span>
      </section>

      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}

      <div className="section-head docs-head">
        <div>
          <h2>Kitabxana</h2>
          <p>{docs.length} sənəd · süni intellekt kontekstinə əlavə olunur</p>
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
              <span>{d.text.length.toLocaleString('az')} simvol oxundu</span>
            </div>
            <div className="doc-actions">
              <button
                onClick={() => downloadText(d.name.replace(/\.pdf$/i, '.txt'), d.text, 'text/plain')}
                title="Metni yüklə"
              >
                <Icon name="download" size={15} />
              </button>
              <button
                className="danger"
                onClick={() => setDocs((ds) => ds.filter((_, j) => j !== i))}
                title="Sil"
              >
                <Icon name="trash" size={15} />
              </button>
            </div>
          </div>
        ))}
        {!docs.length && (
          <div className="empty-panel compact">
            <p>Hələ sənəd yoxdur. PDF yükləyərək başlayın — mətn brauzerinizdə oxunur.</p>
          </div>
        )}
      </div>
    </div>
  )
}

function Settings({ online }) {
  const [cleared, setCleared] = useState(false)

  function clearAll() {
    if (!confirm('Bütün yerli söhbət və məlumatlar silinsin?')) return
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
            <h2>{online === false ? 'Süni intellekt oflayn' : 'Süni intellekt onlayn'}</h2>
            <p>
              {online === false
                ? 'Server tərəfində GEMINI_API_KEY təyin olunmayıb.'
                : `ARKADİA, ${MODEL_LABEL} modeli ilə server üzərindən təhlükəsiz işləyir.`}
            </p>
          </div>
        </div>
        <div className="status-grid">
          <div>
            <span>Model</span>
            <strong>{MODEL_LABEL}</strong>
          </div>
          <div>
            <span>Açarın yeri</span>
            <strong>Server (Vercel)</strong>
          </div>
          <div>
            <span>Məlumat saxlama</span>
            <strong>Yalnız brauzerdə</strong>
          </div>
        </div>
      </section>

      <section className="settings-card">
        <h2>Necə işləyir?</h2>
        <ol className="steps">
          <li>
            <b>Tədqiqat</b> bölməsindən mövzunuzu axtarın və etibarlı mənbələri seçin.
          </li>
          <li>
            Öz PDF-lərinizi <b>Kitabxana</b>-ya yükləyin; mətn cihazınızda çıxarılır.
          </li>
          <li>
            <b>Studiya</b>-da bölmə yazdırın, təhlil istəyin, biblioqrafiya hazırlayın.
          </li>
          <li>
            <b>Vizual</b> studiyasında infoqrafik və afiş yaradın, hər şeyi PDF kimi yükləyin.
          </li>
        </ol>
      </section>

      <section className="settings-card">
        <h2>Məxfilik</h2>
        <p className="privacy">
          API açarı brauzerə heç vaxt göndərilmir; yalnız Vercel serverindəki mühit dəyişənində saxlanılır.
          Söhbət tarixçəsi və yüklədiyiniz fayllar cihazınızdan çıxmır; yalnız cavab yaradılarkən seçdiyiniz
          kontekst modelə ötürülür.
        </p>
        <button className="danger-btn" onClick={clearAll}>
          <Icon name="trash" size={15} /> Yerli məlumatları təmizlə
        </button>
        {cleared && <span className="ok">Təmizləndi…</span>}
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
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="3" />
      <circle cx="8.5" cy="9.5" r="1.6" />
      <path d="M21 15l-5-5L6 20" />
    </>
  ),
  chart: (
    <>
      <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3a9 9 0 100 18h1.5a2.5 2.5 0 000-5H13a2 2 0 010-4h3.5A4.5 4.5 0 0021 7.5C21 5 17 3 12 3z" />
      <circle cx="7.5" cy="10" r="1" />
      <circle cx="10" cy="6.5" r="1" />
      <circle cx="15" cy="6.5" r="1" />
    </>
  ),
  code: (
    <>
      <path d="M8 6l-5 6 5 6M16 6l5 6-5 6" />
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
