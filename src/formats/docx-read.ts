import JSZip from 'jszip';
import { create } from 'xmlbuilder2';
import { htmlToUdfBytes } from './html';
import type { CmMargins } from './margins';

/**
 * `js-udf-tools/docx-read` — DOCX (OOXML) → HTML / UDF.
 *
 * `@turbodocx/html-to-docx` yalnız HTML → DOCX yönünü yapar; ters yön için
 * `word/document.xml` yürüyücüsü bu modüldedir. Kapsam (ilk sürüm):
 * paragraflar, run biçimleri (kalın/italik/altı çizili/üstü çizili/alt-üst
 * simge, renk, arka plan, font ailesi/boyutu), tab durakları (`w:tabs`) ve
 * `w:tab`, temel tablolar (colspan/rowspan, hücre arka planı/hizalaması),
 * basit listeler (`numbering.xml`), sayfa kenar boşlukları (`w:pgMar`).
 * Görseller/gömülü nesneler ve üstbilgi/altbilgi ilk sürümde dışarıdadır.
 *
 * **`w:pBdr` (SPEC §9.5):** `w:pBdr/w:bottom` (`val` `none`/`nil` değil) alt
 * kenarlığı taşıyan **son anlamlı paragraf** `<p>` yerine
 * `<footer data-page-number-spec="BSP32_2088">…</footer>` olarak yazılır
 * (yalnız çizgi paragrafıysa footer paragrafı HTML→UDF köprüsü metinsiz footer'ı
 * atlamadığı için sıfır genişlikli boşluk `U+200B` ile temsil edilir). Aday
 * yalnız gövdenin **doğrudan `w:p` çocukları** arasından seçilir: sondan geriye
 * boş paragraflar ve `w:sectPr` atlanır; `w:tbl`/`w:sdt` gibi bir yapıya
 * rastlanırsa aday aranmaz; iç içe `w:sdt` içeriği footer üretmez. Sondaki boş
 * paragraflar footer'dan sonra boş `<p>` üretmez. Gövde ortasındaki `w:pBdr`'lar
 * ve `top`/`left`/`right` kenarlıkları yok sayılır.
 *
 * Yalnız `jszip` + `xmlbuilder2` kullanır (ikisi de bağımlılık; tarayıcıda da
 * çalışır). Zorunlu bir peer bağımlılık yoktur.
 */

/** DOCX okunamadı: bozuk ZIP, `word/document.xml` yok veya XML geçersiz. */
export class DocxReadError extends Error {
  constructor(detail?: string) {
    super(
      `DOCX okunamadı${detail ? `: ${detail}` : ''}. Dosya bozuk veya desteklenmiyor olabilir.`,
    );
    this.name = 'DocxReadError';
  }
}

export interface DocxToUdfOptions {
  /** Kenar boşlukları (cm). Verilmezse belgedeki `w:pgMar` değeri kullanılır. */
  margins?: CmMargins;
}

interface XmlNode {
  nodeType: number;
  nodeName: string;
  childNodes: ArrayLike<XmlNode>;
  textContent: string | null;
  getAttribute(name: string): string | null;
  attributes?: ArrayLike<{ name: string; value: string }>;
}

function localName(name: string): string {
  const colon = name.indexOf(':');
  return colon >= 0 ? name.slice(colon + 1) : name;
}

function elementChildren(node: XmlNode | undefined): XmlNode[] {
  if (!node) return [];
  const children: XmlNode[] = [];
  for (let index = 0; index < node.childNodes.length; index += 1) {
    const child = node.childNodes[index];
    if (child.nodeType === 1) children.push(child);
  }
  return children;
}

function childrenNamed(node: XmlNode | undefined, name: string): XmlNode[] {
  return elementChildren(node).filter((child) => localName(child.nodeName) === name);
}

function firstNamed(node: XmlNode | undefined, name: string): XmlNode | undefined {
  return elementChildren(node).find((child) => localName(child.nodeName) === name);
}

function attr(node: XmlNode | undefined, name: string): string | null {
  if (!node) return null;
  const prefixed = node.getAttribute(`w:${name}`);
  if (prefixed !== null && prefixed !== undefined) return prefixed;
  const plain = node.getAttribute(name);
  if (plain !== null && plain !== undefined) return plain;
  if (node.attributes) {
    for (let index = 0; index < node.attributes.length; index += 1) {
      const item = node.attributes[index];
      if (localName(item.name) === name) return item.value;
    }
  }
  return null;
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
  const normalized = value.trim().toLowerCase();
  return !(normalized === '0' || normalized === 'false' || normalized === 'off');
}

