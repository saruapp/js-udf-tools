// shared/udf-converter/builders/ElementsBuilder.ts
import { HTMLElement } from 'node-html-parser';
import {
  UDFCell,
  UDFContentReference,
  UDFDecorationBlock,
  UDFElement,
  UDFFooter,
  UDFHeader,
  UDFImage,
  UDFParagraph,
  UDFRow,
  UDFTable,
} from '../models/UDFElements';
import { ContentBuildResult, TextPiece } from './ContentBuilder';
import { StylesBuilder } from './StylesBuilder';
import { A4_WIDTH_PT, CM_TO_PT } from '../formats/margins';
import { imageDataOf } from '../utils/image-source';
import { isPageBreakElement } from '../utils/domUtils';
import { shiftTabStops } from '../parsers/tab-stops';
import { LIST_INDENT_PT } from '../utils/list-types';
import { fitImage } from '../utils/image-fit';
import { CELL_INDENT_PT, columnWeights } from '../utils/table-grid';
import { parsePageNumber } from '../utils/page-number';

export class ElementsBuilder {
  private stylesBuilder: StylesBuilder;
  private computedStyles: Map<HTMLElement, Record<string, string>>;
  private allPieces: TextPiece[] = [];
  private blockElements: HTMLElement[] = [];
  private blockTextPieces: Map<HTMLElement, TextPiece[]> = new Map();
  private listIdCounter = 0;
  private listMeta = new Map<HTMLElement, ReturnType<ElementsBuilder['getListMeta']>>();
  private breakOffsets: Map<HTMLElement, number> = new Map();
  /** Tablo sütun genişlikleri için sayfa içerik genişliği (A4 eksi sol/sağ marj, pt). */
  private contentWidthPt = A4_WIDTH_PT;

  constructor(stylesBuilder: StylesBuilder) {
    this.stylesBuilder = stylesBuilder;
    this.computedStyles = new Map();
    this.allPieces = [];
  }

  /**
   * ContentBuilder çıktısını kullanarak UDF elemanlarını oluşturur.
   * @param contentResult - ContentBuilder'ın ürettiği fullText ve blok metin parçaları
   * @param computedStyles - her element için hesaplanmış stiller
   * @returns UDF elemanları dizisi
   */
  build(
    contentResult: ContentBuildResult,
    computedStyles: Map<HTMLElement, Record<string, string>>,
    margins: { left?: number; right?: number } = {},
    pageWidthPt = A4_WIDTH_PT,
  ): UDFElement[] {
    this.computedStyles = computedStyles;
    // UYAP yazı alanının enini yukarı yuvarlar; tablo ve resim bu ene yayılır.
    this.contentWidthPt = Math.max(
      1,
      Math.ceil(pageWidthPt - (margins.left ?? 0) - (margins.right ?? 0)),
    );
    const elements: UDFElement[] = [];
    const { blockElements, blockTextPieces } = contentResult;
    this.blockElements = blockElements;
    this.blockTextPieces = blockTextPieces;
    this.breakOffsets = contentResult.breakOffsets;

    for (const pieces of contentResult.blockTextPieces.values()) {
      this.allPieces.push(...pieces);
    }

    const validBlocks = blockElements.filter((block) => {
      const pieces = blockTextPieces.get(block) || [];
      const tag = block.tagName?.toLowerCase();

      // Root elementi ele (tag'i olmayan)
      if (!tag) return false;

      // Sayfa sonu işareti (boş div olabilir; metin şartı aranmaz).
      if (this.isPageBreak(block)) return true;

      // Üstbilgi/altbilgi kendisi her zaman tutulur.
      if (tag === 'header') return true;
      if (tag === 'footer') return true;

      // Üstbilgi/altbilgi içindeki bloklar (paragraf, resim, antet tablosu)
      // ayrı gövde elemanı olmaz; `createHeader`/`createFooter` içinde toplanır.
      if (this.isInsideDecoration(block)) return false;

      // ⭐ ÖZEL ELEMENTLER (her zaman tut)
      // Hücredeki tablo o hücrenin içeriğidir (`createTable`).
      if (tag === 'table') return !this.isInsideTable(block);
      // Tablo içindeki img'ler createTable tarafından ele alınır
      if (tag === 'img') return !this.isInsideTable(block);

      // Tablo içindeki paragraflar createTable'de hücrelere yazılır; tablo
      // dışı blok olarak ayrıca eklenmez (metin tablonun altında tekrar etmez).
      if (this.isInsideTable(block)) return false;

      // Kapsayıcıları ele
      if (tag === 'ul' || tag === 'ol') return false;

      // Sadece metin içeren blokları al
      return pieces.length > 0;
    });

    for (const block of validBlocks) {
      const pieces = blockTextPieces.get(block) || [];
      const tag = block.tagName?.toLowerCase();

      // `page-break-before: always` → gerçek <page-break/>; metin varsa
      // ardından normal blok olarak devam eder.
      if (this.isPageBreak(block)) {
        const startOffset = this.breakOffsets.get(block);
        if (startOffset !== undefined) {
          elements.push({
            type: 'page-break',
            paragraphs: [
              { type: 'paragraph', alignment: 3, contents: [{ startOffset, length: 1 }] },
            ],
          });
        }
        if (pieces.length === 0) continue;
      }

      // ⭐ HEADER
      if (tag === 'header') {
        elements.push(this.createHeader(block));
      }
      // ⭐ FOOTER
      else if (tag === 'footer') {
        elements.push(this.createFooter(block));
      }
      // ⭐ TABLO
      else if (tag === 'table') {
        elements.push(this.createTable(block));
      }
      // Paragraf, başlık, liste maddesi, çıplak resim ve diğer bloklar
      else if (pieces.length > 0) {
        elements.push(...this.createTextBlocks(block, pieces));
      }
    }

    return this.decorationsAtEnds(elements);
  }

