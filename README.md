# js-udf-tools

**UYAP UDF** (Ulusal Yargı Ağı Projesi Doküman Formatı) dönüştürme kütüphanesi:
HTML ↔ UDF, PDF → UDF, DOCX → UDF ve HTML → DOCX — Node.js, tarayıcı ve
React Native (Expo) için.

Avukatlar, arabulucular ve hukuk yazılımı geliştiricileri için.

> **SARU:** Açık kaynaklı, yerli, KVKK uyumlu belge yönetim sistemleri —
> [saruapp.tech](https://saruapp.tech)

> **Teşekkürler:** Bu kütüphane geliştirilirken [@saidsurucu](https://github.com/saidsurucu)'nun
> [UDF-Toolkit](https://github.com/saidsurucu/UDF-Toolkit) projesinden ve dokümanlarından
> büyük ölçüde ilham aldık. UDF formatının çözümlenmesi ve dönüşüm kurallarının
> netleştirilmesindeki katkıları için kendisine teşekkür ederiz.

---

## UDF Nedir?

UDF, Türkiye'deki hukuk ve arabuluculuk sistemlerinin (UYAP) kabul ettiği resmi
doküman formatıdır. Teknik olarak içinde `content.xml` barındıran bir **ZIP
arşividir**. XML içinde metinler, stiller, tablolar ve resimler özel bir şema ile
tanımlanır.

UDF'i elle yazmak çok zordur — metinler tek bir CDATA bloğunda tutulur,
her paragraf ve satır içi stil `startOffset` / `length` ile bu bloğa referans verir.
Bu kütüphane HTML/PDF/DOCX → UDF ve UDF → HTML dönüşümlerini tek yerde toplar.

---

## Kurulum

```bash
npm install js-udf-tools
# veya
pnpm add js-udf-tools
```

Kök giriş ve `./browser` indirilir. Ağır bağımlılık (pdfjs, tesseract, turbodocx, fs)
içermez. Dönüşüm motorları **isteğe bağlı peer** olarak yalnız ilgili alt
girişte yüklenir:

| Bağımlılık | Yükleyen giriş | Kurulu değilse |
|---|---|---|
| `pdfjs-dist` (`>=3.11`) | `js-udf-tools/pdf` | `PdfUnavailableError` |
| `tesseract.js` (`>=5`) | `js-udf-tools/ocr` | `OcrUnavailableError` |
| `@turbodocx/html-to-docx` (`>=1.24.0`) | `js-udf-tools/docx` | `DocxUnavailableError` |
| `canvas` (`>=2`) | Node'da `./pdf` rasterleştirme / OCR | görsel/OCR atlanır |
| `expo-file-system` (`>=19`) | `js-udf-tools/rn` | — |
| `pkijs` (`>=3.4`) + `asn1js` (`>=3.0`) | `js-udf-tools/signature` | `SignatureUnavailableError` |
| `pkcs11js` (`>=2`) | `js-udf-tools/signature-node` | `Pkcs11UnavailableError` |

### Dönüşümler: peer bağımlılıkları ve çalışma ortamları

| Dönüşüm | Giriş / fonksiyonlar | Kurulacak peer bağımlılık | Node.js | Tarayıcı (client) | React Native (Expo) |
|---|---|---|---|---|---|
| **HTML ↔ UDF** | `js-udf-tools` / `js-udf-tools/browser` / `js-udf-tools/rn`: `htmlToUdfBytes`, `udfToHtml`, `parseUdf`, `renderUdfHtml`, `UDFConverter` | Yok (`./rn` dosya işlemleri için `expo-file-system` isteğe bağlı peer) | ✅ | ✅ | ✅ (`./rn` + `RNFileSystem`) |
| **PDF → UDF** | `js-udf-tools/pdf`: `pdfToUdf` (OCR için ayrıca `js-udf-tools/ocr`: `recognizeText`) | `pdfjs-dist` (`>=3.11`); opsiyonel: Node'da görsel/OCR rasterleştirme için `canvas`, taranmış sayfa OCR için `tesseract.js` (`>=5`) | ✅ (`canvas` yoksa görseller/OCR atlanır) | ✅ (tarayıcı canvas'ı yerleşik) | ❌ |
| **DOCX → UDF** | `js-udf-tools/docx-read`: `docxToUdf`, `docxToHtml` | Yok (yalnız `jszip` + `xmlbuilder2`) | ✅ | ✅ | ✅ (saf JS) |
| **HTML → DOCX** | `js-udf-tools/docx`: `renderHtmlToDocx` | `@turbodocx/html-to-docx` (`>=1.24.0`) | ✅ | ✅ | ❌ |

- Dört dönüşümün tamamı **hem Node.js hem tarayıcıda** çalışır; **client-only dönüşüm yoktur** (dosyalar sunucuya gitmek zorunda değildir). `./browser` girişi `fs` içermez; tarayıcı paketleyicileri bunu kullanmalıdır.
- `pdfjs-dist` ve `@turbodocx/html-to-docx` yalnız ilgili alt girişte (`./pdf`, `./docx`) yüklenir; kök/`./browser` girişleri bu paketleri içermez. Kurulu değilse sırasıyla `PdfUnavailableError` / `DocxUnavailableError` fırlar.
- PDF → UDF'te `canvas` yalnız Node'da gömülü görsel çıkarma ve taranmış sayfa OCR rasterleştirmesi içindir; `tesseract.js` yalnız `ocr` callback'i verildiğinde yüklenir.

```bash
npm install js-udf-tools
npm install pdfjs-dist                 # PDF → UDF
npm install @turbodocx/html-to-docx    # HTML → DOCX
# opsiyonel: npm install canvas tesseract.js   (Node'da rasterleştirme / OCR)
```

### Giriş noktaları

| Giriş | İçerik | Ortam |
|---|---|---|
| `js-udf-tools` | `UDFConverter`, `parseUdf`, `renderUdfHtml`, `htmlToUdfBytes`, `udfToHtml`, editör boru hattı, tab durakları, marj yardımcıları | Node.js (+ her yer) |
| `js-udf-tools/browser` | Aynı çekirdek + `BrowserFileSystem`, `convertHtmlToUdfBytes`, `convertHtmlToUdfBlob`; `fs` yok | Tarayıcı / Web Worker |
| `js-udf-tools/rn` | `RNFileSystem` | React Native / Expo |
| `js-udf-tools/docx` | `renderHtmlToDocx`, `DocxUnavailableError` | Node + tarayıcı |
| `js-udf-tools/pdf` | `pdfToUdf`, `PdfParseError`, `PdfUnavailableError` | Node + tarayıcı + Worker |
| `js-udf-tools/ocr` | `recognizeText`, `OcrUnavailableError` | Node + tarayıcı |
| `js-udf-tools/docx-read` | `docxToHtml`, `docxToUdf`, `DocxReadError` | Node + tarayıcı |
| `js-udf-tools/signature` | `verifyUdfSignature`, `signUdf`, `signUdfDocument`, `SignatureError`, `SignatureUnavailableError` | Node + tarayıcı |
| `js-udf-tools/signature-node` | `createFileSigner`, `createPkcs11Signer`, `listPkcs11Certificates`, `Pkcs11UnavailableError` | Node.js / Electron |
| `js-udf-tools/interfaces` | `IFileSystem`, `IFile` tipleri | — |

> `pdfToUdf`, `recognizeText` ve `docxToUdf` dönüşümlerinin tamamı istemcide de
> çalışır; dosyalar sunucuya gitmek zorunda değildir.

---

## Kullanım

Aşağıdaki örnekler bu kütüphanenin yayında bir projede kullanıldığı gerçek akışlardan
alınmıştır: bu projede, backend belge üretimi, web portal, UDF Editör sitesi, şablon paketi
ve mobil uygulama bulunmaktadır.

### 1. Node.js: HTML → UDF dosyasına yazma

```typescript
import { UDFConverter, NodeFileSystem } from 'js-udf-tools';

const converter = new UDFConverter(new NodeFileSystem());

const html = `
<style>
  .baslik { text-align: center; font-size: 16pt; font-weight: bold; }
  .madde  { margin-left: 36pt; text-indent: -36pt; font-size: 12pt; }
</style>
<p class="baslik">ARABULUCULUK SON TUTANAĞI</p>
<p class="madde">1. Arabuluculuk süreci tarafların başvurusu üzerine başlatılmıştır.</p>
`;

const file = await converter.convert(html, 'tutanak.udf', {
  pageSize: 'A4', // çıktı her zaman A4 (mediaSizeName="1")
  margins: { top: 56.69, bottom: 56.69, left: 70.86, right: 70.86 }, // punto
  resourceDir: './assets', // göreli <img src="..."> yolları için baz dizin
});
console.log(`UDF oluşturuldu: ${file.size} byte`);
```

> `UDFConverter.convert` kenar boşluklarını **pt** alır (varsayılan `42.525pt`).
> Aşağıdaki yeni `htmlToUdfBytes` ailesi **cm** kullanır.

### 2. Bellekte HTML → UDF (backend / sunucu / şablon)

Geçici dosya açmadan UDF baytları üretir. Backend `JsUdfConverter` adaptörü ve
`document-templates` bu yolu kullanır:

```typescript
import { htmlToUdfBytes } from 'js-udf-tools'; // Node
// tarayıcıda: import { htmlToUdfBytes } from 'js-udf-tools/browser';

const bytes = await htmlToUdfBytes(html, {
  margins: { top: 2.5, right: 1.5, bottom: 2.5, left: 1.5 }, // cm
});

// Şablon HTML'i → UDF → kenar boşluklarını geri okuma (document-templates deseni)
import { parseUdf, udfMarginsCm } from 'js-udf-tools/browser';
const document = await parseUdf(await htmlToUdfBytes(fullTemplateHtml));
const margins = udfMarginsCm(document.properties.pageFormat); // cm, 2 ondalık
```

### 3. UDF → HTML / PDF / görüntüleyici

Var olan `.udf` dosyasını bağımsız (self-contained) HTML'e çevirir. Portal
görüntüleyici, backend UDF → PDF (headless Chromium) ve UDF Editör içe aktarma
bu çıktıyı kullanır:

```typescript
import { readFile } from 'node:fs/promises';
import {
  parseUdf,
  renderUdfHtml,
  renderUdfDecorations,
  udfMarginsCm,
} from 'js-udf-tools';

const doc = await parseUdf(await readFile('tutanak.udf'));

doc.template.format_id; // şablon meta bilgisi
doc.content;            // ortak CDATA metin havuzu
doc.elements;           // paragraph / table / image / page-break / header / footer
doc.styles;             // stil tanımları
doc.properties.pageFormat; // marjlar + A4

const html = renderUdfHtml(doc); // flow (akış) — PDF/dönüştürücüler için
const paper = renderUdfHtml(doc, { layout: 'paper' }); // ekran için A4 kağıt
```

`renderUdfHtml(doc, options?)` seçenekleri:

| Seçenek | Varsayılan | Açıklama |
|---|---|---|
| `layout` | `'flow'` | `'flow'` akış/PDF; `'paper'` ekran A4 (`.udf-page`, padding, `zoom` ile sığdırma) |
| `paginate` | `paper`: `true`, `flow`: `false` | Tahmini A4 yüksekliğine göre çok sayfalı `.udf-page` bölme; açık `<page-break>` öncelikli |
| `expandTabs` | `false` | `TabSet` duraklarını tarayıcıda ölçen betiği gömer (`data-tab-stops`) |
| `omitDecorations` | `false` | `flow` düzeninde `<header>`/`<footer>` bloklarını gövdeden çıkarır (Chromium şablonları için) |

Üst/alt bilgileri Chromium'un `headerTemplate`/`footerTemplate` seçeneklerine
vermek için:

```typescript
const decorations = renderUdfDecorations(doc);
// { headerHtml: '<!doctype html>…', footerHtml: '<!doctype html>…' } — yoksa ''

// UDF pageFormat marjları cm cinsinden (PDF kenar boşlukları için):
const margins = udfMarginsCm(doc.properties.pageFormat);
```

`renderUdfHtml` her paragrafta açık `line-height` ve
`margin-top`/`margin-bottom` taşır: yalnız inline CSS okuyan tüketiciler (DOCX
dönüştürücüleri, RN WebView) `<style>` varsayılanlarını kaçırmaz. Çıktı
`<!doctype html>` ile başlar, inline CSS + data-URI resimler içerir; iframe
(`sandbox`) veya headless tarayıcıda güvenle kullanılır.

Sayfa numarası (`pageNumber-spec`, ör. `BSP32_2088`) UYAP'taki yerinde çizilir ve
bütün `pageNumber-*` öznitelikleri kayıtta korunur (`parsePageNumber`,
`createPageNumber`, `pageNumberView`). Numaranın yanındaki kenar çizgisi çizilmez.

Yatay sayfa, arka plan resmi (`<bgImage>`) ve UYAP'tan indirilen belgenin
doğrulama satırı ile karekodu da çizilir. Editör HTML'inde bunlar baştaki
`data-page-setup` işaretiyle taşınır (`takePageSetup`, `pageSetupHtml`).

**UYAP satır yüksekliği:** `uyapLineHeightPt(aile, punto, aralık)` satırın UYAP Doküman
Editörü'ndeki yüksekliğini (pt) verir; tek satır aralığı puntonun değil yazı tipinin
yüksekliğidir (Times New Roman 12 punto → 14 pt).

### 4. Editör boru hattı: temizle → A4 sar → UDF

Editör HTML'i güvenlik temizliğinden geçirilir, editör A4 CSS'iyle sarılır ve
UDF'e yazılır. Backend `editor-export` ve `udf-editor` paketi aynı boru hattını
kullanır:

```typescript
import {
  DOCUMENT_SPACING,
  sanitizeEditorHtml,
  wrapEditorHtml,
  htmlToUdfBytes,
} from 'js-udf-tools'; // tarayıcıda 'js-udf-tools/browser'

const margins = { top: 2.5, right: 1.5, bottom: 2.5, left: 1.5 }; // cm
const prepared = wrapEditorHtml(
  sanitizeEditorHtml(rawEditorHtml),
  margins,
  DOCUMENT_SPACING, // { lineHeight: 1, paragraphSpacingPt: 6 }
);
const udf = await htmlToUdfBytes(prepared, { margins });
```

- `sanitizeEditorHtml(html)` — `sanitize-html` izinli listesiyle temizler
  (`script`/`iframe`/`object`/`embed`/`svg`/`style`, `on*`, `javascript:` ve
  `data:` dışı img kaynakları atılır; editör sınıf/stilleri süzülür; footer
  `data-page-number-spec` korunur).
- `editorA4Css(margins)` — iş-belgesi sınıfları (`.title`, `.bold`, `.italic`,
  `.underline`, `.party`, `.subheading`, `.signature`, `.kvkk`, sayfa
  sarmalayıcı `section[data-page]`…).
- `wrapEditorHtml(html, margins, spacing?)` — `a4BaseCss` + `editorA4Css` ile
  tam A4 belgesi üretir; HTML zaten `<html>` içeriyorsa dokunmaz.
- `wrapA4Html(html, options?)` — taban A4 sarma (`margins`, `css`, `lang`,
  `lineHeight`, `paragraphSpacingPt`); `a4BaseCss(margins, options?)` yalnız CSS.
- `DOCUMENT_SPACING` = `{ lineHeight: 1, paragraphSpacingPt: 6 }`: tek satırlık
  belgeler için hazır aralık. Kütüphane varsayılanları farklıdır
  (`lineHeight: 1.5`, `paragraphSpacingPt: 6`).

UDF'i editöre geri yükleme:

```typescript
import { parseUdf, renderUdfHtml } from 'js-udf-tools/browser';

const document = await parseUdf(udfBytes);
const html = renderUdfHtml(document, { layout: 'flow' });
// html'den gövde + @page kenar boşlukları alınır (udf-editor importUdfDocument deseni)
```

### 5. Tab durakları (`TabSet`)

UDF `TabSet` mutlak tab duraklarını (pt) taşır. HTML'de iki kaynak kabul edilir:
`style="tab-stops: 105pt 180pt"` veya `data-tab-stops="105pt 180pt"`; metindeki
`\t` / `&#9;` `<tab/>` elemanı olur.

```typescript
import {
  expandUdfTabStops,
  injectTabStopScript,
  parseTabStops,
  parseTabStopsFull,
  tabSetToWordTabStops,
} from 'js-udf-tools'; // tarayıcıda 'js-udf-tools/browser'

// Tarayıcı/Chromium: paragraf genişliğini ölçüp sekmeleri mutlak konuma oturtur
expandUdfTabStops(document);

// HTML'e gömülebilir betik (headless PDF üretiminde):
const pdfHtml = injectTabStopScript(html);

// Düz pt listesi / hizalama+leader bilgisi / OOXML w:tabs eşlemesi:
parseTabStops('105.0:0:0,180.0:0:0');        // [105, 180]
parseTabStopsFull('221.0:2:0');              // [{ pos: 221, align: 'right', leader: 'none' }]
tabSetToWordTabStops('165.0:0:0');           // [OOXML w:tab tanımı] (1pt = 20 twip)
```

- `renderUdfHtml(doc, { expandTabs: true })` betiği kendisi gömer.
- `udfToHtml(bytes)` `expandTabs: true` ile gelir (kapatmak için
  `udfToHtml(bytes, { expandTabs: false })`).
- HTML → DOCX (`renderHtmlToDocx`) `data-tab-stops`/`tab-stops` duraklarını
  `w:tabs` olarak korur (`injectTabStopMarkers` / `applyTabStopMarkers`).

### 6. HTML → DOCX (`js-udf-tools/docx`)

`@turbodocx/html-to-docx` **isteğe bağlı peer bağımlılıktır** (yalnız DOCX
üretenler kurar):

```bash
npm install js-udf-tools @turbodocx/html-to-docx
```

```typescript
import { renderHtmlToDocx } from 'js-udf-tools/docx';

const bytes = await renderHtmlToDocx(html, {
  margins: { top: 2.5, right: 1.5, bottom: 2.5, left: 1.5 }, // cm
  title: 'Son Tutanak',
});
```

- A4 + `browserLayout`; `page-break-*`/`break-*` → OOXML sayfa sonu.
- Editör/şablon `<style>` sınıfları ön-işlemle inline stile açılır: `.title`,
  `.bold`, `.bold-italic`, `.underline`, `.right-bold`… → `w:b`/`w:i`/`w:u`/
  `w:jc`; `font-weight:700` → kalın, `font-style:italic` → `<em>`,
  `text-decoration` → `<u>`/`<s>`, `vertical-align: super/sub` → `<sup>/<sub>`.
- UDF `TabSet` durakları (`data-tab-stops` / `tab-stops`) `w:tabs` olarak yazılır
  (`:` kolonları hizalanır).
- Paket kurulu değilse `DocxUnavailableError` fırlatır; giriş yalnız `./docx`
  yolunda yüklenir.
- Kenar boşlukları kütüphane girişlerinde **cm**'dir; pt/twip dönüşümü içeride.

### 7. PDF → UDF (`js-udf-tools/pdf`) ve OCR (`js-udf-tools/ocr`)

```bash
npm install js-udf-tools pdfjs-dist
npm install tesseract.js     # OCR isterseniz (isteğe bağlı)
```

```typescript
import { pdfToUdf } from 'js-udf-tools/pdf';
import { recognizeText } from 'js-udf-tools/ocr';

// Metin + gömülü görseller → UDF
const udf = await pdfToUdf(pdfBytes, {
  margins: { top: 2.5, right: 1.5, bottom: 2.5, left: 1.5 }, // cm
  embedImages: true,  // gömülü görselleri base64 <image> yaz (varsayılan true)
  pageBreaks: true,   // sayfalar arası <page-break> (varsayılan true)
});

// Taranmış (metinsiz) sayfalar için OCR enjekte edin — verilmezse tesseract yüklenmez
const scanned = await pdfToUdf(pdfBytes, {
  ocr: (png) => recognizeText(png), // varsayılan dil: tur (CDN)
});
```

Tarayıcı / Worker kullanımı (UDF Editör sitesi):

```typescript
import { pdfToUdf, type PdfJsModule } from 'js-udf-tools/pdf';
import { recognizeText } from 'js-udf-tools/ocr';

const udf = await pdfToUdf(new Uint8Array(await file.arrayBuffer()), {
  pdfjs: pdfjsLib as unknown as PdfJsModule, // pdfjs-dist modülünü enjekte et
  ...(ocr ? { ocr: (png: string) => recognizeText(png) } : {}),
});
```

**Davranış özeti:**

- Her metin satırı ayrı `<paragraph>`; satır içi parçalar x/genişlik/font ile
  korunur. Font adından kalın/italik çıkarılır (`LiberationSerif-Bold`,
  `TimesNewRomanPS-ItalicMT`…), 12pt dışı boyut inline `font-size` olur.
- **Tab sentezi (heuristik):** satırda `≥1.5×font` boşluk ve **≥2 satırda**
  ±3pt aynı x'e düşen sütunlar `TabSet` + `<tab/>` olur.
- **Hizalama:** gövde geometrisinden (sol/sağ metin kenarı) `center`, `right`,
  `justify`, `left` sınıflanır (sabit pt toleransları; tek satır → sol; indentli
  blok iç satırı center sayılmaz).
- **Satır/paragraf aralığı:** sayfa satır adımı medyanından `line-height`
  (→ `LineSpacing` ek aralığı) ve paragraf kırılmasından `margin-top`
  (→ `SpaceBefore`, en fazla 72pt) sentezlenir.
- **Alt bilgi çizgisi:** sayfa alt %15'inde yatay stroked çizgi bulunursa
  altındaki metinler gövdeden çıkarılıp sayfa sonuna
  `<footer data-page-number-spec="BSP32_2088">` olarak yazılır; gömülü
  görsellerden sonra gelir.
- Hatalar: `PdfUnavailableError` (`pdfjs-dist` yok), `PdfParseError`
  (bozuk/şifreli PDF), `OcrUnavailableError`.

`pdfToUdf` seçenekleri: `margins` (cm), `embedImages`, `pageBreaks`, `ocr`
(`(pngDataUrl) => Promise<string>`), `pdfjs` (motor enjeksiyonu), `rasterizer`
(görsel/sayfa rasterleştirici enjeksiyonu). Metinsiz sayfa + `ocr` verilmişse
sayfa rasterleştirilip OCR metni gövdeye yazılır; sayfada metin varsa OCR
çağrılmaz.

`recognizeText(image, options?)` seçenekleri:

| Seçenek | Varsayılan | Açıklama |
|---|---|---|
| `lang` | `'tur'` | Dil(ler); `tur+eng` gibi birden fazla olabilir |
| `workerPath` | CDN | tesseract worker betiği (self-host) |
| `langPath` | CDN | `*.traineddata.gz` kökü (self-host) |
| `logger` | — | tesseract ilerleme günlükçüsü |
| `tesseract` | otomatik | Motor enjeksiyonu (test/özel kurulum) |

### 8. DOCX → UDF (`js-udf-tools/docx-read`)

DOCX (OOXML) → HTML veya doğrudan UDF. Yalnız mevcut bağımlılıkları (`jszip`,
`xmlbuilder2`) kullanır; peer bağımlılık yoktur ve tarayıcıda çalışır:

```typescript
import { docxToHtml, docxToUdf, DocxReadError } from 'js-udf-tools/docx-read';

const udf = await docxToUdf(docxBytes);                    // w:pgMar → pageFormat
const withMargins = await docxToUdf(docxBytes, {
  margins: { top: 2.5, right: 1.5, bottom: 2.5, left: 1.5 }, // cm (pgMar'ı ezer)
});
const html = await docxToHtml(docxBytes);                  // ara HTML
```

- **Kapsam:** paragraflar; run stilleri (kalın/italik/altı çizili/üstü çizili,
  alt/üst simge, font ailesi/boyut, renk, arka plan); `styles.xml` zinciri
  (`docDefaults`, paragraf/karakter stilleri, `basedOn`, `rStyle`); `w:jc`
  hizalama, `w:spacing` (önce/sonra + `line` otomatik satır aralığı), `w:ind`
  girintiler; `w:tabs` + `w:tab`; temel tablolar (colspan/rowspan, `vMerge`,
  hücre arka planı/dikey hizalama); `numbering.xml` ile basit `<ul>/<ol>`;
  `w:pgMar` kenar boşlukları; sayfa sonu (`w:br w:type="page"`).
- **`w:pBdr/w:bottom`:** belgenin son anlamlı paragrafındaki alt kenarlık
  `<footer data-page-number-spec="BSP32_2088">`'e eşlenir (gövde ortasındaki
  kenarlıklar ve iç içe `w:sdt` yok sayılır).
- **Kapsam dışı:** görseller/gömülü nesneler, üstbilgi/altbilgi, köprü hedefleri
  (metin korunur), iç içe liste seviyeleri, iç içe tablo stilleri, gelişmiş Word
  alanları/track changes (silinen içerik atlanır).
- Bozuk/eksik DOCX `DocxReadError` fırlatır.

Tarayıcıda tembel yükleme (UDF Editör sitesi):

```typescript
const { docxToUdf } = await import('js-udf-tools/docx-read');
const udf = await docxToUdf(new Uint8Array(await file.arrayBuffer()));
```

### 9. UDF e-imza (`js-udf-tools/signature`)

UYAP imzalı `.udf` dosyaları `content.xml` + detached CAdES-BES `sign.sgn`
(ZIP) taşır. Kök/browser-girişleri sıfır ek bağımlılıkla imzayı okur, gösterir ve
yapıştırır; kriptografik doğrulama/üretim isteğe bağlı peer'larla yalnız bu
alt girişte yüklenir:

```bash
npm install pkijs asn1js
```

```typescript
import { parseUdf, renderUdfHtml, attachUdfSignature, removeUdfSignature } from 'js-udf-tools';

const doc = await parseUdf(udfBytes);
// doc.signature?.signers[0] → { commonName, title, organization, serialNumber,
//   issuer, notBefore, notAfter, signingTime, digestAlgorithm, signatureAlgorithm, qualified }
const html = renderUdfHtml(doc, { layout: 'paper' }); // imza bloğu (madalya + ad) dahil
const htmlNoSig = renderUdfHtml(doc, { showSignature: false });
const signed = await attachUdfSignature(await removeUdfSignature(udfBytes), signSgn);
```

```typescript
import {
  verifyUdfSignature,
  signUdfDocument,
  signUdf,
  SignatureError,
  SignatureUnavailableError,
} from 'js-udf-tools/signature';

const result = await verifyUdfSignature(udfBytes, {
  // opsiyonel: kök sertifika verilmezse trusted false (root'suz mod)
  trustedCertificates: [rootDer],
  atTime: new Date(),
});
// { hasSignature, valid, trusted, signers: [{ commonName, valid, trusted, qualified, signingTime, reasons }], reasons }

const signedUdf = await signUdfDocument(udfBytes, {
  certificate: leafCertDer,
  sign: async (signedAttrs) => myProviderSign(signedAttrs), // ECDSA r||s veya DER, RSA PKCS#1 v1.5
  hashAlgorithm: 'SHA-384', // varsayılan
});
```

- Profil: detached CMS SignedData, CAdES-BES; signedAttrs `contentType`,
  `messageDigest`, `signingTime`, `signingCertificateV2`; ECDSA `ecdsa-with-SHA*`,
  RSA `sha*WithRSAEncryption`. Zaman damgası (RFC 3161) ve iptal (OCSP/CRL)
  doğrulanmaz; `signingTime` imzalayanın beyanıdır.
- `attachUdfSignature`/`signUdfDocument` `content.xml` baytlarını değiştirmez,
  eski `sign.sgn`'ın üzerine yazar; yeni UDF üreten dönüştürücüler imza üretmez.
- `sign.sgn`'ı olmayan UDF `verifyUdfSignature`'da `signature-missing` döner
  (fırlatmaz); bozuk CMS `cms-unreadable` döner.

**AKİS benzeri yerel köprü (tarayıcıda kart imzası):** Özel anahtar ve PIN
kullanıcının bilgisayarındaki yerel köprüde kalır
([`saruapp/saru-eimza-bridge`](https://github.com/saruapp/saru-eimza-bridge),
varsayılan `http://127.0.0.1:18725`); tarayıcı yalnız imzalanacak DER
baytlarını gönderir, CMS zarfını yine bu kütüphane üretir:

```typescript
import {
  listLocalBridgeCertificates,
  createLocalBridgeSigner,
  signUdfDocument,
  detachCmsSignature,
} from 'js-udf-tools/signature';

const certs = await listLocalBridgeCertificates(); // [{ id, subject, certificate }]
const signer = await createLocalBridgeSigner({ certificateId: certs[0].id });
const signedUdf = await signUdfDocument(udfBytes, signer);

// MSS operatörlerinin ekli (attached) PKCS#7 yanıtını UYAP detached profiline çevirir:
const detached = detachCmsSignature(attachedCms);
```

**Node.js / Electron imzalayanları (`js-udf-tools/signature-node`):** backend ve
desktop kartı doğrudan PKCS#11 ile (köprüsüz) kullanabilir; dosya anahtarı da
desteklenir:

```typescript
import {
  createFileSigner,
  createPkcs11Signer,
  listPkcs11Certificates,
  Pkcs11UnavailableError,
} from 'js-udf-tools/signature-node';
import { signUdfDocument } from 'js-udf-tools/signature';

// Dosya/bellek anahtarı (ECDSA/RSA; DER PKCS#8):
const fileSigner = createFileSigner({ certificate, privateKey });
const signedUdf = await signUdfDocument(udfBytes, fileSigner);

// Akıllı kart / HSM (PKCS#11 — `npm install pkcs11js`):
const certs = await listPkcs11Certificates({ modulePath: '/…/opensc-pkcs11.so' });
const cardSigner = await createPkcs11Signer({
  modulePath: '/…/opensc-pkcs11.so',
  pin: async () => askPinInUi(), // PIN kütüphanede saklanmaz
  certificateId: certs[0].id,
});
try {
  const signed = await signUdfDocument(udfBytes, cardSigner);
} finally {
  cardSigner.close();
}
```

Uçtan uca çalışan açık kaynak uygulama (loopback HTTP sunucusu, origin izni,
PIN/onay pencereleri, tray, autostart, `saru-eimza://` protokolü):
[`saruapp/saru-eimza-bridge`](https://github.com/saruapp/saru-eimza-bridge) —
tam örnek olarak kullanabilirsiniz.

### 10. Tarayıcı adaptörü (`js-udf-tools/browser`)

`fs` içermez; Vite/webpack/Next istemci paketleri için kullanılır. Bellek içi
`BrowserFileSystem` ve kısayollar:

```typescript
import {
  convertHtmlToUdfBytes,
  convertHtmlToUdfBlob,
  htmlToUdfBytes,
  udfToHtml,
  BrowserFileSystem,
} from 'js-udf-tools/browser';

const bytes = await convertHtmlToUdfBytes(html, {
  margins: { top: 70.86, right: 42.52, bottom: 70.86, left: 42.52 }, // pt
});
const blob = await convertHtmlToUdfBlob(html); // indirilebilir UDF Blob'u
// Yeni tercih (cm): htmlToUdfBytes(html, { margins })
// UDF → HTML (expandTabs varsayılan açık):
const htmlOut = await udfToHtml(udfBytes);
```

`convertHtmlToUdfBytes/Blob` seçenekleri düşük seviye adaptör seçenekleridir
(`margins` pt, `pageSize: 'A4'`); kütüphane genelinde `htmlToUdfBytes` **cm**
alır.

### 11. React Native / Expo (`js-udf-tools/rn`)

```bash
npm install expo-file-system
```

```typescript
import { UDFConverter } from 'js-udf-tools';
import { RNFileSystem } from 'js-udf-tools/rn';

const converter = new UDFConverter(new RNFileSystem());
const file = await converter.convert(html, 'cikti.udf', {
  pageSize: 'A4',
  margins: { top: 56.69, bottom: 56.69, left: 70.86, right: 70.86 }, // pt
});
```

Mobil uygulamadaki `UDFConverterService` bu adaptörü tek örnek (singleton)
olarak sarmalar; üretilen UDF `expo-sharing` ile paylaşılır.

### 12. Kendi adaptörünüz

```typescript
import { UDFConverter, type IFileSystem, type IFile } from 'js-udf-tools';

class MemoryFS implements IFileSystem {
  getFile(path: string): IFile { /* read/write/bytes/toBase64/info */ }
  getDocumentDirectory(): string { return '/docs'; }
  getCacheDirectory(): string { return '/cache'; }
  join(...paths: string[]): string { return paths.join('/'); }
}

const converter = new UDFConverter(new MemoryFS());
```

---

## Desteklenen HTML → UDF Eşleşmeleri

| HTML | UDF Çıktısı |
|---|---|
| `<p>`, `<div>`, `<section>` | `<paragraph>` |
| `<h1>` – `<h6>` | `<paragraph>` (kalın, 24/20/16/14/12/10pt) |
| `<strong>`, `<b>` / `<em>`, `<i>` | Kalın / italik |
| `<u>` / `<s>`, `<strike>`, `<del>` | Altı çizili / üstü çizili |
| `<sub>`, `<sup>` | Alt/üst simge (`subscript`/`superscript`) |
| `<br>` | Ayrı paragraf (UYAP paragraf içindeki satır sonunu göstermez) |
| `<ul>` / `<ol>` + `<li>` | `<paragraph Bulleted/Numbered>` (+ `BulletType`, `NumberType`, `ListId`, `NumberSetted`; tür adları UYAP'ın tanıdığı adlara çevrilir) |
| `<table>`, `<tr>`, `<td>`, `<th>` | `<table>`, `<row>`, `<cell>` (colspan/rowspan/renk) |
| `<img src="data:image/…;base64,…">` | `<image>` (`<paragraph>` içinde) |
| `<img src="dizin/dosya.png">` | `resourceDir` ile otomatik base64'e çevrilir |
| `<header>` / `<footer>` | `<header>` / `<footer>`; footer'da `data-page-number-spec` → `pageNumber-spec` |
| `page-break-before: always` (sınıf/inline) | `<page-break><paragraph/></page-break>` (UYAP'ta yeni sayfa) |
| `<mark style="background-color:…">` | `background` (vurgu) |
| Metinde `\t` / `&#9;` | `<tab startOffset length="1"/>` |
| CSS `tab-stops: 105pt` veya `data-tab-stops` | `<paragraph TabSet="105.0:0:0">` (çoklu durak virgüllü; `pos:align:leader`) |
| `<p class="blank-line"></p>` | Ayrı boş satır paragrafı (içeriği tek `\n`) |

### Desteklenen CSS Özellikleri

`text-align` · `margin-left` · `margin-right` · `margin-top` · `margin-bottom` ·
`text-indent` · `line-height` (ek aralık = çarpan − 1) · `font-family` ·
`font-size` · `font-weight` · `font-style` · `text-decoration` (`underline`,
`line-through`) · `color` · `background-color` · `tab-stops` ·
`vertical-align` (`sub`/`super`; tablo hücrelerinde üst/orta/alt) ·
`page-break-before`

- Renkler `#RGB`, `#RRGGBB` ve `rgb(r,g,b)` biçimlerinde kabul edilir; UDF'e
  signed 32-bit ARGB olarak yazılır.
- Stil seçicileri: `tag`, `.class`, `tag.class`, `.a.b` (çoklu sınıf her
  sınıfın kuralını ayrı uygular), `#id`, `*` ve basit torun seçicileri
  (`.header h1`, `body p`); inline `style` en yüksek önceliktir.
- Semantik etiket varsayılanları (`strong`, `em`, `u`, `s`, `sub`, `sup`, `h1–h6`)
  CSS/inline ile ezilebilir.
- En tutarlı sonuçlar için `pt` birimini kullanın; kütüphane girişlerinde
  kenar boşlukları **cm**'dir.

---

## Dönüşüm Sınırları ve Bilinen Sınırlar

Henüz desteklenmeyen UDF özellikleri:

- UYAP form alanı (`<field>`) düz yazı olarak okunur; alan adı ve grup bilgisi korunmaz
- Sayfa numarasının yanındaki kenar çizgisi (öznitelik korunur, çizilmez)
- Sayfa kenarlıkları, sayfa sütunları
- Hücre birleşimi UYAP'ta `colspan`/`rowspan` ile değil, satırın kendi
  `columnSpans` ağırlıklarıyla yazılır; aşağı birleşen hücrenin altına boş hücre konur
- Şablon `<data>` bölümü ve alan değer çözümlemesi
- CSS: `text-transform`, `border*`, `display:flex`, `page-break-inside`
  (sayfalama `page-break-before` ile yapılır)

PDF → UDF sınırları:

- Hizalama/aralık sentezi heuristiktir (sabit pt eşikleri): dar sütunlu/çok
  sütunlu belgelerde yanlış sınıflama olabilir; `.udf` editörde düzeltilebilir.
- Alt çizgi/renk/gömülü yazı tipi PDF metin akışından tespit edilemez.
- Alt bilgi çizgisi yalnız `stroke` (veya düz çizgi) ile çizilmiş yatay
  segmentlerden tespit edilir; `fill`/dolgu dikdörtgen çizgileri kapsam dışıdır.
- Birden çok footer satırı HTML köprüsünde tek paragrafta birleşir; çok sayfalı
  PDF'te her sayfa ayrı `<footer>` üretebilir.
- Taranmış PDF'lerde OCR kalitesi tesseract dil verisine bağlıdır
  (`tur.traineddata`); el yazısı/bozuk taramalar hatalı okunabilir.

DOCX → UDF sınırları:

- Görseller/gömülü nesneler, üstbilgi/altbilgi, köprü hedefleri, iç içe liste
  seviyeleri, gelişmiş alanlar/track changes kapsam dışıdır.
- `w:pBdr/w:bottom` yalnız belgenin son anlamlı paragrafında footer'a eşlenir;
  gövde ortasındaki kenarlıklar atlanır; `w:tbl`/`w:sdt` ile biten gövdede
  footer adayı aranmaz.

---

## Nasıl Çalışır?

HTML → UDF dönüşümü 6 adımlı bir işlem hattından geçer:

1. **Resim çözümleme** — dosya yolları → base64 data URI (`resourceDir` ile;
   `UDFConverter`)
2. **HTMLParser** — HTML + `<style>` bloklarını ayrıştırır, CSS seçicileri ve
   miras alınan stilleri hesaplar
3. **StylesBuilder** — hesaplanan stilleri tekilleştirir, `parent` zinciriyle
   isimlendirir
4. **ContentBuilder** — DOM'u gezer, tüm görünür metni tek CDATA havuzunda
   toplar, `startOffset`/`length` takip eder
5. **ElementsBuilder** — HTML bloklarını offset referanslarıyla UDF
   elemanlarına eşler (`Alignment`, `LineSpacing`, `SpaceBefore/After`,
   `TabSet`, tablo hücreleri, header/footer…)
6. **XMLBuilder + ZIPBuilder** — `content.xml` üretir ve `.udf` ZIP arşivini
   yazar

UDF üretiminin tamamı mevcut yazıcıyı kullanır (`htmlToUdfBytes`); PDF→UDF ve
DOCX→UDF dönüştürücüleri de HTML ara çıktısı üzerinden aynı yazıcıya girer.

---

## API Özeti

### `UDFConverter` (kök / `./browser` / `./rn`)

```typescript
new UDFConverter(fs: IFileSystem)
converter.convert(html, outputPath, {
  pageSize?: 'A4',
  margins?: { top: number; bottom: number; left: number; right: number }, // pt
  resourceDir?: string,
}): Promise<IFile>
```

### HTML ↔ UDF (kök / `./browser`)

| Fonksiyon | Açıklama |
|---|---|
| `htmlToUdfBytes(html, { margins? })` | HTML → UDF baytları (`Promise<Uint8Array>`); `margins` cm |
| `udfToHtml(bytes, { expandTabs? })` | UDF → flow HTML; `expandTabs` varsayılan `true` |
| `convertHtmlToUdfBytes(html, { margins?, pageSize? })` | Tarayıcı adaptörü kısayolu (margins pt) |
| `convertHtmlToUdfBlob(html, options?)` | Yukarıdaki çıktıdan `Blob` (`application/udf`) |
| `parseUdf(bytes)` | ZIP + `content.xml` → `ParsedUdfDocument` (`template`, `content`, `properties`, `elements`, `styles`); bilinmeyen elemanlar atlanır, UDF olmayan girdi Türkçe mesajla reddedilir |
| `renderUdfHtml(doc, options?)` | Bağımsız tam HTML (`layout`, `paginate`, `expandTabs`, `omitDecorations`, `showSignature`) |
| `renderUdfDecorations(doc)` | Chromium header/footer şablon HTML'i (`{ headerHtml, footerHtml }`) |
| `attachUdfSignature(udfBytes, signSgnBytes)` | `sign.sgn`'ı yapıştırır/değiştirir; `content.xml` baytları korunur |
| `removeUdfSignature(udfBytes)` | `sign.sgn`'ı çıkarır; imzasızda idempotent |
| `parseUdf(bytes).signature` | `{ bytes, signers: UdfSignerSummary[] }` (mini DER; bozuk DER'de fail-soft `signers: []`) |

### Editör / A4 / marj yardımcıları (kök / `./browser`)

| Fonksiyon | Açıklama |
|---|---|
| `sanitizeEditorHtml(html)` | `sanitize-html` tabanlı güvenli editör temizliği |
| `editorA4Css(margins)` | Editör iş-belgesi sınıfları + `section[data-page]` |
| `wrapEditorHtml(html, margins?, options?)` | `a4BaseCss` + `editorA4Css` ile tam A4 belgesi |
| `a4BaseCss(margins?, options?)` | A4 taban CSS'i |
| `wrapA4Html(html, options?)` | Gövde HTML'ini A4 belgesine sarar (`margins`, `css`, `lang`, `lineHeight`, `paragraphSpacingPt`) |
| `DOCUMENT_SPACING` | `{ lineHeight: 1, paragraphSpacingPt: 6 }` |
| `CM_TO_PT`, `PT_TO_TWIP`, `cmToPt`, `cmToTwip`, `marginsToPt`, `marginsToTwip`, `udfMarginsCm` | Birim dönüşümleri (1pt = 20 twip) |

### Tab durakları (kök / `./browser`)

`parseTabStops`, `parseTabStopList`, `parseTabStopsFull`, `tabSetToWordTabStops`,
`TWIPS_PER_PT`, `expandUdfTabStops`, `UDF_TAB_STOP_SCRIPT`,
`injectTabStopScript`, `applyTabStopMarkers`, `injectTabStopMarkers`.

### Dönüşüm girişleri

| Giriş | Ana API | Hata sınıfları |
|---|---|---|
| `js-udf-tools/docx` | `renderHtmlToDocx(html, { margins?: cm, title? })` | `DocxUnavailableError` |
| `js-udf-tools/pdf` | `pdfToUdf(bytes, { margins?, embedImages?, pageBreaks?, ocr?, pdfjs?, rasterizer? })` | `PdfUnavailableError`, `PdfParseError` |
| `js-udf-tools/ocr` | `recognizeText(image, { lang?, workerPath?, langPath?, logger?, tesseract? })` | `OcrUnavailableError` |
| `js-udf-tools/docx-read` | `docxToHtml(bytes)`, `docxToUdf(bytes, { margins?: cm })` | `DocxReadError` |
| `js-udf-tools/signature` | `verifyUdfSignature(udf, { trustedCertificates?, atTime? })`, `signUdf(content, signer)`, `signUdfDocument(udf, signer)` | `SignatureError`, `SignatureUnavailableError` |

---

## Geliştirme

```bash
npm test           # Jest (26 suite / 306 test)
npm run lint       # eslint src/
npm run build      # tsup → dist (CJS + ESM + d.ts)
npm run release -- patch --note "değişiklik özeti"   # lint+test+build → sürüm/CHANGELOG → commit+tag+push
```

- Testler gerçek `pdf-lib`/`pdfjs-dist` ve sentetik OOXML fixture'larıyla
  çalışır; isteğe bağlı peer'lar test ortamında kuruludur.
- `dist/` git dışıdır; sürüm yalnız tag ile yayınlanır
  (`.github/workflows/release.yml` → npm publish).
- Ayrıntılı davranış sözleşmeleri: `test/*.spec.ts` JSDoc'ları ve monorepo
  `docs/UDF_EDITOR.md` §8–§9.

---

## Changelog

Ayrıntılı sürüm kaydı: [CHANGELOG.md](./CHANGELOG.md)

---

## Lisans

[MIT + NO CLAUDE (MITNC-1.0)](https://github.com/the-shop/mitnc) — [`LICENSE`](./LICENSE)