function findFirst(node: XmlNode | undefined, name: string): XmlNode | undefined {
  if (!node) return undefined;
  for (const child of elementChildren(node)) {
    if (localName(child.nodeName) === name) return child;
    const nested = findFirst(child, name);
    if (nested) return nested;
  }
  return undefined;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function twipsToPt(value: number): number {
  return round2(value / 20);
}

function twipsToCm(value: number): number {
  return round2((value * 2.54) / 1440);
}

interface RunProps {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  vertAlign?: 'subscript' | 'superscript' | 'baseline';
  color?: string;
  background?: string;
  sizePt?: number;
  family?: string;
}

interface TabStopDef {
  posPt: number;
}

interface ParaProps {
  alignment?: 'left' | 'center' | 'right' | 'justify';
  marginTopPt?: number;
  marginBottomPt?: number;
  marginLeftPt?: number;
  marginRightPt?: number;
  textIndentPt?: number;
  lineHeight?: number;
  tabs?: TabStopDef[];
  numPr?: { numId: number; ilvl: number };
  /** `w:pBdr/w:bottom` alt kenarlığı (SPEC §9.5). */
  bottomBorder?: boolean;
}

function normalizeColor(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed || trimmed.toLowerCase() === 'auto') return undefined;
  if (/^[0-9a-f]{3}$/i.test(trimmed)) {
    return `#${trimmed
      .split('')
      .map((char) => char + char)
      .join('')}`.toLowerCase();
  }
  if (/^[0-9a-f]{6}$/i.test(trimmed)) return `#${trimmed}`.toLowerCase();
  return undefined;
}

function mergeRunProps(base: RunProps, rPr: XmlNode | undefined): RunProps {
  if (!rPr) return { ...base };
  const next: RunProps = { ...base };
  for (const child of elementChildren(rPr)) {
    switch (localName(child.nodeName)) {
      case 'b':
      case 'bCs': {
        const value = attr(child, 'val');
        next.bold = value === null || !['0', 'false', 'off'].includes(value.trim().toLowerCase());
        break;
      }
      case 'i':
      case 'iCs': {
        const value = attr(child, 'val');
        next.italic = value === null || !['0', 'false', 'off'].includes(value.trim().toLowerCase());
        break;
      }
      case 'u': {
        const value = attr(child, 'val')?.trim().toLowerCase();
        next.underline = value !== 'none' && value !== '0' && value !== 'false';
        break;
      }
      case 'strike':
      case 'dstrike': {
        const value = attr(child, 'val');
        next.strike = value === null || !['0', 'false', 'off'].includes(value.trim().toLowerCase());
        break;
      }
      case 'vertAlign': {
        const value = attr(child, 'val')?.trim().toLowerCase();
        if (value === 'subscript' || value === 'superscript' || value === 'baseline') {
          next.vertAlign = value;
        }
        break;
      }
      case 'color': {
        const color = normalizeColor(attr(child, 'val') ?? undefined);
        if (color) next.color = color;
        break;
      }
      case 'shd': {
        const fill = normalizeColor(attr(child, 'fill') ?? undefined);
        if (fill) next.background = fill;
        break;
      }
      case 'highlight': {
        const highlight = normalizeColor(attr(child, 'val') ?? undefined);
        if (highlight) next.background = highlight;
        break;
      }
      case 'sz': {
        const halfPoints = numberAttr(child, 'val');
        if (halfPoints !== undefined && halfPoints > 0) next.sizePt = round2(halfPoints / 2);
        break;
      }
      case 'rFonts': {
        const family =
          textAttr(child, 'ascii') ??
          textAttr(child, 'hAnsi') ??
          textAttr(child, 'cs') ??
          textAttr(child, 'eastAsia');
        if (family) next.family = family;
        break;
      }
      default:
        break;
    }
  }
  return next;
}