  /**
   * Üst bilgiyi belgenin başına, alt bilgiyi sonuna alır.
   *
   * UYAP bunları her sayfada yineler; araya yazılanı ise yerinde boş bir satır
   * olarak gösterir.
   */
  private decorationsAtEnds(elements: UDFElement[]): UDFElement[] {
    const headers = elements.filter((element) => element.type === 'header');
    const footers = elements.filter((element) => element.type === 'footer');
    if (headers.length + footers.length === 0) return elements;
    const body = elements.filter(
      (element) => element.type !== 'header' && element.type !== 'footer',
    );
    return [...headers, ...body, ...footers];
  }

  /**
   * Metin taşıyan blok → paragraflar.
   *
   * UYAP paragrafın içindeki satır sonunu göstermez, iki yanındaki kelimeleri
   * bitiştirir. Bu yüzden `<br>` ile ayrılan her satır ayrı paragraf yazılır;
   * paragraf boşluğu ilk satırın üstünde ve son satırın altında kalır.
   */
  private createTextBlocks(block: HTMLElement, pieces: TextPiece[]): UDFParagraph[] {
    const lines: TextPiece[][] = [[]];
    pieces.forEach((piece, index) => {
      lines[lines.length - 1].push(piece);
      // Bloğun sonundaki `<br>` tarayıcıda da yeni satır açmaz.
      if (piece.isBreak && index < pieces.length - 2) lines.push([]);
    });
    const last = lines.length - 1;
    return lines.map((line, index) => {
      const paragraph = this.createTextBlock(block, line, index > 0);
      if (index > 0) {
        paragraph.leftIndent = (paragraph.leftIndent ?? 0) + (paragraph.hanging ?? 0);
        paragraph.firstLineIndent = 0;
        paragraph.hanging = undefined;
        paragraph.spaceBefore = 0;
      }
      if (index < last) paragraph.spaceAfter = 0;
      return paragraph;
    });
  }

  /** Metin taşıyan blok → paragraf (liste maddesi ve çıplak resim dahil). */
  private createTextBlock(
    block: HTMLElement,
    pieces: TextPiece[],
    isContinuation = false,
  ): UDFParagraph {
    const tag = block.tagName?.toLowerCase();
    if (tag === 'img') return this.createImageParagraph(block, pieces);
    const item = this.listItemOf(block);
    const list = item?.parentNode;
    const listTag = list?.tagName?.toLowerCase();
    if (!item || !list || (listTag !== 'ul' && listTag !== 'ol')) {
      return this.createParagraph(block, pieces);
    }

    const listLevel = this.getListLevel(item);
    const paragraph = this.createParagraph(block, pieces, {
      // İşaret maddenin ilk paragrafındadır; sonrakiler aynı girintide sürer.
      ...(!isContinuation && this.isFirstBlockOf(block, item)
        ? {
            bulleted: listTag === 'ul',
            numbered: listTag === 'ol',
            listLevel,
            ...this.listMetaOf(list),
          }
        : {}),
    });
    // Liste girintisi düzeyden gelir. Maddenin kendi `margin-left`'i buna eklenir;
    // hesaplanmış stil üst listeninkini de taşıdığı için bildirimden okunur.
    paragraph.leftIndent =
      listLevel * LIST_INDENT_PT +
      this.ownLeftMargin(item) +
      (block === item ? 0 : this.ownLeftMargin(block));
    return paragraph;
  }

  /** Bloğun ait olduğu liste maddesi; arada tablo varsa liste sayılmaz. */
  private listItemOf(block: HTMLElement): HTMLElement | null {
    let current: HTMLElement | null = block;
    while (current) {
      const tag = current.tagName?.toLowerCase();
      if (tag === 'li') return current;
      if (tag === 'table' || tag === 'td' || tag === 'th') return null;
      current = current.parentNode;
    }
    return null;
  }

  private isFirstBlockOf(block: HTMLElement, item: HTMLElement): boolean {
    return (
      this.blockElements.find(
        (other) =>
          (this.blockTextPieces.get(other)?.length ?? 0) > 0 && this.listItemOf(other) === item,
      ) === block
    );
  }

  /** Satır içi `margin-left` (pt); eksi değer de olabilir. */
  private ownLeftMargin(el: HTMLElement): number {
    const declared = /(?:^|;)\s*margin-left\s*:\s*(-?)([^;]+)/i.exec(
      el.getAttribute('style') ?? '',
    );
    if (!declared) return 0;
    return (declared[1] ? -1 : 1) * this.getIndent(declared[2].trim());
  }

