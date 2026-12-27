import JSZip from 'jszip';
import { convertHtmlToUdfBytes } from '../src/adapters/browser';
import { sanitizeEditorHtml } from '../src/formats/editor-html';
import { parseUdf, renderUdfDecorations, renderUdfHtml } from '../src/parsers/UDFParser';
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

/* -------------------------------------------------- resmin yeri (§15.6) */

/** CDATA havuzunu ve offsetleri tutan küçük `content.xml` üreticisi. */
function udfWriter() {
  let pool = '';
  const reserve = (value: string): string => {
    const offset = pool.length;
    pool += value;
    return `startOffset="${offset}" length="${value.length}"`;
  };
  const text = (value: string): string => `<content ${reserve(value)} />`;
  const image = (data: string): string =>
    `<image imageData="${wrap(data, '\n')}" width="40.0" height="20.0" ${reserve('\uFFFC')} />`;
  const paragraph = (alignment: number, ...parts: string[]): string =>
    `<paragraph Alignment="${alignment}">${parts.join('')}${text('\n')}</paragraph>`;
  const table = (...cells: string[]): string =>
    `<table tableName="Sabit" columnCount="${cells.length}" columnSpans="${cells
      .map(() => '100')
      .join(',')}" border="borderCell"><row rowName="row1" rowType="dataRow">${cells
      .map((cell) => `<cell>${cell}</cell>`)
      .join('')}</row></table>`;
  const save = async (elements: string): Promise<Uint8Array> => {
    const zip = new JSZip();
    zip.file(
      'content.xml',
      `<?xml version="1.0" encoding="UTF-8" ?><template format_id="1.8" >` +
        `<content><![CDATA[${pool}]]></content><properties><pageFormat mediaSizeName="1" ` +
        `leftMargin="42.5" rightMargin="42.5" topMargin="42.5" bottomMargin="42.5" ` +
        `paperOrientation="1" headerFOffset="20.0" footerFOffset="20.0" /></properties>` +
        `<elements resolver="hvl-default" >${elements}</elements>` +
        `<styles><style name="hvl-default" family="Times New Roman" size="12" /></styles></template>`,
    );
    return zip.generateAsync({ type: 'uint8array' });
  };
  return { text, image, paragraph, table, save };
}

/**
 * `<elements>` iskeleti: resimler `[A]`/`[B]`, metinler offsetlerinden okunmuş
 * hâliyle; paragraf hizası `p1` (ortalı), `p2` (sağ) gibi. Kapanış `\n`'leri ve
 * eklenen satır atılır.
 */
async function skeleton(bytes: Uint8Array): Promise<string> {
  const xml = await (await JSZip.loadAsync(bytes)).file('content.xml')!.async('string');
  const pool = /<!\[CDATA\[([\s\S]*?)\]\]>/.exec(xml)![1];
  const at = (tag: string): string => {
    const start = Number(/startOffset="(\d+)"/.exec(tag)![1]);
    return pool.slice(start, start + Number(/ length="(\d+)"/.exec(tag)![1]));
  };
  return /<elements[^>]*>([\s\S]*)<\/elements>/
    .exec(xml)![1]
    .trim()
    .replace(/>\s+</g, '><')
    .replace(/<image\b[^>]*>/g, (tag) => {
      expect(at(tag)).toBe('\uFFFC');
      const data = /imageData="([^"]*)"/.exec(tag)![1].replace(/\s+/g, '');
      return data === PNG_A ? '[A]' : data === PNG_B ? '[B]' : '[?]';
    })
    .replace(/<(?:content|tab)\b[^>]*>/g, (tag) => at(tag).replace(/\n$/, ''))
    .replace(/<paragraph Alignment="(\d)"[^>]*>/g, '<p$1>')
    .replace(/<\/paragraph>/g, '</p>')
    .replace(/<(table|row|cell|header|footer)\b[^>]*>/g, '<$1>')
    .replace('<p0>Eklenen satır</p>', '');
}

