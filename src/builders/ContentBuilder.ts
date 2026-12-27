import { HTMLElement, NodeType } from 'node-html-parser';
import { isBlockElement } from '../utils/domUtils';

/** İçindeki resmin satır içi sayıldığı bloklar. */
const TEXT_BLOCK_TAG = /^(?:p|h[1-6]|li)$/;

export interface TextPiece {
  text: string;
  startOffset: number;
  length: number;
  /** Sekme karakteri (UDF `<tab/>`). */
  isTab?: boolean;
  /** Satır içi resim (`<img>`); `text` yer tutucu karakterdir. */
  image?: HTMLElement;
  /** `<br>` kaynaklı paragraf içi satır sonu (kapanış `\n` parçasından ayrılır). */
  isBreak?: boolean;
  element: HTMLElement;
  ownerElement: HTMLElement;
  blockElement: HTMLElement;
  styleName: string;
}

export interface ContentBuildResult {
  fullText: string;
  blockElements: HTMLElement[];
  blockTextPieces: Map<HTMLElement, TextPiece[]>;
  imageOffsets: Map<HTMLElement, number>;
}

export class ContentBuilder {
  build(
    root: HTMLElement,
    computedStyles: Map<HTMLElement, Record<string, string>>,
  ): ContentBuildResult {
    const fullText: string[] = [];
    const blockElements: HTMLElement[] = [];
    const blockTextPieces = new Map<HTMLElement, TextPiece[]>();
    const imageOffsets = new Map<HTMLElement, number>();

    let currentOffset = 0;
    // Tek paylaşılan blok: alt bloktan dönünce bayat konteynere metin yazılmasını
    // engeller (paragraf sırası DOM sırasıyla aynı kalır).
    let currentBlock: HTMLElement | null = null;

    const body = root.querySelector('body');
    const traversalRoot = body || root;

    // UYAP export paritesi: her metin paragrafı CDATA'da kendi `\n` parçasıyla
    // biter (resmî UDF'lerde `startOffset=N length=1` olarak görülür). Bu olmadan
    // ardışık paragrafların metni CDATA'da yapışır (`BirinciIkinci`).
    const appendBlockNewline = (block: HTMLElement): void => {
      const pieces = blockTextPieces.get(block);
      if (!pieces) return;
      if (pieces.length === 0) return;
      const last = pieces[pieces.length - 1];
      // `isBreak`: paragrafın son öğesi `<br>` ise kapanış `\n`'i yine eklenir.
      if (last && !last.isBreak && last.text.endsWith('\n')) return;
      pieces.push({
        text: '\n',
        startOffset: currentOffset,
        length: 1,
        element: block,
        ownerElement: block,
        blockElement: block,
        styleName: 'default',
      });
      fullText.push('\n');
      currentOffset += 1;
    };

    /**
     * `<br>` → paragraf içi satır sonu (`\n`).
     *
     * Kaynak HTML'deki biçimlendirme boşluğuna (satır sonu karakterinin
     * varlığına) bağlı kalmaz; paragraf kapanış `\n`'inden `isBreak` ile
     * ayrılır (render `<br>` üretir).
     */
    const appendBreak = (element: HTMLElement): void => {
      if (!currentBlock) {
        const block = this.findNearestBlock(element, traversalRoot);
        if (!blockTextPieces.has(block)) {
          blockElements.push(block);
          blockTextPieces.set(block, []);
        }
        currentBlock = block;
      }
      const parent = element.parentNode;
      blockTextPieces.get(currentBlock)!.push({
        text: '\n',
        startOffset: currentOffset,
        length: 1,
        isBreak: true,
        element: parent,
        ownerElement: parent,
        blockElement: currentBlock,
        styleName: 'default',
      });
      fullText.push('\n');
      currentOffset += 1;
    };

    /**
     * `<img>` → `\uFFFC` yer tutucusu + resim parçası.
     *
     * Paragraf, başlık, madde ya da yazı içindeki resim o bloğun parçasıdır ve
     * sırasını korur. Bunların dışındaki çıplak resim kendi paragrafıdır
     * (UYAP örn. `<image .../><content startOffset="1" length="1"/>`).
     */
    const appendImage = (element: HTMLElement): void => {
      const textBlock = this.textBlockOf(element, traversalRoot);
      const block = textBlock ?? element;
      if (!blockTextPieces.has(block)) {
        blockElements.push(block);
        blockTextPieces.set(block, []);
      }
      currentBlock = block;
      blockTextPieces.get(block)!.push({
        text: '\uFFFC',
        startOffset: currentOffset,
        length: 1,
        image: element,
        element,
        ownerElement: element,
        blockElement: block,
        styleName: 'default',
      });
      imageOffsets.set(element, currentOffset);
      fullText.push('\uFFFC');
      currentOffset += 1;
      if (!textBlock) appendBlockNewline(element);
    };

    const traverseChildren = (el: HTMLElement) => {
      // Kaynak HTML'de `<br/>` sonrası satır sonu yalnız biçimlendirmedir;
      // açık break zaten eklendi (CDATA'da çift `\n` oluşmasın).
      let afterBreak = false;
      for (const node of el.childNodes) {
        if (node.nodeType === NodeType.ELEMENT_NODE) {
          const element = node as HTMLElement;
          const tag = element.tagName?.toLowerCase();
          afterBreak = false;

          if (tag === 'style' || tag === 'script' || tag === 'head') {
            continue;
          }

          if (tag === 'br') {
            appendBreak(element);
            afterBreak = true;
            continue;
          }

          if (tag === 'img') {
            appendImage(element);
            continue;
          }

          if (isBlockElement(element)) {
            // `class="blank-line"` veya içeriksiz `<p>` → içeriği tek `\n` olan
            // boş satır paragrafı (UYAP editör export'larındaki boş satır
            // konvansiyonu: `<paragraph><content length="1"/></paragraph>`).
            if (this.isBlankLine(element) || this.isEmptyParagraph(element)) {
              blockElements.push(element);
              blockTextPieces.set(element, []);
              const blankPiece: TextPiece = {
                text: '\n',
                startOffset: currentOffset,
                length: 1,
                element,
                ownerElement: element,
                blockElement: element,
                styleName: 'default',
              };
              blockTextPieces.get(element)!.push(blankPiece);
              fullText.push('\n');
              currentOffset += 1;
              continue;
            }

            const styles = computedStyles.get(element) || {};
            const isPageBreak = styles['page-break-before'] === 'always';
            const visible = this.hasVisibleContent(element);
            // Boş tablo hücresi: UYAP en az bir içerik bekler; boşluk karakteri
            // yazılır (resmî editörün boş hücre karşılığı).
            if ((tag === 'td' || tag === 'th') && !visible) {
              const spacePiece: TextPiece = {
                text: ' ',
                startOffset: currentOffset,
                length: 1,
                element,
                ownerElement: element,
                blockElement: element,
                styleName: 'default',
              };
              blockTextPieces.set(element, [spacePiece]);
              fullText.push(' ');
              currentOffset += 1;
            }
            // Boş `page-break` div'leri metin içermez ama yine de eleman
            // sırasına girmeli (SPEC: page-break-before desteği). Boş tablo da
            // (tüm hücreler boş) öğe ağacında yer almalı; aksi halde tablo
            // düşer.
            if (isPageBreak || visible || tag === 'table') {
              blockElements.push(element);
              blockTextPieces.set(element, []);
              currentBlock = element;
            }
          }

          traverseChildren(element);

          // Paragrafın kendi metni bittiyse (alt blok konteyneri devralmadıysa)
          // resmî UYAP export'larındaki gibi satır sonu parçasını ekle.
          if (isBlockElement(element)) {
            appendBlockNewline(element);
          }
        } else if (node.nodeType === NodeType.TEXT_NODE) {
          let text = node.textContent || '';
          if (afterBreak) {
            text = text.replace(/^\r?\n/, '');
            afterBreak = false;
          }
          // Yalnız sekme içeren metin düğümü de UDF `<tab/>` üretir.
          // Resimli paragrafta resimlerin arasındaki boşluk da içeriktir.
          if (
            text.trim().length > 0 ||
            text.indexOf('	') !== -1 ||
            this.isSpaceBesideImage(text, node.parentNode, traversalRoot)
          ) {
            if (!currentBlock) {
              currentBlock = node.parentNode;
              if (!blockTextPieces.has(currentBlock)) {
                blockElements.push(currentBlock);
                blockTextPieces.set(currentBlock, []);
              }
            }

            // Sekmeler ayrı `<tab/>` elemanı olur; CDATA'da 1 karakter kalır.
            const parts = text.split('\t');
            parts.forEach((part, index) => {
              if (part.length > 0) {
                const textPiece: TextPiece = {
                  text: part,
                  startOffset: currentOffset,
                  length: part.length,
                  element: node.parentNode,
                  ownerElement: node.parentNode,
                  blockElement: currentBlock!,
                  styleName: this.getStyleName(node.parentNode, computedStyles),
                };
                blockTextPieces.get(currentBlock!)!.push(textPiece);
                fullText.push(part);
                currentOffset += part.length;
              }
              if (index < parts.length - 1) {
                const tabPiece: TextPiece = {
                  text: '\t',
                  startOffset: currentOffset,
                  length: 1,
                  isTab: true,
                  element: node.parentNode,
                  ownerElement: node.parentNode,
                  blockElement: currentBlock!,
                  styleName: 'default',
                };
                blockTextPieces.get(currentBlock!)!.push(tabPiece);
                fullText.push('\t');
                currentOffset += 1;
              }
            });
          }
        }
      }
    };

    traverseChildren(traversalRoot);

    return {
      fullText: fullText.join(''),
      blockElements,
      blockTextPieces,
      imageOffsets,
    };
  }