  /** Listenin bütün maddeleri aynı tür ve kimliği taşır. */
  private listMetaOf(list: HTMLElement): ReturnType<ElementsBuilder['getListMeta']> {
    let meta = this.listMeta.get(list);
    if (!meta) {
      meta = this.getListMeta(list);
      this.listMeta.set(list, meta);
    }
    return meta;
  }

  /**
   * Kapsayıcının (üst/alt bilgi, hücre) kendi blokları, belgedeki sırasıyla.
   * İç içe tablonun içeriği tabloya aittir, ayrıca eklenmez.
   */
  private createContainerBlocks(container: HTMLElement): UDFDecorationBlock[] {
    const blocks: UDFDecorationBlock[] = [];
    for (const block of this.blockElements) {
      if (this.nearestContainer(block, container) !== container) continue;
      const pieces = this.blockTextPieces.get(block) ?? [];
      if (block !== container && block.tagName?.toLowerCase() === 'table') {
        blocks.push(this.createTable(block));
      } else if (pieces.length > 0) {
        blocks.push(...this.createTextBlocks(block, pieces));
      }
    }
    return blocks;
  }

  /** `el`'den yukarı ilk tablo ya da `container`; `container` dışındaysa `null`. */
  private nearestContainer(el: HTMLElement, container: HTMLElement): HTMLElement | null {
    if (el === container) return container;
    let current: HTMLElement | null = el.parentNode;
    while (current) {
      if (current === container || current.tagName?.toLowerCase() === 'table') return current;
      current = current.parentNode;
    }
    return null;
  }

  private isPageBreak(el: HTMLElement): boolean {
    return isPageBreakElement(el, this.computedStyles);
  }

  /**
   * Paragraf oluşturur
   */
  private createParagraph(
    el: HTMLElement,
    pieces: TextPiece[],
    options?: {
      bulleted?: boolean;
      numbered?: boolean;
      listLevel?: number;
      bulletType?: string;
      numberType?: string;
      listId?: number;
      numberSetted?: number;
    },
  ): UDFParagraph {
    const styles = this.computedStyles.get(el) || {};
    const alignment = this.getAlignment(styles['text-align']);
    const leftIndent = this.getIndent(styles['margin-left']);
    const rightIndent = this.getIndent(styles['margin-right']);
    const firstLineIndent = this.getTextIndent(styles['text-indent']);
    const spaceBefore = this.getSpacing(styles['margin-top']);
    const spaceAfter = this.getSpacing(styles['margin-bottom']);
    const lineSpacing = this.getLineSpacing(styles['line-height']);

    const contents = pieces.map((p) => {
      // Sekme karakteri stil taşımaz; UDF'de `<tab/>` elemanı olur.
      if (p.isTab) {
        return { startOffset: p.startOffset, length: 1, isTab: true };
      }
      if (p.image) return this.imageReference(p);
      const pieceStyles = this.computedStyles.get(p.element) || {};
      const vertical = this.getVerticalAlign(p.element ?? el);
      return {
        startOffset: p.startOffset,
        length: p.length,
        family: this.getFontFamily(pieceStyles['font-family']),
        size: this.parseFontSize(pieceStyles['font-size']),
        bold: pieceStyles['font-weight'] === 'bold' || pieceStyles['font-weight'] === '700',
        italic: pieceStyles['font-style'] === 'italic',
        underline: pieceStyles['text-decoration']?.includes('underline'),
        strikethrough: pieceStyles['text-decoration']?.includes('line-through'),
        subscript: vertical === 'sub' ? true : undefined,
        superscript: vertical === 'super' ? true : undefined,
        foreground: this.getColorInt(pieceStyles['color']),
        background: this.getHighlight(p.element, el),
      };
    });
    this.matchNeighbourFont(pieces, contents);

    const isListItem = this.listItemOf(el) !== null;
    const indent = isListItem
      ? { leftIndent, firstLineIndent }
      : this.splitHangingIndent(leftIndent, firstLineIndent);
    const tabStops = this.getTabStops(el.getAttribute('data-tab-stops') || styles['tab-stops']);

    return {
      type: 'paragraph',
      alignment,
      ...indent,
      rightIndent,
      spaceBefore,
      spaceAfter,
      lineSpacing,
      bulleted: options?.bulleted,
      numbered: options?.numbered,
      bulletType: options?.bulletType,
      numberType: options?.numberType,
      listId: options?.listId,
      numberSetted: options?.numberSetted,
      listLevel: options?.listLevel,
      // Durak HTML'de metin alanından, UYAP'ta paragrafın girintisinden ölçülür.
      tabStops:
        tabStops && !isListItem ? shiftTabStops(tabStops, -(indent.leftIndent ?? 0)) : tabStops,
      contents,
    };
  }

  /**
   * Geri çekilmiş ilk satır (`text-indent` eksi) UYAP'ın asılı girintisidir:
   * `LeftIndent` ilk satırın yeri, `Hanging` devam satırlarının farkı. İlk satır
   * kenar boşluğuna taşıyorsa UYAP bunu yalnız `FirstLineIndent` ile gösterir.
   */
  private splitHangingIndent(
    marginLeft: number,
    textIndent: number,
  ): Pick<UDFParagraph, 'leftIndent' | 'firstLineIndent' | 'hanging'> {
    const first = Math.round((marginLeft + textIndent) * 1e4) / 1e4;
    if (textIndent >= 0 || first < 0) {
      return { leftIndent: marginLeft, firstLineIndent: textIndent };
    }
    return { leftIndent: first, firstLineIndent: 0, hanging: -textIndent };
  }

