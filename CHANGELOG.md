# Değişiklik Kaydı

Bu proje [Semantic Versioning](https://semver.org/) kullanır.

## [0.12.21] — 2026-12-30

### Değişenler
- Otomatik sürüm: js-udf-tools değişiklikleri

## [0.12.20] — 2026-12-29

### Düzeltilenler
- Word çıktısı paragrafın ilk satır girintisini ve asılı girintisini taşır.
- Word'de paragraf sayfa sonunda tek satıra kadar bölünür (UYAP ve editör gibi).

### Değişenler
- npm/README bağlantıları saruapp.tech/open-source adresine yönlendirildi.

## [0.12.19] — 2026-12-28

UYAP Doküman Editörü ile aynı görünüm (`docs/UDF_EDITOR.md` §21–§25).

### Eklenenler
- Sayfa numarası, yatay sayfa, arka plan resmi (`<bgImage>`) ve UYAP'tan indirilen belgenin doğrulama satırı ile karekodu okunur, çizilir ve geri yazılır.
- `uyapLineHeightPt`, `findUnbreakableWords`, `fitImage`, `takePageSetup`/`pageSetupHtml`, `pageNumberView` ve `verificationImage` dışa açıldı.

### Düzeltilenler
- Liste, sekme durağı (hizasıyla), vurgu, çoklu boşluk, paragraf boşluğu, `Hanging`, eksi ve cm girinti kayıtta kaybolmaz.
- Tablo: satırın kendi `columnSpans` ağırlığı okunur ve yazılır, sütun enleri yuvarlanmaz, çizgi UYAP'ın `borderCell` değeriyle yazılır, hücre içindeki tablo kaybolmaz.
- Üst bilgi dosyada ilk, alt bilgi son öğedir. Sayfa kesmesi UYAP'ta çalışır. Başlıklar punto ve kalınlığıyla yazılır.

### Değişenler
- npm paketine `README.md`, `CHANGELOG.md` ve `LICENSE` dosyaları eklendi (`files` alanı); npm sayfasında README görünür.
- Satır yüksekliği UYAP kuralıyla hesaplanır (Times New Roman 12 punto: 14 pt). Sayfa sayısı bekleyen testler etkilenebilir.
- Paragraf içindeki satır sonu (`<br>`) UDF'ye ayrı paragraf olarak yazılır; UYAP satır sonunu göstermez.

## [0.12.18] — 2026-12-27

### Düzeltilenler
- UYAP form alanı (`<field>`) ve `<space>` paragraf içeriği düz yazı olarak okunur: `startOffset`/`length` taşıyan her öğe metin aralığı kabul edilir (alan adı/grup bilgisi korunmaz, belge yazısı kaybolmaz). Hücre, üst bilgi ve alt bilgideki alanlar dahil. README desteklenen özellik listesi güncellendi.
- `CLAUDE.md` eklendi (AGENTS.md referansı; Claude/asistan commit ve `Co-Authored-By` yasağı).

## [0.12.17] — 2026-12-27

### Düzeltilenler
- `border:none` (ya da `border-style:none`) verilen tablo UDF'ye `border="borderNone"` olarak yazılır, UDF'den okununca da çizgisiz basılır. Önceden çizgi değeri tanınmıyor, logolu antet kaydedilip açılınca siyah çerçeveli oluyordu. Çizgisi belirtilmemiş tablo eskisi gibi çizgili kalır.

## [0.12.16] — 2026-12-27

### Düzeltilenler
- Üst ve alt bilgideki resim UDF'ye yazılır; önceden yalnız metin yazılıyor, resim kayboluyordu.
- Bir paragraftaki bütün resimler, yazıyla birlikte ve belgedeki sırasıyla okunur ve yazılır. Önceden yalnız ilk resim okunuyor ve yazının önüne alınıyordu.
- Ortalı, sağa yaslı ya da girintili yalnız-resim paragrafı `<p>` içinde basılır ve hizasını korur. Sola yaslı tam sayfa resim eskisi gibi çıplak `<img>` kalır.
- Resimli tablo hücresinde paragraflar ayrı kalır; resim hücrenin sonuna taşınmaz. Hücredeki ortalı ya da sağa yaslı paragraf hizasını korur (önceden sola kayıyordu).
- Üst ve alt bilgideki paragraflar tek paragrafta birleştirilmez, her biri hizasını korur.

### Değişenler
- Üst/alt bilgideki tablo (antet, `<header><table>`) okunur ve UDF'de üst/alt bilgide kalır. Önceden okurken atılıyor, HTML'den yazarken gövde tablosu yapılıyordu.
- `renderUdfDecorations` ve `omitDecorations`: tablo ya da resim taşıyan üst/alt bilgi PDF şablonunun sabit kenar boşluğuna sığmadığı için şablona konmaz, gövdede bir kez basılır.
- Model: resimler `UDFParagraph.contents[].image` içindedir; `UDFParagraph.image` ilk resmi göstermeyi sürdürür (kullanımdan kalkacak). `UDFHeader`/`UDFFooter`, paragraf ve tabloları sırasıyla `blocks` içinde verir.

## [0.12.15] — 2026-12-27

### Düzeltilenler
- UYAP'ın satırlara bölerek yazdığı resim verisi (`imageData` base64) okunurken boşluksuz hâle getirilir. Önceden satır sonları `data:image` adresinde kalıyor, `sanitizeEditorHtml` resmi `#`'e düşürüyor ve düzenlenip dışa aktarılan UDF'ye `imageData="#"` yazılıyordu; UYAP Döküman Editörü bu belgeyi açamıyordu.
- `sanitizeEditorHtml`: `data:image` adresindeki boşluk ve satır sonları silinir; uzak ve resim olmayan adresler yine reddedilir.
- UDF'ye gömülemeyen resim (`#`, uzak adres, boş ya da base64 olmayan veri) yazılmaz; belgenin kalanı korunur.

### Eklenenler
- `isEmbeddableImageSource(src)`: resim adresinin UDF'ye gömülebilir olup olmadığını söyler.

## [0.12.14] — 2026-12-27

### Düzeltilenler
- İçeriksiz `<p></p>` ve yalnız boşluk/NBSP içeren `<p>&nbsp;</p>` paragrafları artık **boş satır paragrafı** olarak yazılır (`\n` içerik parçası, `<paragraph><content startOffset=N length="1"/></paragraph>`; UYAP editör export konvansiyonu). Önceden editörde Enter ile eklenen boş satırlar dışa aktarımda (ve UYAP'ta) kayboluyordu; UYAP'tan içe aktarılan boş satırlar da yeniden dışa aktarımda düşüyordu. Yalnız sekme içeren paragraf (`<tab/>`) görünür içerik sayılmaya devam eder.

## [0.12.12] — 2026-12-27

### Düzeltilenler
- UDF resim `width`/`height` değerleri **nokta (pt, 72dpi)** kabul edilir: `renderImage` pt→px (`×96/72`, örn. 520pt → 693.33px) yazar; `ElementsBuilder.extractImage` HTML px→pt geri çevirir (roundtrip 520/767 korunur). `pagination.imageHeight` doğrudan pt kullanır.
- Yalnız-resim paragraflarına UYAP'ın beklediği kapanış `\n` içeriği eklenir (`ContentBuilder` CDATA `U+FFFC\n`, `ElementsBuilder.createImageParagraph` `<content startOffset=N+1 length=1/>`). Önceden bu içerik olmadığı için düzenlenip dışa aktarılan resimli UDF'yi UYAP Döküman Editörü açamıyordu.

## [0.12.11] — 2026-12-27

### Düzeltilenler
- Tam sayfa resim paragrafları artık `<p>` içine sarılmaz; doğrudan blok `<img>` olarak basılır (editörde Tiptap blok resmi `<p>`'den kaçıp boş paragraflar oluşturmuyordu).
- `renderImage`: UDF `width`/`height` değerleri `<img>` üzerinde `width`/`height` özniteliği olarak da yazılır (Tiptap resim boyutlarını korur; orijinal sayfa ölçüsüyle görünür).

## [0.12.10] — 2026-12-27

### Düzeltilenler
- `signUdfDocument`: belgede mevcut `sign.sgn` varsa eski imzalar **korunur**, yeni imza ek `SignerInfo` olarak eklenir (eş-imza). Önceden eski `sign.sgn`'ın üzerine yazılıyordu. `content.xml` baytları değişmez; bozuk mevcut `sign.sgn` imza eklemeyi `SignatureError` ile reddeder (eski imza sessizce silinmez).
- Test fixture'ları (`.gitattributes`) LF satır sonuyla sabitlendi (Windows'ta CRLF dönüşümü imza testlerini bozuyordu).

## [0.12.9] — 2026-12-26

### Düzeltilenler
- `expandUdfTabStops`: `TabSet` olmayan paragraflarda varsayılan sekme durağı **72pt (1 inç)** yapıldı. UYAP Doküman Editörü (Java Swing `TabSet`) sekmeleri 72pt katlarına (72/144/216…) oturtuyor; 36pt'lik varsayım UYAP PDF'iyle uyuşmuyordu (ölçüm: `:` sütunları sayfa solundan 144/216pt, satır başı `\t` 72pt). Ayrıca gömülü betik `load`/`resize` olaylarında sekmeleri yeniden hizalar (sayfa ölçüsü/ölçek sonradan belli olduğunda).

## [0.12.8] — 2026-12-26

### Düzeltilenler
- `expandUdfTabStops`: `TabSet` olmayan paragraflarda (UYAP'ın CDATA'ya ham `\t` yazdığı belgeler) sekmeler tarayıcının `tab-size` varsayılanına düşüyordu; artık Word/OOXML varsayılan durağı **36pt (720 twip)** ızgarasına oturtulur. Ham `\t` metinleri önce `.udf-tab` span'ine sarılır; kapsayıcı blok (`li`/`td`) içindeki paragraflar yalnız bir kez ölçülür.

## [0.12.7] — 2026-12-26

### Düzeltilenler
- `expandUdfTabStops`: `margin-left` girintili paragraflarda sekme konumu paragrafın border kutusundan ölçülüyordu; `TabSet` (Word `w:pos`) metin alanının sol kenarından ölçüldüğü için girinti kadar kayıyordu. Ölçüm artık `margin-left` eklenerek metin alanı referansına dönüştürülür (`padding-left` çıkarılmaz).

## [0.12.6] — 2026-12-26

### Düzeltilenler
- `signUdf`: `signingCertificateV2` içindeki `ESSCertIDv2.issuerSerial` (GeneralNames directoryName + serialNumber, RFC 5035) eklendi; UYAP Doğrulayıcı'nın "Özellik issuer serial alanı içermiyor" hatası giderildi.

## [0.12.5] — 2026-12-26

### Düzeltilenler
- `expandUdfTabStops`: sayfa CSS `transform: scale()` ile küçültülmüşken sekme genişlikleri yanlış ölçülüyordu; dar pencerede iki noktalar kayıyordu. Ölçüm artık küçültme oranına bölünür, küçültme yokken sonuç değişmez.

## [0.12.4] — 2026-12-25

### Değişenler
- `signature-node` PKCS#11: pkcs11js 2.x slot/oturum handle'ları Buffer olarak korunur (önce `Number(slot)` → NaN, `C_OpenSession` "Argument 0 ... Should be a Buffer" veriyordu); `CKA_ID` Buffer geçilir; `C_Sign` çıktı buffer'ı verilir.
- AKİS uyumu: birleşik `CKM_SHA*_RSA_PKCS`/`CKM_SHA*_ECDSA` yerine özet istemcide hesaplanır; RSA'da PKCS#1 v1.5 DigestInfo ile `CKM_RSA_PKCS`, ECDSA'da ham özetle `CKM_ECDSA`.

## [0.12.3] — 2026-12-23

### Değişenler
- Lisans MIT → MIT + NO CLAUDE (MITNC-1.0).

## [0.12.2] — 2026-12-22

### Değişenler
- README: HTML↔UDF, PDF→UDF, DOCX→UDF, HTML→DOCX için peer bağımlılık ve Node/tarayıcı/RN ortam tablosu.

## [0.12.1] — 2026-12-22

### Değişenler
- README: uçtan uca açık kaynak köprü örneği (saruapp/saru-eimza-bridge) bağlantısı.

## [0.12.0] — 2026-12-22

### Değişenler
- signature-node girişi: createFileSigner (ECDSA/RSA) + createPkcs11Signer/listPkcs11Certificates (opsiyonel pkcs11js); signUdf ECDSA ham/DER tespiti düzeltmesi.

## [0.11.2] — 2026-12-22

### Değişenler
- verifyChain signer-bazlı trusted (çoklu imza), RSA rsaEncryption signatureAlgorithm desteği, detachCmsSignature (ekli CMS→detached) ve AKİS benzeri yerel imza köprüsü istemcisi (listLocalBridgeCertificates/createLocalBridgeSigner/signUdfWithLocalBridge).

## [0.11.1] — 2026-12-21

### Değişenler
- CJS çıktıda isteğe bağlı peer (pkijs/asn1js) yüklemesi require() ile yapılır; Jest/CommonJS ortamlarında /signature girişi çalışır.

## [0.11.0] — 2026-12-21

### Değişenler
- UDF e-imza desteği: sign.sgn parse/attach/remove, render imza bloğu, /signature verify + CAdES-BES sign (pkijs/asn1js optional peer).

## [0.10.3] — 2026-12-21

### Değişenler
- Otomatik sürüm: js-udf-tools değişiklikleri

## [0.10.2] — 2026-12-21

### Değişenler
- README ve CHANGELOG güncellendi: tüm giriş noktaları (browser/RN/docx/pdf/ocr/docx-read), monorepo kullanım örnekleri, PDF/DOCX stil derinliği ve bilinen sınırlar; npm paketine CHANGELOG.md eklendi. Çalışma zamanı değişikliği yok.

## [0.10.1] — 2026-12-21

### Düzeltmeler
- **Hizalama:** center adayı, hem önceki hem sonraki kontinüasyonuyla ±6 pt aynı
  sol kenarı paylaşıyorsa (indentli gövde bloğunun iç satırı) center sayılmaz;
  gerçek form PDF'lerinde yanlış `center` sınıflaması giderildi.
- **Footer sırası:** `<footer data-page-number-spec>` gömülü görsellerden sonra
  (sayfa parçalarının sonuna) yazılır.
- **DOCX `w:sdt`:** iç içe `w:sdt` içeriği (belge ortası/sonu) footer adayı
  sayılmaz; `w:pBdr` eşlemesi yalnız gövdenin doğrudan `w:p` çocuklarında aranır.
- Testler: +3 (PdfToUdfStyles 14, DocxRead 11; toplam 306/306).

## [0.10.0] — 2026-12-21

### Eklenenler
- **PDF → UDF stil derinliği:** gövde geometrisinden hizalama (`center`/`right`/
  `justify`/`left`), sayfa satır adımı medyanından satır aralığı (`LineSpacing`)
  ve paragraf kırılmasından önce boşluk (`SpaceBefore`, en fazla 72 pt).
- **Vektör alt bilgi çizgisi:** sayfa altındaki yatay stroked çizgi tespit
  edilir; altındaki metinler gövdeden çıkarılıp
  `<footer pageNumber-spec="BSP32_2088">` olarak yazılır.
- **`UDFFooter.pageNumberSpec`:** model + HTML `data-page-number-spec` →
  UDF XML `pageNumber-spec` → `parseUdf` → `renderUdfHtml`/
  `renderUdfDecorations` round-trip; `sanitizeEditorHtml` allowlist'inde korunur.
- **DOCX → UDF `w:pBdr`:** son anlamlı paragrafın `w:bottom` alt kenarlığı
  footer `pageNumber-spec`'e eşlenir.
- Testler: +15 (yeni `HeaderFooter` 2, `PdfToUdfStyles` +9, `EditorHtml` +1,
  `DocxRead` +3; toplam 303/303).

## [0.9.4] — 2026-12-21

### Eklenenler
- **Yeni giriş `js-udf-tools/docx-read`:** `docxToHtml`, `docxToUdf`,
  `DocxReadError` — OOXML yürüyücü (paragraf, stiller/`styles.xml` zinciri,
  `w:jc`/`w:spacing`/`w:ind`, `w:tabs`/`w:tab`, tablolar, `numbering.xml`,
  `w:pgMar`, sayfa sonu); yalnız `jszip` + `xmlbuilder2`.
- **DOCX (`./docx`) stil paritesi:** `<style>` sınıfları inline stile açılır
  (`.title`, `.bold-italic`, `.underline`, `.right-bold`…); `font-weight:700` →
  kalın, `font-style:italic` → `<em>`, `text-decoration` → `<u>/<s>`, font
  ailesi tırnak kaçışı düzeltildi.
- **PDF (`./pdf`) parça/stil/tab sentezi:** satır parçaları x/genişlik/font ile
  korunur; `commonObjs` font adından kalın/italik; ≥2 satırda hizalanan sütun
  boşlukları `TabSet` + `<tab/>` (heuristik).
- Testler: +15 (`DocxStyles` 5, `PdfToUdfStyles` 3, `DocxRead` 7).

## [0.9.3] — 2026-12-21

### Düzeltmeler
- CI Node 20 (`@turbodocx/html-to-docx` engines `>=20`);
  `@turbodocx/html-to-docx` `optionalDependencies`'e alındı.

## [0.9.2] — 2026-12-21

### Düzeltmeler
- `@turbodocx/html-to-docx` `optionalDependencies`'e alındı: üretim (`--prod`)
  kurulumunda DOCX motoru çözülür.

## [0.9.1] — 2026-12-21

### Değişenler
- `package.json` keywords güncellemesi (pdf/docx/udf dönüşüm anahtar kelimeleri
  + saruapp).

## [0.9.0] — 2026-12-21

### Eklenenler
- PDF üst/alt bilgi şablonları (`renderUdfDecorations`) ve güvenli
  `http(s)`/`mailto` bağlantıları.

## [0.8.7] — 2026-12-20

### Değişenler
- Run bazlı `font-size`/`foreground` (HTML ↔ UDF) parite testleri ve başlık/alt
  bilgi fixture güncellemesi. Çalışma zamanı değişikliği yoktur; 0.8.6'daki
  `sanitize-html` pin ve önceki düzeltmeler dahildir.

## [0.8.6] — 2026-12-19

### Düzeltmeler
- **Bağımlılık sabitleme:** `sanitize-html` tam `2.17.0`'a sabitlendi. Temiz CI
  kurulumunda `^2.17.0` → `2.19.0` çekiliyor; 2.19'un ESM-only
  `htmlparser2@12` bağımlılığı Jest CJS testlerini kırıyordu (`EditorHtml` /
  `BrowserFileSystem`). 0.8.5 test timeout'u ve 0.8.3–0.8.4 düzeltmeleri dahil.

## [0.8.5] — 2026-12-19

### Düzeltmeler
- **Test altyapısı:** Jest `testTimeout` 30 sn'ye çıkarıldı (CI Node 18'de ilk
  gerçek DOCX testi 5 sn'yi aşabiliyordu). 0.8.4 lint düzeltmesi ve 0.8.3
  tarayıcı DOCX `Blob` desteği dahil.

## [0.8.4] — 2026-12-19

### Düzeltmeler
- **Lint düzeltmesi:** `editor-html.ts#isAllowedImageSource` prettier biçimi
  düzeltildi (yayın CI `lint` kapısı). 0.8.3'teki tarayıcı DOCX `Blob` çıktısı
  desteği ve 0.8.2'deki güvenli `sanitizeEditorHtml` dahil.

## [0.8.3] — 2026-12-19

### Düzeltmeler
- **`renderHtmlToDocx` tarayıcı uyumu:** `@turbodocx/html-to-docx` tarayıcı
  derlemesi `Blob` döndürdüğünde `toBytes` artık `Blob` (ve `ArrayBufferView`)
  çıktısını `Uint8Array`'e çevirir; web portal DOCX üretimi çalışır. Node
  davranışı değişmez.

## [0.8.2] — 2026-12-19

### Güvenlik
- **`sanitizeEditorHtml`:** regex tabanlı temizleyici `sanitize-html` izinli
  listesiyle değiştirildi. İzinli etiketler editörün ürettikleriyle sınırlı
  (p, span, strong, em, u, br, tablo/liste, h1–h6, yalnız `data:image/...`
  kaynaklı img, `#...` bağlantısı, sayfa sarmalayıcı section/div/header/footer);
  `script`, `iframe`, `object`, `embed`, `svg`, `math`, `base`, `form`, `input`,
  `link`, `meta`, `style`, tüm `on*` öznitelikleri, `javascript:`/`vbscript:`
  adresleri ve `data:` dışı img kaynakları atılır. Sınıf ve stil değerleri
  editör allowlist'ine göre filtrelenir. MIT lisansı korunur.

## [0.8.1] — 2026-12-16

### Düzeltmeler
- **`editorA4Css` sınıf paritesi:** editör/export CSS'ine `.bold`, `.italic`,
  `.bold-italic`, `.underline` (satır içi span sınıfları), `.subheading`,
  `.gap` eklendi; `.info/.party/.meta` alt boşluğu `0`, `.party` ve
  `.subheading` altı çizili, `.body/.item` ilk satır girintisi `1.25cm` +
  `margin-bottom: 3pt`, `.kvkk-title` üst boşluğu `12pt`.
- `<span class="bold">1.1.</span>` gibi satır içi sınıflar editör/export
  CSS'inde tanımlı olmadığından UDF'te kalın/italik/altı çizili basılmıyordu.

## [0.8.0] — 2026-12-16

### Eklenenler
- **A4 aralık seçenekleri:** `a4BaseCss(margins, options?)`, `wrapA4Html` ve
  `wrapEditorHtml(html, margins, options?)` artık `lineHeight` (varsayılan 1.5)
  ve `paragraphSpacingPt` (varsayılan 6) kabul eder. Varsayılanlar değişmedi
  (geriye uyumlu).
- **`DOCUMENT_SPACING`:** `{ lineHeight: 1, paragraphSpacingPt: 6 }` hazır
  değeri kök ve `./browser` girişlerinden dışa açıldı; `DocumentSpacingOptions`
  tipi de ihraç edildi.

### Değişenler
- **`renderUdfHtml` varsayılan satır aralığı 1.0** (önce 1.15): `LineSpacing`
  niteliği olmayan UDF paragrafları tek satır (1.0) olarak render edilir.

## [0.7.0] — 2026-12-15

### Eklenenler
- Editör HTML boru hattı: `sanitizeEditorHtml`, `editorA4Css`, `wrapEditorHtml`
  (kök + `./browser`).

## [0.6.0] — 2026-12-14

### Eklenenler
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

## [0.5.0] — 2026-12-14

### Değişenler
- **Dönüşüm katmanı kütüphaneye taşındı** (uygulamalardaki kopyalar kaldırıldı):
  `formats/docx-tab-stops` (DOCX `w:tabs`), `formats/docx`
  (`renderHtmlToDocx`), `formats/html` (`udfToHtml`, `htmlToUdfBytes`),
  `formats/margins` (`CmMargins`, `CM_TO_PT`, `cmToTwip`, `udfMarginsCm`),
  `utils/wrap-a4` (`a4BaseCss`, `wrapA4Html`).
- Yeni alt giriş: **`js-udf-tools/docx`** (HTML → DOCX).
  `@turbodocx/html-to-docx` **isteğe bağlı peer** bağımlılıktır; yalnız bu giriş
  yükler, kurulu değilse `DocxUnavailableError`.
- Marj sözleşmesi tek: kütüphane girişlerinde **cm**; pt/twip dönüşümü içeride.
- Kök/`browser` girişleri ağır bağımlılık (turbodocx, puppeteer, pdfjs, fs)
  içermez; PDF üretimi server-only olarak uygulamada kalır.

## [0.4.0] — 2026-12-13

### Eklenenler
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
  eşlemesi (`pos` pt → twip = ×20, `align`/`leader` kodları).

## [0.3.2] — 2026-12-13

### Değişenler
- `renderUdfHtml` self-contained metrikler: her paragrafta açık
  `line-height`/`margin` (DOCX-JPEG/PDF görüntüleme paritesi).

## [0.3.1] — 2026-12-13

### Değişenler
- `renderUdfHtml` sayfa ayrımı (`paper` çok sayfalı A4); sub/sup, `LineSpacing`,
  liste türleri ve tab-stop paritesi.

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
- Sayfa boyutu (`A4`) ve kenar boşluğu yapılandırması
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
[0.4.0]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.4.0
[0.5.0]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.5.0
[0.6.0]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.6.0
[0.7.0]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.7.0
[0.8.0]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.8.0
[0.8.1]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.8.1
[0.8.2]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.8.2
[0.8.3]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.8.3
[0.8.4]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.8.4
[0.8.5]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.8.5
[0.8.6]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.8.6
[0.8.7]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.8.7
[0.9.0]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.9.0
[0.9.1]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.9.1
[0.9.2]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.9.2
[0.9.3]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.9.3
[0.9.4]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.9.4
[0.10.0]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.10.0
[0.10.1]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.10.1
[0.10.2]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.10.2
[0.10.3]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.10.3
[0.11.0]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.11.0
[0.11.1]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.11.1
[0.11.2]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.11.2
[0.12.0]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.12.0
[0.12.1]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.12.1
[0.12.2]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.12.2
[0.12.3]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.12.3
[0.12.5]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.12.5
[0.12.6]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.12.6
[0.12.7]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.12.7
[0.12.8]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.12.8
[0.12.9]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.12.9
[0.12.10]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.12.10
[0.12.11]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.12.11
[0.12.12]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.12.12
[0.12.4]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.12.4
[0.12.17]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.12.17
[0.12.21]: https://github.com/saruapp/js-udf-tools/releases/tag/v0.12.21