function mergeParaProps(base: ParaProps, pPr: XmlNode | undefined): ParaProps {
  if (!pPr) return { ...base };
  const next: ParaProps = { ...base, ...(base.tabs ? { tabs: [...base.tabs] } : {}) };
  for (const child of elementChildren(pPr)) {
    switch (localName(child.nodeName)) {
      case 'jc': {
        const value = attr(child, 'val')?.trim().toLowerCase();
        if (value === 'center') next.alignment = 'center';
        else if (value === 'right' || value === 'end') next.alignment = 'right';
        else if (value === 'both' || value === 'distribute') next.alignment = 'justify';
        else if (value === 'left' || value === 'start') next.alignment = 'left';
        break;
      }
      case 'spacing': {
        const before = numberAttr(child, 'before');
        if (before !== undefined) next.marginTopPt = twipsToPt(before);
        const after = numberAttr(child, 'after');
        if (after !== undefined) next.marginBottomPt = twipsToPt(after);
        const line = numberAttr(child, 'line');
        const lineRule = attr(child, 'lineRule')?.trim().toLowerCase();
        if (line !== undefined && line > 0 && (!lineRule || lineRule === 'auto')) {
          next.lineHeight = round2(line / 240);
        }
        break;
      }
      case 'ind': {
        const left = numberAttr(child, 'left') ?? numberAttr(child, 'start');
        if (left !== undefined) next.marginLeftPt = twipsToPt(left);
        const right = numberAttr(child, 'right') ?? numberAttr(child, 'end');
        if (right !== undefined) next.marginRightPt = twipsToPt(right);
        const firstLine = numberAttr(child, 'firstLine');
        if (firstLine !== undefined) next.textIndentPt = twipsToPt(firstLine);
        const hanging = numberAttr(child, 'hanging');
        if (hanging !== undefined) next.textIndentPt = twipsToPt(-hanging);
        break;
      }
      case 'tabs': {
        const tabs: TabStopDef[] = [];
        for (const tab of childrenNamed(child, 'tab')) {
          const val = attr(tab, 'val')?.trim().toLowerCase();
          if (val === 'clear' || val === 'none') continue;
          const pos = numberAttr(tab, 'pos');
          if (pos !== undefined && pos > 0) tabs.push({ posPt: twipsToPt(pos) });
        }
        next.tabs = tabs;
        break;
      }
      case 'numPr': {
        const numId = numberAttr(firstNamed(child, 'numId'), 'val');
        const ilvl = numberAttr(firstNamed(child, 'ilvl'), 'val') ?? 0;
        if (numId !== undefined) next.numPr = { numId, ilvl };
        break;
      }
      case 'pBdr': {
        const bottom = firstNamed(child, 'bottom');
        if (bottom) {
          const val = attr(bottom, 'val')?.trim().toLowerCase();
          if (val !== 'none' && val !== 'nil') next.bottomBorder = true;
        }
        break;
      }
      default:
        break;
    }
  }
  return next;
}

interface StyleDef {
  id: string;
  type: string;
  basedOn?: string;
  pPr?: XmlNode;
  rPr?: XmlNode;
}

interface ParsedStyles {
  defaultsRun: RunProps;
  defaultsPara: ParaProps;
  defs: Map<string, StyleDef>;
  defaultParaId?: string;
}

function parseStyles(root: XmlNode | null): ParsedStyles {
  const result: ParsedStyles = {
    defaultsRun: {},
    defaultsPara: {},
    defs: new Map(),
  };
  if (!root) return result;
  const docDefaults = findFirst(root, 'docDefaults');
  if (docDefaults) {
    const rPr = findFirst(firstNamed(docDefaults, 'rPrDefault'), 'rPr');
    result.defaultsRun = mergeRunProps({}, rPr);
    const pPr = findFirst(firstNamed(docDefaults, 'pPrDefault'), 'pPr');
    result.defaultsPara = mergeParaProps({}, pPr);
  }
  for (const style of childrenNamed(root, 'style')) {
    const id = textAttr(style, 'styleId');
    if (!id) continue;
    const type = textAttr(style, 'type') ?? 'paragraph';
    const basedOn = textAttr(firstNamed(style, 'basedOn'), 'val');
    const def: StyleDef = {
      id,
      type,
      ...(basedOn ? { basedOn } : {}),
      ...(firstNamed(style, 'pPr') ? { pPr: firstNamed(style, 'pPr') } : {}),
      ...(firstNamed(style, 'rPr') ? { rPr: firstNamed(style, 'rPr') } : {}),
    };
    result.defs.set(id, def);
    if (type === 'paragraph' && boolAttr(style, 'default')) {
      result.defaultParaId = id;
    }
  }
  return result;
}

