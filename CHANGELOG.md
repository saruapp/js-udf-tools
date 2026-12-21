## 0.8.7 (2026-12-20)

- **Test:** Run bazlı `font-size`/`foreground` (HTML ↔ UDF) parite testleri ve başlık/alt bilgi fixture güncellemesi. Çalışma zamanı değişikliği yoktur; 0.8.6'daki `sanitize-html` pin ve önceki düzeltmeler dahildir.

## [0.10.1] — 2026-12-21

### Değişenler
- İnceleme düzeltmeleri: center sol-kenar koruması (indentli blok iç satırı), footer görsellerden sonra, DOCX w:sdt footer guard

## [0.10.0] — 2026-12-21

### Değişenler
- PDF/DOCX stil derinliği (SPEC §9): hizalama, satır/paragraf aralığı, vektör alt bilgi çizgisi + pageNumber-spec (0.10.0)

## [0.9.4] — 2026-12-21

### Değişenler
- DOCX stil paritesi (sinif/inline normalizasyon), PDF->UDF stil+tab sentezi, yeni docx-read girisi (DOCX->UDF)

## [0.9.3] — 2026-12-21

### Değişenler
- CI Node 20 (turbodocx engines >=20); @turbodocx/html-to-docx optionalDependencies.

## [0.9.2] — 2026-12-21

### Değişenler
- @turbodocx/html-to-docx optionalDependencies'e alindi: uretim (--prod) kurulumunda DOCX motoru cozulur.

## [0.9.1] — 2026-12-21

### Değişenler
- package.json keywords guncellemesi (pdf/docx/udf donusum anahtar kelimeleri + saruapp).

## [0.9.0] — 2026-12-21

### Değişenler
- PDF üst/alt bilgi şablonları ve güvenli http(s)/mailto bağlantıları.

## 0.8.6 (2026-12-19)

- **Bağımlılık sabitleme:** `sanitize-html` tam `2.17.0`'a sabitlendi. Temiz
  CI kurulumunda `^2.17.0` → `2.19.0` çekiliyor; 2.19'un ESM-only
  `htmlparser2@12` bağımlılığı Jest CJS testlerini kırıyordu (`EditorHtml` /
  `BrowserFileSystem`). 0.8.5 test timeout'u ve 0.8.3–0.8.4 düzeltmeleri dahil.

## 0.8.5 (2026-12-19)

- **Test altyapısı:** Jest `testTimeout` 30 sn'ye çıkarıldı (CI Node 18'de ilk
  gerçek DOCX testi 5 sn'yi aşabiliyordu). 0.8.4 lint düzeltmesi ve 0.8.3
  tarayıcı DOCX `Blob` desteği dahil.

## 0.8.4 (2026-12-19)

- **Lint düzeltmesi:** `editor-html.ts#isAllowedImageSource` prettier biçimi
  düzeltildi (yayın CI `lint` kapısı). 0.8.3'teki tarayıcı DOCX `Blob` çıktısı
  desteği ve 0.8.2'deki güvenli `sanitizeEditorHtml` dahil.

## 0.8.3 (2026-12-19)

- **`renderHtmlToDocx` tarayıcı uyumu (SPEC §13.4):** `@turbodocx/html-to-docx`
  tarayıcı derlemesi `Blob` döndürdüğünde `toBytes` artık `Blob` (ve
  `ArrayBufferView`) çıktısını `Uint8Array`'e çevirir; web portal lokal DOCX
  üretimi çalışır. Node davranışı değişmez.

## 0.8.2 (2026-12-19)

- **Güvenlik: `sanitizeEditorHtml` (SPEC 9.65):** regex tabanlı temizleyici
  `sanitize-html` izinli listesiyle değiştirildi. İzinli etiketler editörün
  ürettikleriyle sınırlı (p, span, strong, em, u, br, tablo/liste, h1–h6,
  yalnız `data:image/...` kaynaklı img, `#...` bağlantısı, sayfa sarmalayıcı
  section/div/header/footer); `script`, `iframe`, `object`, `embed`, `svg`,
  `math`, `base`, `form`, `input`, `link`, `meta`, `style`, tüm `on*`
  öznitelikleri, `javascript:`/`vbscript:` adresleri ve `data:` dışı img
  kaynakları atılır. Sınıf ve stil değerleri editör allowlist'ine göre
  filtrelenir. MIT lisansı korunur.

