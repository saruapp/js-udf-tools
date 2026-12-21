import { HTMLElement, NodeType, parse } from 'node-html-parser';

/**
 * HTML → DOCX ön-işlemi: CSS sınıflarını/stillerini turbodocx'in anladığı
 * satır içi biçime çevirir.
 *
 * Neden gerekli:
 * - `@turbodocx/html-to-docx` `<style>` bloklarındaki CSS sınıflarını
 *   uygulamaz (`.title`, `.bold`, `.center-bold`, `.bold-italic`…), yalnız
 *   inline `style` okur. Editör/şablon HTML'i ise iş-belgesi sınıflarını
 *   `<style>` içinde taşır → DOCX'te kalın/italik/hizalama kayboluyordu.
 * - Sağlayıcı inline `font-style:italic` ve `font-weight:700`'ü `w:i`/`w:b`
 *   olarak yazmaz; `<em>`/`<strong>` etiketlerini ve `font-weight:bold`
 *   yazar. Bu yüzden italik `<em>`, altı çizili `<u>`, üstü çizili `<s>`
 *   sarmalayıcılarına çevrilir; kalın `bold` değerine normalize edilir.
 * - `text-decoration` paragraf `<w:pPr>`'ına da yazıldığından blok yerine
 *   satır içi sarmalayıcı tercih edilir.
 *
 * `data-tab-stops` ve `tab-stops` bildirimi korunur (`injectTabStopMarkers`
 * bu ön-işlemden **sonra** çalışır). Yalnız `node-html-parser` kullanır;
 * tarayıcıda da çalışır.
 */

interface CssRule {
  selector: string;
  declarations: Record<string, string>;
  specificity: number;
  order: number;
}

const INHERITED_PROPERTIES = [
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'color',
  'line-height',
  'text-align',
  'text-decoration',
] as const;

/** Semantik etiketlerin HTMLParser ile aynı varsayılan biçimleri. */
const TAG_DEFAULT_STYLES: Record<string, Record<string, string>> = {
  strong: { 'font-weight': 'bold' },
  b: { 'font-weight': 'bold' },
  em: { 'font-style': 'italic' },
  i: { 'font-style': 'italic' },
  u: { 'text-decoration': 'underline' },
  s: { 'text-decoration': 'line-through' },
  strike: { 'text-decoration': 'line-through' },
  del: { 'text-decoration': 'line-through' },
};

const BLOCK_TAGS = new Set([
  'p',
  'div',
  'section',
  'article',
  'header',
  'footer',
  'main',
  'aside',
  'blockquote',
  'li',
  'ul',
  'ol',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
  'pre',
]);

const BLOCK_INLINE_STYLE_PROPERTIES = [
  'text-align',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'text-indent',
  'line-height',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'border',
  'border-top',
  'border-right',
  'border-bottom',
  'border-left',
  'border-collapse',
  'border-color',
  'border-style',
  'border-width',
  'tab-stops',
  'page-break-before',
  'page-break-after',
  'break-before',
  'break-after',
  'white-space',
  'width',
  'height',
  'min-width',
  'min-height',
  'max-width',
  'max-height',
  'display',
];

const TEXT_STYLE_PROPERTIES = [
  'font-family',
  'font-size',
  'color',
  'background-color',
  'background',
];

const SKIPPED_TAGS = new Set(['style', 'script', 'head', 'meta', 'title', 'link', 'noscript']);

/** CSS metninden `seçici { bildirimler }` kurallarını çıkarır. */
function extractCssRules(styles: string[]): CssRule[] {
  const rules: CssRule[] = [];
  let order = 0;
  for (const source of styles) {
    let css = source.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/!important/gi, '');
    // `@media` sarmalını aç (içerik normal kural gibi okunur).
    let previous = '';
    while (css !== previous) {
      previous = css;
      css = css.replace(/@media[^{]*\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g, '$1');
    }
    // `@page`, `@font-face` vb. at-rule bloklarını at.
    css = css.replace(/@[^{}]+\{(?:[^{}]*|\{[^{}]*\})*\}/g, ' ');

    const ruleRegex = /([^{}]+)\{([^{}]+)\}/g;
    let match: RegExpExecArray | null;
    while ((match = ruleRegex.exec(css)) !== null) {
      const declarations = parseDeclarations(match[2]);
      if (Object.keys(declarations).length === 0) continue;
      for (const rawSelector of match[1].split(',')) {
        const selector = rawSelector.trim();
        if (!selector || selector.startsWith('@')) continue;
        if (/[>+~:]/.test(selector)) continue; // desteklenmeyen birleştiriciler
        rules.push({
          selector,
          declarations,
          specificity: selectorSpecificity(selector),
          order: order++,
        });
      }
    }
  }
  return rules;
}

