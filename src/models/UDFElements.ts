import type { UDFPageNumber } from '../utils/page-number';

// shared/udf-converter/models/UDFElements.ts

export type UDFElementType = 'paragraph' | 'table' | 'image' | 'header' | 'footer' | 'page-break';

export interface UDFParagraph {
  type: 'paragraph';
  alignment: number; // 0-left, 1-center, 2-right, 3-justify
  leftIndent?: number;
  rightIndent?: number;
  firstLineIndent?: number;
  /** Devam satırlarının sol girintiye eklenen payı (UDF `Hanging`, asılı girinti). */
  hanging?: number;
  spaceBefore?: number;
  spaceAfter?: number;
  lineSpacing?: number;
  bulleted?: boolean;
  numbered?: boolean;
  listLevel?: number;
  /** Madde işareti türü (UDF `BulletType`, ör. BULLET_TYPE_DIAMOND). */
  bulletType?: string;
  /** Numara biçimi (UDF `NumberType`, ör. NUMBER_TYPE_ROMAN_BIG_DOT). */
  numberType?: string;
  /** Aynı listenin üyeleri aynı kimliği taşır (UDF `ListId`). */
  listId?: number;
  /** `7)` için 6: sıfır tabanlı başlangıç (UDF `NumberSetted`). */
  numberSetted?: number;
  /** UDF `TabSet` değeri (örn. "36.0:0:0,105.0:0:0"). */
  tabStops?: string;
  /** `<styles>` içindeki paragraf stili (dış UDF'lerde bulunur). */
  style?: string;
  /** Metin, sekme ve resimler; belgedeki sıralarıyla. */
  contents: UDFContentReference[];
  /**
   * Paragraftaki ilk resim. Bütün resimler sırasıyla `contents` içindedir.
   * @deprecated `contents[].image` kullanın.
   */
  image?: UDFImage;
}

export interface UDFContentReference {
  startOffset: number;
  length: number;
  /** Metin değil sekme karakteri: `<tab/>` olarak yazılır. */
  isTab?: boolean;
  /** Metin değil satır içi resim: `<image/>` olarak yazılır. */
  image?: UDFImage;
  family?: string;
  size?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  /** UYAP alt simge (`subscript="true"`). */
  subscript?: boolean;
  /** UYAP üst simge (`superscript="true"`). */
  superscript?: boolean;
  foreground?: number;
  background?: number;
  /** `<styles>` içindeki metin stili (dış UDF'lerde bulunur). */
  style?: string;
}

export interface UDFTable {
  type: 'table';
  rows: UDFRow[];
  columnCount?: number;
  columnSpans?: string;
  border?: string;
  alignment?: number;
}

export interface UDFRow {
  /** Satırın kendi hücre ağırlıkları (birleşik satır). */
  columnSpans?: string;
  cells: UDFCell[];
}

export interface UDFCell {
  colspan?: number;
  rowspan?: number;
  /** Hücre zemin rengi (signed ARGB int, UDF `fillColor`). */
  fillColor?: number;
  /** Dikey hizalama: `top` | `vcenter` | `bottom` (UDF `align`). */
  align?: 'top' | 'vcenter' | 'bottom';
  /** Eski UDF dosyalarındaki yatay hizalama (UYAP'ta yok; yazılmaz). */
  hAlign?: 'left' | 'center' | 'right' | 'justify';
  /** Hücre çerçevesi (UDF `border`, ör. `borderCell` / `borderNone`). */
  border?: string;
  borderStyle?: string;
  borderWidth?: number;
  borderColor?: number;
  /** UYAP çerçeve özellik maskesi (ör. `15`). */
  borderSpec?: string;
  paragraphs: UDFParagraph[];
  /** Paragraflar ve iç içe tablolar, sırasıyla (yoksa yalnız `paragraphs`). */
  blocks?: UDFDecorationBlock[];
}

export interface UDFImage {
  type: 'image';
  imageData: string; // base64
  width?: number;
  height?: number;
  startOffset?: number;
  length?: number;
  family?: string;
  size?: number;
  alignment?: number;
  description?: string;
}

/** Üst/alt bilgi ya da hücre içeriği: paragraf ya da tablo. */
export type UDFDecorationBlock = UDFParagraph | UDFTable;

export interface UDFHeader {
  type: 'header';
  paragraphs: UDFParagraph[];
  /** Paragraf ve tablolar, belgedeki sıralarıyla (yoksa yalnız `paragraphs`). */
  blocks?: UDFDecorationBlock[];
  background?: number;
  foreground?: number;
  /** Sayfa numarası öznitelikleri. HTML köprüsü: `data-page-number` (JSON). */
  pageNumber?: UDFPageNumber;
}

export interface UDFFooter {
  type: 'footer';
  paragraphs: UDFParagraph[];
  /** Paragraf ve tablolar, belgedeki sıralarıyla (yoksa yalnız `paragraphs`). */
  blocks?: UDFDecorationBlock[];
  background?: number;
  foreground?: number;
  /**
   * UDF `pageNumber-spec` (ör. `BSP32_2088`: ortada `1/3`).
   * HTML köprüsü: `data-page-number-spec`; XML: `pageNumber-spec`.
   */
  pageNumberSpec?: string;
  /** Sayfa numarasının bütün öznitelikleri. HTML köprüsü: `data-page-number` (JSON). */
  pageNumber?: UDFPageNumber;
}

export interface UDFPageBreak {
  type: 'page-break';
  /**
   * UYAP kesmenin içine bir paragraf koyar; paragrafsız `<page-break/>`i yok
   * sayar. Yazısı yeni sayfanın başında durur.
   */
  paragraphs?: UDFParagraph[];
}

export type UDFElement = UDFParagraph | UDFTable | UDFImage | UDFHeader | UDFFooter | UDFPageBreak;

/**
 * Paragrafın sıralı içeriği. Yalnız eski `image` alanı dolu, elle kurulmuş
 * paragrafta resim başa konur.
 */
export function paragraphContents(paragraph: UDFParagraph): UDFContentReference[] {
  const { contents, image } = paragraph;
  if (!image || contents.some((reference) => reference.image)) return contents;
  return [{ startOffset: image.startOffset ?? 0, length: image.length ?? 1, image }, ...contents];
}

/** Kesmenin içindeki yazılı paragraflar (yalnız satır sonu taşıyan atlanır). */
export function pageBreakText(content: string, element: UDFPageBreak): UDFParagraph[] {
  return (element.paragraphs ?? []).filter((paragraph) =>
    paragraphContents(paragraph).some(
      ({ image, startOffset, length }) =>
        image || content.slice(startOffset, startOffset + length).trim() !== '',
    ),
  );
}

/** Üst/alt bilginin ya da hücrenin sıralı içeriği. */
export function decorationBlocks(
  decoration: Pick<UDFHeader, 'paragraphs' | 'blocks'>,
): UDFDecorationBlock[] {
  return decoration.blocks ?? decoration.paragraphs;
}