## 0.8.1 (2026-12-16)

- **`editorA4Css` sınıf paritesi:** editör/export CSS'ine `.bold`, `.italic`,
  `.bold-italic`, `.underline` (satır içi span sınıfları), `.subheading`,
  `.gap` eklendi; `.info/.party/.meta` alt boşluğu `0`, `.party` ve
  `.subheading` altı çizili, `.body/.item` ilk satır girintisi `1.25cm` +
  `margin-bottom: 3pt`, `.kvkk-title` üst boşluğu `12pt`.
- Hata düzeltmesi: `<span class="bold">1.1.</span>` gibi satır içi sınıflar
  editör/export CSS'inde tanımlı olmadığından UDF'te kalın/italik/altı çizili
  basılmıyordu.

## 0.8.0 (2026-12-16)

- **A4 aralık seçenekleri:** `a4BaseCss(margins, options?)`, `wrapA4Html` ve
  `wrapEditorHtml(html, margins, options?)` artık `lineHeight` (varsayılan 1.5)
  ve `paragraphSpacingPt` (varsayılan 6) kabul eder. Varsayılanlar değişmedi
  (geriye uyumlu).
- **`DOCUMENT_SPACING`:** `{ lineHeight: 1, paragraphSpacingPt: 6 }` hazır
  değeri kök ve `./browser` girişlerinden dışa açıldı; `DocumentSpacingOptions`
  tipi de ihraç edildi.
- **`renderUdfHtml` varsayılan satır aralığı 1.0** (önce 1.15): `LineSpacing`
  niteliği olmayan UDF paragrafları tek satır (1.0) olarak render edilir.

## 0.6.0 (2026-12-14)

- Yeni alt girişler: **`js-udf-tools/pdf`** (`pdfToUdf`) ve
  **`js-udf-tools/ocr`** (`recognizeText`).
- `pdfToUdf`: pdfjs ile metin (satır bazlı `<paragraph>`), gömülü görseller
  (base64 `<image>`), sayfalar arası `<page-break>`, cm marj; metinsiz sayfalar
  için enjekte edilebilir `ocr`.
- `recognizeText`: tesseract.js sarmalayıcı; varsayılan CDN, `workerPath` /
  `langPath` ile self-host.
- Hatalar: `PdfUnavailableError`, `PdfParseError`, `OcrUnavailableError`.
- `pdfjs-dist`, `tesseract.js`, `canvas` **isteğe bağlı peer**; kök/`browser`
  girişlerinde yok.

## [0.7.0] — 2026-12-15

### Değişenler
- editör HTML boru hattı: sanitizeEditorHtml, editorA4Css, wrapEditorHtml (kök + ./browser)

## 0.5.0 (2026-12-14)

- **Dönüşüm katmanı kütüphaneye taşındı** (uygulamalardaki kopyalar kaldırıldı):
  `formats/docx-tab-stops` (DOCX `w:tabs`), `formats/docx` (`renderHtmlToDocx`),
  `formats/html` (`udfToHtml`, `htmlToUdfBytes`), `formats/margins`
  (`CmMargins`, `CM_TO_PT`, `cmToTwip`, `udfMarginsCm`), `utils/wrap-a4`
  (`a4BaseCss`, `wrapA4Html`).
- Yeni alt giriş: **`js-udf-tools/docx`** (HTML → DOCX). `@turbodocx/html-to-docx`
  **isteğe bağlı peer** bağımlılıktır; yalnız bu giriş yükler, kurulu değilse
  `DocxUnavailableError`.
- Marj sözleşmesi tek: kütüphane girişlerinde **cm**; pt/twip dönüşümü içeride.
- Kök/`browser` girişleri ağır bağımlılık (turbodocx, puppeteer, pdfjs, fs)
  içermez; PDF üretimi server-only olarak uygulamada kalır.

## 0.4.0 (2026-12-13)

