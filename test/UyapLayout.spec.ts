import JSZip from 'jszip';
import { convertHtmlToUdfBytes } from '../src/adapters/browser';
import { marginPtToCm, marginsToPt, uyapSideMargins } from '../src/formats/margins';
import { shiftTabStops } from '../src/parsers/tab-stops';
import { parseUdf, renderUdfHtml } from '../src/parsers/UDFParser';
import { HEADING_CSS, HEADING_SIZES_PT } from '../src/utils/headings';
import { PARAGRAPH_END_CSS } from '../src/utils/line-height';
import { findUnbreakableWords, splitAtJoints } from '../src/utils/word-wrap';

/**
 * docs/UDF_EDITOR.md §22 — gerçek belgelerde çıkan görünüm farkları.
 * Beklenen değerler UYAP Doküman Editörü 5.4.20'nin PDF çıktısında ölçüldü.
 */
async function udf(content: string, elements: string): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file(
    'content.xml',
    `<?xml version="1.0"?><template format_id="1.8"><content><![CDATA[${content}]]></content>
<properties><pageFormat mediaSizeName="1" leftMargin="42.525" rightMargin="42.525" topMargin="42.525" bottomMargin="42.525" paperOrientation="1" /></properties>
<elements>${elements}</elements>
<styles><style name="hvl-default" family="Times New Roman" size="12" /></styles></template>`,
  );
  return zip.generateAsync({ type: 'uint8array' });
}

const render = async (content: string, elements: string) =>
  renderUdfHtml(await parseUdf(await udf(content, elements)));

async function written(html: string): Promise<string> {
  const zip = await JSZip.loadAsync(await convertHtmlToUdfBytes(html));
  return zip.file('content.xml')!.async('string');
}

/** `Ad<sekme>değer` paragrafı, verilen özniteliklerle. */
const tabbed = (attrs: string) => [
  'Ad\tx\n',
  `<paragraph ${attrs}><content startOffset="0" length="2" /><tab startOffset="2" length="1" /><content startOffset="3" length="2" /></paragraph>`,
];

describe('asılı girinti (Hanging)', () => {
  it('devam satırlarını iter, ilk satırı yerinde bırakır', async () => {
    const [content, elements] = tabbed('LeftIndent="40.0" Hanging="145.7529"');
    const html = await render(content, elements);
    expect(html).toContain('margin-left:185.7529pt');
    expect(html).toContain('text-indent:-145.7529pt');
  });

  it('açıp kaydedince aynı değerlerle yazılır', async () => {
    const [content, elements] = tabbed('LeftIndent="40.0" Hanging="145.7529" TabSet="90.0:1:0"');
    const xml = await written(await render(content, elements));
    expect(xml).toMatch(/LeftIndent="40"/);
    expect(xml).toMatch(/Hanging="145.7529"/);
    expect(xml).toMatch(/TabSet="90:1:0"/);
    expect(xml).not.toContain('FirstLineIndent');
  });

  it('kenar boşluğuna taşan ilk satır FirstLineIndent ile yazılır', async () => {
    const xml = await written('<p style="text-indent:-60pt">Ad</p>');
    expect(xml).toContain('FirstLineIndent="-60"');
    expect(xml).not.toContain('Hanging');
  });

  it('cm yazılmış girintiyi de dosyaya yazar', async () => {
    expect(await written('<p style="text-indent:1.25cm">Ad</p>')).toContain(
      'FirstLineIndent="35.43"',
    );
  });
});

describe('sekme durağının başlangıcı', () => {
  it('UYAP durağı girintiden, HTML metin alanından ölçülür', async () => {
    const [content, elements] = tabbed('LeftIndent="50.0" TabSet="100.0:0:0,250.0:2:0"');
    const html = await render(content, elements);
    expect(html).toContain('data-tab-stops="150:0:0,300:2:0"');
    expect(await written(html)).toContain('TabSet="100:0:0,250:2:0"');
  });

  it('ilk satırı geri çekilmiş duraksız paragrafta ızgara durak olarak yazılır', async () => {
    const [content, elements] = tabbed('LeftIndent="100.0" FirstLineIndent="-100.0"');
    expect(await render(content, elements)).toContain('data-tab-stops="172,244,316');
  });

  it('shiftTabStops hizayı ve dolguyu korur, soldan taşanı atar', () => {
    expect(shiftTabStops('36.0:0:0,105.0:2:1', -40)).toBe('65:2:1');
  });
});

describe('yalnız boşluktan bölme', () => {
  const words = (text: string) =>
    findUnbreakableWords(text).map(({ from, to }) => text.slice(from, to));

  it('tarayıcının içinden böleceği kelimeleri bulur', () => {
    expect(words('Taraflar işçi-işveren, Çankaya/ANKARA ve 01.02–03.02 için geldi.')).toEqual([
      'işçi-işveren,',
      'Çankaya/ANKARA',
      '01.02–03.02',
    ]);
  });

  it('sekmeden önceki kelimeyi sekmesine bağlar', () => {
    expect(findUnbreakableWords('Ad\tx')).toEqual([{ from: 0, to: 2, beforeTab: true }]);
  });
});

