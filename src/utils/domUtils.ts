// shared/udf-converter/utils/domUtils.ts
import { HTMLElement, NodeType } from 'node-html-parser';

/**
 * HTML'de blok seviyesinde elementlerin listesi.
 */
const BLOCK_TAGS = new Set([
  'p',
  'div',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tr',
  'td',
  'th',
  'header',
  'footer',
  'section',
  'article',
  'main',
  'aside',
  'nav',
  'address',
  'blockquote',
  'pre',
  'figure',
  'figcaption',
  'hr',
  'fieldset',
  'form',
  'img',
]);

/**
 * Bir elementin blok seviyesinde olup olmadığını kontrol eder.
 */
export function isBlockElement(el: HTMLElement): boolean {
  const tag = el.tagName?.toLowerCase();
  return tag ? BLOCK_TAGS.has(tag) : false;
}

/**
 * Öğe sayfa kesmesi mi? (`page-break-before: always` ya da `data-page-break`)
 *
 * Hesaplanmış stil üst öğeden kopyalandığı için kesme yalnız bildirildiği öğede
 * sayılır; içindeki her blok ayrı kesme olmaz.
 */
export function isPageBreakElement(
  el: HTMLElement,
  computedStyles: Map<HTMLElement, Record<string, string>>,
): boolean {
  if (el.getAttribute('data-page-break') === 'true') return true;
  if (computedStyles.get(el)?.['page-break-before'] !== 'always') return false;
  if (/page-break-before\s*:\s*always/i.test(el.getAttribute('style') ?? '')) return true;
  const parent = el.parentNode as HTMLElement | null;
  return !parent || computedStyles.get(parent)?.['page-break-before'] !== 'always';
}

/**
 * Bir elementin inline olup olmadığını kontrol eder (basitçe blok değilse inline).
 */
export function isInlineElement(el: HTMLElement): boolean {
  return !isBlockElement(el);
}

/**
 * Bir elementin metin içeriğini alır (tüm alt text node'ları birleştirir).
 */
export function getElementText(el: HTMLElement): string {
  let text = '';
  for (const node of el.childNodes) {
    if (node.nodeType === NodeType.TEXT_NODE) {
      // text node
      text += node.textContent || '';
    } else if (node.nodeType === NodeType.ELEMENT_NODE) {
      // element node
      text += getElementText(node as HTMLElement);
    }
  }
  return text;
}
