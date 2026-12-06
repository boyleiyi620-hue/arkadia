# ARKADİA

Yapay zekâ destekli **akademik araştırma ve yazım stüdyosu**. Kaynak bulur, PDF okur, literatürü analiz eder ve makaleyi bölüm bölüm yazar.

**Canlı uygulama:** https://arkadia-ai.vercel.app

## Özellikler

- **Akademik kaynak keşfi:** OpenAlex, Semantic Scholar, arXiv ve Crossref üzerinden tek sorguda paralel arama; atıf sayısına göre sıralama ve mükerrer filtreleme.
- **Belge kütüphanesi:** PDF, TXT, MD, CSV, BIB, TEX dosyaları tarayıcıda metne çevrilir ve yapay zekâ bağlamına eklenir.
- **Yapay zekâ stüdyosu:** Gemini 3.5 Flash ile akışkan (streaming) yanıtlar, Markdown çıktı, bölüm yazımı, literatür sentezi, research gap analizi, APA 7 kaynakça.
- **Tam AI arayüzü:** Aurora arka plan, canlı orb, glassmorphism paneller, mobil uyumlu PWA.
- **Güvenli mimari:** API anahtarı tarayıcıya hiç inmez; yalnızca Vercel sunucusundaki `GEMINI_API_KEY` ortam değişkeninde durur.

## Mimari

```
src/          React 18 + Vite arayüzü
api/chat.js   Vercel Serverless Function — Gemini SSE köprüsü
public/       PWA manifest, service worker, ikon
```

İstemci yalnızca `/api/chat` adresine istek atar. Sunucu fonksiyonu anahtarı ekleyerek Google Gemini API'sine bağlanır ve yanıtı SSE olarak tarayıcıya akıtır.

## Kurulum

```bash
npm install
cp .env.example .env.local   # GEMINI_API_KEY girin
npx vercel dev               # API + arayüz birlikte
```

Üretim derlemesi:

```bash
npm run build
```

## Vercel'e yayınlama

1. Projeyi Vercel'e aktarın.
2. **Settings → Environment Variables** altında `GEMINI_API_KEY` değişkenini ekleyin.
3. Deploy edin.

Alternatif olarak:

```bash
vercel link
vercel env add GEMINI_API_KEY production
vercel deploy --prod
```

## Ortam değişkenleri

| Değişken | Zorunlu | Açıklama |
| --- | --- | --- |
| `GEMINI_API_KEY` | Evet | Google AI Studio / Gemini API anahtarı |

> ⚠️ Anahtarı asla repoya commit etmeyin. `.env*` dosyaları `.gitignore` içindedir.

## Teknoloji

React 18, Vite 5, react-markdown, pdfjs-dist, Gemini API (streaming), OpenAlex / Semantic Scholar / arXiv / Crossref. Lisans: MIT.
