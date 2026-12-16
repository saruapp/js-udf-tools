# js-udf-tools

HTML dokümanlarını **UYAP UDF** (Ulusal Yargı Ağı Projesi Doküman Formatı) formatına dönüştüren TypeScript kütüphanesi.

Avukatlar, arabulucular ve hukuk yazılımı geliştiricileri için.

> **Teşekkürler:** Bu kütüphane geliştirilirken [@saidsurucu](https://github.com/saidsurucu)'nun
> [UDF-Toolkit](https://github.com/saidsurucu/UDF-Toolkit) projesinden ve dokümanlarından
> büyük ölçüde ilham aldık. UDF formatının çözümlenmesi ve dönüşüm kurallarının
> netleştirilmesindeki katkıları için kendisine teşekkür ederiz.

---

## UDF Nedir?

UDF, Türkiye'deki mahkeme ve arabuluculuk sistemlerinin (UYAP) kabul ettiği resmi doküman formatıdır. Teknik olarak içinde `content.xml` barındıran bir **ZIP arşividir**. XML içinde metinler, stiller, tablolar ve resimler özel bir şema ile tanımlanır.

UDF'i elle yazmak neredeyse imkansızdır — metinler tek bir CDATA bloğunda tutulur, her paragraf ve satır içi stil `startOffset` / `length` ile bu bloğa referans verir. Bu kütüphane, HTML'den otomatik UDF üreterek bu karmaşıklığı ortadan kaldırır.

## Kurulum

```bash
npm install js-udf-tools
```

Node.js ve React Native dosya sistemi adaptörleri **pakete dahildir** — ayrıca kurulum gerekmez.

> React Native kullanıyorsanız `expo-file-system` opsiyonel peer dependency'dir. Sadece `/rn` import'unu kullanıyorsanız kurmanız gerekir.

---

## Kullanım

### Basit Paragraf

```typescript
import { UDFConverter, NodeFileSystem } from 'js-udf-tools';

const converter = new UDFConverter(new NodeFileSystem());

const html = '<p>Merhaba Dünya</p>';
const file = await converter.convert(html, 'cikti.udf');

console.log(`UDF oluşturuldu: ${file.size} byte`);
```

### Stil Bloklu Doküman

```typescript
const html = `
<style>
  .baslik { text-align: center; font-size: 16pt; font-weight: bold; }
  .madde  { margin-left: 36pt; text-indent: -36pt; font-size: 12pt; }
</style>

<p class="baslik">ARABULUCULUK SON TUTANAĞI</p>
<p class="madde">1. Arabuluculuk süreci, tarafların başvurusu üzerine başlatılmıştır.</p>
<p class="madde">2. Taraflar 12.06.2025 tarihinde bir araya gelmiştir.</p>
<p class="madde">3. Toplantı sonucunda taraflar anlaşmaya varmıştır.</p>
`;

const file = await converter.convert(html, 'tutanak.udf');
```

### Liste

```typescript
// Maddeli liste
const htmlBulleted = `
<ul>
  <li>Kimlik fotokopisi</li>
  <li>Vekaletname aslı</li>
  <li>Dava dilekçesi</li>
</ul>
`;

// Numaralı liste
const htmlNumbered = `
<ol>
  <li>Arabuluculuk başvurusu yapılır.</li>
  <li>Taraflara davetiye gönderilir.</li>
  <li>İlk toplantı gerçekleştirilir.</li>
</ol>
`;
```

### Tablo

```typescript
const html = `
<table>
  <tr>
    <th style="background-color:#ccc">Ad Soyad</th>
    <th style="background-color:#ccc">TC Kimlik No</th>
    <th style="background-color:#ccc">Rol</th>
  </tr>
  <tr>
    <td>Ali Veli</td>
    <td>12345678901</td>
    <td>Başvuran</td>
  </tr>
  <tr>
    <td>Ayşe Fatma</td>
    <td>10987654321</td>
    <td>Karşı Taraf</td>
  </tr>
</table>
`;
```

### Resim (Base64)

```html
<p>
  <img
    src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAUA..."
    width="150"
    height="80"
    alt="Logo"
  />
</p>
```

### Resim (Dosya Yolu)

```typescript
const html = '<p><img src="logo.png" width="150" height="80" alt="Logo" /></p>';

const file = await converter.convert(html, 'cikti.udf', {
  resourceDir: './assets', // <img> dosyalarının bulunduğu dizin
});
```

`resourceDir` verildiğinde, göreli dosya yolları otomatik olarak base64 data URI'ye çevrilir.

> Resimler UDF içinde `<paragraph>` ile sarılmalıdır. Kütüphane `<img>` etiketini otomatik olarak `<paragraph><image>...</image></paragraph>` yapısına dönüştürür.

### Başlık ve Altlık

```typescript
const html = `
<header>
  <p style="text-align:center; font-size:10pt; color:#555">
    T.C. İstanbul Arabuluculuk Bürosu — Gizli Belge
  </p>
</header>

<p>Ana içerik metni burada yer alır...</p>

<footer>
  <p style="text-align:right; font-size:9pt; color:#888">Sayfa 1</p>
</footer>
`;
```

Üstbilgi (`<header>`) her sayfanın başında, altbilgi (`<footer>`) her sayfanın sonunda tekrarlanır.

### Sayfa Sonu

```html
<p>Birinci sayfanın son paragrafı.</p>

<div style="page-break-before:always"></div>

<p>İkinci sayfanın ilk paragrafı.</p>
```

### Sayfa Ayarları

```typescript
const file = await converter.convert(html, 'cikti.udf', {
  pageSize: 'A4',       // geriye dönük uyumluluk; çıktı her zaman A4 (mediaSizeName="1")
  margins: {
    top: 56.69,          // punto cinsinden
    bottom: 56.69,
    left: 70.86,
    right: 70.86,
  },
});
```

### UDF → HTML (Görüntüleme / PDF)

Var olan bir `.udf` dosyasını okuyup bağımsız (self-contained) bir HTML dokümanına
dönüştürebilirsiniz. Portal UDF görüntüleyici ve UDF → PDF (headless Chromium)
akışları bu çıktıyı kullanır.

```typescript
import { readFile } from 'node:fs/promises';
import { parseUdf, renderUdfHtml } from 'js-udf-tools';

const doc = await parseUdf(await readFile('tutanak.udf'));

doc.template.format_id; // şablon meta bilgisi
doc.content;            // ortak CDATA metin havuzu
doc.elements;           // paragraph / table / image / page-break…
doc.styles;             // stil tanımları

const html = renderUdfHtml(doc); // inline CSS + data-URI resimler içeren tam HTML
const paper = renderUdfHtml(doc, { layout: 'paper' }); // ekran için A4 kâğıt görünümü
```

`layout` seçenekleri:
- `'flow'` (varsayılan): akış düzeni — PDF dönüşümü (headless Chromium) bu çıktıyı kullanır.
- `'paper'`: ekran için A4 kâğıt (`.udf-page`, sayfa kenar boşlukları, gölge). Dar
  kapsayıcıda (telefon tarayıcısı veya RN WebView) `zoom` ile orantılı küçülür; **betik
  gerektirmez**, `sandbox` iframe'de güvenle kullanılır.

Çıktı **gerçekten self-contained** (0.3.2): her paragraf açık `line-height`
(varsayılan `1.15`) ve `margin-top`/`margin-bottom` (varsayılan `0pt`) taşır. Böylece
yalnız inline CSS okuyan tüketiciler (ör. DOCX dönüştürücüleri, RN WebView) `<style>`
varsayılanlarını kaçırmaz; aynı HTML her yerde aynı satır metrikleriyle dizilir.
Bu değişiklik **UDF yazıcısını etkilemez** (üretilen `content.xml` aynı; UYAP editörü
dosyayı açar).

Sayfa ayrımı (`paginate`, 0.3.1):
- `paper` düzeninde **varsayılan açık**: gövde, tahmini yükseklik modeline göre birden
  çok `.udf-page` bloğuna bölünür (her sayfada üstbilgi/altbilgi tekrarı, yazdırmada
  `break-after: page`). Açık `<page-break>` elemanı her zaman kesme noktasıdır.
- `flow` düzeninde **varsayılan kapalı**: PDF/DOCX sayfalamasını Chromium/Word yapar;
  tahmini kesme eklemek çift sayfalama üretirdi. `paginate: true` ile akış düzeninde de
  tahmini kesme noktaları eklenir.

```typescript
renderUdfHtml(doc);                                  // akış (değişmez)
renderUdfHtml(doc, { layout: 'paper' });             // çok sayfalı A4
renderUdfHtml(doc, { layout: 'paper', paginate: false }); // tek uzun sayfa (geri uyum)
```

- `parseUdf` bilinmeyen UDF elemanlarını sessizce atlar (fail-soft); UDF olmayan
  girdide Türkçe mesajla hata fırlatır.
- `renderUdfHtml` çıktısı iframe (`sandbox`) veya headless tarayıcıda güvenle
  kullanılabilir; yazdırma için `@page` kuralları sayfa ayarlarından üretilir.

### HTML → DOCX (`js-udf-tools/docx`)

DOCX üretimi ayrı bir giriş noktasındadır; `@turbodocx/html-to-docx`
**isteğe bağlı peer bağımlılıktır** (yalnız DOCX üretenler kurar).

```bash
pnpm add js-udf-tools @turbodocx/html-to-docx
```

```typescript
import { renderHtmlToDocx } from 'js-udf-tools/docx';

const bytes = await renderHtmlToDocx(html, {
  margins: { top: 2.5, right: 1.5, bottom: 2.5, left: 1.5 }, // cm
  title: 'Son Tutanak',
});
```

- A4 + `browserLayout`; `page-break-*`/`break-*` → OOXML sayfa sonu.
- UDF `TabSet` durakları (`data-tab-stops` veya `tab-stops` stili) **korunur**:
  OOXML `w:tabs` olarak yazılır (`:` kolonları hizalanır).
- Paket kurulu değilse `DocxUnavailableError` fırlatır (sessiz çökme yok).
- Kenar boşlukları kütüphane girişlerinde **cm**'dir; pt/twip dönüşümü içeridedir.

### PDF → UDF (`js-udf-tools/pdf`) ve OCR (`js-udf-tools/ocr`)

```bash
pnpm add js-udf-tools pdfjs-dist
pnpm add tesseract.js        # OCR isterseniz (isteğe bağlı)
```

```typescript
import { pdfToUdf } from 'js-udf-tools/pdf';
import { recognizeText } from 'js-udf-tools/ocr';

// Metin + gömülü görseller → UDF (satır bazlı paragraf, sayfa sonları korunur)
const udf = await pdfToUdf(pdfBytes, {
  margins: { top: 2.5, right: 1.5, bottom: 2.5, left: 1.5 }, // cm
});

// Taranmış (metinsiz) sayfalar için OCR enjekte edin — verilmezse tesseract yüklenmez
const scanned = await pdfToUdf(pdfBytes, {
  ocr: (png) => recognizeText(png),          // varsayılan dil: tur (CDN)
});
```

- Gömülü görselleri istemiyorsanız: `{ embedImages: false }`.
- Sayfa sonu yazılmasın: `{ pageBreaks: false }`.
- OCR verisi kendi sunucunuzda: `recognizeText(png, { langPath: '/tessdata' })`.
- Hatalar: `PdfUnavailableError`, `PdfParseError`, `OcrUnavailableError`.

### Yardımcılar (marj, A4 sarma, UDF↔HTML)

```typescript
import {
  udfToHtml,
  htmlToUdfBytes,
  wrapA4Html,
  wrapEditorHtml,
  DOCUMENT_SPACING,
  udfMarginsCm,
  cmToTwip,
} from 'js-udf-tools/browser';

const html = await udfToHtml(udfBytes);            // flow + expandTabs (varsayılan)
const udf = await htmlToUdfBytes(html);            // UDF baytları (bellekte)
const page = wrapA4Html(bodyHtml, { margins, css: '.title { font-weight: bold; }' });
// Aralık seçenekleri (0.8.0): lineHeight (varsayılan 1.5), paragraphSpacingPt (varsayılan 6)
const single = wrapA4Html(bodyHtml, { margins, ...DOCUMENT_SPACING }); // 1.0 / 6pt
const editor = wrapEditorHtml(bodyHtml, margins, DOCUMENT_SPACING);    // editör A4 CSS'i
const margins = udfMarginsCm(doc.properties.pageFormat); // pt → cm (2 ondalık)
```

| Seçenek | Tip | Varsayılan | Açıklama |
|---------|-----|-----------|----------|
| `lineHeight` | `number` | `1.5` | `p` kuralındaki `line-height` çarpanı |
| `paragraphSpacingPt` | `number` | `6` | `p` alt boşluğu (`pt`) |

`DOCUMENT_SPACING` = `{ lineHeight: 1, paragraphSpacingPt: 6 }` tek satırlık
belgeler için hazır değerdir; kütüphane varsayılanlarını değiştirmez. Aynı
seçenekler `a4BaseCss(margins, options)` ve `wrapEditorHtml(html, margins, options)`
çağrılarına da verilebilir. `renderUdfHtml` varsayılan satır aralığı 0.8.0'dan
itibaren `1` (tek satır) değeridir.

### React Native / Expo

```bash
npm install expo-file-system
```

```typescript
import { UDFConverter } from 'js-udf-tools';
import { RNFileSystem } from 'js-udf-tools/rn';

const converter = new UDFConverter(new RNFileSystem());
const file = await converter.convert(html, 'cikti.udf');
```

### Kendi Adaptörünüzü Yazma

```typescript
import { UDFConverter, IFileSystem, IFile } from 'js-udf-tools';

class MyMemoryFS implements IFileSystem {
  getFile(path: string): IFile { /* ... */ }
  getDocumentDirectory(): string { return '/docs'; }
  getCacheDirectory(): string { return '/cache'; }
  join(...paths: string[]): string { return paths.join('/'); }
}

const converter = new UDFConverter(new MyMemoryFS());
```

---

## Desteklenen HTML → UDF Eşleşmeleri

| HTML | UDF Çıktısı |
|------|-------------|
| `<p>`, `<div>`, `<section>` | `<paragraph>` |
| `<h1>` – `<h6>` | `<paragraph>` (bold, 24/20/16/14/12/10pt) |
| `<strong>`, `<b>` | Kalın metin |
| `<em>`, `<i>` | İtalik metin |
| `<u>` | Altı çizili metin |
| `<ul>` / `<li>` | `<paragraph Bulleted="true">` |
| `<ol>` / `<li>` | `<paragraph Numbered="true">` |
| `<table>`, `<tr>`, `<td>`, `<th>` | `<table>`, `<row>`, `<cell>` |
| `<img src="data:image/...;base64,...">` | `<image>` (`<paragraph>` içinde) |
| `<img src="dizin/dosya.png">` | `resourceDir` ile otomatik base64'e çevrilir |
| `<header>` | `<header>` |
| `<footer>` | `<footer>` |
| `page-break-before: always` (class/inline) | `<page-break>` |
| Metinde `\t` / `&#9;` | `<tab startOffset length="1"/>` |
| CSS `tab-stops: 105pt` | `<paragraph TabSet="105.0:0:0">` (çoklu durak virgüllü) |
| `<p class="blank-line"></p>` | Ayrı boş satır `<paragraph>` (içeriği tek `\n`) |

### Desteklenen CSS Özellikleri

`text-align` · `margin-left` · `margin-right` · `margin-top` · `margin-bottom` · `text-indent` · `line-height` · `font-family` · `font-size` · `font-weight` · `font-style` · `text-decoration` · `color` · `background-color` · `tab-stops` · `vertical-align` (tablo hücreleri)

Renkler `#RGB`, `#RRGGBB` ve `rgb(r,g,b)` biçimlerinde kabul edilir.

En tutarlı sonuçlar için `pt` birimini kullanın.

---

## Desteklenen Resim Formatları

PNG, JPEG, GIF, BMP, WebP.

---

## Nasıl Çalışır?

Dönüşüm 6 adımlı bir işlem hattından geçer:

1. **Resim çözümleme** — dosya yolları → base64 data URI (`resourceDir` ile)
2. **HTMLParser** — HTML + `<style>` bloklarını ayrıştırır, CSS seçicileri ve miras alınan stilleri hesaplar
3. **StylesBuilder** — hesaplanan stilleri tekilleştirir, parent zinciri ile isimlendirir
4. **ContentBuilder** — DOM'u gezer, tüm görünür metni tek bir CDATA dizisinde toplar, `startOffset` / `length` değerlerini takip eder
5. **ElementsBuilder** — HTML blok elementlerini offset referanslarıyla UDF elementlerine eşler
6. **XMLBuilder + ZIPBuilder** — `content.xml`'i oluşturur ve `.udf` ZIP arşivi olarak paketler

---

## Sınırlamalar

Henüz desteklenmeyen UDF özellikleri:

- `<space>`, `<field>` elementleri
- Sayfa numarası (`pageNumber-spec`)
- Sayfa kenarlıkları, sayfa sütunları
- Arka plan resimleri (`<bgImage>`)
- Şablon `<data>` bölümü
- CSS: `text-transform`, `border*`, `display:flex`, `page-break-inside`
  (görsel detay; sayfalama `page-break-before` ile yapılır)

Katkılarınızı bekleriz — [CONTRIBUTING.md](./CONTRIBUTING.md)

---

## API

### `new UDFConverter(fs: IFileSystem)`

Dönüştürücüyü bir dosya sistemi adaptörü ile başlatır. Hazır adaptörler:
- `NodeFileSystem` — Node.js için (ana export'a dahil)
- `RNFileSystem` — React Native / Expo için (`/rn` alt yolunda)

### `converter.convert(html, outputPath, options?)`

| Parametre | Tip | Varsayılan | Açıklama |
|-----------|-----|-----------|----------|
| `html` | `string` | — | Dönüştürülecek HTML |
| `outputPath` | `string` | — | Çıktı `.udf` dosyasının yolu |
| `options.pageSize` | `'A4'` | — | Geriye dönük uyumluluk; çıktı her zaman A4 (`mediaSizeName="1"`) |
| `options.margins` | `{ top, bottom, left, right }` | `42.525pt` | Kenar boşlukları (punto) |
| `options.resourceDir` | `string` | — | `<img>` dosya yolları için baz dizin |

**Dönüş:** `Promise<IFile>` — oluşturulan UDF dosyası

### `parseUdf(bytes)`

UYAP UDF arşivini (ZIP + `content.xml`) doküman modeline çözer.

| Parametre | Tip | Açıklama |
|-----------|-----|----------|
| `bytes` | `Uint8Array \| ArrayBuffer` | UDF dosyasının içeriği |

**Dönüş:** `Promise<ParsedUdfDocument>` — `template`, `content`, `properties`,
`elements`, `styles`. Bilinmeyen elemanlar atlanır; UDF olmayan girdi Türkçe
mesajla reddedilir.

### `renderUdfHtml(doc)`

Çözülen dokümanı bağımsız HTML'e dönüştürür (inline CSS + data-URI resimler).

| Parametre | Tip | Açıklama |
|-----------|-----|----------|
| `doc` | `ParsedUdfDocument` | `parseUdf` çıktısı |
| `options.layout` | `'flow' \| 'paper'` | `flow` (varsayılan) akış/PDF; `paper` ekran A4 |
| `options.paginate` | `boolean` | `paper` varsayılanı `true` (çok sayfalı A4); `flow` varsayılanı `false` |

**Dönüş:** `string` — `<!doctype html>` ile başlayan tam HTML dokümanı

---

## Changelog

Ayrıntılı sürüm kaydı: [CHANGELOG.md](./CHANGELOG.md)

### Sıradaki sürüm

**Eklenenler**
- **Sayfa ayrımı (0.3.1):** `renderUdfHtml` `paper` düzeninde gövdeyi tahmini A4
  yüksekliğine göre çok sayfalı `.udf-page` bloklarına böler; açık `<page-break>`
  önceliklidir, tablo satırı bölünmez. `flow` varsayılanı değişmez (PDF/DOCX'i
  Chromium/Word sayfalar); `paginate` ile denetlenir.
- **UDF → HTML aracı:** `parseUdf()` UDF arşivini modele çözer, `renderUdfHtml()`
  self-contained HTML üretir (portal görüntüleyici + UDF → PDF).
- Dış UDF dosyalarındaki `<styles>` referansları (`paragraph.style`,
  `content.style`) modele eklendi.

**Düzeltmeler**
- CDATA metin havuzunun sonuna paragraf-sonu `\n` eklendi (UYAP parite).
- Editör paritesi: `<tab>` / `TabSet` çıktısı, 3 haneli hex renkler, blok sırası.
- `blank-line` işaretçisi artık ayrı satır sonu paragrafı üretiyor.
- `mediaSizeName` tam sayı olarak yazılıyor (A4 = 1); resim `toBase64` adaptörleri
  düzeltildi.
- Şablon stilleri ve `page-break` dönüşümü geri getirildi.

> 0.1.0 – 0.1.2 arası sürümler için [CHANGELOG.md](./CHANGELOG.md).

---

## Lisans

MIT