describe('resmin yeri düzenlemeden sonra korunur', () => {
  it.each(['header', 'footer'])('%s içindeki resim yerinde kalır', async (kind) => {
    const udf = udfWriter();
    const block = `<${kind}>${udf.paragraph(1, udf.image(PNG_A))}${udf.paragraph(
      2,
      udf.text('Büro '),
      udf.image(PNG_B),
    )}</${kind}>`;
    const out = await skeleton(await editAndExport(await udf.save(block)));

    expect(out).toBe(`<${kind}><p1>[A]</p><p2>Büro [B]</p></${kind}>`);
  });

  it.each(['header', 'footer'])('%s içindeki tablo yazısı ve resmiyle kalır', async (kind) => {
    const udf = udfWriter();
    const table = udf.table(
      udf.paragraph(1, udf.image(PNG_A)),
      udf.paragraph(1, udf.text('Arabuluculuk Bürosu')),
    );
    const input = await udf.save(
      `<${kind}>${table}</${kind}>${udf.paragraph(0, udf.text('Gövde'))}`,
    );
    const out = await skeleton(await editAndExport(input));

    expect(out).toContain(`<${kind}><table><row><cell><p1>[A]</p></cell><cell>`);
    expect(out.match(/Arabuluculuk Bürosu/g)).toHaveLength(1);
    expect(out.match(/<table>/g)).toHaveLength(1);
    expect(out).toContain('<p0>Gövde</p>');
  });

  it('bir paragraftaki resimler ve yazı aynı sırada kalır', async () => {
    const udf = udfWriter();
    const input = await udf.save(
      udf.paragraph(0, udf.image(PNG_A), udf.image(PNG_B)) +
        udf.paragraph(3, udf.text('önce '), udf.image(PNG_A), udf.text(' ara '), udf.image(PNG_B)) +
        udf.paragraph(0, udf.image(PNG_B), udf.text(' '), udf.image(PNG_A)),
    );
    const out = await skeleton(await editAndExport(input));

    expect(out).toBe('<p0>[A][B]</p><p3>önce [A] ara [B]</p><p0>[B] [A]</p>');
  });

  it('resmin yanındaki yazı biçimini korur', async () => {
    const bytes = await convertHtmlToUdfBytes(
      `<p><img src="data:image/png;base64,${PNG_A}"><span style="font-weight:bold;font-size:16pt">Kalın</span></p>`,
    );
    const xml = await (await JSZip.loadAsync(bytes)).file('content.xml')!.async('string');

    expect(xml).toMatch(/<content [^>]*length="5"[^>]*size="16"[^>]*bold="true"/);
  });

  it.each([1, 2])('yalnız resimli paragrafın hizası korunur (%i)', async (alignment) => {
    const udf = udfWriter();
    const input = await udf.save(udf.paragraph(alignment, udf.image(PNG_A)));
    const out = await skeleton(await editAndExport(input));

    expect(out).toBe(`<p${alignment}>[A]</p>`);
  });

  it('tablo hücresinde resim ve yazı sırası korunur', async () => {
    const udf = udfWriter();
    const cell =
      udf.paragraph(1, udf.image(PNG_A), udf.text(' ara '), udf.image(PNG_B)) +
      udf.paragraph(2, udf.text('alt satır'));
    const out = await skeleton(
      await editAndExport(await udf.save(udf.table(cell, udf.paragraph(1, udf.image(PNG_B))))),
    );

    expect(out).toBe(
      '<table><row><cell><p1>[A] ara [B]</p><p2>alt satır</p></cell><cell><p1>[B]</p></cell></row></table>',
    );
  });

  it('hücredeki yazı kendi hizasını korur, düz hücre tek paragraf kalır', async () => {
    const udf = udfWriter();
    const input = await udf.save(
      udf.table(udf.paragraph(1, udf.text('Büro')), udf.paragraph(0, udf.text('Ad'))),
    );

    expect(await skeleton(await editAndExport(input))).toBe(
      '<table><row><cell><p1>Büro</p></cell><cell><p0>Ad</p></cell></row></table>',
    );
  });

  it('listedeki resim maddede kalır', async () => {
    const bytes = await convertHtmlToUdfBytes(
      `<ul><li>madde <img src="data:image/png;base64,${PNG_A}"></li></ul>`,
    );

    expect(await skeleton(bytes)).toBe('<p0>madde [A]</p>');
  });

  it('gövde içindeki art arda çıplak resimler ayrı paragraflarda kalır', async () => {
    const image = (data: string): string => `<img src="data:image/png;base64,${data}">`;
    const bytes = await convertHtmlToUdfBytes(
      `<section>${image(PNG_A)}${image(PNG_B)}<p>Son</p></section>`,
    );

    expect(await skeleton(bytes)).toBe('<p0>[A]</p><p0>[B]</p><p0>Son</p>');
  });

  it('ikinci düzenlemede de aynı kalır', async () => {
    const udf = udfWriter();
    const input = await udf.save(
      `<header>${udf.table(udf.paragraph(1, udf.image(PNG_A)), udf.paragraph(0, udf.text('Ad')))}</header>` +
        udf.paragraph(1, udf.text('önce '), udf.image(PNG_B), udf.text(' sonra')),
    );
    const once = await editAndExport(input);
    // İlk turda eklenen satır da belgeye aittir; ikinci turun eklediğiyle karşılaştırılmaz.
    const twice = await editAndExport(once);

    expect((await skeleton(twice)).replace('<p0>Eklenen satır</p>', '')).toBe(await skeleton(once));
    expect(await skeleton(once)).toBe(
      '<header><table><row><cell><p1>[A]</p></cell><cell><p0>Ad</p></cell></row></table></header>' +
        '<p1>önce [B] sonra</p>',
    );
  });
});

describe('üst bilgi görünümü', () => {
  async function withHeader(): Promise<ReturnType<typeof parseUdf>> {
    const udf = udfWriter();
    const table = udf.table(
      udf.paragraph(0, udf.image(PNG_A)),
      udf.paragraph(0, udf.text('ANTET')),
    );
    return parseUdf(
      await udf.save(
        `<header>${table}</header><header>${udf.paragraph(0, udf.text('Kısa'))}</header>` +
          udf.paragraph(0, udf.text('Gövde')),
      ),
    );
  }

  it('kâğıt düzeninde antet tablosu üst bilgide görünür', async () => {
    const html = renderUdfHtml(await withHeader(), { layout: 'paper' });

    expect(html).toMatch(/<header><table>.*<img .*ANTET.*<\/table><\/header>/);
  });

  it('PDF: tablo ya da resimli üst bilgi gövdede bir kez basılır, sabit kenar boşluğuna sıkışmaz', async () => {
    const doc = await withHeader();
    const body = renderUdfHtml(doc, { layout: 'flow', omitDecorations: true });
    const { headerHtml } = renderUdfDecorations(doc);

    expect(body.match(/ANTET/g)).toHaveLength(1);
    expect(body.indexOf('ANTET')).toBeLessThan(body.indexOf('Gövde'));
    expect(body).not.toContain('Kısa');
    expect(headerHtml).toContain('Kısa');
    expect(headerHtml).not.toContain('ANTET');
  });
});