  /** `text-indent`; asılı girintide eksidir. */
  private getTextIndent(value?: string): number {
    const text = value?.trim();
    return text?.startsWith('-') ? -this.getIndent(text.slice(1)) : this.getIndent(text);
  }

  /**
   * Sekme ile paragraf sonu yanındaki yazının yazı tipini ve boyunu alır: UYAP
   * satırı içindeki en büyük karaktere göre açar, 12 puntoluk sekme 11 puntoluk
   * satırı yükseltir. Yazısı olmayan paragrafta ikisi de paragrafın kendi boyudur.
   */
  private matchNeighbourFont(pieces: TextPiece[], contents: UDFContentReference[]): void {
    const isText = (index: number) =>
      !pieces[index].isTab && !pieces[index].image && pieces[index].text !== '\n';
    let font = contents.find((_, index) => isText(index)) ?? contents[contents.length - 1];
    contents.forEach((content, index) => {
      if (isText(index)) font = content;
      // Belgenin varsayılan yazısı sekmede ayrıca yazılmaz.
      else if (pieces[index].isTab && font?.size === 12 && font.family === 'Times New Roman')
        return;
      else if (font && (pieces[index].isTab || index === contents.length - 1)) {
        content.family = font.family;
        content.size = font.size;
      }
    });
  }

  /**
   * CSS `tab-stops` değerini UDF `TabSet` biçimine çevirir.
   * `105pt` → `105.0:0:0`; `36pt 105pt` → `36.0:0:0,105.0:0:0`. Birimsiz sayı
   * pt'dir; `69.0:2:0` üçlüsünün hizası ve dolgusu değişmez.
   */
  private getTabStops(value?: string): string | undefined {
    if (!value) return undefined;
    const stops = value
      .split(/[\s,]+/)
      .map((token) => {
        const triple = /^(\d+(?:\.\d+)?):(\d+)(?::(\d+))?$/.exec(token);
        if (triple) {
          return { pt: parseFloat(triple[1]), text: `${triple[1]}:${triple[2]}:${triple[3] ?? 0}` };
        }
        const pt = this.getIndent(/^[\d.]+$/.test(token) ? `${token}pt` : token);
        return { pt, text: `${pt.toFixed(1)}:0:0` };
      })
      .filter((stop) => stop.pt > 0)
      .sort((a, b) => a.pt - b.pt);
    return stops.length > 0 ? stops.map((stop) => stop.text).join(',') : undefined;
  }

  /**
   * Tablo oluşturur
   */
  /**
   * Tablo oluşturur
   */
  private createTable(el: HTMLElement): UDFTable {
    const rows: UDFRow[] = [];
    const tableRows = this.ownDescendants(el, 'tr');
    const columnCount = this.getColumnCount(el);
    const columnSpans = this.getColumnSpans(el, columnCount);
    const weights = columnSpans.split(',').map(Number);
    const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
    const outerWidth = this.contentWidthPt;
    const bordered = this.hasCellLines(el);
    // Birleşik hücre varsa UYAP her satıra kendi ağırlıklarını yazar.
    const merged = tableRows.some(
      (row) => this.ownDescendants(row, 'td, th').length !== columnCount,
    );

    for (const rowEl of tableRows) {
      const cells: UDFCell[] = [];
      const cellEls = this.ownDescendants(rowEl, 'td, th');
      const spans: number[] = [];
      let column = 0;

      for (const cellEl of cellEls) {
        // Hücredeki tablo sayfanın değil hücrenin enine yayılır.
        const span = this.colspanOf(cellEl);
        const weight = weights.slice(column, column + span).reduce((sum, w) => sum + w, 0);
        const width = (outerWidth * weight) / totalWeight;
        const indent = this.cellIndent(cellEl, bordered);
        this.contentWidthPt = width ? Math.max(1, width - indent.left - indent.right) : outerWidth;
        spans.push(weight);
        column += span;

        const cellPieces = this.allPieces.filter((p) => {
          let current = p.ownerElement;
          while (current) {
            if (current === cellEl) return true;
            current = current.parentNode;
          }
          return false;
        });

        // Hücredeki her satır kendi hizası ve biçimiyle ayrı paragraftır. UYAP boş
        // hücrede de en az bir paragraf bekler (<cell/> olmasın).
        const blocks = this.createContainerBlocks(cellEl);
        if (blocks.length === 0) blocks.push(this.createParagraph(cellEl, cellPieces));
        const paragraphs = blocks.filter(
          (block): block is UDFParagraph => block.type === 'paragraph',
        );

        for (const paragraph of paragraphs) {
          if (indent.left) paragraph.leftIndent = (paragraph.leftIndent ?? 0) + indent.left;
          if (indent.right) paragraph.rightIndent = (paragraph.rightIndent ?? 0) + indent.right;
        }

        const cellStyles = this.computedStyles.get(cellEl) || {};
        const colspan = cellEl.getAttribute('colspan');
        const rowspan = cellEl.getAttribute('rowspan');

        cells.push({
          colspan: colspan ? parseInt(colspan) : undefined,
          rowspan: rowspan && parseInt(rowspan) > 1 ? parseInt(rowspan) : undefined,
          fillColor: this.getColorInt(cellStyles['background-color']),
          paragraphs,
          ...(blocks.length > paragraphs.length ? { blocks } : {}),
        });
      }
      rows.push({ cells, ...(merged ? { columnSpans: spans.join(',') } : {}) });
    }
    this.contentWidthPt = outerWidth;

    const tableStyles = this.computedStyles.get(el) || {};

    return {
      type: 'table',
      columnCount,
      columnSpans,
      border: bordered ? 'borderCell' : 'borderNone',
      alignment: this.getAlignment(tableStyles['text-align']),
      rows,
    };
  }

