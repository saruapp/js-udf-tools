/**
 * Tablo düzeni: UYAP'ın satır ağırlıkları ile HTML'in ortak sütunları arasında
 * çeviri (UDF_EDITOR.md §24).
 *
 * UYAP'ta sütun yoktur. Her satır tablonun enini kendi hücreleri arasında
 * böler: ağırlıkları satırın `columnSpans`'ı, o yoksa tablonunkidir; ağırlıktan
 * az hücre varsa yalnız ilk hücreler kadarı sayılır. Birleşik satır, hücresi
 * az olan satırdır. `colspan`, `rowspan` ve satır yüksekliği okunmaz.
 */
import { parse, type HTMLElement } from 'node-html-parser';
import type { UDFTable } from '../models/UDFElements';

/** Kenarlıklı hücrede yazının çizgiye uzaklığı; UYAP eklediği tabloya bunu yazar. */
export const CELL_INDENT_PT = { left: 3, right: 1 } as const;

/** Hücre çizgisi: yer kaplamaz, satır UYAP'taki gibi yazı yüksekliğindedir. */
export const CELL_LINE_CSS = 'outline: 1px solid #000; outline-offset: -0.5px; border: 0';

const BORDERLESS = [
  'border:none',
  'border: none',
  'border:0',
  'border: 0',
  'border-style: none',
].flatMap((value) => [
  `table[style*="${value}"] > * > tr > *`,
  `td[style*="${value}"]`,
  `th[style*="${value}"]`,
]);

/** Tablonun UYAP'taki görünümü; ekran, önizleme ve PDF aynı kuralı kullanır. */
export const TABLE_CSS = [
  'table { border-collapse: collapse; table-layout: fixed; width: 100%; margin: 0; }',
  `td, th { ${CELL_LINE_CSS}; padding: 0 ${CELL_INDENT_PT.right}pt 0 ${CELL_INDENT_PT.left}pt; vertical-align: top; overflow-wrap: anywhere; word-break: normal; }`,
  'td, th { padding-top: 0 !important; padding-bottom: 0 !important; }',
  `${BORDERLESS.join(', ')} { outline: none; padding: 0; }`,
  // UYAP alt bilgideki tablonun çizgisini çizmez (üst bilgidekini çizer).
  'footer td, footer th { outline: none !important; }',
].join('\n');

/** Word'e çevrilirken aynı tablonun kuralı: Word çizgiyi yalnız `border`'dan okur. */
export const DOCX_TABLE_CSS = [
  'table { border-collapse: collapse; width: 100%; }',
  'td, th { border: 1px solid #000; padding: 0 1pt 0 3pt; overflow-wrap: anywhere; word-break: normal; }',
].join('\n');

/** Sütun sınırları aynı sayılacak en büyük fark (tablo eninin oranı). */
const EDGE_TOLERANCE = 0.004;

export interface GridCell {
  /** Hücrenin satır içindeki sırası. */
  index: number;
  /** İlk ortak sütunu. */
  start: number;
  span: number;
  /** Tablo enine oranı. */
  width: number;
  rowspan: number;
}

export interface TableGrid {
  /** Ortak sütunların tablo enine oranları. */
  columns: number[];
  rows: GridCell[][];
}

/** Sütun sınırının kaymasına izin verilen en büyük uzaklık (punto). */
const WEIGHT_TOLERANCE_PT = 0.05;

/**
 * Sütun enleri (punto) → UYAP'ın tam sayı `columnSpans` ağırlıkları. UYAP ağırlığı
 * tablonun enine böler; puntoya yuvarlamak dar hücrede satırı başka yerden
 * böldürebilir. Toplamı tablo enine en yakın olan, sınırları kaydırmayan ağırlıklar
 * seçilir; "50,200,150" ile açılan tablo yine "50,200,150" yazılır.
 */
export function columnWeights(widths: number[]): number[] {
  const width = widths.reduce((sum, value) => sum + value, 0);
  const natural = Math.max(widths.length, Math.round(width));
  let best = { shift: Infinity, weights: widths.map(() => 1) };
  for (let step = 0; step <= natural * 4; step += 1) {
    for (const total of step ? [natural - step, natural + step] : [natural]) {
      if (total < widths.length) continue;
      const weights = widths.map((value) => Math.max(1, Math.round((value / width) * total)));
      const sum = weights.reduce((all, value) => all + value, 0);
      let edge = 0;
      let kept = 0;
      let shift = 0;
      weights.forEach((weight, index) => {
        edge += widths[index];
        kept += (weight / sum) * width;
        shift = Math.max(shift, Math.abs(edge - kept));
      });
      if (shift < WEIGHT_TOLERANCE_PT) return weights;
      if (shift < best.shift) best = { shift, weights };
    }
  }
  return best.weights;
}

const weightsOf = (spans?: string): number[] =>
  (spans ?? '')
    .split(',')
    .map(Number)
    .filter((weight) => Number.isFinite(weight) && weight > 0);

