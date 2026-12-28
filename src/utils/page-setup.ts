import { cleanVerification, type UdfVerification } from './verification';
import { compactImageSource, isEmbeddableImageSource } from './image-source';

/**
 * Sayfanın kenar boşluğu dışındaki ayarları: kâğıdın yönü ve arka plan resmi.
 *
 * Editör ile UDF arasında HTML'in başındaki görünmez bir işaretle taşınır:
 *
 * `<div data-page-setup="landscape" data-background-margins="28 28 28 28"><img src="data:…"></div>`
 *
 * Böylece yalnız HTML ve kenar boşluğu alıp veren uygulamalar (portal kaydı,
 * taslak, sunucu dönüşümü) bir şey eklemeden yönü ve arka planı korur.
 */
export interface PageSetup {
  landscape: boolean;
  background: PageBackground | null;
  /** UYAP'tan indirilen belgenin doğrulama satırı ve karekodu. */
  verification?: UdfVerification;
}

export interface PageBackground {
  /** `data:image/…;base64,…` */
  src: string;
  /** Resmin kâğıt kenarına uzaklığı (pt). UYAP resmi kalan alana gererek çizer. */
  margins: { top: number; right: number; bottom: number; left: number };
}

/** UYAP'ın yeni arka plan resmine verdiği uzaklık (pt). */
export const DEFAULT_BACKGROUND_MARGIN = 28;

export const DEFAULT_PAGE_SETUP: Readonly<PageSetup> = { landscape: false, background: null };

const SETUP = /<div\b[^>]*\bdata-page-setup="([^"]*)"[^>]*>\s*(?:<img\b[^>]*>)?\s*<\/div>/i;

/** Ayarı HTML işaretine çevirir; dikey ve arka plansız sayfada boş metin döner. */
export function pageSetupHtml({ landscape, background, verification }: PageSetup): string {
  if (!landscape && !background && !verification) return '';
  const { webId, code, registry } = cleanVerification(verification ?? {}) ?? {};
  const orientation =
    (landscape ? 'landscape' : 'portrait') +
    (webId ? `" data-web-id="${webId}` : '') +
    (code ? `" data-verification-code="${code}` : '') +
    (registry ? `" data-registry="${registry}` : '');
  if (!background) return `<div data-page-setup="${orientation}"></div>`;
  const { top, right, bottom, left } = background.margins;
  return (
    `<div data-page-setup="${orientation}" data-background-margins="${top} ${right} ${bottom} ${left}">` +
    `<img src="${background.src}" alt=""></div>`
  );
}

/** HTML'deki işareti okur ve HTML'den çıkarır; işaret yoksa varsayılan ayar döner. */
export function takePageSetup(html: string): { html: string; setup: PageSetup } {
  const match = SETUP.exec(html);
  if (!match) return { html, setup: { ...DEFAULT_PAGE_SETUP } };
  const [marker, orientation] = match;
  const read = (name: string): string | undefined =>
    new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(marker)?.[1];
  const verification = cleanVerification({
    webId: read('data-web-id'),
    code: read('data-verification-code'),
    registry: read('data-registry'),
  });
  return {
    html: html.slice(0, match.index) + html.slice(match.index + marker.length),
    setup: {
      landscape: orientation === 'landscape',
      background: readBackground(marker),
      ...(verification ? { verification } : {}),
    },
  };
}

function readBackground(marker: string): PageBackground | null {
  const src = compactImageSource(/<img\b[^>]*\ssrc="([^"]*)"/i.exec(marker)?.[1] ?? '');
  if (!isEmbeddableImageSource(src)) return null;
  const values = (/data-background-margins="([^"]*)"/i.exec(marker)?.[1] ?? '')
    .trim()
    .split(/\s+/)
    .map(Number);
  const [top, right, bottom, left] = [0, 1, 2, 3].map((index) => {
    const value = values[index];
    return Number.isFinite(value) && value >= 0 ? value : DEFAULT_BACKGROUND_MARGIN;
  });
  return { src, margins: { top, right, bottom, left } };
}

/**
 * Arka planı her basılan sayfaya çizen CSS. `position: fixed` öğe basımda her
 * sayfada yinelenir; `offset` sayfanın kutusunun kâğıt kenarına uzaklığıdır (pt).
 * Tarayıcı `@page` boşluğuna çizmez, resmin oraya düşen kısmı basılmaz.
 */
export function pageBackgroundCss(
  { background }: PageSetup,
  offset = { top: 0, right: 0, bottom: 0, left: 0 },
): string {
  if (!background) return '[data-page-setup]{display:none}';
  const { top, right, bottom, left } = background.margins;
  const inset = { top: top - offset.top, left: left - offset.left };
  const width = inset.left + right - offset.right;
  const height = inset.top + bottom - offset.bottom;
  return (
    '[data-page-setup]{position:fixed;z-index:-1;inset:0;overflow:hidden}' +
    `[data-page-setup]>img{position:absolute;top:${inset.top}pt;left:${inset.left}pt;` +
    `width:calc(100% - ${width}pt);height:calc(100% - ${height}pt);max-width:none}`
  );
}
