/** UYAP'ın her liste düzeyi için yazdığı sol girinti (pt). */
export const LIST_INDENT_PT = 25;

/**
 * Eski sürümlerin yazdığı, UYAP'ın tanımadığı adlar → UYAP'ınkiler. UYAP
 * bilmediği türde işareti ya da numarayı hiç göstermez.
 */
const LEGACY_LIST_TYPES: Record<string, string> = {
  BULLET_TYPE_CIRCLE: 'BULLET_TYPE_ELLIPSE',
  BULLET_TYPE_SQUARE: 'BULLET_TYPE_RECTANGLE',
  BULLET_TYPE_SQUARE_HOLLOW: 'BULLET_TYPE_RECTANGLE_D',
  BULLET_TYPE_TRIANGLE_RIGHT: 'BULLET_TYPE_TRIANGLE',
  NUMBER_TYPE_NUMBER_DASH: 'NUMBER_TYPE_NUMBER_TRE',
};

/** Liste türünü UYAP'ın tanıdığı adla verir. */
export function uyapListType(type: string): string {
  return LEGACY_LIST_TYPES[type] ?? type.replace(/^NUMBER_TYPE_LATIN_/, 'NUMBER_TYPE_CHAR_');
}

const bullet = (type: string, mark: string): string =>
  `ul[data-bullet-type="BULLET_TYPE_${type}"]{list-style-type:"${mark}\\2002" !important}`;

/** UYAP'ın "1-", "1)" ve "(1)" yazımları; eki CSS sayacı verir. */
const SUFFIXES: Array<[name: string, prefix: string, suffix: string]> = [
  ['TRE', '', '- '],
  ['D_PARANTHESE', '(', ') '],
  ['PARANTHESE', '', ') '],
];
const SYSTEMS: Array<[type: string, system: string]> = [
  ['NUMBER', 'decimal'],
  ['ROMAN_BIG', 'upper-roman'],
  ['ROMAN_SMALL', 'lower-roman'],
  ['CHAR_BIG', 'upper-alpha'],
  ['CHAR_SMALL', 'lower-alpha'],
];

const numberCss = SYSTEMS.flatMap(([type, system]) => [
  `ol[data-number-type^="NUMBER_TYPE_${type}_"]{list-style-type:${system} !important}`,
  ...SUFFIXES.flatMap(([name, prefix, suffix]) => {
    const style = `udf-${type}-${name}`.toLowerCase().replace(/_/g, '-');
    return [
      `@counter-style ${style}{system:extends ${system};prefix:"${prefix}";suffix:"${suffix}"}`,
      `ol[data-number-type^="NUMBER_TYPE_${type}_${name}"]{list-style-type:${style} !important}`,
    ];
  }),
]);

/**
 * İşaret ve numaraları UYAP'ın çizdiği gibi gösteren CSS. Listelerin satır içi
 * `list-style-type` değeri başka biçimlere çevirme içindir, burada ezilir.
 */
export const LIST_MARKER_CSS = [
  'ul[data-bullet-type="BULLET_TYPE_RECTANGLE"]{list-style-type:square !important}',
  bullet('RECTANGLE_D', '▫'),
  bullet('ARROW', '➤'),
  bullet('DIAMOND', '◆'),
  bullet('DIAMOND_2', '◆'),
  bullet('TRIANGLE', '►'),
  ...numberCss,
].join('\n');

/** Liste CSS'i: girinti UYAP'ınki kadardır, listenin kendisi boşluk eklemez. */
export const LIST_CSS = `ul,ol{margin:0;padding-left:${LIST_INDENT_PT}pt}
ul{list-style-type:disc}
${LIST_MARKER_CSS}`;