function styleChain(styleId: string | undefined, styles: ParsedStyles): StyleDef[] {
  const chain: StyleDef[] = [];
  const seen = new Set<string>();
  let current = styleId;
  while (current && !seen.has(current)) {
    seen.add(current);
    const def = styles.defs.get(current);
    if (!def) break;
    chain.unshift(def);
    current = def.basedOn;
  }
  return chain;
}

function applyRunChain(
  base: RunProps,
  styleId: string | undefined,
  styles: ParsedStyles,
): RunProps {
  let props = { ...base };
  for (const def of styleChain(styleId, styles)) {
    props = mergeRunProps(props, def.rPr);
  }
  return props;
}

function applyParaChain(
  base: ParaProps,
  styleId: string | undefined,
  styles: ParsedStyles,
): ParaProps {
  let props = { ...base };
  for (const def of styleChain(styleId, styles)) {
    props = mergeParaProps(props, def.pPr);
  }
  return props;
}

interface NumberingInfo {
  numToAbstract: Map<number, number>;
  formats: Map<number, Map<number, string>>;
}

function parseNumbering(root: XmlNode | null): NumberingInfo {
  const info: NumberingInfo = { numToAbstract: new Map(), formats: new Map() };
  if (!root) return info;
  for (const abstract of childrenNamed(root, 'abstractNum')) {
    const abstractId = numberAttr(abstract, 'abstractNumId');
    if (abstractId === undefined) continue;
    const levels = new Map<number, string>();
    for (const level of childrenNamed(abstract, 'lvl')) {
      const ilvl = numberAttr(level, 'ilvl') ?? 0;
      const format = textAttr(firstNamed(level, 'numFmt'), 'val');
      if (format) levels.set(ilvl, format);
    }
    info.formats.set(abstractId, levels);
  }
  for (const num of childrenNamed(root, 'num')) {
    const numId = numberAttr(num, 'numId');
    const abstractId = numberAttr(firstNamed(num, 'abstractNumId'), 'val');
    if (numId !== undefined && abstractId !== undefined) {
      info.numToAbstract.set(numId, abstractId);
    }
  }
  return info;
}

function isBulletList(numId: number, ilvl: number, numbering: NumberingInfo): boolean {
  const abstractId = numbering.numToAbstract.get(numId);
  if (abstractId === undefined) return false;
  const levels = numbering.formats.get(abstractId);
  if (!levels) return false;
  const format = levels.get(ilvl) ?? levels.get(0);
  return format === 'bullet';
}

interface RenderContext {
  styles: ParsedStyles;
  numbering: NumberingInfo;
}

interface ParagraphData {
  props: ParaProps;
  /** Inline HTML parçaları; özel `PAGE_BREAK` belirteciyle ayrılmış olabilir. */
  tokens: Array<string | typeof PAGE_BREAK>;
}

const PAGE_BREAK = Symbol('page-break');

