import JSZip from 'jszip';
import { injectTabStopScript, parseTabStops } from './tab-stops';
import { create } from 'xmlbuilder2';
import { UDFDocument } from '../models/UDFDocument';
import type { UDFSignature } from '../models/UDFSignature';
import { parseUdfSignature } from '../formats/udf-signature';
import {
  decorationBlocks,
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
import { compactBase64 } from '../utils/image-source';

/** Parsed model — kept as an alias so callers can name the direction. */
export type ParsedUdfDocument = UDFDocument;

interface XmlNode {
  nodeType: number;
  nodeName: string;
  childNodes: ArrayLike<XmlNode>;
  textContent: string | null;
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
    spaceBefore: numberAttr(node, 'SpaceBefore'),
    spaceAfter: numberAttr(node, 'SpaceAfter'),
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
    paragraphs: childrenNamed(node, 'paragraph').map(parseParagraph),
  };
}

function parseTable(node: XmlNode): UDFTable {
  const rows: UDFRow[] = childrenNamed(node, 'row').map((row) => ({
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

/** Üst/alt bilgi: paragraflar ve antet tabloları, belgedeki sıralarıyla. */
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
  };
}

function parseFooter(node: XmlNode): UDFFooter {
  const pageNumberSpec = textAttr(node, 'pageNumber-spec');
  return {
    type: 'footer',
    ...parseDecorationBlocks(node),
    background: numberAttr(node, 'background'),
    foreground: numberAttr(node, 'foreground'),
    ...(pageNumberSpec ? { pageNumberSpec } : {}),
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
      return { type: 'page-break' };
    default:
      return null;
  }
}

function parsePageFormat(node: XmlNode | undefined): UDFProperties['pageFormat'] {
  const orientation = attr(node, 'paperOrientation');
  return {
    mediaSizeName: textAttr(node, 'mediaSizeName') ?? '1',
    leftMargin: numberAttr(node, 'leftMargin') ?? 70.86,
    rightMargin: numberAttr(node, 'rightMargin') ?? 70.86,
    topMargin: numberAttr(node, 'topMargin') ?? 56.69,
    bottomMargin: numberAttr(node, 'bottomMargin') ?? 56.69,
    paperOrientation: orientation === '2' || orientation === 'landscape' ? 'landscape' : 'portrait',
    headerFOffset: numberAttr(node, 'headerFOffset'),
    footerFOffset: numberAttr(node, 'footerFOffset'),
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
  try {
    const zip = await JSZip.loadAsync(bytes);
    const contentFile = zip.file('content.xml');
    if (!contentFile) throw new Error('content.xml bulunamadı');
    const xml = await contentFile.async('string');
    root = create(xml).root().node as unknown as XmlNode;
    if (!root || root.nodeName !== 'template') {
      throw new Error('kök eleman <template> değil');
    }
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
    },
    elements,
    styles: stylesNode
      ? childrenNamed(stylesNode, 'style')
          .map(parseStyle)
          .filter((style) => style.name)
      : [],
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
  if (style.background !== undefined) css.push(`background:${color(style.background)}`);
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
function paragraphCss(paragraph: UDFParagraph): string {
  const css: string[] = [];
  const alignment = ALIGNMENTS[paragraph.alignment] ?? 'left';
  if (alignment !== 'left') css.push(`text-align:${alignment}`);
  if (paragraph.leftIndent) css.push(`margin-left:${paragraph.leftIndent}pt`);
  if (paragraph.rightIndent) css.push(`margin-right:${paragraph.rightIndent}pt`);
  if (paragraph.firstLineIndent) css.push(`text-indent:${paragraph.firstLineIndent}pt`);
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

function renderImage(image: UDFImage): string {
  if (!image.imageData) return '';
  const mime = imageMime(image.imageData);
  const sizeCss: string[] = [];
  const sizeAttrs: string[] = [];
  if (image.width) {
    const width = ptToPx(image.width);
    sizeCss.push(`width:${width}px`);
    sizeAttrs.push(`width="${width}"`);
  }
  if (image.height) {
    const height = ptToPx(image.height);
    sizeCss.push(`height:${height}px`);
    sizeAttrs.push(`height="${height}"`);
  }
  const style = sizeCss.length > 0 ? ` style="${sizeCss.join(';')}"` : '';
  const attrs = sizeAttrs.length > 0 ? ` ${sizeAttrs.join(' ')}` : '';
  return `<img src="data:${mime};base64,${escapeHtml(image.imageData)}" alt="${escapeHtml(
    image.description ?? '',
  )}"${attrs}${style}>`;
}

function renderParagraphContent(
  doc: ParsedUdfDocument,
  styles: Map<string, UDFStyle>,
  paragraph: UDFParagraph,
): string {
  let out = '';
  let visible = false;
  const contents = paragraphContents(paragraph);
  contents.forEach((reference, index) => {
    if (reference.image) {
      const image = renderImage(reference.image);
      out += image;
      if (image) visible = true;
      return;
    }
    if (reference.isTab) {
      out += '<span class="udf-tab">&#9;</span>';
      visible = true;
      return;
    }
    const text = doc.content.slice(reference.startOffset, reference.startOffset + reference.length);
    if (!text) return;
    // The writer appends a CDATA `\n` piece to every paragraph; it is a
    // separator, not visible content. A mid-paragraph `\n` reference is an
    // explicit line break (`<br>` in source HTML / hard break).
    if (text === '\n') {
      if (index === contents.length - 1) return;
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

/** Tek içeriği sola yaslı, girintisiz bir resim olan paragraf mı? */
function isBareImageParagraph(doc: ParsedUdfDocument, paragraph: UDFParagraph): boolean {
  if (paragraph.alignment === 1 || paragraph.alignment === 2) return false;
  if (paragraph.leftIndent || paragraph.firstLineIndent) return false;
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

function renderParagraph(
  doc: ParsedUdfDocument,
  styles: Map<string, UDFStyle>,
  paragraph: UDFParagraph,
  tag: 'p' | 'li' = 'p',
): string {
  const content = renderParagraphContent(doc, styles, paragraph);
  // Yalnız-resim paragrafı (tam sayfa tarama/tutanak): `<p>` sarmadan blok
  // `<img>` olarak basılır; satır yüksekliği sayfayı taşırmaz. Hizası ya da
  // girintisi varsa yerini kaybetmemesi için `<p>` içinde kalır.
  if (tag === 'p' && isBareImageParagraph(doc, paragraph)) return content;
  const css = paragraphCss(paragraph);
  const stops = parseTabStops(paragraph.tabStops);
  const stopsAttr = stops.length > 0 ? ` data-tab-stops="${stops.join(',')}"` : '';
  const inner = content || '&nbsp;';
  return css
    ? `<${tag} style="${css}"${stopsAttr}>${inner}</${tag}>`
    : `<${tag}${stopsAttr}>${inner}</${tag}>`;
}

function renderCell(
  doc: ParsedUdfDocument,
  styles: Map<string, UDFStyle>,
  cell: UDFCell,
  borderless: boolean,
): string {
  const attrs: string[] = [];
  if (cell.colspan && cell.colspan > 1) attrs.push(`colspan="${cell.colspan}"`);
  if (cell.rowspan && cell.rowspan > 1) attrs.push(`rowspan="${cell.rowspan}"`);
  const css: string[] = [];
  if (cell.border && cell.border !== 'borderNone') css.push('border:1px solid #000');
  else if (borderless) css.push('border:none');
  if (cell.fillColor !== undefined) css.push(`background:${color(cell.fillColor)}`);
  if (cell.align) {
    css.push(`vertical-align:${cell.align === 'vcenter' ? 'middle' : cell.align}`);
  }
  if (cell.hAlign) css.push(`text-align:${cell.hAlign}`);
  if (css.length > 0) attrs.push(`style="${css.join(';')}"`);
  const suffix = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
  const paragraphs = cell.paragraphs
    .map((paragraph) => renderParagraph(doc, styles, paragraph))
    .join('');
  return `<td${suffix}>${paragraphs}</td>`;
}

function renderTable(
  doc: ParsedUdfDocument,
  styles: Map<string, UDFStyle>,
  table: UDFTable,
): string {
  const borderless = table.border === 'borderNone';
  const rows = table.rows
    .map(
      (row: UDFRow) =>
        `<tr>${row.cells.map((cell) => renderCell(doc, styles, cell, borderless)).join('')}</tr>`,
    )
    .join('');
  return `<table${borderless ? ' style="border:none"' : ''}>${rows}</table>`;
}

function renderElements(
  doc: ParsedUdfDocument,
  styles: Map<string, UDFStyle>,
  elements: UDFElement[],
  inList: boolean,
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
        const listTag = element.bulleted ? 'ul' : 'ol';
        const items: string[] = [];
        let cursor = index;
        while (cursor < elements.length) {
          const item = elements[cursor];
          if (item.type !== 'paragraph' || (element.bulleted ? !item.bulleted : !item.numbered)) {
            break;
          }
          items.push(renderParagraph(doc, styles, item, 'li'));
          cursor += 1;
        }
        out += `<${listTag}>${items.join('')}</${listTag}>`;
        index = cursor - 1;
        break;
      }
      case 'table':
        out += renderTable(doc, styles, element);
        break;
      case 'image':
        out += renderImage(element);
        break;
      case 'page-break':
        out += '<div style="break-after:page"></div>';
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

function renderPageCss(properties: UDFProperties): string {
  const format = properties.pageFormat;
  const size = PAGE_SIZES[format.mediaSizeName] ?? 'A4';
  const orientation = format.paperOrientation === 'landscape' ? ' landscape' : '';
  return `@page{size:${size}${orientation};margin:${format.topMargin}pt ${format.rightMargin}pt ${format.bottomMargin}pt ${format.leftMargin}pt;}`;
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

function footerAttr(footer: UDFFooter): string {
  return footer.pageNumberSpec
    ? ` data-page-number-spec="${escapeHtml(footer.pageNumberSpec)}"`
    : '';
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
      (header) => `<header>${renderElements(doc, styles, decorationBlocks(header), true)}</header>`,
    )
    .join('');
  const footers = doc.elements
    .filter((element): element is UDFFooter => element.type === 'footer' && inBody(element))
    .map(
      (footer) =>
        `<footer${footerAttr(footer)}>${renderElements(doc, styles, decorationBlocks(footer), true)}</footer>`,
    )
    .join('');
  const bodyElements = doc.elements.filter(
    (element) => element.type !== 'header' && element.type !== 'footer',
  );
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
          `<div class="udf-page">${headers}${renderElements(doc, styles, elements, false)}${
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
p{margin:0;white-space:pre-wrap}
header,footer{display:block;margin:0 0 6pt}
table{border-collapse:collapse;width:100%}
td{border:0.5pt solid #000;padding:2pt 4pt;vertical-align:top}
.udf-tab{white-space:pre}
img{max-width:100%;vertical-align:bottom}
${SIGNATURE_CSS}
.udf-sheet-viewport{container-type:inline-size;width:100%;min-height:100vh;padding:24px 12px;background:#e9edf2;overflow:auto}
.udf-page{width:21cm;min-height:29.7cm;margin:0 auto;padding:${paperPadding(doc.properties)};background:#fff;box-shadow:0 10px 30px rgba(15,23,42,0.18);zoom:min(1, calc(100cqw / 21cm))}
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
p{margin:0;white-space:pre-wrap}
header,footer{display:block;margin:0 0 6pt}
table{border-collapse:collapse;width:100%}
td{border:0.5pt solid #000;padding:2pt 4pt;vertical-align:top}
.udf-tab{white-space:pre}
img{max-width:100%;vertical-align:bottom}
a{color:#0b5cad;text-decoration:underline}
${SIGNATURE_CSS}
</style>
</head>
<body>
${headers}${joined}${signatureHtml}${footers}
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
p{margin:0;white-space:pre-wrap}
header,footer{display:block;margin:0 0 6pt}
table{border-collapse:collapse;width:100%}
td{border:0.5pt solid #000;padding:2pt 4pt;vertical-align:top}
.udf-tab{white-space:pre}
img{max-width:100%;vertical-align:bottom}
a{color:#0b5cad;text-decoration:underline}
${SIGNATURE_CSS}
</style>
</head>
<body>
${headers}${body}${signatureHtml}${footers}
</body>
</html>`;
}

/** Chromium PDF `headerTemplate`/`footerTemplate` için UDF üst/alt bilgi HTML'i. */
export interface UdfDecorations {
  headerHtml: string;
  footerHtml: string;
}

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
      content: renderElements(doc, styles, decorationBlocks(block), true),
    }))
    .filter(({ content }) => content.trim().length > 0)
    .map(({ block, content }) => {
      const attr =
        kind === 'footer' && 'pageNumberSpec' in block && block.pageNumberSpec
          ? ` data-page-number-spec="${escapeHtml(block.pageNumberSpec)}"`
          : '';
      return `<${kind}${attr}>${content}</${kind}>`;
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
p{margin:0;white-space:pre-wrap}
table{border-collapse:collapse;width:100%}
td{border:0.5pt solid #000;padding:2pt 4pt;vertical-align:top}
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
  const px = (pt: number) => Math.round(((pt * 96) / 72) * 100) / 100;
  return `${px(format.topMargin)}px ${px(format.rightMargin)}px ${px(format.bottomMargin)}px ${px(format.leftMargin)}px`;
}