- Tarayıcı adapter'ı: `BrowserFileSystem` (bellek içi `IFileSystem`),
  `convertHtmlToUdfBytes` / `convertHtmlToUdfBlob`.
- Yeni tarayıcı-güvenli giriş: `js-udf-tools/browser` (Node `fs` içermez).
- Node/RN adaptörleri ve kök giriş geriye dönük uyumlu.
- UDF `TabSet` (mutlak tab durakları) HTML'e `data-tab-stops` olarak taşınır;
  `expandTabs`/`expandUdfTabStops` ile sekme genişlikleri ölçülerek hizalanır
  (editör, görüntüleyici, PDF).
- Yalnız sekme içeren metin düğümleri de `<tab/>` üretir (editör `UdfTab`).
- Font yedek zinciri (`Liberation Serif`, `Tinos`) ve son durağı taşan sekme için
  tek boşluk güvenlik ağı (PDF'te kolon kayması giderildi).
- `parseTabStopsFull` / `tabSetToWordTabStops`: UDF `TabSet` → OOXML `w:tab`
  eşlemesi (`pos` pt → twip = ×20, `align`/`leader` kodları). Yalnız eşleme;
  DOCX zip yaması uygulama katmanındadır (DOCX'te `:` kolonları hizalanır).

# Değişiklik Kaydı

## [0.3.2] — 2026-12-13

### Değişenler
- renderUdfHtml self-contained metrikler: her paragrafta açık line-height/margin (DOCX-JPEG/PDF görüntüleme paritesi)

## [0.3.1] — 2026-12-13

### Değişenler
- renderUdfHtml sayfa ayrımı (paper çok sayfalı A4); sub/sup, LineSpacing, liste türleri ve tab-stop paritesi

## [0.3.0] — 2026-11-25

### Değişenler
- Sürüm yükseltmesi.

## [0.2.1] — 2026-11-25

### Değişenler
- Sürüm yükseltmesi.

## [0.2.0] — 2026-11-25

### Değişenler
- Sürüm yükseltmesi.

## [0.1.0] — İlk Sürüm

### Eklenenler
- HTML'den UYAP UDF formatına dönüşüm desteği
- `<p>`, `<h1>`–`<h6>`, `<div>`, `<section>` → `<paragraph>` dönüşümü
- `<strong>/<b>`, `<em>/<i>`, `<u>` inline stil desteği
- `<ul>/<li>`, `<ol>/<li>` → maddeli/numaralı liste desteği
- `<table>`, `<tr>`, `<td>`, `<th>` → tablo desteği (colspan/rowspan)
- `<img>` → base64 gömülü resim desteği
- `<header>`, `<footer>` → üstbilgi/altbilgi desteği
- `<div style="page-break-before:always">` → sayfa sonu desteği
- CSS seçici ve miras hesaplama (tag, class, id, inline stiller)
- `resourceDir` seçeneği ile dosya yolundan resim yükleme
- Sayfa boyutu (`A4` / `LETTER`) ve kenar boşluğu yapılandırması
- Platformdan bağımsız `IFileSystem` arayüzü
- Yerleşik Node.js dosya sistemi adaptörü (`NodeFileSystem`)
- React Native / Expo dosya sistemi adaptörü (`RNFileSystem`, `/rn` alt yolunda)
- Dual CJS/ESM çıktı desteği
- TypeScript tip tanımları (.d.ts)

### Eksik Özellikler
- `<tab>`, `<space>`, `<field>` elementleri
- Arka plan resimleri (`<bgImage>`)
- Sayfa kenarlıkları ve sütunları
- Altbilgide sayfa numarası
- Şablon `<data>` bölümü ve alan değer çözümlemesi

[0.1.0]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.1.0
[0.2.0]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.2.0
[0.2.1]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.2.1
[0.3.0]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.3.0
[0.3.1]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.3.1
[0.3.2]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.3.2
[0.7.0]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.7.0
[0.9.0]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.9.0
[0.9.1]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.9.1
[0.9.2]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.9.2
[0.9.3]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.9.3
[0.9.4]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.9.4
[0.10.0]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.10.0
[0.10.1]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.10.1
