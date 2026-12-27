import JSZip from 'jszip';
import { convertHtmlToUdfBytes } from '../src/adapters/browser';
import type {
  UDFFooter,
  UDFHeader,
  UDFParagraph,
  UDFTable,
} from '../src/models/UDFElements';
import { parseUdf, renderUdfDecorations, renderUdfHtml } from '../src/parsers/UDFParser';

function paragraphTexts(
  content: string,
  paragraphs: UDFParagraph[],
): string {
  return paragraphs
    .map((paragraph) =>
      (paragraph.contents ?? [])
        .map((item) => content.slice(item.startOffset, item.startOffset + item.length))
        .join(''),
    )
    .join('\n');
}

describe('header/footer nested blocks', () => {
  it('keeps <header><p>/<footer><p> text in header/footer, not in body', async () => {
    const bytes = await convertHtmlToUdfBytes(
      '<header><p>ÜST BİLGİ</p></header><p>Gövde metni</p><footer><p><a href="https://saruapp.tech/mediation">SARU Arabuluculuk</a></p></footer>',
    );
    const doc = await parseUdf(bytes);
    const header = doc.elements.find((item) => item.type === 'header') as
      | UDFHeader
      | undefined;
    const footer = doc.elements.find((item) => item.type === 'footer') as
      | UDFFooter
      | undefined;
    expect(header).toBeTruthy();
    expect(footer).toBeTruthy();
    expect(paragraphTexts(doc.content, header!.paragraphs)).toContain(
      'ÜST BİLGİ',
    );
    expect(paragraphTexts(doc.content, footer!.paragraphs)).toContain(
      'SARU Arabuluculuk',
    );

    const bodyText = doc.elements
      .filter((item) => item.type !== 'header' && item.type !== 'footer')
      .map((item) =>
        item.type === 'paragraph'
          ? paragraphTexts(doc.content, [item])
          : item.type === 'table'
            ? (item as UDFTable).rows
                .flatMap((row) => row.cells)
                .map((cell) =>
                  paragraphTexts(doc.content, cell.paragraphs ?? []),
                )
                .join(' ')
            : '',
      )
      .join('\n');
    expect(bodyText).toContain('Gövde metni');
    expect(bodyText).not.toContain('ÜST BİLGİ');
    expect(bodyText).not.toContain('SARU Arabuluculuk');
  });

  it('renderUdfDecorations başlık/altlığı Chromium şablonu olarak döner; flow gövdesinden çıkarılabilir', async () => {
    const bytes = await convertHtmlToUdfBytes(
      '<header><p>ÜST BİLGİ</p></header><p>Gövde metni</p><footer><p>ALT BİLGİ</p></footer>',
    );
    const doc = await parseUdf(bytes);

    const decorations = renderUdfDecorations(doc);
    expect(decorations.headerHtml).toContain('ÜST BİLGİ');
    expect(decorations.headerHtml).not.toContain('Gövde metni');
    expect(decorations.footerHtml).toContain('ALT BİLGİ');
    expect(decorations.footerHtml).not.toContain('Gövde metni');

    // Varsayılan flow: üst/alt bilgi gövdede kalır.
    const inline = renderUdfHtml(doc, { layout: 'flow' });
    expect(inline).toContain('ÜST BİLGİ');
    expect(inline).toContain('ALT BİLGİ');

    // PDF: şablonlarla her sayfada basılır; gövdede tekrarlanmaz.
    const separated = renderUdfHtml(doc, {
      layout: 'flow',
      omitDecorations: true,
    });
    expect(separated).toContain('Gövde metni');
    expect(separated).not.toContain('ÜST BİLGİ');
    expect(separated).not.toContain('ALT BİLGİ');
  });

  it('üst/alt bilgi yoksa şablonlar boş döner', async () => {
    const bytes = await convertHtmlToUdfBytes('<p>Yalnız gövde</p>');
    const decorations = renderUdfDecorations(await parseUdf(bytes));
    expect(decorations).toEqual({ headerHtml: '', footerHtml: '' });
  });

  it('keeps letterhead table (<header><table>) inside the header (docs/UDF_EDITOR.md §15)', async () => {
    const bytes = await convertHtmlToUdfBytes(
      '<header><table><tr><td><p>ANTET</p></td></tr></table></header><p>Gövde metni</p>',
    );
    const doc = await parseUdf(bytes);
    const header = doc.elements.find((item) => item.type === 'header') as
      | UDFHeader
      | undefined;
    const table = header?.blocks?.find((item) => item.type === 'table') as
      | UDFTable
      | undefined;
    expect(table).toBeTruthy();
    expect(doc.elements.some((item) => item.type === 'table')).toBe(false);
    const tableText = table!.rows
      .flatMap((row) => row.cells)
      .map((cell) => paragraphTexts(doc.content, cell.paragraphs ?? []))
      .join(' ');
    expect(tableText).toContain('ANTET');
  });
});

describe('footer pageNumberSpec passthrough (SPEC §9.4)', () => {
  it('HTML data-page-number-spec → UDF pageNumber-spec → render round-trip', async () => {
    const bytes = await convertHtmlToUdfBytes(
      '<p>Gövde</p><footer data-page-number-spec="BSP32_2088"><p>Alt bilgi</p></footer>',
    );
    const doc = await parseUdf(bytes);
    const footer = doc.elements.find((item) => item.type === 'footer') as
      | UDFFooter
      | undefined;
    expect(footer).toBeTruthy();
    expect(footer!.pageNumberSpec).toBe('BSP32_2088');

    const xml = await (await JSZip.loadAsync(bytes)).file('content.xml')!.async('string');
    expect(xml).toContain('pageNumber-spec="BSP32_2088"');

    const rendered = renderUdfHtml(doc, { layout: 'flow' });
    expect(rendered).toContain('data-page-number-spec="BSP32_2088"');
    expect(renderUdfDecorations(doc).footerHtml).toContain(
      'data-page-number-spec="BSP32_2088"',
    );
  });

  it('attribute yoksa pageNumber-spec yazılmaz', async () => {
    const bytes = await convertHtmlToUdfBytes('<footer><p>Alt bilgi</p></footer>');
    const doc = await parseUdf(bytes);
    const footer = doc.elements.find((item) => item.type === 'footer') as
      | UDFFooter
      | undefined;
    expect(footer?.pageNumberSpec).toBeUndefined();

    const xml = await (await JSZip.loadAsync(bytes)).file('content.xml')!.async('string');
    expect(xml).not.toContain('pageNumber-spec');
    expect(renderUdfHtml(doc, { layout: 'flow' })).not.toContain('data-page-number-spec');
  });
});
