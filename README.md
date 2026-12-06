# ARKADİA

Süni intellekt dəstəkli **akademik tədqiqat və yazı studiyası**. Mənbə tapır, PDF oxuyur, ədəbiyyatı təhlil edir, vizual yaradır və məqaləni bölmə-bölmə yazır.

**Canlı tətbiq:** https://arkadia-ai.vercel.app

## Xüsusiyyətlər

- **Akademik mənbə kəşfi:** OpenAlex, Semantic Scholar, arXiv və Crossref üzərindən tək sorğuda paralel axtarış; istinad sayına görə sıralama və təkrar filtrləmə.
- **Sənəd kitabxanası:** PDF, TXT, MD, CSV, BIB, TEX faylları brauzerdə mətnə çevrilir və süni intellektin kontekstinə əlavə olunur.
- **Süni intellekt studiyası:** Gemini 3.5 Flash ilə axınlı (streaming) cavablar, Markdown çıxış, bölmə yazısı, ədəbiyyat sintezi, research gap təhlili, APA 7 biblioqrafiya.
- **Vizual studiya:** Azərbaycan dilində mətnlərlə SVG infoqrafik və akademik afiş, həmçinin pulsuz AI foto/illyustrasiya.
- **PDF çıxış:** Söhbəti və ya vizualı Azərbaycan hərflərini dəstəkləyən Unicode şriftlərlə PDF kimi yükləyin.
- **Tam AI interfeysi:** Aurora fon, canlı orb, glassmorphism panellər, mobil uyğun PWA.
- **Təhlükəsiz arxitektura:** API açarı brauzerə heç vaxt düşmür; yalnız Vercel serverindəki `GEMINI_API_KEY` mühit dəyişənində saxlanılır.

## Arxitektura

```
src/            React 18 + Vite interfeysi
src/pdf.js      jsPDF + Unicode şriftlərlə PDF mühərriki
api/chat.js     Gemini SSE körpüsü (mətn)
api/visual.js   AI SVG infoqrafik / afiş generatoru
api/image.js    AI foto proxy-si
public/fonts/   PDF üçün Liberation Sans (SIL OFL)
```

Brauzer yalnız öz serverimizdəki `/api/*` nöqtələrinə sorğu göndərir. Açar serverdə əlavə olunur, istemci paketinə düşmür.

## Quraşdırma

```bash
npm install
cp .env.example .env.local   # GEMINI_API_KEY daxil edin
npx vercel dev               # API + interfeys birlikdə
```

İstehsal quruluşu:

```bash
npm run build
```

## Vercel-ə yerləşdirmə

1. Layihəni Vercel-ə import edin.
2. **Settings → Environment Variables** bölməsində `GEMINI_API_KEY` dəyişənini əlavə edin.
3. Deploy edin.

Alternativ:

```bash
vercel link
vercel env add GEMINI_API_KEY production
vercel deploy --prod
```

## Mühit dəyişənləri

| Dəyişən | Məcburi | Təsvir |
| --- | --- | --- |
| `GEMINI_API_KEY` | Bəli | Google AI Studio / Gemini API açarı |

> ⚠️ Açarı heç vaxt repoya commit etməyin. `.env*` faylları `.gitignore` daxilindədir.

## Qeydlər

- Şəkil (foto) rejimi pulsuz Pollinations xidmətindən istifadə edir; limit təxminən 45 saniyədə bir şəkildir və şəkillərə xidmət loqosu düşə bilər.
- SVG infoqrafik və afişlər Gemini mətn modeli ilə yaradılır; mətnləri istifadədən əvvəl yoxlayın.
- PDF şrifti: Liberation Sans, SIL Open Font License 1.1 (`public/fonts/LICENSE.txt`).

## Texnologiya

React 18, Vite 5, react-markdown, pdfjs-dist, jsPDF, Gemini API (streaming), OpenAlex / Semantic Scholar / arXiv / Crossref. Lisenziya: MIT.
