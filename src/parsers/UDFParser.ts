import { PARAGRAPH_END_CSS } from '../utils/line-height';
import JSZip from 'jszip';
import { injectTabStopScript, parseTabStops, shiftTabStops } from './tab-stops';
import { create } from 'xmlbuilder2';
import {
  A4_HEIGHT_PT,
  A4_WIDTH_PT,
  landscapeMarginsFromFile,
  uyapSideMargins,
  type CmMargins,
} from '../formats/margins';
import { UDFDocument } from '../models/UDFDocument';
import type { UDFSignature } from '../models/UDFSignature';
import { parseUdfSignature } from '../formats/udf-signature';
import {
  decorationBlocks,
  pageBreakText,
  paragraphContents,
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
import { UDFProperties } from '../models/UDFProperties';
import { UDFStyle } from '../models/UDFStyles';
import { paginateDocument } from './pagination';
import { fitImage } from '../utils/image-fit';
import {
  cleanVerification,
  parseDocumentProperties,
  verificationImage,
} from '../utils/verification';
import { TABLE_CSS, tableGrid, type GridCell } from '../utils/table-grid';
import { compactBase64 } from '../utils/image-source';
import { LIST_CSS, LIST_INDENT_PT } from '../utils/list-types';
import { pageNumberCss, pageNumberView, pickPageNumber } from '../utils/page-number';
import {
  DEFAULT_BACKGROUND_MARGIN,
  pageBackgroundCss,
  pageSetupHtml,
  type PageSetup,
} from '../utils/page-setup';

/** Parsed model — kept as an alias so callers can name the direction. */
export type ParsedUdfDocument = UDFDocument & {
  /** Çizilen hücrenin yazı eni (pt); tablo içinde dolar. */
  cellWidthPt?: number;
};

interface XmlNode {
  nodeType: number;
  nodeName: string;
  childNodes: ArrayLike<XmlNode>;
  textContent: string | null;
  attributes?: Iterable<{ name: string; value: string }>;
  getAttribute(name: string): string | null;
}

function elementChildren(node: XmlNode): XmlNode[] {
  const children: XmlNode[] = [];
  for (let index = 0; index < node.childNodes.length; index += 1) {
    const child = node.childNodes[index];
    if (child.nodeType === 1) children.push(child);
  }
  return children;
}

function childrenNamed(node: XmlNode, name: string): XmlNode[] {
  return elementChildren(node).filter((child) => child.nodeName === name);
}

function first(node: XmlNode | undefined, name: string): XmlNode | undefined {
  return node ? elementChildren(node).find((child) => child.nodeName === name) : undefined;
}

function attr(node: XmlNode | undefined, name: string): string | null {
  return node?.getAttribute(name) ?? null;
}

function textAttr(node: XmlNode | undefined, name: string): string | undefined {
  const value = attr(node, name)?.trim();
  return value ? value : undefined;
}

function numberAttr(node: XmlNode | undefined, name: string): number | undefined {
  const value = attr(node, name);
  if (value === null || value.trim() === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function boolAttr(node: XmlNode | undefined, name: string): boolean | undefined {
  const value = attr(node, name);
  if (value === null) return undefined;
  return value === 'true' || value === '1';
}

function parseStyle(node: XmlNode): UDFStyle {
  return {
    name: textAttr(node, 'name') ?? '',
    description: textAttr(node, 'description'),
    family: textAttr(node, 'family') ?? 'Times New Roman',
    size: numberAttr(node, 'size') ?? 12,
    bold: boolAttr(node, 'bold'),
    italic: boolAttr(node, 'italic'),
    underline: boolAttr(node, 'underline'),
    strikethrough: boolAttr(node, 'strikethrough'),
    subscript: boolAttr(node, 'subscript'),
    superscript: boolAttr(node, 'superscript'),
    foreground: numberAttr(node, 'foreground'),
    background: numberAttr(node, 'background'),
    parent: textAttr(node, 'parent'),
  };
}

function parseContent(node: XmlNode): UDFContentReference {
  return {
    startOffset: numberAttr(node, 'startOffset') ?? 0,
    length: numberAttr(node, 'length') ?? 0,
    isTab: node.nodeName === 'tab' ? true : undefined,
    family: textAttr(node, 'family'),
    size: numberAttr(node, 'size'),
    bold: boolAttr(node, 'bold'),
    italic: boolAttr(node, 'italic'),
    underline: boolAttr(node, 'underline'),
    strikethrough: boolAttr(node, 'strikethrough'),
    subscript: boolAttr(node, 'subscript'),
    superscript: boolAttr(node, 'superscript'),
    foreground: numberAttr(node, 'foreground'),
    background: numberAttr(node, 'background'),
    style: textAttr(node, 'style'),
  };
}

function parseImage(node: XmlNode): UDFImage {
  return {
    type: 'image',
    // UYAP base64'ü satırlara böler; satır sonları resim adresini bozar.
    imageData: compactBase64(attr(node, 'imageData') ?? ''),
    width: numberAttr(node, 'width'),
    height: numberAttr(node, 'height'),
    startOffset: numberAttr(node, 'startOffset'),
    length: numberAttr(node, 'length'),
    family: textAttr(node, 'family'),
    size: numberAttr(node, 'size'),
    alignment: numberAttr(node, 'alignment'),
    description: textAttr(node, 'description'),
  };
}

/** Öğe, belge metninin bir aralığını mı gösteriyor? */
function hasTextRange(node: XmlNode): boolean {
  return numberAttr(node, 'startOffset') !== undefined && numberAttr(node, 'length') !== undefined;
}

function parseParagraph(node: XmlNode): UDFParagraph {
  const contents: UDFContentReference[] = [];
  for (const child of elementChildren(node)) {
    if (child.nodeName === 'image') {
      const image = parseImage(child);
      contents.push({ startOffset: image.startOffset ?? 0, length: image.length ?? 1, image });
      continue;
    }
    // `content`, `tab`, `space` ve UYAP'ın form alanı `field` aynı biçimde belge
    // yazısını gösterir. Tanınmayan bir öğe de yazı gösteriyorsa atılmaz.
    if (hasTextRange(child)) contents.push(parseContent(child));
  }
  return {
    type: 'paragraph',
    alignment: numberAttr(node, 'Alignment') ?? 0,
    leftIndent: numberAttr(node, 'LeftIndent'),
    rightIndent: numberAttr(node, 'RightIndent'),
    firstLineIndent: numberAttr(node, 'FirstLineIndent'),
    hanging: numberAttr(node, 'Hanging'),
    spaceBefore: numberAttr(node, 'SpaceAbove') ?? numberAttr(node, 'SpaceBefore'),
    spaceAfter: numberAttr(node, 'SpaceBelow') ?? numberAttr(node, 'SpaceAfter'),
    // UDF ek aralık saklar; editör/model CSS çarpanı kullanır (çarpan = 1 + ek).
    lineSpacing: (() => {
      const extra = numberAttr(node, 'LineSpacing');
      return extra !== undefined ? Math.round((1 + extra) * 1000) / 1000 : undefined;
    })(),
    bulleted: boolAttr(node, 'Bulleted'),
    numbered: boolAttr(node, 'Numbered'),
    bulletType: textAttr(node, 'BulletType'),
    numberType: textAttr(node, 'NumberType'),
    listId: numberAttr(node, 'ListId'),
    numberSetted: numberAttr(node, 'NumberSetted'),
    listLevel: numberAttr(node, 'ListLevel'),
    tabStops: textAttr(node, 'TabSet'),
    style: textAttr(node, 'style'),
    contents,
    image: contents.find((reference) => reference.image)?.image,
  };
}

function parseCell(node: XmlNode): UDFCell {
  const legacyVAlign = textAttr(node, 'vAlign');
  const legacyAlign = legacyVAlign === 'middle' ? 'vcenter' : (legacyVAlign as UDFCell['align']);
  return {
    colspan: numberAttr(node, 'colspan'),
    rowspan: numberAttr(node, 'rowspan'),
    fillColor: numberAttr(node, 'fillColor') ?? numberAttr(node, 'bgColor'),
    align: (textAttr(node, 'align') as UDFCell['align']) ?? legacyAlign,
    hAlign: textAttr(node, 'hAlign') as UDFCell['hAlign'],
    border: textAttr(node, 'border'),
    borderStyle: textAttr(node, 'borderStyle'),
    borderWidth: numberAttr(node, 'borderWidth'),
    borderColor: numberAttr(node, 'borderColor'),
    borderSpec: textAttr(node, 'borderSpec'),
    ...parseDecorationBlocks(node),
  };
}

function parseTable(node: XmlNode): UDFTable {
  const rows: UDFRow[] = childrenNamed(node, 'row').map((row) => ({
    columnSpans: textAttr(row, 'columnSpans'),
    cells: childrenNamed(row, 'cell').map(parseCell),
  }));
  return {
    type: 'table',
    rows,
    columnCount: numberAttr(node, 'columnCount'),
    columnSpans: textAttr(node, 'columnSpans'),
    border: textAttr(node, 'border'),
    alignment: numberAttr(node, 'alignment'),
  };
}

/** Üst/alt bilgi ya da hücre: paragraflar ve tablolar, belgedeki sıralarıyla. */
function parseDecorationBlocks(node: XmlNode): Pick<UDFHeader, 'paragraphs' | 'blocks'> {
  const blocks: UDFDecorationBlock[] = [];
  for (const child of elementChildren(node)) {
    if (child.nodeName === 'paragraph') blocks.push(parseParagraph(child));
    else if (child.nodeName === 'table') blocks.push(parseTable(child));
  }
  return {
    paragraphs: blocks.filter((block): block is UDFParagraph => block.type === 'paragraph'),
    blocks,
  };
}

function parseHeader(node: XmlNode): UDFHeader {
  return {
    type: 'header',
    ...parseDecorationBlocks(node),
    background: numberAttr(node, 'background'),
    foreground: numberAttr(node, 'foreground'),
    ...parsePageNumberAttrs(node),
  };
}

function parsePageNumberAttrs(node: XmlNode): Pick<UDFHeader, 'pageNumber'> {
  const attributes = Array.from(node.attributes ?? [], ({ name, value }) => [name, value] as const);
  const pageNumber = pickPageNumber(attributes);
  return pageNumber ? { pageNumber } : {};
}

function parseFooter(node: XmlNode): UDFFooter {
  const pageNumberSpec = textAttr(node, 'pageNumber-spec');
  return {
    type: 'footer',
    ...parseDecorationBlocks(node),
    background: numberAttr(node, 'background'),
    foreground: numberAttr(node, 'foreground'),
    ...(pageNumberSpec ? { pageNumberSpec } : {}),
    ...parsePageNumberAttrs(node),
  };
}

function parseElement(node: XmlNode): UDFElement | null {
  switch (node.nodeName) {
    case 'paragraph':
      return parseParagraph(node);
    case 'table':
      return parseTable(node);
    case 'image':
      return parseImage(node);
    case 'header':
      return parseHeader(node);
    case 'footer':
      return parseFooter(node);
    case 'page-break':
      return {
        type: 'page-break',
        paragraphs: childrenNamed(node, 'paragraph').map(parseParagraph),
      };
    default:
      return null;
  }
}

function parsePageFormat(node: XmlNode | undefined): UDFProperties['pageFormat'] {
  // Java sabitleri: 0 yatay, 1 dikey, 2 ters yatay.
  const landscape = /^(?:0|2|landscape)$/.test(textAttr(node, 'paperOrientation') ?? '1');
  const file = {
    top: numberAttr(node, 'topMargin') ?? 56.69,
    right: numberAttr(node, 'rightMargin') ?? 70.86,
    bottom: numberAttr(node, 'bottomMargin') ?? 56.69,
    left: numberAttr(node, 'leftMargin') ?? 70.86,
  };
  const margins = landscape ? landscapeMarginsFromFile(file) : file;
  return {
    mediaSizeName: textAttr(node, 'mediaSizeName') ?? '1',
    leftMargin: margins.left,
    rightMargin: margins.right,
    topMargin: margins.top,
    bottomMargin: margins.bottom,
    paperOrientation: landscape ? 'landscape' : 'portrait',
    headerFOffset: numberAttr(node, 'headerFOffset'),
    footerFOffset: numberAttr(node, 'footerFOffset'),
  };
}

/** UYAP arka plan resmi; okunamayan veri yok sayılır. */
function parseBackground(node: XmlNode | undefined): Pick<UDFProperties, 'bgImage'> {
  const imageData = compactBase64(attr(node, 'bgImageData') ?? '');
  if (!imageData) return {};
  const margin = (name: string) => numberAttr(node, name) ?? DEFAULT_BACKGROUND_MARGIN;
  return {
    bgImage: {
      imageData,
      marginTop: margin('bgImageUpMargin'),
      // `Rigt` UYAP'ın kendi yazımıdır.
      marginRight: margin('bgImageRigtMargin'),
      marginBottom: margin('bgImageBottomMargin'),
      marginLeft: margin('bgImageLeftMargin'),
    },
  };
}

/**
 * Parses a UYAP UDF file (ZIP + content.xml) into the document model.
 *
 * SPEC §10.2: ZIP'te `sign.sgn` varsa `document.signature` doldurulur (ham
 * baytlar + mini DER metadata; bozuk imzada fail-soft). İmzasız UDF'de
 * `signature` tanımsızdır.
 *
 * Mirror of `XMLBuilder`: CDATA text pool + offset references, hierarchical
 * styles and the element tree. Unknown elements are skipped (fail-soft);
 * anything that is not a readable UDF throws with a Turkish message so the
 * HTTP layer can map it to a validation error.
 */
export async function parseUdf(bytes: Uint8Array | ArrayBuffer): Promise<ParsedUdfDocument> {
  let root: XmlNode;
  let signature: UDFSignature | undefined;
  let documentProperties = '';
  try {
    const zip = await JSZip.loadAsync(bytes);
    const contentFile = zip.file('content.xml');
    if (!contentFile) throw new Error('content.xml bulunamadı');
    const xml = await contentFile.async('string');
    root = create(xml).root().node as unknown as XmlNode;
    if (!root || root.nodeName !== 'template') {
      throw new Error('kök eleman <template> değil');
    }
    documentProperties = (await zip.file('documentproperties.xml')?.async('string')) ?? '';
    const signFile = zip.file('sign.sgn');
    if (signFile) {
      signature = parseUdfSignature(new Uint8Array(await signFile.async('uint8array')));
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'bilinmeyen hata';
    throw new Error(`UDF içeriği okunamadı: ${detail}`);
  }

  const template = first(root, 'template') ?? root;
  const elementsNode = first(root, 'elements');
  const stylesNode = first(root, 'styles');
  const propertiesNode = first(root, 'properties');

  const webId = first(root, 'webID');
  const verification = cleanVerification({
    webId: webId && textAttr(webId, 'id'),
    ...parseDocumentProperties(documentProperties),
  });

  const elements: UDFElement[] = [];
  if (elementsNode) {
    for (const child of elementChildren(elementsNode)) {
      const parsed = parseElement(child);
      if (parsed) elements.push(parsed);
    }
  }

  return {
    template: {
      format_id: textAttr(template, 'format_id') ?? '',
      webID: textAttr(template, 'webID'),
      institutionID: textAttr(template, 'institutionID'),
      isTemplate: boolAttr(template, 'isTemplate'),
      description: textAttr(template, 'description'),
    },
    content: first(root, 'content')?.textContent ?? '',
    properties: {
      pageFormat: parsePageFormat(first(propertiesNode, 'pageFormat')),
      ...parseBackground(first(propertiesNode, 'bgImage')),
    },
    elements,
    styles: stylesNode
      ? childrenNamed(stylesNode, 'style')
          .map(parseStyle)
          .filter((style) => style.name)
      : [],
    ...(verification ? { verification } : {}),
    ...(signature ? { signature } : {}),
  };
}

/* ------------------------------------------------------------------ HTML */

interface ResolvedStyle {
  family?: string;
  size?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strikethrough?: boolean;
  subscript?: boolean;
  superscript?: boolean;
  foreground?: number;
  background?: number;
}

const ALIGNMENTS = ['left', 'center', 'right', 'justify'];
const PAGE_SIZES: Record<string, string> = {
  '1': 'A4',
  '2': 'Letter',
  '3': 'Legal',
  A4: 'A4',
  LETTER: 'Letter',
  LEGAL: 'Legal',
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** UDF signed 32-bit color → #rrggbb. */
function color(value: number): string {
  return `#${(value >>> 0).toString(16).padStart(8, '0').slice(-6)}`;
}

function imageMime(base64: string): string {
  if (base64.startsWith('/9j/')) return 'image/jpeg';
  if (base64.startsWith('R0lGOD')) return 'image/gif';
  return 'image/png';
}

function styleMap(styles: UDFStyle[]): Map<string, UDFStyle> {
  return new Map(styles.map((style) => [style.name, style]));
}

/** Style chain (parent → child); inline props override the chain. */
function resolveStyle(
  styles: Map<string, UDFStyle>,
  name: string | undefined,
  inline: ResolvedStyle,
): ResolvedStyle {
  const chain: UDFStyle[] = [];
  const seen = new Set<string>();
  let current = name ? styles.get(name) : undefined;
  while (current && !seen.has(current.name)) {
    seen.add(current.name);
    chain.unshift(current);
    current = current.parent ? styles.get(current.parent) : undefined;
  }

  const resolved: ResolvedStyle = {};
  for (const style of chain) {
    if (style.family) resolved.family = style.family;
    if (style.size !== undefined) resolved.size = style.size;
    if (style.bold !== undefined) resolved.bold = style.bold;
    if (style.italic !== undefined) resolved.italic = style.italic;
    if (style.underline !== undefined) resolved.underline = style.underline;
    if (style.strikethrough !== undefined) resolved.strikethrough = style.strikethrough;
    if (style.subscript !== undefined) resolved.subscript = style.subscript;
    if (style.superscript !== undefined) resolved.superscript = style.superscript;
    if (style.foreground !== undefined) resolved.foreground = style.foreground;
    if (style.background !== undefined) resolved.background = style.background;
  }
  for (const [key, value] of Object.entries(inline) as Array<
    [keyof ResolvedStyle, ResolvedStyle[keyof ResolvedStyle]]
  >) {
    if (value !== undefined) (resolved as Record<string, unknown>)[key] = value;
  }
  return resolved;
}

function cssOf(style: ResolvedStyle): string {
  const css: string[] = [];
  if (style.family) css.push(`font-family:'${style.family}'`);
  if (style.size !== undefined) css.push(`font-size:${style.size}pt`);
  if (style.bold) css.push('font-weight:bold');
  if (style.italic) css.push('font-style:italic');
  if (style.underline) css.push('text-decoration:underline');
  if (style.strikethrough) {
    css.push(
      style.underline ? 'text-decoration:underline line-through' : 'text-decoration:line-through',
    );
  }
  if (style.foreground !== undefined) css.push(`color:${color(style.foreground)}`);
  if (style.background !== undefined) css.push(`background-color:${color(style.background)}`);
  return css.join(';');
}

/** Varsayılan satır aralığı — `<style>` bloğundaki `body` değeriyle aynı (tek satır). */
const DEFAULT_LINE_SPACING = 1;

/**
 * Paragraf CSS'i (Rev 2026-12-13 (2)).
 *
 * `line-height` ve dış boşluklar **her paragrafta açık** yazılır: yalnız inline
 * CSS okuyan tüketiciler (DOCX dönüştürücüleri, RN WebView) `<style>` bloğundaki
 * varsayılanları görmediği için kendi varsayılanlarını uyguluyordu. Değerler
 * eski `<style>` varsayılanlarıyla aynıdır → görünür değişiklik yok.
 */
/** Kayan nokta artığını atar (`40 + 145.7529` → `185.7529`). */
function roundPt(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}

function paragraphCss(paragraph: UDFParagraph): string {
  const css: string[] = [];
  const alignment = ALIGNMENTS[paragraph.alignment] ?? 'left';
  if (alignment !== 'left') css.push(`text-align:${alignment}`);
  // UDF'de `Hanging` yalnız devam satırlarını iter; CSS'te girinti bütün
  // satırlarındır, ilk satır geri çekilir.
  const hanging = paragraph.hanging ?? 0;
  const marginLeft = roundPt((paragraph.leftIndent ?? 0) + hanging);
  const textIndent = roundPt((paragraph.firstLineIndent ?? 0) - hanging);
  if (marginLeft) css.push(`margin-left:${marginLeft}pt`);
  if (paragraph.rightIndent) css.push(`margin-right:${paragraph.rightIndent}pt`);
  if (textIndent) css.push(`text-indent:${textIndent}pt`);
  css.push(`margin-top:${paragraph.spaceBefore ?? 0}pt`);
  css.push(`margin-bottom:${paragraph.spaceAfter ?? 0}pt`);
  const lineSpacing =
    paragraph.lineSpacing && paragraph.lineSpacing > 0
      ? paragraph.lineSpacing
      : DEFAULT_LINE_SPACING;
  css.push(`line-height:${lineSpacing}`);
  return css.join(';');
}

/** UDF resim ölçüleri nokta (pt, 72dpi) birimindedir; CSS px = pt × 96/72. */
const PT_TO_PX = 96 / 72;

function ptToPx(value: number): number {
  return Math.round(value * PT_TO_PX * 100) / 100;
}

/** Yazı alanı (pt); hücre içinde `doc.cellWidthPt` hücrenin enidir. */
function textAreaPt(doc: ParsedUdfDocument): { width: number; height: number } {
  const { topMargin, bottomMargin, paperOrientation } = doc.properties.pageFormat;
  const landscape = paperOrientation === 'landscape';
  const side = sideMargins(doc.properties);
  return {
    width: doc.cellWidthPt ?? (landscape ? A4_HEIGHT_PT : A4_WIDTH_PT) - side.left - side.right,
    height: (landscape ? A4_WIDTH_PT : A4_HEIGHT_PT) - topMargin - bottomMargin,
  };
}

/**
 * Yazı alanından büyük resim UYAP'taki gibi küçük çizilir, dosyadaki ölçüsü
 * değişmez. Hücreden büyük resmi UYAP yandaki hücrelerin üstüne taşırır; orada
 * ölçünün kendisi hücreye indirilir ve belge kaydedilince öyle yazılır.
 */
function renderImage(doc: ParsedUdfDocument, image: UDFImage): string {
  if (!image.imageData) return '';
  const { width, height } = image;
  const fitted = width && height ? fitImage({ width, height }, textAreaPt(doc)) : image;
  const size = doc.cellWidthPt === undefined ? image : fitted;
  const sizeCss = (['width', 'height'] as const)
    .filter((side) => fitted[side])
    .map((side) => `${side}:${ptToPx(fitted[side]!)}px`);
  const attrs = (['width', 'height'] as const)
    .filter((side) => size[side])
    .map((side) => ` ${side}="${ptToPx(size[side]!)}"`)
    .join('');
  const style = sizeCss.length > 0 ? ` style="${sizeCss.join(';')}"` : '';
  return `<img src="data:${imageMime(image.imageData)};base64,${escapeHtml(
    image.imageData,
  )}" alt="${escapeHtml(image.description ?? '')}"${attrs}${style}>`;
}

function renderParagraphContent(
  doc: ParsedUdfDocument,
  styles: Map<string, UDFStyle>,
  paragraph: UDFParagraph,
): string {
  let out = '';
  let visible = false;
  const contents = paragraphContents(paragraph);
  const textOf = ({ startOffset, length }: UDFContentReference) =>
    doc.content.slice(startOffset, startOffset + length);
  // Paragrafın sonundaki satır sonları (birden çok da olsa) yeni satır açmaz.
  let end = contents.length;
  while (end > 0 && !contents[end - 1].image && /^\n+$/.test(textOf(contents[end - 1]))) end -= 1;
  contents.slice(0, end).forEach((reference, index) => {
    if (reference.image) {
      const image = renderImage(doc, reference.image);
      out += image;
      if (image) visible = true;
      return;
    }
    if (reference.isTab) {
      const css = cssOf({ family: reference.family, size: reference.size });
      out += `<span class="udf-tab"${css ? ` style="${css}"` : ''}>&#9;</span>`;
      visible = true;
      return;
    }
    const text = index === end - 1 ? textOf(reference).replace(/\n+$/, '') : textOf(reference);
    if (!text) return;
    // Older versions wrote a hard break as a mid-paragraph `\n`.
    if (text === '\n') {
      out += '<br>';
      visible = true;
      return;
    }
    const resolved = resolveStyle(styles, reference.style ?? paragraph.style, {
      family: reference.family,
      size: reference.size,
      bold: reference.bold,
      italic: reference.italic,
      underline: reference.underline,
      strikethrough: reference.strikethrough,
      subscript: reference.subscript,
      superscript: reference.superscript,
      foreground: reference.foreground,
      background: reference.background,
    });
    const css = cssOf(resolved);
    let html = css ? `<span style="${css}">${escapeHtml(text)}</span>` : escapeHtml(text);
    if (resolved.subscript) html = `<sub>${html}</sub>`;
    else if (resolved.superscript) html = `<sup>${html}</sup>`;
    out += html;
    visible = true;
  });
  return visible ? out : '';
}

/** Tek içeriği sola yaslı, girintisiz ve boşluksuz bir resim olan paragraf mı? */
function isBareImageParagraph(doc: ParsedUdfDocument, paragraph: UDFParagraph): boolean {
  if (paragraph.alignment === 1 || paragraph.alignment === 2) return false;
  if (paragraph.leftIndent || paragraph.firstLineIndent) return false;
  if (paragraph.spaceBefore || paragraph.spaceAfter) return false;
  const contents = paragraphContents(paragraph);
  if (contents.filter((reference) => reference.image?.imageData).length !== 1) return false;
  return contents.every(
    (reference, index) =>
      reference.image ||
      (!reference.isTab &&
        index === contents.length - 1 &&
        ['', '\n'].includes(
          doc.content.slice(reference.startOffset, reference.startOffset + reference.length),
        )),
  );
}

/**
 * `TabSet` → `data-tab-stops`. Düz duraklar `36,105`; hizası ya da dolgusu olan
 * durak varsa UDF üçlüsü (`69.0:2:0`) olduğu gibi taşınır.
 */
function tabStopsAttribute(value: string | undefined): string {
  const plain = parseTabStops(value).join(',');
  const stops = (value ?? '').split(/[\s,]+/).filter((stop) => Number.parseFloat(stop) > 0);
  if (stops.every((stop) => /^[\d.]+(?::0)*$/.test(stop))) return plain;
  if (!stops.every((stop) => /^\d+(?:\.\d+)?(?::\d+){0,2}$/.test(stop))) return plain;
  return stops.sort((a, b) => Number.parseFloat(a) - Number.parseFloat(b)).join(',');
}

/** UYAP'ın durak yazılmamış paragrafta kullandığı ızgara (pt). */
const DEFAULT_TAB_GRID_PT = 72;
/** Durağa çevrilen ızgaranın uzunluğu; A4 yatay sayfanın enini aşar. */
const MAX_TAB_POSITION_PT = 864;

/**
 * Durakları paragrafın sol girintisinden metin alanının soluna taşır.
 *
 * UYAP durağı ve ızgarayı `LeftIndent`'ten, HTML (ve Word) metin alanının sol
 * kenarından ölçer. İlk satırı girintinin soluna taşan paragrafta ızgaranın
 * başı CSS'ten okunamaz; o zaman ızgara açık durak olarak yazılır.
 */
function tabStopsFromTextArea(paragraph: UDFParagraph): string | undefined {
  const left = paragraph.leftIndent ?? 0;
  const { tabStops } = paragraph;
  if (!tabStops) {
    const first = paragraph.firstLineIndent ?? 0;
    const gridIsKnown = paragraph.hanging ? first === 0 : first >= 0;
    if (gridIsKnown || !paragraph.contents.some((reference) => reference.isTab)) return undefined;
    const stops: number[] = [];
    for (let at = DEFAULT_TAB_GRID_PT; at <= MAX_TAB_POSITION_PT; at += DEFAULT_TAB_GRID_PT) {
      stops.push(roundPt(left + at));
    }
    return stops.join(',');
  }
  return left ? shiftTabStops(tabStops, left) : tabStops;
}

/** Boş satırın yüksekliği satır sonu karakterinin boyundan gelir (12 punto varsayılandır). */
function emptyLineCss(styles: Map<string, UDFStyle>, paragraph: UDFParagraph): string {
  const contents = paragraphContents(paragraph);
  const mark = contents[contents.length - 1];
  if (!mark) return '';
  const { family, size } = resolveStyle(styles, mark.style ?? paragraph.style, {
    family: mark.family,
    size: mark.size,
  });
  return size === undefined || size === 12 ? '' : `;${cssOf({ family, size })}`;
}

function renderParagraph(
  doc: ParsedUdfDocument,
  styles: Map<string, UDFStyle>,
  paragraph: UDFParagraph,
  tag: 'p' | 'li' = 'p',
  children = '',
): string {
  const content = renderParagraphContent(doc, styles, paragraph);
  // Yalnız-resim paragrafı (tam sayfa tarama/tutanak): `<p>` sarmadan blok
  // `<img>` olarak basılır; satır yüksekliği sayfayı taşırmaz. Hizası, girintisi
  // ya da boşluğu varsa yerini kaybetmemesi için `<p>` içinde kalır.
  if (tag === 'p' && isBareImageParagraph(doc, paragraph)) return content;
  // Madde, içinde durduğu üst maddenin hizasını ve ilk satır girintisini devralmasın.
  const css =
    (tag === 'li' ? 'text-align:left;text-indent:0;' : '') +
    paragraphCss(paragraph) +
    (content ? '' : emptyLineCss(styles, paragraph));
  const stops =
    tag === 'li'
      ? tabStopsAttribute(paragraph.tabStops)
      : tabStopsAttribute(tabStopsFromTextArea(paragraph));
  const stopsAttr = stops ? ` data-tab-stops="${stops}"` : '';
  const inner = content || '&nbsp;';
  return css
    ? `<${tag} style="${css}"${stopsAttr}>${inner}${children}</${tag}>`
    : `<${tag}${stopsAttr}>${inner}${children}</${tag}>`;
}

/**
 * Ardışık liste paragrafları → iç içe `<ul>`/`<ol>`.
 *
 * Düzeyi artan paragraf bir önceki maddenin içine girer; türü ya da `ListId`'si
 * değişen paragraf aynı düzeyde yeni liste başlatır. Aynı kimlikli numaralı
 * liste araya paragraf girse de kaldığı numaradan sürer (`counts`).
 */
function renderList(
  doc: ParsedUdfDocument,
  styles: Map<string, UDFStyle>,
  items: UDFParagraph[],
  counts: Map<string, number>,
  depth = 1,
): string {
  const levelOf = (item: UDFParagraph) => Math.max(1, item.listLevel ?? 1);
  let out = '';
  let index = 0;
  while (index < items.length) {
    const first = items[index];
    const level = levelOf(first);
    const key = `${first.listId ?? ''}:${level}`;
    const start = first.numberSetted
      ? first.numberSetted + 1
      : first.listId !== undefined && first.numbered
        ? (counts.get(key) ?? 0) + 1
        : 1;
    let count = start - 1;
    let body = '';
    while (index < items.length) {
      const item = items[index];
      if (
        levelOf(item) > level ||
        (levelOf(item) < level && depth > 1) ||
        Boolean(item.bulleted) !== Boolean(first.bulleted) ||
        item.listId !== first.listId ||
        item.bulletType !== first.bulletType ||
        item.numberType !== first.numberType ||
        (item !== first && item.numberSetted !== first.numberSetted)
      ) {
        break;
      }
      let end = index + 1;
      while (end < items.length && levelOf(items[end]) > level) end += 1;
      count += 1;
      const nested = items.slice(index + 1, end);
      const nestedHtml =
        nested.length > 0 ? renderList(doc, styles, nested, counts, depth + 1) : '';
      // Girintiyi listenin kendi dolgusu verir; paragrafta yalnız farkı kalır.
      const leftIndent = (item.leftIndent ?? depth * LIST_INDENT_PT) - depth * LIST_INDENT_PT;
      body += renderParagraph(doc, styles, { ...item, leftIndent }, 'li', nestedHtml);
      index = end;
    }
    counts.set(key, count);
    const tag = first.bulleted ? 'ul' : 'ol';
    const type = first.bulleted ? first.bulletType : first.numberType;
    const typeAttr = type
      ? ` data-${first.bulleted ? 'bullet' : 'number'}-type="${escapeHtml(type)}"`
      : '';
    const startAttr = !first.bulleted && start > 1 ? ` start="${start}"` : '';
    out += `<${tag}${typeAttr}${startAttr}>${body}</${tag}>`;
  }
  return out;
}

function renderCell(
  doc: ParsedUdfDocument,
  styles: Map<string, UDFStyle>,
  cell: UDFCell,
  place: GridCell & { widths: string; innerPt: number },
  borderless: boolean,
): string {
  const attrs: string[] = [];
  if (place.span > 1) attrs.push(`colspan="${place.span}"`);
  if (place.rowspan > 1) attrs.push(`rowspan="${place.rowspan}"`);
  if (place.widths) attrs.push(`colwidth="${place.widths}"`);
  const css: string[] = [];
  if (cell.border && cell.border !== 'borderNone') css.push('border:1px solid #000');
  else if (borderless) css.push('border:none');
  // UYAP hücrede iç boşluk bırakmaz; yazının çizgiye uzaklığı paragrafın girintisidir.
  css.push('padding:0');
  if (cell.fillColor !== undefined) css.push(`background:${color(cell.fillColor)}`);
  if (cell.align) {
    css.push(`vertical-align:${cell.align === 'vcenter' ? 'middle' : cell.align}`);
  }
  if (cell.hAlign) css.push(`text-align:${cell.hAlign}`);
  attrs.push(`style="${css.join(';')}"`);
  const inner = renderElements(
    { ...doc, cellWidthPt: place.innerPt },
    styles,
    decorationBlocks(cell),
    false,
  );
  return `<td ${attrs.join(' ')}>${inner}</td>`;
}

/** Hücrede yazı, resim ya da tablo yok mu? */
function isEmptyCell(doc: ParsedUdfDocument, cell: UDFCell): boolean {
  return decorationBlocks(cell).every(
    (block) =>
      block.type === 'paragraph' &&
      paragraphContents(block).every(
        (part) =>
          !part.image &&
          !/\S/.test(doc.content.slice(part.startOffset, part.startOffset + part.length)),
      ),
  );
}

function renderTable(
  doc: ParsedUdfDocument,
  styles: Map<string, UDFStyle>,
  table: UDFTable,
): string {
  // UYAP çizgiyi yalnız `borderCell` tabloda çizer.
  const borderless = table.border !== undefined && table.border !== 'borderCell';
  const { columns, rows } = tableGrid(table, (row, cell) =>
    isEmptyCell(doc, table.rows[row].cells[cell]),
  );
  const tableWidth = textAreaPt(doc).width;
  const equal = columns.every((column) => Math.abs(column - 1 / columns.length) < 0.004);
  // Son sütunun eni yazılmaz: editör sütunları sayfaya bu sütunla tamamlar.
  const widths = equal
    ? []
    : columns.map((column, index) =>
        index < columns.length - 1 ? Math.max(1, ptToPx(column * tableWidth)) : 0,
      );
  const body = rows
    .map((row, rowIndex) => {
      const cells = row.map((place) => {
        const own = widths.slice(place.start, place.start + place.span);
        return renderCell(
          doc,
          styles,
          table.rows[rowIndex].cells[place.index],
          {
            ...place,
            widths: own.some(Boolean) ? own.join(',') : '',
            innerPt: place.width * tableWidth,
          },
          borderless,
        );
      });
      return `<tr>${cells.join('')}</tr>`;
    })
    .join('');
  const colgroup = equal
    ? ''
    : `<colgroup>${columns
        .map((column) => `<col style="width:${Math.round(column * 10000) / 100}%">`)
        .join('')}</colgroup>`;
  return `<table${borderless ? ' style="border:none"' : ''}>${colgroup}${body}</table>`;
}

function renderElements(
  doc: ParsedUdfDocument,
  styles: Map<string, UDFStyle>,
  elements: UDFElement[],
  inList: boolean,
  listCounts: Map<string, number> = new Map(),
): string {
  let out = '';
  for (let index = 0; index < elements.length; index += 1) {
    const element = elements[index];
    switch (element.type) {
      case 'paragraph': {
        if (inList || (!element.bulleted && !element.numbered)) {
          out += renderParagraph(doc, styles, element);
          break;
        }
        const items: UDFParagraph[] = [];
        for (let cursor = index; cursor < elements.length; cursor += 1) {
          const item = elements[cursor];
          if (item.type !== 'paragraph' || (!item.bulleted && !item.numbered)) break;
          items.push(item);
        }
        out += renderList(doc, styles, items, listCounts);
        index += items.length - 1;
        break;
      }
      case 'table':
        out += renderTable(doc, styles, element);
        break;
      case 'image':
        out += renderImage(doc, element);
        break;
      case 'page-break':
        // UYAP içi boş kesmeyi yok sayar; dolu olan `data-page-break` ile ayrılır.
        out += element.paragraphs?.length
          ? `<div data-page-break="true" style="break-after:page"></div>${renderElements(
              doc,
              styles,
              pageBreakText(doc.content, element),
              false,
            )}`
          : '<div style="break-after:page"></div>';
        break;
      case 'header':
      case 'footer':
        break;
      default:
        break;
    }
  }
  return out;
}

/** UYAP'ın yazı alanını veren yan boşluklar (pt). */
function sideMargins(properties: UDFProperties): { left: number; right: number } {
  const { leftMargin, rightMargin, paperOrientation } = properties.pageFormat;
  const width = paperOrientation === 'landscape' ? A4_HEIGHT_PT : A4_WIDTH_PT;
  return uyapSideMargins(leftMargin, rightMargin, width);
}

function renderPageCss(properties: UDFProperties): string {
  const format = properties.pageFormat;
  const size = PAGE_SIZES[format.mediaSizeName] ?? 'A4';
  const orientation = format.paperOrientation === 'landscape' ? ' landscape' : '';
  // Kenar boşluğunu bu kuraldan okuyanlar belgenin kendi değerini görür; yazı
  // alanı ikinci kuralla UYAP'ınkine getirilir.
  const side = sideMargins(properties);
  return (
    `@page{size:${size}${orientation};margin:${format.topMargin}pt ${format.rightMargin}pt ${format.bottomMargin}pt ${format.leftMargin}pt;}` +
    `@page{margin-left:${side.left}pt;margin-right:${side.right}pt}`
  );
}

/** Basılan sayfa kutusunun kâğıt kenarına uzaklığı (pt). */
function pageBoxOffset(properties: UDFProperties): CmMargins {
  const { topMargin, bottomMargin } = properties.pageFormat;
  return { top: topMargin, bottom: bottomMargin, ...sideMargins(properties) };
}

export interface RenderUdfHtmlOptions {
  /** `flow` (varsayılan) = akış/PDF; `paper` = ekran için A4 kâğıt düzeni. */
  layout?: 'flow' | 'paper';
  /**
   * `flow` düzeninde `<header>`/`<footer>` bloklarını gövde HTML'inden çıkar.
   *
   * PDF üretimi bunları Chromium'un `headerTemplate`/`footerTemplate`
   * seçenekleriyle **her sayfada** basar (`renderUdfDecorations`); gövdede
   * kalırlarsa yalnız ilk/son sayfada görünürler. Varsayılan `false`.
   *
   * Tablo ya da resim taşıyan üst/alt bilgi (antet) istisnadır: şablonun sabit
   * kenar boşluğuna sığmadığı için gövdede bir kez basılır, şablona konmaz.
   */
  omitDecorations?: boolean;
  /**
   * Sayfa ayrımı (Rev 2026-12-13).
   *
   * - `layout: 'paper'` → varsayılan `true`: gövde, tahmini yüksekliğe göre
   *   birden çok `.udf-page` bloğuna bölünür (görüntüleyici; her sayfada
   *   üstbilgi/altbilgi tekrarı).
   * - `layout: 'flow'` → varsayılan `false`: PDF/DOCX'i Chromium/Word kendisi
   *   sayfalar; tahmini kesme çift sayfalama üretirdi. `true` verilirse
   *   sayfalar arasına `break-after:page` konur (üstbilgi bir kez başta,
   *   altbilgi bir kez sonda).
   */
  paginate?: boolean;
  /**
   * Yerleşik tab-durak betiğini göm (UDF `TabSet` → mutlak duraklar).
   * `false` (varsayılan): HTML olduğu gibi döner; PDF/görüntüleyici akışları
   * `true` verir. `TabSet` olmayan paragraflar etkilenmez.
   */
  expandTabs?: boolean;
  /**
   * SPEC §10.3 — Belge imzalıysa (`.udf-signature` bloğu: benzer SVG madalya +
   * imzalayan adı + "E-İmzalıdır" + seri/tarih) gövde sonuna imza bloğu ekle.
   * Varsayılan `true`; `false` gizler. İmzasız belgede etkisizdir.
   */
  showSignature?: boolean;
}

/**
 * Renders a parsed UDF as a standalone HTML document.
 *
 * Used by the portal viewer and by the UDF→PDF conversion (HTML → Chromium).
 * The output is self-contained (inline CSS, data-URI images) and safe to put
 * in an iframe (`sandbox`) or a headless browser.
 *
 * `layout`:
 * - `flow` (varsayılan) — akış düzeni; PDF dönüşümü bu çıktıyı kullanır.
 * - `paper` — ekran için A4 kâğıt: `.udf-page` sarmalayıcı, `pageFormat`
 *   kenar boşlukları, koyu zemin + gölge. Dar kapsayıcıda (telefon tarayıcısı
 *   veya RN WebView) `zoom` ile orantılı küçülür; betik gerekmez.
 *
 * `paginate` (Rev 2026-12-13): `paper` varsayılanı `true` → içerik A4
 * yüksekliğine göre birden çok `.udf-page` bloğuna bölünür; `flow` varsayılanı
 * `false` → kesme yalnız açık `<page-break>` elemanlarından gelir.
 */
/**
 * Parsed UDF → HTML. `expandTabs` verilirse tab-durak betiği gömülür
 * (UDF `TabSet` mutlak duraklarını tarayıcıda uygular).
 */
export function renderUdfHtml(doc: ParsedUdfDocument, options: RenderUdfHtmlOptions = {}): string {
  const html = renderUdfHtmlBase(doc, options);
  return options.expandTabs ? injectTabStopScript(html) : html;
}

/** Tablo ya da resim taşıyan üst/alt bilgi (antet) mi? */
function isTallDecoration(decoration: UDFHeader | UDFFooter): boolean {
  return decorationBlocks(decoration).some(
    (block) =>
      block.type === 'table' || paragraphContents(block).some((reference) => reference.image),
  );
}

function decorationAttr(decoration: UDFHeader | UDFFooter): string {
  const spec =
    decoration.type === 'footer' && decoration.pageNumberSpec
      ? ` data-page-number-spec="${escapeHtml(decoration.pageNumberSpec)}"`
      : '';
  const { pageNumber } = decoration;
  return pageNumber ? `${spec} data-page-number="${escapeHtml(JSON.stringify(pageNumber))}"` : spec;
}

/** Üst/alt bilgi kutusunun kâğıt kenarına uzaklığı (UYAP `headerFOffset`). */
const DECORATION_OFFSET_PT = 20;

/** Kâğıt düzeninde bir sayfanın arka planı ve sayfa numaraları. */
function renderPaperOverlay(doc: ParsedUdfDocument, page: number, total: number): string {
  const side = sideMargins(doc.properties);
  const background = pageSetupOf(doc).background;
  const image = background
    ? `<img class="udf-page-background" alt="" src="${background.src}" style="${pageInset(background.margins)}">`
    : '';
  const numbers = doc.elements
    .filter((element): element is UDFHeader | UDFFooter => /^(?:header|footer)$/.test(element.type))
    .map((element) => {
      const view = pageNumberView(element.pageNumber, page, total);
      if (!view) return '';
      const edge = element.type === 'header' ? 'top' : 'bottom';
      return (
        `<div style="position:absolute;left:${side.left}pt;right:${side.right}pt;${edge}:${DECORATION_OFFSET_PT}pt">` +
        `<div class="udf-page-number" style="${pageNumberCss(element.type, view)}">${escapeHtml(view.text)}</div></div>`
      );
    })
    .join('');
  const shown = doc.verification?.webId || doc.verification?.code;
  const verification = shown
    ? `<img class="udf-verification" alt="" src="${verificationImage(doc.verification!, {
        landscape: doc.properties.pageFormat.paperOrientation === 'landscape',
      })}" style="position:absolute;top:0;left:0;width:100%;height:100%;max-width:none;pointer-events:none">`
    : '';
  return image + numbers + verification;
}

function pageInset({ top, right, bottom, left }: CmMargins): string {
  return `top:${top}pt;left:${left}pt;width:calc(100% - ${left + right}pt);height:calc(100% - ${top + bottom}pt)`;
}

function pageSetupOf({ properties, verification }: ParsedUdfDocument): PageSetup {
  const { pageFormat, bgImage } = properties;
  return {
    ...(verification ? { verification } : {}),
    landscape: pageFormat.paperOrientation === 'landscape',
    background: bgImage
      ? {
          src: `data:${imageMime(bgImage.imageData)};base64,${bgImage.imageData}`,
          margins: {
            top: bgImage.marginTop,
            right: bgImage.marginRight,
            bottom: bgImage.marginBottom,
            left: bgImage.marginLeft,
          },
        }
      : null,
  };
}

const SIGNATURE_CSS = `.udf-signature{display:flex;align-items:center;gap:10pt;margin-top:18pt;padding-top:8pt;border-top:0.5pt solid #cbd5e1;font-family:Arial,Helvetica,sans-serif;font-size:8.5pt;color:#0f172a;text-align:left}
.udf-signature-seal{flex:0 0 auto;width:46pt;height:46pt}
.udf-signature-seal svg{width:100%;height:100%;display:block}
.udf-signature-body{min-width:0}
.udf-signature-title{margin:0 0 2pt;font-size:9pt;font-weight:bold;color:#0b5cad;white-space:normal}
.udf-signature-name{margin:0;font-size:10pt;font-weight:bold;white-space:normal}
.udf-signature-meta{margin:2pt 0 0;font-size:8pt;color:#475569;white-space:normal}`;

function signatureSealSvg(): string {
  return (
    '<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="E-imza">' +
    '<circle cx="32" cy="26" r="19" fill="#e0edff" stroke="#0b5cad" stroke-width="2.5"/>' +
    '<circle cx="32" cy="26" r="13" fill="none" stroke="#0b5cad" stroke-width="1" stroke-dasharray="2 2"/>' +
    '<path d="M25 26.5l5 5 10-11" fill="none" stroke="#0b5cad" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M22 42l-5 16 15-6 15 6-5-16" fill="#0b5cad" opacity="0.85"/>' +
    '</svg>'
  );
}

function formatSignatureDate(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  try {
    return date.toLocaleString('tr-TR', {
      dateStyle: 'short',
      timeStyle: 'short',
      timeZone: 'Europe/Istanbul',
    });
  } catch {
    return date.toISOString();
  }
}

function renderSignatureBlock(signature: UDFSignature): string {
  const signers = signature.signers;
  const qualified = signers.some((signer) => signer.qualified === true);
  const names = signers.length
    ? signers
        .map(
          (signer) =>
            `<p class="udf-signature-name">${escapeHtml(
              signer.commonName ?? 'İmzalayan bilgisi okunamadı',
            )}</p>`,
        )
        .join('')
    : '<p class="udf-signature-name">İmzalayan bilgisi okunamadı</p>';

  const first = signers[0];
  const metaParts: string[] = [];
  if (first?.serialNumber) metaParts.push(`Seri No: ${escapeHtml(first.serialNumber)}`);
  const date = formatSignatureDate(first?.signingTime);
  if (date) metaParts.push(`İmza zamanı: ${escapeHtml(date)}`);
  if (qualified) metaParts.push('Nitelikli elektronik sertifika');
  const meta = metaParts.length ? `<p class="udf-signature-meta">${metaParts.join(' · ')}</p>` : '';

  return (
    `<section class="udf-signature" data-udf-signature="1" data-qualified="${qualified ? 'true' : 'false'}">` +
    `<div class="udf-signature-seal" aria-hidden="true">${signatureSealSvg()}</div>` +
    `<div class="udf-signature-body">` +
    `<p class="udf-signature-title">E-İmzalıdır</p>` +
    names +
    meta +
    `</div></section>`
  );
}

function renderUdfHtmlBase(doc: ParsedUdfDocument, options: RenderUdfHtmlOptions = {}): string {
  const styles = styleMap(doc.styles);
  // PDF şablonları sabit kenar boşluğuna basılır; tablo ya da resimli üst/alt
  // bilgi oraya sığmaz, bu yüzden gövdede bir kez kalır.
  const inBody = (decoration: UDFHeader | UDFFooter): boolean =>
    options.layout === 'paper' || options.omitDecorations !== true || isTallDecoration(decoration);
  const headers = doc.elements
    .filter((element): element is UDFHeader => element.type === 'header' && inBody(element))
    .map(
      (header) =>
        `<header${decorationAttr(header)}>${renderElements(doc, styles, decorationBlocks(header), true)}</header>`,
    )
    .join('');
  const footers = doc.elements
    .filter((element): element is UDFFooter => element.type === 'footer' && inBody(element))
    .map(
      (footer) =>
        `<footer${decorationAttr(footer)}>${renderElements(doc, styles, decorationBlocks(footer), true)}</footer>`,
    )
    .join('');
  const bodyElements = doc.elements.filter(
    (element) => element.type !== 'header' && element.type !== 'footer',
  );
  const setup = pageSetupOf(doc);
  const [paperWidth, paperHeight] = setup.landscape ? [29.7, 21] : [21, 29.7];
  const setupMarker = pageSetupHtml(setup);
  const setupCss = setupMarker ? pageBackgroundCss(setup, pageBoxOffset(doc.properties)) : '';
  const body = renderElements(doc, styles, doc.elements, false);
  const signatureHtml =
    options.showSignature !== false && doc.signature?.bytes
      ? renderSignatureBlock(doc.signature)
      : '';

  if (options.layout === 'paper') {
    const pages = options.paginate === false ? [bodyElements] : paginateDocument(doc);
    const sheets = pages
      .map(
        (elements, index) =>
          `<div class="udf-page">${renderPaperOverlay(doc, index + 1, pages.length)}${headers}${renderElements(doc, styles, elements, false)}${
            index === pages.length - 1 ? signatureHtml : ''
          }${footers}</div>`,
      )
      .join('');
    return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
${renderPageCss(doc.properties)}
*{box-sizing:border-box}
html{background:#e9edf2}
body{margin:0;font-family:'Times New Roman','Liberation Serif',Tinos,serif;font-size:12pt;line-height:1;color:#000}
p,li{margin:0;white-space:break-spaces;font-kerning:none;text-rendering:geometricPrecision}
${PARAGRAPH_END_CSS}
${LIST_CSS}
header,footer{display:block;margin:0 0 6pt}
${TABLE_CSS}
.udf-tab{white-space:pre}
img{max-width:100%;vertical-align:bottom}
${SIGNATURE_CSS}
.udf-sheet-viewport{container-type:inline-size;width:100%;min-height:100vh;padding:24px 12px;background:#e9edf2;overflow:auto}
.udf-page{position:relative;isolation:isolate;width:${paperWidth}cm;min-height:${paperHeight}cm;margin:0 auto;padding:${paperPadding(doc.properties)};background:#fff;box-shadow:0 10px 30px rgba(15,23,42,0.18);zoom:min(1, calc(100cqw / ${paperWidth}cm))}
.udf-page-background{position:absolute;z-index:-1;max-width:none}
.udf-page + .udf-page{margin-top:18px}
@media print{html,.udf-sheet-viewport{background:#fff}.udf-sheet-viewport{padding:0}.udf-page{width:auto;min-height:0;padding:0;box-shadow:none;zoom:1;break-after:page}.udf-page:last-child{break-after:auto}}
</style>
</head>
<body>
<div class="udf-sheet-viewport">${sheets}</div>
</body>
</html>`;
  }

  // `flow` + `paginate:true`: tahmini sayfa sınırlarına açık kesme koy.
  if (options.paginate === true) {
    const pages = paginateDocument(doc);
    const joined = pages
      .map((elements) => renderElements(doc, styles, elements, false))
      .join('<div style="break-after:page"></div>');
    return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
${renderPageCss(doc.properties)}
*{box-sizing:border-box}
body{margin:0;font-family:'Times New Roman','Liberation Serif',Tinos,serif;font-size:12pt;line-height:1;color:#000}
p,li{margin:0;white-space:break-spaces;font-kerning:none;text-rendering:geometricPrecision}
${PARAGRAPH_END_CSS}
${LIST_CSS}
header,footer{display:block;margin:0 0 6pt}
${TABLE_CSS}
.udf-tab{white-space:pre}
img{max-width:100%;vertical-align:bottom}
a{color:#0b5cad;text-decoration:underline}
${SIGNATURE_CSS}
${setupCss}
</style>
</head>
<body>
${setupMarker}${headers}${joined}${signatureHtml}${footers}
</body>
</html>`;
  }

  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
${renderPageCss(doc.properties)}
*{box-sizing:border-box}
body{margin:0;font-family:'Times New Roman','Liberation Serif',Tinos,serif;font-size:12pt;line-height:1;color:#000}
p,li{margin:0;white-space:break-spaces;font-kerning:none;text-rendering:geometricPrecision}
${PARAGRAPH_END_CSS}
${LIST_CSS}
header,footer{display:block;margin:0 0 6pt}
${TABLE_CSS}
.udf-tab{white-space:pre}
img{max-width:100%;vertical-align:bottom}
a{color:#0b5cad;text-decoration:underline}
${SIGNATURE_CSS}
${setupCss}
</style>
</head>
<body>
${setupMarker}${headers}${body}${signatureHtml}${footers}
</body>
</html>`;
}

/** Chromium PDF `headerTemplate`/`footerTemplate` için UDF üst/alt bilgi HTML'i. */
export interface UdfDecorations {
  headerHtml: string;
  footerHtml: string;
}

/** Chromium sayfa numarasını şablondaki `pageNumber`/`totalPages` sınıflarına yazar. */
function templatePageNumber(block: UDFHeader | UDFFooter): string {
  // Sınıflara Chromium yazar; başlangıç numarası ve "ilk sayfada gösterme" uygulanamaz.
  const view = pageNumberView(
    block.pageNumber && { ...block.pageNumber, 'pageNumber-pageStartNumStr': '' },
    PAGE_PLACEHOLDER,
    TOTAL_PLACEHOLDER,
  );
  if (!view) return '';
  const text = escapeHtml(view.text)
    .replace(String(PAGE_PLACEHOLDER), '<span class="pageNumber"></span>')
    .replace(String(TOTAL_PLACEHOLDER), '<span class="totalPages"></span>');
  return `<div class="udf-page-number" style="${pageNumberCss(block.type, view)}">${text}</div>`;
}

const PAGE_PLACEHOLDER = 900001;
const TOTAL_PLACEHOLDER = 900002;

function renderDecorationTemplate(
  doc: ParsedUdfDocument,
  styles: Map<string, UDFStyle>,
  kind: 'header' | 'footer',
): string {
  const blocks = doc.elements
    .filter(
      (element): element is UDFHeader | UDFFooter =>
        element.type === kind && !isTallDecoration(element),
    )
    .map((block) => ({
      block,
      content:
        renderElements(doc, styles, decorationBlocks(block), true) + templatePageNumber(block),
    }))
    .filter(({ content }) => content.trim().length > 0)
    .map(({ block, content }) => {
      const position = block.pageNumber ? ' style="position:relative"' : '';
      return `<${kind}${decorationAttr(block)}${position}>${content}</${kind}>`;
    });
  if (blocks.length === 0) return '';
  const bodyStyle =
    "width:100%;margin:0;padding:0;font-family:'Times New Roman','Liberation Serif',Tinos,serif;font-size:12pt;line-height:1;color:#000;-webkit-print-color-adjust:exact";
  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8">
<style>
*{box-sizing:border-box}
html,body{margin:0;padding:0;width:100%}
body{font-family:'Times New Roman','Liberation Serif',Tinos,serif;font-size:12pt;line-height:1;color:#000;-webkit-print-color-adjust:exact}
p,li{margin:0;white-space:break-spaces;font-kerning:none;text-rendering:geometricPrecision}
${PARAGRAPH_END_CSS}
${LIST_CSS}
${TABLE_CSS}
.udf-tab{white-space:pre}
img{max-width:100%;vertical-align:bottom}
a{color:#0b5cad;text-decoration:underline}
</style>
</head>
<body style="${bodyStyle}">${blocks.join('')}</body>
</html>`;
}

/**
 * UDF üst/alt bilgilerini Chromium `headerTemplate`/`footerTemplate` HTML'i
 * olarak döner. İlgili blok yoksa alan boş dizedir.
 */
export function renderUdfDecorations(doc: ParsedUdfDocument): UdfDecorations {
  const styles = styleMap(doc.styles);
  return {
    headerHtml: renderDecorationTemplate(doc, styles, 'header'),
    footerHtml: renderDecorationTemplate(doc, styles, 'footer'),
  };
}

/** Ekran (A4 kâğıt) için sayfa kenar boşlukları: UDF pt → CSS px. */
function paperPadding(properties: UDFProperties): string {
  const format = properties.pageFormat;
  const side = sideMargins(properties);
  const px = (pt: number) => Math.round(((pt * 96) / 72) * 100) / 100;
  return `${px(format.topMargin)}px ${px(side.right)}px ${px(format.bottomMargin)}px ${px(side.left)}px`;
}