function parseDeclarations(block: string): Record<string, string> {
  const declarations: Record<string, string> = {};
  for (const raw of block.split(';')) {
    const declaration = raw.trim();
    if (!declaration) continue;
    const colon = declaration.indexOf(':');
    if (colon <= 0) continue;
    const property = declaration.slice(0, colon).trim().toLowerCase();
    const value = declaration
      .slice(colon + 1)
      .trim()
      .replace(/\s*!important\s*$/i, '')
      // Öznitelik çift tırnakla serileşir; CSS içindeki çift tırnak HTML
      // varlığına kaçıp motorda font ailesini bozar → tek tırnağa çevir.
      .replace(/"/g, "'");
    if (property && value) declarations[property] = value;
  }
  return declarations;
}

function selectorSpecificity(selector: string): number {
  const ids = (selector.match(/#[A-Za-z0-9_-]+/g) ?? []).length;
  const classes = (selector.match(/\.[A-Za-z0-9_-]+/g) ?? []).length;
  const attrs = (selector.match(/\[[^\]]+\]/g) ?? []).length;
  const stripped = selector
    .replace(/#[A-Za-z0-9_-]+/g, ' ')
    .replace(/\.[A-Za-z0-9_-]+/g, ' ')
    .replace(/\[[^\]]+\]/g, ' ');
  const tags = stripped
    .split(/[\s]+/)
    .filter((token) => /^[a-zA-Z][a-zA-Z0-9-]*$/.test(token)).length;
  return ids * 100 + (classes + attrs) * 10 + tags;
}

interface SimpleSelector {
  tag?: string;
  id?: string;
  classes: string[];
  attrs: Array<{ name: string; value?: string }>;
}

function parseSimpleSelector(selector: string): SimpleSelector | null {
  const trimmed = selector.trim();
  if (!trimmed || trimmed === '*') return { classes: [], attrs: [] };
  const simple: SimpleSelector = { classes: [], attrs: [] };
  let rest = trimmed;
  const attrRegex = /\[([^\]]+)\]/g;
  rest = rest.replace(attrRegex, (_match, inner: string) => {
    const [name, ...valueParts] = inner.split('=');
    const rawValue = valueParts.join('=').trim();
    simple.attrs.push({
      name: name.trim().toLowerCase(),
      ...(rawValue ? { value: rawValue.replace(/^['"]|['"]$/g, '').trim() } : {}),
    });
    return '';
  });
  const idMatch = rest.match(/#([A-Za-z0-9_-]+)/);
  if (idMatch) {
    simple.id = idMatch[1];
    rest = rest.replace(idMatch[0], '');
  }
  const classRegex = /\.([A-Za-z0-9_-]+)/g;
  let classMatch: RegExpExecArray | null;
  while ((classMatch = classRegex.exec(rest)) !== null) {
    simple.classes.push(classMatch[1]);
  }
  rest = rest.replace(classRegex, '').trim();
  if (rest && !/^[a-zA-Z][a-zA-Z0-9-]*$/.test(rest)) return null;
  if (rest) simple.tag = rest.toLowerCase();
  return simple;
}

function matchesSimple(el: HTMLElement, simple: SimpleSelector): boolean {
  const tag = el.tagName?.toLowerCase();
  if (simple.tag && tag !== simple.tag) return false;
  if (simple.id && el.id !== simple.id) return false;
  if (simple.classes.length > 0) {
    const classes = (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
    if (!simple.classes.every((name) => classes.includes(name))) return false;
  }
  for (const attr of simple.attrs) {
    const value = el.getAttribute(attr.name);
    if (value === undefined) return false;
    if (attr.value !== undefined && value.trim() !== attr.value) return false;
  }
  return true;
}

function matchesSelector(el: HTMLElement, selector: string): boolean {
  const parts = selector.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return false;
  const last = parseSimpleSelector(parts[parts.length - 1]);
  if (!last || !matchesSimple(el, last)) return false;

  let ancestor = el.parentNode as HTMLElement | null;
  for (let index = parts.length - 2; index >= 0; index -= 1) {
    const simple = parseSimpleSelector(parts[index]);
    if (!simple) return false;
    let found = false;
    while (ancestor) {
      if (matchesSimple(ancestor, simple)) {
        found = true;
        ancestor = ancestor.parentNode;
        break;
      }
      ancestor = ancestor.parentNode;
    }
    if (!found) return false;
  }
  return true;
}

function computeStyle(
  el: HTMLElement,
  parentStyle: Record<string, string>,
  rules: CssRule[],
): Record<string, string> {
  const computed: Record<string, string> = {};
  for (const property of INHERITED_PROPERTIES) {
    if (parentStyle[property] !== undefined) computed[property] = parentStyle[property];
  }
  const tag = el.tagName?.toLowerCase() ?? '';
  const defaults = TAG_DEFAULT_STYLES[tag];
  if (defaults) Object.assign(computed, defaults);

  const matching = rules
    .filter((rule) => matchesSelector(el, rule.selector))
    .sort((a, b) => a.specificity - b.specificity || a.order - b.order);
  for (const rule of matching) {
    Object.assign(computed, rule.declarations);
  }

  const inline = el.getAttribute('style');
  if (inline) Object.assign(computed, parseDeclarations(inline));
  return computed;
}

function isItalic(value?: string): boolean {
  return /\b(italic|oblique)\b/i.test(value ?? '');
}

function isBoldWeight(value?: string): boolean {
  const normalized = (value ?? '').trim().toLowerCase();
  if (normalized === 'bold' || normalized === 'bolder') return true;
  const numeric = Number.parseInt(normalized, 10);
  return Number.isFinite(numeric) && numeric >= 600;
}

function normalizeFontWeight(value: string): string {
  return isBoldWeight(value) ? 'bold' : 'normal';
}

function decorationsOf(value?: string): { underline: boolean; strike: boolean } {
  const normalized = value ?? '';
  return {
    underline: /\bunderline\b/i.test(normalized),
    strike: /\bline-through\b/i.test(normalized),
  };
}

function serializeStyle(
  el: HTMLElement,
  computed: Record<string, string>,
  tag: string,
): string | undefined {
  const parts: string[] = [];
  const seen = new Set<string>();
  const push = (property: string, value: string | undefined) => {
    if (!value || seen.has(property)) return;
    seen.add(property);
    parts.push(`${property}:${value}`);
  };

  for (const property of TEXT_STYLE_PROPERTIES) {
    push(property, computed[property]);
  }
  if (computed['font-weight'] !== undefined) {
    push('font-weight', normalizeFontWeight(computed['font-weight']));
  }

  const isBlock = BLOCK_TAGS.has(tag);
  if (isBlock) {
    for (const property of BLOCK_INLINE_STYLE_PROPERTIES) {
      push(property, computed[property]);
    }
  }
  if (tag === 'td' || tag === 'th') {
    push('vertical-align', computed['vertical-align']);
  }

  // Orijinal inline stil içindeki tanınmayan bildirimleri koru.
  const inline = el.getAttribute('style');
  if (inline) {
    for (const [property, value] of Object.entries(parseDeclarations(inline))) {
      if (property === 'font-style' || property === 'text-decoration') continue;
      if (
        (property === 'vertical-align' && !isBlock) ||
        (property === 'vertical-align' && (value === 'sub' || value === 'super'))
      ) {
        continue;
      }
      push(property, value);
    }
  }

  return parts.length > 0 ? parts.join(';') : undefined;
}

function wrapInlineSemantics(
  el: HTMLElement,
  computed: Record<string, string>,
  parentStyle: Record<string, string>,
  tag: string,
): void {
  let inner = el.innerHTML;
  if (!inner) return;

  const italic = isItalic(computed['font-style']);
  const parentItalic = isItalic(parentStyle['font-style']);
  const underline = decorationsOf(computed['text-decoration']).underline;
  const parentUnderline = decorationsOf(parentStyle['text-decoration']).underline;
  const strike = decorationsOf(computed['text-decoration']).strike;
  const parentStrike = decorationsOf(parentStyle['text-decoration']).strike;
  const vertical = (computed['vertical-align'] ?? '').toLowerCase();
  const parentVertical = (parentStyle['vertical-align'] ?? '').toLowerCase();

  if (italic && !parentItalic && tag !== 'em' && tag !== 'i') {
    inner = `<em>${inner}</em>`;
  }
  if (strike && !parentStrike && tag !== 's' && tag !== 'strike' && tag !== 'del') {
    inner = `<s>${inner}</s>`;
  }
  if (underline && !parentUnderline && tag !== 'u') {
    inner = `<u>${inner}</u>`;
  }
  if (vertical === 'super' && parentVertical !== 'super' && tag !== 'sup') {
    inner = `<sup>${inner}</sup>`;
  } else if (vertical === 'sub' && parentVertical !== 'sub' && tag !== 'sub') {
    inner = `<sub>${inner}</sub>`;
  }

  if (inner !== el.innerHTML) {
    el.innerHTML = inner;
  }
}

function walk(node: HTMLElement, parentStyle: Record<string, string>, rules: CssRule[]): void {
  const tag = node.tagName?.toLowerCase() ?? '';
  if (SKIPPED_TAGS.has(tag)) return;

  const computed = computeStyle(node, parentStyle, rules);

  const childElements: HTMLElement[] = [];
  for (const child of node.childNodes) {
    if (child.nodeType === NodeType.ELEMENT_NODE) {
      childElements.push(child as HTMLElement);
    }
  }
  for (const child of childElements) {
    walk(child, computed, rules);
  }

  if (tag && tag !== 'html' && tag !== 'body') {
    wrapInlineSemantics(node, computed, parentStyle, tag);
    const style = serializeStyle(node, computed, tag);
    if (style) node.setAttribute('style', style);
    else node.removeAttribute('style');
  }
}

/**
 * HTML'i DOCX motorunun anladığı satır içi biçime hazırlar.
 *
 * Girdi tam belge (`<html><head><style>…`) ya da gövde parçası olabilir.
 * İdempotenttir: zaten satır içi olan stiller aynı şekilde korunur.
 */
export function prepareHtmlForDocx(html: string): string {
  const root = parse(html);
  const styleElements = root.querySelectorAll('style');
  const rules = extractCssRules(styleElements.map((el) => el.textContent ?? ''));

  const childElements: HTMLElement[] = [];
  for (const child of root.childNodes) {
    if (child.nodeType === NodeType.ELEMENT_NODE) {
      childElements.push(child as HTMLElement);
    }
  }
  if (childElements.length === 0) {
    // Parça HTML (kök eleman yok): gövde gibi davran.
    const wrapper = parse(`<body>${html}</body>`);
    const body = wrapper.querySelector('body');
    if (!body) return html;
    const bodyChildren = body.childNodes.filter(
      (child) => child.nodeType === NodeType.ELEMENT_NODE,
    ) as HTMLElement[];
    for (const child of bodyChildren) walk(child, {}, rules);
    return body.innerHTML;
  }

  for (const child of childElements) {
    const tag = child.tagName?.toLowerCase();
    if (tag === 'html') {
      const body = child.querySelector('body');
      if (body) {
        const bodyChildren = body.childNodes.filter(
          (part) => part.nodeType === NodeType.ELEMENT_NODE,
        ) as HTMLElement[];
        const htmlComputed = computeStyle(child, {}, rules);
        const bodyComputed = computeStyle(body, htmlComputed, rules);
        for (const part of bodyChildren) walk(part, bodyComputed, rules);
      }
      // `head`/`style` korunur (motor yok sayar); diğer gövde dışı elemanlar atlanır.
    } else if (tag !== 'head') {
      walk(child, {}, rules);
    }
  }
  return root.toString();
}
