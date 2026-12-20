import { convertHtmlToUdfBytes } from '../src/adapters/browser';
import type {
  UDFFooter,
  UDFHeader,
  UDFParagraph,
  UDFTable,
} from '../src/models/UDFElements';
import { parseUdf } from '../src/parsers/UDFParser';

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

  it('keeps letterhead table (<header><table>) as a body table', async () => {
    const bytes = await convertHtmlToUdfBytes(
      '<header><table><tr><td><p>ANTET</p></td></tr></table></header><p>Gövde metni</p>',
    );
    const doc = await parseUdf(bytes);
    const table = doc.elements.find((item) => item.type === 'table') as
      | UDFTable
      | undefined;
    expect(table).toBeTruthy();
    const tableText = table!.rows
      .flatMap((row) => row.cells)
      .map((cell) => paragraphTexts(doc.content, cell.paragraphs ?? []))
      .join(' ');
    expect(tableText).toContain('ANTET');
  });
});
