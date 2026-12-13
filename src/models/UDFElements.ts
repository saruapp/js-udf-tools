// shared/udf-converter/models/UDFElements.ts

export type UDFElementType = 'paragraph' | 'table' | 'image' | 'header' | 'footer' | 'page-break';

export interface UDFParagraph {
  type: 'paragraph';
  alignment: number; // 0-left, 1-center, 2-right, 3-justify
  leftIndent?: number;
  rightIndent?: number;
  firstLineIndent?: number;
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
  contents: UDFContentReference[];
  image?: UDFImage;
}

export interface UDFContentReference {
  startOffset: number;
  length: number;
  /** Metin değil sekme karakteri: `<tab/>` olarak yazılır. */
  isTab?: boolean;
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
  cells: UDFCell[];
}

export interface UDFCell {
  colspan?: number;
  rowspan?: number;
  bgColor?: number; // UDF integer color
  vAlign?: 'top' | 'middle' | 'bottom';
  hAlign?: 'left' | 'center' | 'right' | 'justify';
  paragraphs: UDFParagraph[];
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

export interface UDFHeader {
  type: 'header';
  paragraphs: UDFParagraph[];
  background?: number;
  foreground?: number;
}

export interface UDFFooter {
  type: 'footer';
  paragraphs: UDFParagraph[];
  background?: number;
  foreground?: number;
}

export interface UDFPageBreak {
  type: 'page-break';
}

export type UDFElement = UDFParagraph | UDFTable | UDFImage | UDFHeader | UDFFooter | UDFPageBreak;
