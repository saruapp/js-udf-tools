import JSZip from 'jszip';
import { convertHtmlToUdfBytes } from '../src/adapters/browser';
import { sanitizeEditorHtml } from '../src/formats/editor-html';
import { parseUdf, renderUdfHtml } from '../src/parsers/UDFParser';
import { isEmbeddableImageSource } from '../src/utils/image-source';

/**
 * Resimli UDF: içe aktar → düzenle → dışa aktar (docs/UDF_EDITOR.md §15).
 *
 * UYAP Doküman Editörü base64 resim verisini satırlara bölerek yazar. Bu satır
 * sonları kalırsa güvenlik temizliği resmi atar ve `imageData="#"` yazılır;
 * UYAP böyle bir belgeyi açmaz.
 */
const PNG_A =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PNG_B =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const wrap = (data: string, separator: string): string =>
  (data.match(/.{1,20}/g) ?? []).join(separator);

/** UYAP'ın kaydettiği biçimde iki tam sayfa resimli belge. */
async function uyapUdf(separator: string): Promise<Uint8Array> {
  const image = (data: string, offset: number, width: string, height: string): string =>
    `<paragraph><image imageData="${wrap(data, separator)}" width="${width}" height="${height}" ` +
    `startOffset="${offset}" length="1" /><content startOffset="${offset + 1}" length="1" /></paragraph>`;
  const zip = new JSZip();
  zip.file(
    'content.xml',
    `<?xml version="1.0" encoding="UTF-8" ?><template format_id="1.8" >` +
      `<content><![CDATA[\uFFFC\n\uFFFC\n]]></content><properties><pageFormat mediaSizeName="1" ` +
      `leftMargin="42.525" rightMargin="42.525" topMargin="42.525" bottomMargin="42.525" ` +
      `paperOrientation="1" headerFOffset="20.0" footerFOffset="20.0" /></properties>` +
      `<elements resolver="hvl-default" >${image(PNG_A, 0, '520.0', '767.0')}` +
      `${image(PNG_B, 2, '516.0', '761.0')}</elements>` +
      `<styles><style name="hvl-default" family="Times New Roman" size="12" /></styles></template>`,
  );
  return zip.generateAsync({ type: 'uint8array' });
}

async function images(
  bytes: Uint8Array,
): Promise<Array<{ data: string; width: string | null; height: string | null }>> {
  const xml = await (await JSZip.loadAsync(bytes)).file('content.xml')!.async('string');
  return (xml.match(/<image\b[^>]*>/g) ?? []).map((tag) => ({
    data: /imageData="([^"]*)"/.exec(tag)?.[1] ?? '',
    width: /width="([^"]*)"/.exec(tag)?.[1] ?? null,
    height: /height="([^"]*)"/.exec(tag)?.[1] ?? null,
  }));
}

/** Editörün yaptığı iş: render → gövde + değişiklik → temizlik → UDF. */
async function editAndExport(bytes: Uint8Array): Promise<Uint8Array> {
  const html = renderUdfHtml(await parseUdf(bytes), { layout: 'flow', showSignature: false });
  const body = /<body[^>]*>([\s\S]*)<\/body>/.exec(html)![1];
  return convertHtmlToUdfBytes(sanitizeEditorHtml(`${body}<p>Eklenen satır</p>`));
}

describe('resimli UDF: düzenle ve yeniden kaydet', () => {
  it.each([
    ['satır sonu', '\n'],
    ['CRLF', '\r\n'],
    ['kaçışlı satır sonu', '&#10;'],
    ['kaçışlı CRLF', '&#13;&#10;'],
  ])('satırlara bölünmüş resim (%s) verisi ve ölçüsüyle korunur', async (_name, separator) => {
    const out = await images(await editAndExport(await uyapUdf(separator)));

    expect(out).toEqual([
      { data: PNG_A, width: '520', height: '767' },
      { data: PNG_B, width: '516', height: '761' },
    ]);
  });

  it('ikinci düzenlemede de bozulmaz', async () => {
    const once = await editAndExport(await uyapUdf('\n'));
    const twice = await images(await editAndExport(once));

    expect(twice.map((image) => image.data)).toEqual([PNG_A, PNG_B]);
  });

  it('parseUdf resim verisini boşluksuz döndürür', async () => {
    const doc = await parseUdf(await uyapUdf('\n'));
    const data = doc.elements.map((element) =>
      element.type === 'paragraph' ? element.image?.imageData : undefined,
    );

    expect(data).toEqual([PNG_A, PNG_B]);
  });
});

describe('belgeye konamayan resim', () => {
  it.each([
    ['temizlikten # kalan', '#'],
    ['uzak adres', 'http://ornek.test/a.png'],
    ['boş veri', 'data:image/png;base64,'],
    ['base64 olmayan veri', 'data:image/png;base64,#'],
    ['düz metin svg', 'data:image/svg+xml,%3Csvg/%3E'],
  ])('%s UDF içine yazılmaz, metin kalır', async (_name, src) => {
    const bytes = await convertHtmlToUdfBytes(`<p>Önce</p><img src="${src}"><p>Sonra</p>`);

    expect(await images(bytes)).toEqual([]);
    const doc = await parseUdf(bytes);
    expect(doc.content).toBe('Önce\nSonra\n');
  });

  it('sağlam resim, yanındaki bozuk resim yüzünden düşmez', async () => {
    const bytes = await convertHtmlToUdfBytes(
      `<img src="#"><img src="data:image/png;base64,${PNG_A}" width="100" height="50">`,
    );

    expect(await images(bytes)).toEqual([{ data: PNG_A, width: '75', height: '37.5' }]);
  });
});

describe('sanitizeEditorHtml resim adresi', () => {
  it('base64 içindeki satır sonlarını siler, resmi korur', () => {
    const src = `data:image/png;base64,${wrap(PNG_A, '\n')}`;

    expect(sanitizeEditorHtml(`<img src="${src}">`)).toContain(
      `src="data:image/png;base64,${PNG_A}"`,
    );
  });

  it('uzak ve resim olmayan adresi satır sonuyla da kabul etmez', () => {
    for (const src of ['http://evil/\nx.png', 'data:text/html;base64,\nAAA', 'java\nscript:a()']) {
      const clean = sanitizeEditorHtml(`<img src="${src}">`);
      expect(clean).not.toMatch(/evil|text\/html|script/);
    }
  });
});

describe('isEmbeddableImageSource', () => {
  it('yalnız dolu base64 data:image adresini kabul eder', () => {
    expect(isEmbeddableImageSource(`data:image/png;base64,${PNG_A}`)).toBe(true);
    expect(isEmbeddableImageSource(`data:image/png;base64,${wrap(PNG_A, '\n')}`)).toBe(true);
    for (const src of ['', '#', 'http://a/b.png', 'data:image/png;base64,', 'data:image/png,x']) {
      expect(isEmbeddableImageSource(src)).toBe(false);
    }
  });
});