  /** Boş satır işareti: `<p class="blank-line"></p>`. */
  private isBlankLine(el: HTMLElement): boolean {
    const classAttr = el.getAttribute('class') || '';
    return classAttr.split(/\s+/).includes('blank-line');
  }

  /**
   * İçeriksiz paragraf: `<p></p>` ya da yalnız boşluk/NBSP içeren
   * `<p>&nbsp;</p>` (UYAP'tan içe aktarılan boş satırlar böyle render edilir).
   * Yalnız sekme içeren paragraf görünür içeriktir (`<tab/>` olur).
   */
  private isEmptyParagraph(el: HTMLElement): boolean {
    if (el.tagName?.toLowerCase() !== 'p') return false;
    if (this.hasVisibleContent(el)) return false;
    return !(el.textContent || '').includes('\t');
  }

  /** Resmin satır içinde durduğu yazı bloğu; resim çıplaksa `null`. */
  private textBlockOf(img: HTMLElement, root: HTMLElement): HTMLElement | null {
    const block = this.findNearestBlock(img.parentNode, root);
    const tag = block.tagName?.toLowerCase();
    if (!tag) return null;
    if (TEXT_BLOCK_TAG.test(tag)) return block;
    // Kapsayıcıda (hücre, bölüm…) resmin yanında çıplak yazı varsa.
    const besideText = block.childNodes.some((node) => {
      if (node.nodeType === NodeType.ELEMENT_NODE && isBlockElement(node as HTMLElement)) {
        return false;
      }
      return (node.textContent || '').trim().length > 0;
    });
    return besideText ? block : null;
  }

