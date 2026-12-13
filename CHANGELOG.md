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