  /**
   * Bir paragrafın içinde durmayan (çıplak) resmin paragrafı; hizasını
   * kapsayıcısından alır. UDF spec: <image> elemanı <paragraph> içinde olmalıdır.
   */
  private createImageParagraph(el: HTMLElement, pieces: TextPiece[]): UDFParagraph {
    const parentStyles = this.computedStyles.get(el.parentNode) || {};
    return {
      type: 'paragraph',
      alignment: this.getAlignment(parentStyles['text-align']),
      contents: pieces.map((piece) =>
        piece.image
          ? this.imageReference(piece)
          : {
              startOffset: piece.startOffset,
              length: piece.length,
              ...(piece.isTab ? { isTab: true as const } : {}),
            },
      ),
    };
  }

  /** Resim parçası → paragraf içeriğindeki resim. */
  private imageReference(piece: TextPiece): UDFContentReference {
    const position = { startOffset: piece.startOffset, length: piece.length };
    return { ...position, image: { ...this.extractImage(piece.element), ...position } };
  }

  /**
   * HTML <img> elementinden UDFImage çıkarır.
   * data:image URI ise base64 prefix'ini soyup sadece ham base64'ü alır.
   */
  private extractImage(el: HTMLElement): UDFImage {
    const src = el.getAttribute('src') || '';
    // Gömülemeyen resimler `UDFConverter`'da belgeden çıkarılmıştır.
    const imageData = imageDataOf(src) ?? '';

    // HTML `width`/`height` CSS px'dir; UDF nokta (pt, 72dpi) saklar.
    const widthAttr = el.getAttribute('width');
    const heightAttr = el.getAttribute('height');
    const pxToPt = (value: string | null | undefined): number | undefined => {
      const numeric = value ? Number.parseFloat(value) : Number.NaN;
      if (!Number.isFinite(numeric) || numeric <= 0) return undefined;
      return Math.round(((numeric * 72) / 96) * 100) / 100;
    };
    const alt = el.getAttribute('alt') || '';
    const styles = this.computedStyles.get(el) || {};
    let width = pxToPt(widthAttr);
    let height = pxToPt(heightAttr);
    // UYAP hücreden geniş resmi yandaki hücrelerin üstüne taşırır.
    if (width && height && el.closest('td, th')) {
      const cell = { width: this.contentWidthPt, height: Number.POSITIVE_INFINITY };
      const fitted = fitImage({ width, height }, cell);
      width = Math.round(fitted.width * 100) / 100;
      height = Math.round(fitted.height * 100) / 100;
    }

    return {
      type: 'image',
      imageData,
      width,
      height,
      family: 'Times New Roman',
      size: 10,
      alignment: this.getAlignment(styles['text-align']),
      description: alt,
    };
  }

  /**
   * Üstbilgi oluşturur: içindeki paragraf, resim ve antet tablosu
   * (`<header><table>`) belgedeki sırasıyla üstbilgide kalır.
   */
  private createHeader(el: HTMLElement): UDFHeader {
    const styles = this.computedStyles.get(el) || {};

    return {
      type: 'header',
      background: this.getColorInt(styles['background-color']),
      foreground: this.getColorInt(styles['color']),
      ...this.pageNumberOf(el),
      ...this.createDecorationContent(el),
    };
  }

  private pageNumberOf(el: HTMLElement): Pick<UDFHeader, 'pageNumber'> {
    const pageNumber = parsePageNumber(el.getAttribute('data-page-number'));
    return pageNumber ? { pageNumber } : {};
  }

  /** Footer oluşturur (içerik `createHeader` ile aynı yoldan toplanır). */
  private createFooter(el: HTMLElement): UDFFooter {
    const styles = this.computedStyles.get(el) || {};
    const { pageNumber } = this.pageNumberOf(el);
    const pageNumberSpec =
      pageNumber?.['pageNumber-spec'] ?? el.getAttribute('data-page-number-spec')?.trim();

    return {
      type: 'footer',
      background: this.getColorInt(styles['background-color']),
      foreground: this.getColorInt(styles['color']),
      ...(pageNumberSpec ? { pageNumberSpec } : {}),
      ...(pageNumber ? { pageNumber } : {}),
      ...this.createDecorationContent(el),
    };
  }

  /** Üst/alt bilgi içeriği; boşsa UYAP'ın beklediği tek boş paragraf. */
  private createDecorationContent(el: HTMLElement): Pick<UDFHeader, 'paragraphs' | 'blocks'> {
    const blocks = this.createContainerBlocks(el);
    if (blocks.length === 0) blocks.push(this.createParagraph(el, []));
    return {
      paragraphs: blocks.filter((block): block is UDFParagraph => block.type === 'paragraph'),
      blocks,
    };
  }