/** Dosyada `colspan`/`rowspan` ile yazılmış, satır ağırlığı olmayan eski tablo. */
function legacyGrid(table: UDFTable): TableGrid | null {
  if (table.rows.some((row) => row.columnSpans)) return null;
  const spans = table.rows.flatMap((row) => row.cells);
  if (!spans.some((cell) => (cell.colspan ?? 1) > 1 || (cell.rowspan ?? 1) > 1)) return null;

  const open: number[] = [];
  let count = 0;
  const placed = table.rows.map((row) => {
    let column = 0;
    const starts = row.cells.map((cell) => {
      while (open[column] > 0) column += 1;
      const start = column;
      for (let step = 0; step < (cell.colspan ?? 1); step += 1) {
        open[column] = cell.rowspan ?? 1;
        column += 1;
      }
      count = Math.max(count, column);
      return start;
    });
    for (let index = 0; index < open.length; index += 1) {
      open[index] = Math.max(0, (open[index] ?? 0) - 1);
    }
    return starts;
  });
  const weights = weightsOf(table.columnSpans);
  const known = weights.length === count ? weights : Array<number>(count).fill(1);
  const total = known.reduce((sum, weight) => sum + weight, 0);
  const columns = known.map((weight) => weight / total);
  return {
    columns,
    rows: table.rows.map((row, rowIndex) =>
      row.cells.map((cell, index) => {
        const start = placed[rowIndex][index];
        const span = cell.colspan ?? 1;
        return {
          index,
          start,
          span,
          width: columns.slice(start, start + span).reduce((sum, width) => sum + width, 0),
          rowspan: cell.rowspan ?? 1,
        };
      }),
    ),
  };
}

/** Her satırın hücre sınırları (0–1), UYAP'ın böldüğü yerlerden. */
function rowEdges(table: UDFTable): number[][] {
  return table.rows.map((row) => {
    const weights = weightsOf(row.columnSpans ?? table.columnSpans).slice(0, row.cells.length);
    const known = weights.length === row.cells.length ? weights : row.cells.map(() => 1);
    const total = known.reduce((sum, weight) => sum + weight, 0);
    let sum = 0;
    return known.map((weight) => (sum += weight) / total);
  });
}

/**
 * UDF tablosu → ortak sütunlar ve hücre genişlemeleri. `isEmpty` aşağı doğru
 * birleşik hücrenin altındaki boş hücreleri tanır; onlar HTML'de yazılmaz.
 */
export function tableGrid(
  table: UDFTable,
  isEmpty: (rowIndex: number, cellIndex: number) => boolean,
): TableGrid {
  const legacy = legacyGrid(table);
  if (legacy) return legacy;

  const edges = rowEdges(table);
  const bounds = [0];
  for (const edge of edges.flat().sort((a, b) => a - b)) {
    if (edge - bounds[bounds.length - 1] > EDGE_TOLERANCE) bounds.push(edge);
  }
  const boundOf = (edge: number): number =>
    bounds.reduce(
      (best, bound, index) =>
        Math.abs(bound - edge) < Math.abs(bounds[best] - edge) ? index : best,
      0,
    );
  const rows = edges.map((row) => {
    let start = 0;
    return row.map((edge, index) => {
      const end = Math.max(boundOf(edge), start + 1);
      const cell = {
        index,
        start,
        span: end - start,
        width: edge - (index ? row[index - 1] : 0),
        rowspan: 1,
      };
      start = end;
      return cell;
    });
  });

  const hidden = new Set<string>();
  table.rows.forEach((row, rowIndex) => {
    row.cells.forEach((cell, index) => {
      if (hidden.has(`${rowIndex}:${index}`)) return;
      const own = rows[rowIndex][index];
      while (own.rowspan < (cell.rowspan ?? 1)) {
        const below = rowIndex + own.rowspan;
        const match = rows[below]?.find(
          (other) => other.start === own.start && other.span === own.span,
        );
        if (!match || !isEmpty(below, match.index)) break;
        hidden.add(`${below}:${match.index}`);
        own.rowspan += 1;
      }
    });
  });

  return {
    columns: bounds.slice(1).map((bound, index) => bound - bounds[index]),
    rows: rows.map((row, rowIndex) =>
      row.filter((cell) => !hidden.has(`${rowIndex}:${cell.index}`)),
    ),
  };
}

const spanOf = (cell: HTMLElement, name: 'colspan' | 'rowspan'): number =>
  Math.max(1, parseInt(cell.getAttribute(name) ?? '1', 10) || 1);

/**
 * Aşağı doğru birleşik hücrenin altına boş hücre koyar. UYAP `rowspan`'ı
 * okumaz; boş hücre konmazsa alttaki satırın hücreleri sola kayar.
 */
export function fillRowSpans(html: string): string {
  if (!/\browspan\s*=/i.test(html)) return html;
  const root = parse(html);
  for (const table of root.querySelectorAll('table')) {
    const rows = table.querySelectorAll('tr').filter((row) => row.closest('table') === table);
    const open: Array<{ left: number; span: number }> = [];
    for (const row of rows) {
      const cells = row.childNodes.filter((node): node is HTMLElement =>
        /^t[dh]$/i.test((node as HTMLElement).tagName ?? ''),
      );
      let column = 0;
      let content = '';
      let filled = false;
      const fill = (): void => {
        while (open[column]?.left > 0) {
          const { span } = open[column];
          content += `<td${span > 1 ? ` colspan="${span}"` : ''}><p></p></td>`;
          filled = true;
          for (let step = 0; step < span; step += 1) open[column + step].left -= 1;
          column += span;
        }
      };
      for (const cell of cells) {
        fill();
        const span = spanOf(cell, 'colspan');
        for (let step = 0; step < span; step += 1) {
          open[column + step] = { left: spanOf(cell, 'rowspan') - 1, span };
        }
        column += span;
        content += cell.outerHTML;
      }
      fill();
      if (filled) row.set_content(content);
    }
  }
  return root.toString();
}