function runStyleCss(props: RunProps): string {
  const parts: string[] = [];
  if (props.family) {
    const family = props.family.replace(/["'<>]/g, '').trim();
    if (family) parts.push(`font-family:'${family}'`);
  }
  if (props.sizePt !== undefined) parts.push(`font-size:${props.sizePt}pt`);
  if (props.bold) parts.push('font-weight:bold');
  if (props.italic) parts.push('font-style:italic');
  const decorations: string[] = [];
  if (props.underline) decorations.push('underline');
  if (props.strike) decorations.push('line-through');
  if (decorations.length > 0) parts.push(`text-decoration:${decorations.join(' ')}`);
  if (props.color) parts.push(`color:${props.color}`);
  if (props.background) parts.push(`background-color:${props.background}`);
  return parts.join(';');
}

function paraStyleCss(props: ParaProps): string {
  const parts: string[] = [];
  if (props.alignment && props.alignment !== 'left') {
    parts.push(`text-align:${props.alignment}`);
  }
  if (props.marginTopPt !== undefined) parts.push(`margin-top:${props.marginTopPt}pt`);
  if (props.marginBottomPt !== undefined) parts.push(`margin-bottom:${props.marginBottomPt}pt`);
  if (props.marginLeftPt) parts.push(`margin-left:${props.marginLeftPt}pt`);
  if (props.marginRightPt) parts.push(`margin-right:${props.marginRightPt}pt`);
  if (props.textIndentPt) parts.push(`text-indent:${props.textIndentPt}pt`);
  if (props.lineHeight !== undefined && props.lineHeight > 0) {
    parts.push(`line-height:${props.lineHeight}`);
  }
  if (props.tabs && props.tabs.length > 0) {
    const stops = [...props.tabs]
      .map((tab) => tab.posPt)
      .filter((pos) => pos > 0)
      .sort((a, b) => a - b);
    const unique = [...new Set(stops)];
    if (unique.length > 0) {
      parts.push(`tab-stops:${unique.map((pos) => `${pos}pt`).join(' ')}`);
    }
  }
  return parts.join(';');
}

function paragraphStyleId(node: XmlNode, ctx: RenderContext): string | undefined {
  const pPr = firstNamed(node, 'pPr');
  return textAttr(firstNamed(pPr, 'pStyle'), 'val') ?? ctx.styles.defaultParaId;
}

function paragraphProps(node: XmlNode, ctx: RenderContext): ParaProps {
  const pPr = firstNamed(node, 'pPr');
  const styleId = paragraphStyleId(node, ctx);
  const base = applyParaChain(ctx.styles.defaultsPara, styleId, ctx.styles);
  return mergeParaProps(base, pPr);
}

function paragraphRunBase(node: XmlNode, ctx: RenderContext): RunProps {
  const styleId = paragraphStyleId(node, ctx);
  return applyRunChain(ctx.styles.defaultsRun, styleId, ctx.styles);
}

function runPropsFor(runNode: XmlNode, paragraphBase: RunProps, ctx: RenderContext): RunProps {
  const rPr = firstNamed(runNode, 'rPr');
  const styleId = textAttr(firstNamed(rPr, 'rStyle'), 'val');
  const withCharStyle = applyRunChain(paragraphBase, styleId, ctx.styles);
  return mergeRunProps(withCharStyle, rPr);
}

function pushRunText(
  text: string,
  props: RunProps,
  tokens: Array<string | typeof PAGE_BREAK>,
): void {
  if (!text) return;
  let html = escapeHtml(text)
    .replace(/\t/g, '<span class="udf-tab">&#9;</span>')
    .replace(/\r\n|\r|\n/g, '<br>');
  const css = runStyleCss(props);
  if (css) html = `<span style="${css}">${html}</span>`;
  if (props.vertAlign === 'superscript') html = `<sup>${html}</sup>`;
  else if (props.vertAlign === 'subscript') html = `<sub>${html}</sub>`;
  tokens.push(html);
}

function collectRunTokens(
  runNode: XmlNode,
  props: RunProps,
  tokens: Array<string | typeof PAGE_BREAK>,
): void {
  let text = '';
  const flush = () => {
    pushRunText(text, props, tokens);
    text = '';
  };
  for (const child of elementChildren(runNode)) {
    switch (localName(child.nodeName)) {
      case 't':
        text += child.textContent ?? '';
        break;
      case 'tab':
        text += '\t';
        break;
      case 'br': {
        const type = attr(child, 'type')?.trim().toLowerCase();
        if (type === 'page') {
          flush();
          tokens.push(PAGE_BREAK);
        } else {
          text += '\n';
        }
        break;
      }
      case 'cr':
        text += '\n';
        break;
      case 'noBreakHyphen':
        text += '-';
        break;
      case 'drawing':
      case 'pict':
      case 'object':
      case 'softHyphen':
      case 'fldChar':
      case 'instrText':
      case 'delText':
        break;
      default:
        break;
    }
  }
  flush();
}

function collectParagraphTokens(
  node: XmlNode,
  ctx: RenderContext,
  paragraphBase: RunProps,
  tokens: Array<string | typeof PAGE_BREAK>,
): void {
  for (const child of elementChildren(node)) {
    const name = localName(child.nodeName);
    if (name === 'pPr' || name === 'bookmarkStart' || name === 'bookmarkEnd') continue;
    if (name === 'r') {
      collectRunTokens(child, runPropsFor(child, paragraphBase, ctx), tokens);
      continue;
    }
    if (name === 'hyperlink' || name === 'ins' || name === 'smartTag' || name === 'fldSimple') {
      collectParagraphTokens(child, ctx, paragraphBase, tokens);
      continue;
    }
    if (name === 'sdt' || name === 'sdtContent' || name === 'customXml') {
      const content = name === 'sdt' ? firstNamed(child, 'sdtContent') : child;
      if (content) collectParagraphTokens(content, ctx, paragraphBase, tokens);
    }
    // `w:del`, `w:proofErr`, `w:commentRangeStart` vb. atlanır.
  }
}

function paragraphData(node: XmlNode, ctx: RenderContext): ParagraphData {
  const props = paragraphProps(node, ctx);
  const base = paragraphRunBase(node, ctx);
  const tokens: Array<string | typeof PAGE_BREAK> = [];
  collectParagraphTokens(node, ctx, base, tokens);
  return { props, tokens };
}

function splitSegments(tokens: Array<string | typeof PAGE_BREAK>): string[] {
  const segments: string[] = [];
  let current: string[] = [];
  for (const token of tokens) {
    if (token === PAGE_BREAK) {
      segments.push(current.join(''));
      current = [];
    } else {
      current.push(token);
    }
  }
  segments.push(current.join(''));
  return segments;
}

const FOOTER_PAGE_NUMBER_SPEC = 'BSP32_2088';

function renderParagraph(node: XmlNode, ctx: RenderContext): string {
  const { props, tokens } = paragraphData(node, ctx);
  const css = paraStyleCss(props);
  const style = css ? ` style="${css}"` : '';
  const segments = splitSegments(tokens);
  return segments
    .map((segment, index) => {
      const breakHtml = index > 0 ? '<div style="page-break-before:always"></div>' : '';
      return `${breakHtml}<p${style}>${segment}</p>`;
    })
    .join('');
}

function renderFooterParagraph(node: XmlNode, ctx: RenderContext): string {
  const { props, tokens } = paragraphData(node, ctx);
  const css = paraStyleCss(props);
  const style = css ? ` style="${css}"` : '';
  const segments = splitSegments(tokens);
  // Yalnız çizgi paragrafı: HTML→UDF köprüsü metinsiz footer'ı atlar; sıfır
  // genişlikli boşlukla (UDF-Toolkit deseni) görünmez paragraf üret.
  const parts = segments.every((segment) => segment.trim() === '') ? ['\u200B'] : segments;
  return `<footer data-page-number-spec="${FOOTER_PAGE_NUMBER_SPEC}">${parts
    .map((segment) => `<p${style}>${segment}</p>`)
    .join('')}</footer>`;
}

function isParagraphEmpty(node: XmlNode, ctx: RenderContext): boolean {
  const { tokens } = paragraphData(node, ctx);
  return tokens.every((token) => typeof token === 'string' && token.trim() === '');
}

/**
 * Belge sonundan geriye yürüyerek footer adayı paragrafı bulur: sondaki boş
 * paragraflar (kenarlıksız) atlanır; ilk kalan paragraf `bottomBorder`
 * taşıyorsa footer olur (SPEC §9.5). Arada tablo/metinli paragraf varsa aday yok.
 */
function footerParagraphIndex(
  body: XmlNode,
  ctx: RenderContext,
  children: XmlNode[],
): number | null {
  for (let index = children.length - 1; index >= 0; index -= 1) {
    const child = children[index];
    const name = localName(child.nodeName);
    if (name === 'sectPr') continue;
    if (name !== 'p') return null;
    if (paragraphProps(child, ctx).bottomBorder) return index;
    if (isParagraphEmpty(child, ctx)) continue;
    return null;
  }
  return null;
}

function renderListItem(node: XmlNode, ctx: RenderContext): string {
  const { props, tokens } = paragraphData(node, ctx);
  const css = paraStyleCss(props);
  const style = css ? ` style="${css}"` : '';
  const segments = splitSegments(tokens);
  return `<li${style}>${segments.join('<br>')}</li>`;
}

interface CellDef {
  html: string;
  colSpan: number;
  rowSpan: number;
  background?: string;
  verticalAlign?: string;
}

function normalizeFill(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const normalized = value.trim().toLowerCase();
  if (!normalized || normalized === 'auto' || normalized === 'none') return undefined;
  const color = normalizeColor(normalized);
  return color;
}

function cellContent(cell: XmlNode, ctx: RenderContext): string {
  let html = '';
  for (const child of elementChildren(cell)) {
    const name = localName(child.nodeName);
    if (name === 'p') html += renderParagraph(child, ctx);
    else if (name === 'tbl') html += renderTable(child, ctx);
    else if (name === 'sdt' || name === 'sdtContent') {
      const content = name === 'sdt' ? firstNamed(child, 'sdtContent') : child;
      if (content) html += cellContent(content, ctx);
    }
  }
  return html;
}

function renderTable(table: XmlNode, ctx: RenderContext): string {
  const rows: CellDef[][] = [];
  const vertical = new Map<number, CellDef>();
  for (const rowNode of childrenNamed(table, 'tr')) {
    const row: CellDef[] = [];
    let column = 0;
    for (const cellNode of childrenNamed(rowNode, 'tc')) {
      const tcPr = firstNamed(cellNode, 'tcPr');
      const gridSpan = numberAttr(firstNamed(tcPr, 'gridSpan'), 'val') ?? 1;
      const vMergeNode = firstNamed(tcPr, 'vMerge');
      const vMergeValue = vMergeNode
        ? (attr(vMergeNode, 'val')?.trim().toLowerCase() ?? 'continue')
        : null;
      const background = normalizeFill(attr(firstNamed(tcPr, 'shd'), 'fill') ?? undefined);
      const verticalAlias = attr(firstNamed(tcPr, 'vAlign'), 'val')?.trim().toLowerCase();

      if (vMergeValue === 'continue') {
        const above = vertical.get(column);
        if (above) above.rowSpan += 1;
        column += gridSpan;
        continue;
      }

      const cell: CellDef = {
        html: cellContent(cellNode, ctx),
        colSpan: gridSpan,
        rowSpan: 1,
        ...(background ? { background } : {}),
        ...(verticalAlias === 'center'
          ? { verticalAlign: 'middle' }
          : verticalAlias === 'bottom' || verticalAlias === 'top'
            ? { verticalAlign: verticalAlias }
            : {}),
      };
      row.push(cell);
      if (vMergeValue === 'restart') {
        for (let offset = 0; offset < gridSpan; offset += 1) vertical.set(column + offset, cell);
      } else {
        for (let offset = 0; offset < gridSpan; offset += 1) vertical.delete(column + offset);
      }
      column += gridSpan;
    }
    rows.push(row);
  }

  const rowsHtml = rows
    .map((row) => {
      const cellsHtml = row
        .map((cell) => {
          const attrs: string[] = [];
          if (cell.colSpan > 1) attrs.push(`colspan="${cell.colSpan}"`);
          if (cell.rowSpan > 1) attrs.push(`rowspan="${cell.rowSpan}"`);
          const styleParts: string[] = [];
          if (cell.background) styleParts.push(`background-color:${cell.background}`);
          if (cell.verticalAlign) styleParts.push(`vertical-align:${cell.verticalAlign}`);
          if (styleParts.length > 0) attrs.push(`style="${styleParts.join(';')}"`);
          const attrStr = attrs.length > 0 ? ` ${attrs.join(' ')}` : '';
          return `<td${attrStr}>${cell.html}</td>`;
        })
        .join('');
      return `<tr>${cellsHtml}</tr>`;
    })
    .join('');
  return `<table>${rowsHtml}</table>`;
}

function listInfo(node: XmlNode, ctx: RenderContext): { type: 'ul' | 'ol'; numId: number } | null {
  const props = paragraphProps(node, ctx);
  if (!props.numPr) return null;
  const type = isBulletList(props.numPr.numId, props.numPr.ilvl, ctx.numbering) ? 'ul' : 'ol';
  return { type, numId: props.numPr.numId };
}

function renderBodyChildren(
  body: XmlNode,
  ctx: RenderContext,
  marginsOut: { value?: CmMargins },
  allowFooter = true,
): string {
  let html = '';
  let openList: { type: 'ul' | 'ol'; numId: number } | null = null;
  const closeList = () => {
    if (openList) {
      html += `</${openList.type}>`;
      openList = null;
    }
  };

  const children = elementChildren(body);
  const footerIndex = allowFooter ? footerParagraphIndex(body, ctx, children) : null;
  for (let index = 0; index < children.length; index += 1) {
    const child = children[index];
    const name = localName(child.nodeName);
    if (name === 'p') {
      if (index === footerIndex) {
        closeList();
        html += renderFooterParagraph(child, ctx);
        continue;
      }
      if (footerIndex !== null && index > footerIndex && isParagraphEmpty(child, ctx)) {
        continue;
      }
      const info = listInfo(child, ctx);
      if (info) {
        if (!openList || openList.type !== info.type || openList.numId !== info.numId) {
          closeList();
          openList = info;
          html += `<${info.type}>`;
        }
        html += renderListItem(child, ctx);
      } else {
        closeList();
        html += renderParagraph(child, ctx);
      }
    } else if (name === 'tbl') {
      closeList();
      html += renderTable(child, ctx);
    } else if (name === 'sectPr') {
      closeList();
      const pageMargins = readPageMargins(child);
      if (pageMargins) marginsOut.value = pageMargins;
    } else if (name === 'sdt' || name === 'sdtContent') {
      closeList();
      const content = name === 'sdt' ? firstNamed(child, 'sdtContent') : child;
      // İç içe `sdt` belge sonu sayılmaz → footer adayı aranmaz (SPEC §9.5).
      if (content) html += renderBodyChildren(content, ctx, marginsOut, false);
    }
  }
  closeList();
  return html;
}

function readPageMargins(sectPr: XmlNode): CmMargins | undefined {
  const pgMar = firstNamed(sectPr, 'pgMar');
  if (!pgMar) return undefined;
  const top = numberAttr(pgMar, 'top');
  const right = numberAttr(pgMar, 'right');
  const bottom = numberAttr(pgMar, 'bottom');
  const left = numberAttr(pgMar, 'left');
  if (top === undefined || right === undefined || bottom === undefined || left === undefined) {
    return undefined;
  }
  const margins: CmMargins = {
    top: twipsToCm(top),
    right: twipsToCm(right),
    bottom: twipsToCm(bottom),
    left: twipsToCm(left),
  };
  const valid = [margins.top, margins.right, margins.bottom, margins.left].every(
    (value) => Number.isFinite(value) && value >= 0 && value < 12,
  );
  return valid ? margins : undefined;
}

async function readXml(zip: JSZip, path: string): Promise<XmlNode | null> {
  const file = zip.file(path);
  if (!file) return null;
  try {
    const xml = await file.async('string');
    return create(xml).root().node as unknown as XmlNode;
  } catch {
    return null;
  }
}

interface ParsedDocx {
  html: string;
  margins?: CmMargins;
}

async function parseDocx(bytes: Uint8Array): Promise<ParsedDocx> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(bytes);
  } catch {
    throw new DocxReadError('ZIP arşivi açılamadı');
  }
  const documentRoot = await readXml(zip, 'word/document.xml');
  if (!documentRoot) throw new DocxReadError('word/document.xml bulunamadı veya geçersiz');
  const body = firstNamed(documentRoot, 'body');
  if (!body) throw new DocxReadError('belge gövdesi (w:body) bulunamadı');

  const stylesRoot = await readXml(zip, 'word/styles.xml');
  const numberingRoot = await readXml(zip, 'word/numbering.xml');
  const ctx: RenderContext = {
    styles: parseStyles(stylesRoot),
    numbering: parseNumbering(numberingRoot),
  };
  const marginsOut: { value?: CmMargins } = {};
  // sectPr genelde gövdenin sonundadır; kenar boşluklarını önce çıkar.
  const sectPr = findFirst(body, 'sectPr');
  if (sectPr) {
    const margins = readPageMargins(sectPr);
    if (margins) marginsOut.value = margins;
  }
  const html = renderBodyChildren(body, ctx, marginsOut);
  return {
    html,
    ...(marginsOut.value ? { margins: marginsOut.value } : {}),
  };
}

/**
 * DOCX baytları → gövde HTML parçası (`<p>`, `<table>`, `<ul>/<ol>`).
 *
 * Paragraflar, kalın/italik/altı çizili/üstü çizili/alt-üst simge,
 * tab durakları (`tab-stops` stili + `.udf-tab` sekmeleri) ve temel tablolar
 * korunur. Görseller/üstbilgi/altbilgi bu sürümde dışarıdadır.
 */
export async function docxToHtml(bytes: Uint8Array): Promise<string> {
  const { html } = await parseDocx(bytes);
  return html;
}

/**
 * DOCX baytları → UDF baytları.
 *
 * `docxToHtml` çıktısı mevcut `htmlToUdfBytes` yazıcısına verilir; kenar
 * boşlukları `options.margins` verilmezse belgenin `w:pgMar` değerlerinden
 * alınır.
 */
export async function docxToUdf(
  bytes: Uint8Array,
  options: DocxToUdfOptions = {},
): Promise<Uint8Array> {
  const parsed = await parseDocx(bytes);
  const margins = options.margins ?? parsed.margins;
  return htmlToUdfBytes(parsed.html, margins ? { margins } : undefined);
}
