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
import { CM_TO_PT } from '../formats/margins';
import { imageDataOf } from '../utils/image-source';

export class ElementsBuilder {
  private stylesBuilder: StylesBuilder;
  private computedStyles: Map<HTMLElement, Record<string, string>>;
  private allPieces: TextPiece[] = [];
  private blockElements: HTMLElement[] = [];
  private blockTextPieces: Map<HTMLElement, TextPiece[]> = new Map();
  private listIdCounter = 0;
  /** Tablo sütun genişlikleri için sayfa içerik genişliği (A4 eksi sol/sağ marj, pt). */
  private contentWidthPt = 21 * CM_TO_PT;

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
  ): UDFElement[] {
    this.computedStyles = computedStyles;
    this.contentWidthPt = Math.max(1, 21 * CM_TO_PT - (margins.left ?? 0) - (margins.right ?? 0));
    const elements: UDFElement[] = [];
    const { blockElements, blockTextPieces } = contentResult;
    this.blockElements = blockElements;
    this.blockTextPieces = blockTextPieces;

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
      if (tag === 'table') return true;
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
        elements.push({ type: 'page-break' });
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
        elements.push(this.createTextBlock(block, pieces));
      }
    }

    return elements;
  }

  /** Metin taşıyan blok → paragraf (liste maddesi ve çıplak resim dahil). */
  private createTextBlock(block: HTMLElement, pieces: TextPiece[]): UDFParagraph {
    const tag = block.tagName?.toLowerCase();
    if (tag === 'img') return this.createImageParagraph(block, pieces);
    if (tag !== 'li') return this.createParagraph(block, pieces);

    const parent = block.parentNode as HTMLElement | null;
    const parentTag = parent?.tagName?.toLowerCase();
    return this.createParagraph(block, pieces, {
      bulleted: parentTag === 'ul',
      numbered: parentTag === 'ol',
      listLevel: this.getListLevel(block),
      ...(parent ? this.getListMeta(parent) : {}),
    });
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
        blocks.push(this.createTextBlock(block, pieces));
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
    const styles = this.computedStyles.get(el) || {};
    return styles['page-break-before'] === 'always';
  }

  /**
   * Liste elemanlarını işler
   */
  private processList(
    block: HTMLElement,
    pieces: TextPiece[],
    tag: string,
    elements: UDFElement[],
  ): void {
    const meta = this.getListMeta(block);
    const listItems = block.querySelectorAll('li');
    for (const li of listItems) {
      const liPieces = this.getPiecesForElement(li, pieces);
      elements.push(
        this.createParagraph(li, liPieces, {
          bulleted: tag === 'ul',
          numbered: tag === 'ol',
          listLevel: this.getListLevel(block),
          ...meta,
        }),
      );
    }
  }

  /**
   * Bir elementin altındaki text parçalarını filtreler.
   */
  // ElementsBuilder.ts
  private getPiecesForElement(el: HTMLElement, allPieces: TextPiece[]): TextPiece[] {
    // ⭐ ownerElement'ı kullanarak filtrele
    return allPieces.filter((piece) => {
      // piece.ownerElement, bu elementin alt ağacında mı?
      let current = piece.ownerElement;
      while (current) {
        if (current === el) return true;
        current = current.parentNode;
      }
      return false;
    });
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
    const firstLineIndent = this.getIndent(styles['text-indent']);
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
        background: this.getColorInt(pieceStyles['background-color']),
      };
    });

    return {
      type: 'paragraph',
      alignment,
      leftIndent,
      rightIndent,
      firstLineIndent,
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
      tabStops: this.getTabStops(styles['tab-stops']),
      contents,
    };
  }

  /**
   * CSS `tab-stops` değerini UDF `TabSet` biçimine çevirir.
   * `105pt` → `105.0:0:0`; `36pt 105pt` → `36.0:0:0,105.0:0:0`
   */
  private getTabStops(value?: string): string | undefined {
    if (!value) return undefined;
    const stops = value
      .split(/[\s,]+/)
      .map((token) => this.getIndent(token))
      .filter((pt) => pt > 0)
      .sort((a, b) => a - b);
    if (stops.length === 0) return undefined;
    return stops.map((pt) => `${pt.toFixed(1)}:0:0`).join(',');
  }

  /**
   * Tablo oluşturur
   */
  /**
   * Tablo oluşturur
   */
  private createTable(el: HTMLElement): UDFTable {
    const rows: UDFRow[] = [];
    const tableRows = el.querySelectorAll('tr');

    for (const rowEl of tableRows) {
      const cells: UDFCell[] = [];
      const cellEls = rowEl.querySelectorAll('td, th');

      for (const cellEl of cellEls) {
        const cellPieces = this.allPieces.filter((p) => {
          let current = p.ownerElement;
          while (current) {
            if (current === cellEl) return true;
            current = current.parentNode;
          }
          return false;
        });

        const paragraphs: UDFParagraph[] = [];
        const ownParagraphs = this.createContainerBlocks(cellEl).filter(
          (block): block is UDFParagraph => block.type === 'paragraph',
        );
        const cellAlignment = this.getAlignment(this.computedStyles.get(cellEl)?.['text-align']);
        if (
          cellPieces.some((piece) => piece.image) ||
          ownParagraphs.some((paragraph) => paragraph.alignment !== cellAlignment)
        ) {
          // Resimli ya da kendi hizası olan paragraflar birleştirilmez; resim
          // yerini, yazı hizasını korur.
          paragraphs.push(...ownParagraphs);
        } else if (cellPieces.length > 0) {
          paragraphs.push(this.createParagraph(cellEl, cellPieces));
        }

        // UYAP boş hücrede de en az bir paragraf bekler (<cell/> olmasın).
        if (paragraphs.length === 0) {
          paragraphs.push(this.createParagraph(cellEl, []));
        }

        const cellStyles = this.computedStyles.get(cellEl) || {};
        const colspan = cellEl.getAttribute('colspan');
        const rowspan = cellEl.getAttribute('rowspan');

        cells.push({
          colspan: colspan ? parseInt(colspan) : undefined,
          rowspan: rowspan && parseInt(rowspan) > 1 ? parseInt(rowspan) : undefined,
          fillColor: this.getColorInt(cellStyles['background-color']),
          paragraphs,
        });
      }
      rows.push({ cells });
    }

    // Tablo genel stillerini al
    const tableStyles = this.computedStyles.get(el) || {};
    const columnCount = this.getColumnCount(el);

    return {
      type: 'table',
      columnCount,
      columnSpans: this.getColumnSpans(el, columnCount),
      border: /^\s*(none|0)\b/.test(tableStyles['border'] ?? tableStyles['border-style'] ?? '')
        ? 'borderNone'
        : tableStyles['border'] || 'borderCell',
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

    return {
      type: 'image',
      imageData,
      width: pxToPt(widthAttr),
      height: pxToPt(heightAttr),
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
      ...this.createDecorationContent(el),
    };
  }

  /** Footer oluşturur (içerik `createHeader` ile aynı yoldan toplanır). */
  private createFooter(el: HTMLElement): UDFFooter {
    const styles = this.computedStyles.get(el) || {};
    const pageNumberSpec = el.getAttribute('data-page-number-spec')?.trim();

    return {
      type: 'footer',
      background: this.getColorInt(styles['background-color']),
      foreground: this.getColorInt(styles['color']),
      ...(pageNumberSpec ? { pageNumberSpec } : {}),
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
    const match = value.match(/^(\d+(?:\.\d+)?)(px|pt|em|rem)?$/);
    if (match) {
      const num = parseFloat(match[1]);
      const unit = match[2];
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
      tag === 'ul' ? declared || this.bulletTypeFor(styles['list-style-type']) : undefined;
    const numberType =
      tag === 'ol' ? declared || this.numberTypeFor(styles['list-style-type']) : undefined;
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
        return 'BULLET_TYPE_SQUARE';
      case 'circle':
      case 'disc':
        return 'BULLET_TYPE_CIRCLE';
      case 'diamond':
        return 'BULLET_TYPE_DIAMOND';
      case 'arrow':
        return 'BULLET_TYPE_ARROW';
      case 'triangle':
        return 'BULLET_TYPE_TRIANGLE_RIGHT';
      case 'none':
        return undefined;
      default:
        return value ? 'BULLET_TYPE_CIRCLE' : undefined;
    }
  }

  private numberTypeFor(value?: string): string | undefined {
    switch (value) {
      case 'upper-roman':
        return 'NUMBER_TYPE_ROMAN_BIG_DOT';
      case 'lower-roman':
        return 'NUMBER_TYPE_ROMAN_SMALL_DOT';
      case 'upper-alpha':
        return 'NUMBER_TYPE_LATIN_BIG_DOT';
      case 'lower-alpha':
        return 'NUMBER_TYPE_LATIN_SMALL_DOT';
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
  private getColumnCount(tableEl: HTMLElement): number {
    const firstRow = tableEl.querySelector('tr');
    if (!firstRow) return 1;
    return firstRow.querySelectorAll('td, th').length;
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
   * bölünür. Toplam içerik genişliğini aşarsa orantılı küçültülür.
   */
  private getColumnSpans(tableEl: HTMLElement, columnCount: number): string {
    const columns = Math.max(1, columnCount);
    const contentWidth = this.contentWidthPt;
    const cols = tableEl.querySelectorAll('col').filter((col) => {
      let current: HTMLElement | null = col.parentNode;
      while (current) {
        if (current === tableEl) return true;
        if (current.tagName?.toLowerCase() === 'table') return false;
        current = current.parentNode;
      }
      return false;
    });

    const widths: Array<number | null> = [];
    for (let index = 0; index < columns; index += 1) {
      const col = cols[index];
      const parsed = col ? this.parseColumnWidth(this.ownColumnWidth(col)) : null;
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
    // UYAP `columnSpans` değerleri tam sayı puandır ("100,100,100").
    const rounded = resolved.map((width) => Math.round(width * scale));
    const targetTotal = Math.floor(contentWidth + 1e-6);
    const roundedTotal = rounded.reduce((sum, width) => sum + width, 0);
    if (hasMissing || resolvedTotal > contentWidth) {
      // Dolan sütunlarda yuvarlama toplamı içerik genişliğini geçmesin.
      rounded[rounded.length - 1] += targetTotal - roundedTotal;
    } else if (roundedTotal > targetTotal) {
      rounded[rounded.length - 1] -= roundedTotal - targetTotal;
    }
    return rounded.join(',');
  }
}