  /** Resimli paragrafta satır sonu içermeyen boşluk mu? (resimlerin arası açılır) */
  private isSpaceBesideImage(text: string, parent: HTMLElement, root: HTMLElement): boolean {
    if (text.length === 0 || /[\r\n]/.test(text)) return false;
    const block = this.findNearestBlock(parent, root);
    return (
      TEXT_BLOCK_TAG.test(block.tagName?.toLowerCase() ?? '') && block.querySelector('img') !== null
    );
  }

  private isInBody(el: HTMLElement): boolean {
    let current: HTMLElement | null = el;
    while (current) {
      const tag = current.tagName?.toLowerCase();
      if (tag === 'body') return true;
      if (tag === 'head' || tag === 'style' || tag === 'script') return false;
      current = current.parentNode;
    }
    return false;
  }

  private getStyleName(
    el: HTMLElement,
    computedStyles: Map<HTMLElement, Record<string, string>>,
  ): string {
    const styles = computedStyles.get(el);
    if (!styles) return 'default';
    return 'default';
  }

  findNearestBlock(el: HTMLElement, root: HTMLElement): HTMLElement {
    let current: HTMLElement | null = el;
    while (current && !isBlockElement(current) && current !== root) {
      current = current.parentNode;
    }
    return current || root;
  }

  public hasVisibleContent(el: HTMLElement): boolean {
    const tag = el.tagName?.toLowerCase();

    if (tag === 'style' || tag === 'script' || tag === 'head') {
      return false;
    }
    if (tag === 'img' || tag === 'br') {
      return true;
    }
    for (const node of el.childNodes) {
      if (node.nodeType === NodeType.TEXT_NODE) {
        const text = node.textContent || '';
        if (text.trim().length > 0) return true;
      }
      if (node.nodeType === NodeType.ELEMENT_NODE) {
        if (this.hasVisibleContent(node as HTMLElement)) return true;
      }
    }
    return false;
  }
}
