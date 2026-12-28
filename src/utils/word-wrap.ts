/**
 * UYAP Doküman Editörü'nün satır bölme kuralı (docs/UDF_EDITOR.md §22).
 *
 * UYAP satırı yalnız boşluktan ve sekmeden sonra böler. Tarayıcı "işçi-işveren",
 * "Çankaya/Ankara" gibi kelimeleri çizgiden de böler; satırlar başka yerden
 * kırılınca sayfalar da kayar. Satıra tek başına sığmayan kelime yeni
 * satırda başlar; kısa çizgisinden, yoksa satırın dolduğu harften bölünür.
 */

/** Bölünmemesi gereken aralık; konumlar verilen yazıya göredir. */
export interface UnbreakableWord {
  from: number;
  to: number;
  /** Kelimenin hemen ardında sekme var: satır sonunda sekmesiyle birlikte iner. */
  beforeTab: boolean;
}

/** Bölünmez kelimeyi parçalarının ardından bağlayan (görünmez) karakter. */
export const WORD_JOIN_ATTRIBUTE = 'data-uyap-join';

/** Satıra sığmayan kelimeyi yeni satırda başlatan parçanın işareti. */
export const WORD_BREAK_ATTRIBUTE = 'data-uyap-break';

/**
 * Tarayıcının içinden bölebileceği kelimeler. Betiğe de gömülür; dış değişken
 * kullanmaz.
 *
 * @param text - Paragrafın yazısı; sekme `\t`, satır sonu `\n`, resim `\uFFFC`
 *
 * @example
 * findUnbreakableWords('işçi-işveren geldi') // [{ from: 0, to: 12, beforeTab: false }]
 */
export function findUnbreakableWords(text: string): UnbreakableWord[] {
  const words: UnbreakableWord[] = [];
  const pattern = /[^ \t\r\n\uFFFC]+/g;
  let match = pattern.exec(text);
  while (match) {
    const word = match[0];
    const to = match.index + word.length;
    const beforeTab = text[to] === '\t';
    if (beforeTab || /[^\p{L}\p{M}\p{N}.,:;]./u.test(word)) {
      words.push({ from: match.index, to, beforeTab });
    }
    match = pattern.exec(text);
  }
  return words;
}

/**
 * Kelimeyi tarayıcının satır bölebileceği karakterlerin iki yanından ayırır.
 * Betiğe de gömülür.
 *
 * @example
 * splitAtJoints('ad/soyad') // ['ad', '/', 'soyad']
 */
export function splitAtJoints(word: string): string[] {
  return word.match(/[\p{L}\p{M}\p{N}.,:;]+|[^\p{L}\p{M}\p{N}.,:;]/gu) ?? [];
}

/** Kelimeleri bölünmez parçalara saran DOM fonksiyonu. Betiğe gömülür. */
function keepWordsWholeImpl(
  root: any,
  joinAttribute: string,
  breakAttribute: string,
  findWords: (text: string) => UnbreakableWord[],
  splitAtJoints: (word: string) => string[],
): void {
  const BLOCKS = 'p, h1, h2, h3, h4, h5, h6, li, td, th';
  const doc = root.ownerDocument || root;

  function ensureJoinStyle(): void {
    if (doc.querySelector('style[data-uyap-words]')) return;
    const style = doc.createElement('style');
    style.setAttribute('data-uyap-words', '');
    style.textContent =
      '[' +
      joinAttribute +
      ']::after{content:"\\2060"}' +
      '[' +
      breakAttribute +
      ']::before{content:"\\a";white-space:pre}';
    (doc.head || doc.documentElement).appendChild(style);
  }

  function apply(block: any): void {
    if (block.hasAttribute('data-uyap-words')) return;
    block.setAttribute('data-uyap-words', '');
    const nodes: { node: any; at: number }[] = [];
    let text = '';
    const walker = doc.createTreeWalker(block, 5 /* öğe + metin */);
    let node: any = walker.nextNode();
    while (node) {
      if (node.nodeType === 1) {
        if (node.tagName === 'BR') text += '\n';
        else if (node.tagName === 'IMG') text += '\uFFFC';
      } else {
        nodes.push({ node, at: text.length });
        text += node.nodeValue;
      }
      node = walker.nextNode();
    }
    const words = findWords(text);
    if (words.length > 0) ensureJoinStyle();
    // Sondan başa: bölünen metin düğümünün önündeki konumlar değişmez.
    for (let w = words.length - 1; w >= 0; w -= 1) {
      wrap(words[w], nodes, text[words[w].from - 1] === ' ');
    }
  }

  function wrap(
    word: UnbreakableWord,
    nodes: { node: any; at: number }[],
    afterSpace: boolean,
  ): void {
    const spans: any[] = [];
    let width = 0;
    let block: any = null;
    for (let n = nodes.length - 1; n >= 0; n -= 1) {
      const { node, at } = nodes[n];
      const from = Math.max(word.from, at) - at;
      const to = Math.min(word.to, at + node.nodeValue.length) - at;
      if (from >= to) continue;
      if (to < node.nodeValue.length) node.splitText(to);
      const piece = from > 0 ? node.splitText(from) : node;
      block = block || piece.parentNode.closest(BLOCKS);
      const span = doc.createElement('span');
      span.style.whiteSpace = 'pre';
      if (spans.length > 0 || word.beforeTab) span.setAttribute(joinAttribute, '');
      piece.parentNode.replaceChild(span, piece);
      span.appendChild(piece);
      // Sarılan parça listede yerini korur; öndeki kelimeler aynı düğümü böler.
      if (from === 0) nodes[n] = { node: piece, at };
      spans.push(span);
      width += span.getBoundingClientRect().width;
    }
    if (!block || width <= block.getBoundingClientRect().width) return;
    // Satıra tek başına sığmayan kelime yeni satırda başlar; UYAP onu yalnız
    // kısa çizgiden, çizgi yoksa satırın dolduğu harften böler.
    spans.forEach(function (span) {
      span.style.whiteSpace = '';
      const parts = splitAtJoints(span.textContent);
      if (parts.length < 2) return;
      const joined = span.hasAttribute(joinAttribute);
      span.removeAttribute(joinAttribute);
      const last = parts.pop();
      const tail = span.firstChild;
      parts.forEach(function (part) {
        const piece = doc.createElement('span');
        if (part !== '-') piece.setAttribute(joinAttribute, '');
        piece.textContent = part;
        span.insertBefore(piece, tail);
      });
      tail.data = last;
      if (joined) {
        const piece = doc.createElement('span');
        piece.setAttribute(joinAttribute, '');
        span.appendChild(piece);
      }
    });
    if (afterSpace) spans[spans.length - 1].setAttribute(breakAttribute, '');
  }

  const blocks = root.querySelectorAll(BLOCKS);
  for (let i = 0; i < blocks.length; i += 1) {
    if (!blocks[i].closest || blocks[i].closest('.udf-signature')) continue;
    if (blocks[i].querySelector(BLOCKS)) continue;
    apply(blocks[i]);
  }
}

/** Kelime betiği (satır yüksekliği ve sekme betikleriyle birlikte HTML'e gömülür). */
export const UYAP_WORD_WRAP_SCRIPT =
  `(${keepWordsWholeImpl.toString()})(document,${JSON.stringify(WORD_JOIN_ATTRIBUTE)},` +
  `${JSON.stringify(WORD_BREAK_ATTRIBUTE)},${findUnbreakableWords.toString()},${splitAtJoints.toString()});`;