  /** Element üstbilgi/altbilgi içinde mi? (kendisi hariç atalarına bakar) */
  private isInsideDecoration(el: HTMLElement): boolean {
    let current: HTMLElement | null = el.parentNode;
    while (current) {
      const tag = current.tagName?.toLowerCase();
      if (tag === 'header' || tag === 'footer') return true;
      current = current.parentNode;
    }
    return false;
  }

  // ==================== YARDIMCI METODLAR ====================

  /**
   * Metin hizalamasını UDF alignment değerine çevirir
   */
  private getAlignment(textAlign?: string): number {
    const map: Record<string, number> = {
      left: 0,
      center: 1,
      right: 2,
      justify: 3,
    };
    return map[textAlign || 'left'] ?? 0;
  }

  /**
   * CSS indent değerini UDF indent değerine çevirir (punto)
   */
  private getIndent(value?: string): number {
    if (!value) return 0;
    const match = value.match(/^(\d*\.?\d+)(px|pt|cm|mm|in|em|rem)?$/);
    if (match) {
      const num = parseFloat(match[1]);
      const unit = match[2];
      if (unit === 'cm') return Math.round(num * CM_TO_PT * 100) / 100;
      if (unit === 'mm') return Math.round(num * CM_TO_PT * 10) / 100;
      if (unit === 'in') return num * 72;
      if (unit === 'px') return num * 0.75;
      if (unit === 'pt') return num;
      if (unit === 'em' || unit === 'rem') return num * 12;
    }
    return 0;
  }

  /**
   * CSS spacing değerini UDF spacing değerine çevirir
   */
  private getSpacing(value?: string): number {
    return this.getIndent(value);
  }

  /**
   * CSS line-height değerini UDF line spacing değerine çevirir
   */
  private getLineSpacing(value?: string): number {
    if (!value) return 1.0;
    if (value === 'normal') return 1.2;
    const match = value.match(/^(\d+(?:\.\d+)?)$/);
    if (match) return parseFloat(match[1]);
    return 1.0;
  }

  /** `<sub>` / `<sup>` (veya CSS vertical-align) tespiti. */
  private getVerticalAlign(el: HTMLElement): 'sub' | 'super' | null {
    let current: HTMLElement | null = el;
    for (let depth = 0; current && depth < 6; depth += 1) {
      const tag = current.tagName?.toLowerCase();
      if (tag === 'sub') return 'sub';
      if (tag === 'sup') return 'super';
      const styles = this.computedStyles.get(current) || {};
      const vertical = styles['vertical-align'];
      if (vertical === 'sub') return 'sub';
      if (vertical === 'super') return 'super';
      current = current.parentNode;
    }
    return null;
  }

  /** Liste kabının UDF tür/kimlik bilgisi. */
  private getListMeta(list: HTMLElement): {
    bulletType?: string;
    numberType?: string;
    listId: number;
    numberSetted?: number;
  } {
    const tag = list.tagName?.toLowerCase();
    const styles = this.computedStyles.get(list) || {};
    const declared =
      list.getAttribute('data-bullet-type') ?? list.getAttribute('data-number-type') ?? '';
    const bulletType =
      tag === 'ul'
        ? declared || this.bulletTypeFor(styles['list-style-type']) || 'BULLET_TYPE_ELLIPSE'
        : undefined;
    const numberType =
      tag === 'ol'
        ? declared || this.numberTypeFor(styles['list-style-type']) || 'NUMBER_TYPE_NUMBER_DOT'
        : undefined;
    const explicitId = Number(list.getAttribute('data-list-id'));
    const listId = Number.isFinite(explicitId) && explicitId > 0 ? explicitId : this.nextListId();
    const start = Number(list.getAttribute('start'));
    const numberSetted =
      tag === 'ol' && Number.isFinite(start) && start > 1 ? start - 1 : undefined;
    return { bulletType, numberType, listId, numberSetted };
  }

  private nextListId(): number {
    this.listIdCounter += 1;
    return this.listIdCounter;
  }

  private bulletTypeFor(value?: string): string | undefined {
    switch (value) {
      case 'square':
        return 'BULLET_TYPE_RECTANGLE';
      case 'circle':
      case 'disc':
        return 'BULLET_TYPE_ELLIPSE';
      case 'diamond':
        return 'BULLET_TYPE_DIAMOND';
      case 'arrow':
        return 'BULLET_TYPE_ARROW';
      case 'triangle':
        return 'BULLET_TYPE_TRIANGLE';
      case 'none':
        return undefined;
      default:
        return value ? 'BULLET_TYPE_ELLIPSE' : undefined;
    }
  }

  private numberTypeFor(value?: string): string | undefined {
    switch (value) {
      case 'upper-roman':
        return 'NUMBER_TYPE_ROMAN_BIG_DOT';
      case 'lower-roman':
        return 'NUMBER_TYPE_ROMAN_SMALL_DOT';
      case 'upper-alpha':
        return 'NUMBER_TYPE_CHAR_BIG_DOT';
      case 'lower-alpha':
        return 'NUMBER_TYPE_CHAR_SMALL_DOT';
      case 'decimal':
        return 'NUMBER_TYPE_NUMBER_DOT';
      default:
        return value ? 'NUMBER_TYPE_NUMBER_DOT' : undefined;
    }
  }