describe('satıra sığmayan kelime', () => {
  it('bölünebileceği yerlerden ayrılır, parçaları birleşince değişmez', () => {
    expect(splitAtJoints('ad/soyad')).toEqual(['ad', '/', 'soyad']);
    expect(splitAtJoints('')).toEqual([]);
    const word = 'arabuluculuk-başvuru/2026.pdf';
    expect(splitAtJoints(word).join('')).toBe(word);
  });
});

describe('kenar boşluğu birimi', () => {
  it('cm ile yuvarlanan değer bire bir, ötekiler dört haneyle döner', () => {
    expect(marginPtToCm(70.875)).toBe(2.5);
    // 80 pt iki haneye inseydi 79,94 olur ve sayfaya bir satır fazla sığardı.
    const cm = marginPtToCm(80);
    expect(marginsToPt({ top: cm, right: cm, bottom: cm, left: cm }).top).toBe(80);
  });
});

describe('başlıklar', () => {
  it('ekran, PDF ve dosya aynı puntoyu kullanır', async () => {
    const xml = await written('<h2>Başlık</h2>');
    expect(xml).toMatch(new RegExp(`size="${HEADING_SIZES_PT[2]}"`));
    expect(xml).toContain('bold="true"');
    expect(HEADING_CSS).toContain(`h2 { font-size: ${HEADING_SIZES_PT[2]}pt`);
  });
});

describe('paragraf sonu payı', () => {
  it('sayfaya bölünen paragrafın ilk parçasına eklenmez', () => {
    expect(PARAGRAPH_END_CSS).toContain('[data-split]');
  });
});

describe('yazı alanının eni', () => {
  it.each([
    [42.525, 43, 511],
    [56.6929, 57, 482],
    [70.875, 71, 454],
  ])('%s pt kenar boşluğunda soldan %s pt, en %s pt', (margin, left, width) => {
    const side = uyapSideMargins(margin, margin);
    expect(side.left).toBe(left);
    expect(595.276 - side.left - side.right).toBeCloseTo(width, 1);
  });
});

describe('satır sonu karakterleri', () => {
  it('Shift+Enter satırları ayrı paragraf yazılır, boşluk uçlarda kalır', async () => {
    const xml = await written(
      '<p style="margin-top:6pt;margin-bottom:4pt;margin-left:20pt;text-indent:10pt">Bir<br>İki</p>',
    );
    const paragraphs = xml.match(/<paragraph [^>]*>/g)!;
    expect(paragraphs).toHaveLength(2);
    expect(paragraphs[0]).toMatch(/FirstLineIndent="10"[^>]*SpaceAbove="6"/);
    expect(paragraphs[0]).not.toContain('SpaceBelow');
    expect(paragraphs[1]).toMatch(/LeftIndent="20"[^>]*SpaceBelow="4"/);
    expect(paragraphs[1]).not.toMatch(/FirstLineIndent|SpaceAbove/);
  });

  it('maddenin ikinci satırı yeni madde olmaz', async () => {
    const xml = await written('<ul><li>Bir<br>İki</li><li>Üç</li></ul>');
    expect(xml.match(/Bulleted="true"/g)).toHaveLength(2);
    expect(xml.match(/<paragraph /g)).toHaveLength(3);
  });

  it('paragrafın sonundaki iki satır sonu boş satır açmaz', async () => {
    const html = await render(
      'Bir\n\n',
      '<paragraph><content startOffset="0" length="3" /><content startOffset="3" length="1" /><content startOffset="4" length="1" /></paragraph>',
    );
    expect(html).toContain('Bir');
    expect(html).not.toContain('<br');
  });
});

describe('hücredeki tablo', () => {
  const cell = (text: string) => `<td>${text}</td>`;
  const nested =
    `<table><tr>${cell('<p>Baş</p><table><tr><td><p>İç bir</p></td><td><p>İç iki</p></td></tr></table><p>Son</p>')}` +
    `${cell('<p>Yan</p>')}</tr></table>`;

  it('hücrenin içinde, sırasıyla yazılır', async () => {
    const xml = await written(nested);
    expect(xml.match(/<table /g)).toHaveLength(2);
    expect(xml).toMatch(
      /<cell>\s*<paragraph[\s\S]*?<\/paragraph>\s*<table [\s\S]*?<\/table>\s*<paragraph/,
    );
    expect(xml.match(/<row /g)).toHaveLength(2);
    expect(xml).toMatch(/columnCount="2"[^>]*>[\s\S]*columnCount="2"/);
  });

  it('açılırken yazısı ve yeri korunur', async () => {
    const html = renderUdfHtml(await parseUdf(await convertHtmlToUdfBytes(nested)));
    const text = html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ');
    expect(text.replace(/\s+/g, ' ').trim()).toBe('Baş İç bir İç iki Son Yan');
    expect(html).toMatch(/<td[^>]*><p[\s\S]*?<table[\s\S]*?<\/table><p/);
  });
});