  /**
   * Liste seviyesini hesaplar (iç içe listeler için)
   */
  private getListLevel(el: HTMLElement): number {
    let level = 0;
    let parent = el.parentNode as HTMLElement | null;
    while (parent) {
      const tag = parent.tagName?.toLowerCase();
      if (tag === 'ul' || tag === 'ol') {
        level++;
      }
      parent = parent.parentNode;
    }
    return level;
  }

  /**
   * Yazının vurgu rengi. Hücrenin ya da kapsayıcının zemini vurgu değildir;
   * hesaplanmış stil onu da taşıdığı için kapsayıcınınkiyle aynıysa atlanır.
   */
  private getHighlight(el: HTMLElement, block: HTMLElement): number | undefined {
    const own = this.computedStyles.get(el)?.['background-color'];
    if (!own) return undefined;
    const tag = block.tagName?.toLowerCase();
    const container = tag === 'td' || tag === 'th' ? block : block.parentNode;
    if (own === this.computedStyles.get(container)?.['background-color']) return undefined;
    return this.getColorInt(own);
  }

  /**
   * Renk değerini UDF integer değerine çevirir
   */
  private getColorInt(color?: string): number | undefined {
    if (!color) return undefined;

    try {
      // Hex renk (#RGB veya #RRGGBB)
      if (color.startsWith('#')) {
        let hex = color.substring(1);
        if (hex.length === 3) {
          hex = hex
            .split('')
            .map((c) => c + c)
            .join('');
        }
        if (!/^[0-9a-fA-F]{6}$/.test(hex)) return undefined;
        const r = parseInt(hex.substring(0, 2), 16);
        const g = parseInt(hex.substring(2, 4), 16);
        const b = parseInt(hex.substring(4, 6), 16);
        return 0xff000000 | (r << 16) | (g << 8) | b;
      }

      // RGB renk (rgb(r,g,b))
      const rgbMatch = color.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/);
      if (rgbMatch) {
        const r = parseInt(rgbMatch[1]);
        const g = parseInt(rgbMatch[2]);
        const b = parseInt(rgbMatch[3]);
        return 0xff000000 | (r << 16) | (g << 8) | b;
      }
    } catch {
      console.warn('Renk dönüşüm hatası:', color);
    }

    return undefined;
  }

  /**
   * Font ailesini alır
   */
  private getFontFamily(fontFamily?: string): string {
    if (!fontFamily) return 'Times New Roman';
    const families = fontFamily.split(',').map((f) => f.trim().replace(/['"]/g, ''));
    return families[0] || 'Times New Roman';
  }

  /**
   * Font boyutunu parse eder
   */
  private parseFontSize(fontSize?: string): number {
    if (!fontSize) return 12;
    const match = fontSize.match(/^(\d+(?:\.\d+)?)(px|pt|em|rem)?$/);
    if (match) {
      const value = parseFloat(match[1]);
      const unit = match[2];
      if (unit === 'px') return Math.round(value * 0.75);
      if (unit === 'pt') return value;
      if (unit === 'em' || unit === 'rem') return value * 12;
    }
    return 12;
  }

  /**
   * Bir elementin tablo içinde olup olmadığını kontrol eder.
   */
  private isInsideTable(el: HTMLElement): boolean {
    let current: HTMLElement | null = el.parentNode;
    while (current) {
      const tag = current.tagName?.toLowerCase();
      if (tag === 'table') return true;
      current = current.parentNode;
    }
    return false;
  }

  /**
   * Tablodaki sütun sayısını hesaplar
   */
  /** Tablonun ya da satırın kendi öğeleri; hücredeki tablonunkiler sayılmaz. */
  private ownDescendants(container: HTMLElement, selector: string): HTMLElement[] {
    const tableOf = (el: HTMLElement | null): HTMLElement | null => el?.closest?.('table') ?? null;
    const own = tableOf(container);
    return container.querySelectorAll(selector).filter((el) => tableOf(el.parentNode) === own);
  }

  /** Tablonun ortak sütun sayısı: en geniş satırdaki hücre genişlemelerinin toplamı. */
  private getColumnCount(tableEl: HTMLElement): number {
    const counts = this.ownDescendants(tableEl, 'tr').map((row) =>
      this.ownDescendants(row, 'td, th').reduce((sum, cell) => sum + this.colspanOf(cell), 0),
    );
    return Math.max(1, ...counts);
  }

  private colspanOf(cell: HTMLElement): number {
    return Math.max(1, parseInt(cell.getAttribute('colspan') ?? '1', 10) || 1);
  }

  /**
   * Yazının hücre çizgisine uzaklığı. UYAP hücreye iç boşluk koymaz, çizgili
   * tabloya eklediği paragrafa `LeftIndent="3.0" RightIndent="1.0"` yazar.
   */
  private cellIndent(cell: HTMLElement, bordered: boolean): { left: number; right: number } {
    const inline = /(?:^|;)\s*padding\b/i.test(cell.getAttribute('style') ?? '');
    const styles = this.computedStyles.get(cell) ?? {};
    const side = (name: 'left' | 'right'): number => {
      const declared = styles[`padding-${name}`];
      if (declared !== undefined && (bordered || inline)) return this.getIndent(declared);
      return bordered ? CELL_INDENT_PT[name] : 0;
    };
    return { left: side('left'), right: side('right') };
  }

  /** UYAP yalnız `borderCell` tabloya çizgi çizer. */
  private hasCellLines(table: HTMLElement): boolean {
    const isNone = (el: HTMLElement): boolean => {
      const styles = this.computedStyles.get(el) ?? {};
      const inline = /(?:^|;)\s*border(?:-style)?\s*:\s*([^;]+)/i.exec(
        el.getAttribute('style') ?? '',
      );
      const value = inline?.[1] ?? styles['border'] ?? styles['border-style'] ?? '';
      // Kütüphanenin yer kaplamayan çizgisi `outline` ile çizilir.
      if (!inline && /solid/.test(styles['outline'] ?? '')) return false;
      return /^\s*(none|0)\b/.test(value);
    };
    if (isNone(table)) return false;
    const cells = this.ownDescendants(table, 'td, th');
    return cells.length === 0 || !cells.every(isNone);
  }

  /**
   * `<col>` genişliği → punto değeri ya da oran (yüzde).
   * `%` oran; `pt` doğrudan; `px`/birimsiz 0.75 ile puntoya çevrilir.
   */
  private parseColumnWidth(raw?: string): { pt: number } | { ratio: number } | null {
    if (!raw) return null;
    const match = raw
      .trim()
      .toLowerCase()
      .match(/^(\d+(?:\.\d+)?)(%|px|pt)?$/);
    if (!match) return null;
    const amount = parseFloat(match[1]);
    if (!Number.isFinite(amount) || amount <= 0) return null;
    const unit = match[2] ?? 'px';
    if (unit === '%') return { ratio: amount / 100 };
    if (unit === 'pt') return { pt: amount };
    return { pt: amount * 0.75 };
  }

  /**
   * `<col>` üzerindeki **yalnız kendi** genişlik bildirimi: satır içi
   * `style="width:…"` veya `width="…"` attribute'u.
   *
   * `min-width` ve tablodan/üstten miras kalan `width` (ör. `table { width: 100% }`)
   * sayılmaz; editörün `<col style="min-width: 25px">` sütunları sütunun
   * kendine ait genişliği değildir.
   */
  private ownColumnWidth(col: HTMLElement): string | undefined {
    const style = col.getAttribute('style') ?? '';
    const declared = style.match(/(?:^|;)\s*width\s*:\s*([^;]+)/i);
    if (declared) return declared[1].trim();
    const attribute = col.getAttribute('width');
    return attribute ? attribute.trim() : undefined;
  }

  /**
   * Sütun genişliklerini punto cinsinden hesaplar.
   *
   * Sayfa içerik genişliği (A4 eksi sol/sağ kenar boşluğu) esas alınır;
   * `<colgroup>/<col>` kendi genişliği varsa o oranla, yoksa kalan alan eşit
   * bölünür. Toplam içerik genişliğini aşarsa orantılı küçültülür. Enler UYAP'ın
   * tam sayı ağırlıklarına `columnWeights` ile çevrilir.
   */
  private getColumnSpans(tableEl: HTMLElement, columnCount: number): string {
    const columns = Math.max(1, columnCount);
    const contentWidth = this.contentWidthPt;
    const cols = this.ownDescendants(tableEl, 'col');
    // Tarayıcı da sütun enini `<col>` yoksa ilk satırın hücresinden alır.
    const [firstRow] = this.ownDescendants(tableEl, 'tr');
    const firstCells: Array<HTMLElement | undefined> = [];
    for (const cell of firstRow ? this.ownDescendants(firstRow, 'td, th') : []) {
      const span = this.colspanOf(cell);
      firstCells.push(...Array<HTMLElement | undefined>(span).fill(span === 1 ? cell : undefined));
    }

    const widths: Array<number | null> = [];
    for (let index = 0; index < columns; index += 1) {
      const [parsed = null] = [cols[index], firstCells[index]]
        .map((source) => (source ? this.parseColumnWidth(this.ownColumnWidth(source)) : null))
        .filter((width) => width !== null);
      if (!parsed) {
        widths.push(null);
      } else if ('ratio' in parsed) {
        widths.push(contentWidth * parsed.ratio);
      } else {
        widths.push(parsed.pt);
      }
    }

    const defined = widths.filter((value): value is number => value !== null);
    const hasMissing = defined.length < columns;
    let resolved: number[];
    if (defined.length === 0) {
      resolved = Array(columns).fill(contentWidth / columns);
    } else if (!hasMissing) {
      resolved = widths as number[];
    } else {
      const missing = columns - defined.length;
      const remaining = contentWidth - defined.reduce((sum, width) => sum + width, 0);
      const share = remaining > 0 ? remaining / missing : contentWidth / columns;
      resolved = widths.map((value) => value ?? share);
    }

    const resolvedTotal = resolved.reduce((sum, width) => sum + width, 0);
    const scale = resolvedTotal > contentWidth ? contentWidth / resolvedTotal : 1;
    const total = hasMissing || scale < 1 ? contentWidth : resolvedTotal;
    return columnWeights(resolved.map((width) => (width * total) / resolvedTotal)).join(',');
  }
}
