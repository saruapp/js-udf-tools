import { A4_HEIGHT_PT, A4_WIDTH_PT } from '../formats/margins';
import { qrModules } from './qr-code';

/**
 * UYAP'tan indirilen belgenin doğrulama bilgisi (UDF_EDITOR.md §25).
 *
 * UYAP bunları sayfanın yazısından ayrı çizer: `webId` her sayfanın altındaki
 * erişim satırıdır, `code` karekodun götürdüğü adresin sonudur, `registry`
 * (belgeyi indirenin sicili) yalnız ekranda silik filigrandır.
 */
export interface UdfVerification {
  /** `content.xml` → `<webID id="…">` */
  webId?: string;
  /** `documentproperties.xml` → `uyapdogrulamakodu` */
  code?: string;
  /** `documentproperties.xml` → `uyapsicil` */
  registry?: string;
}

const VERIFY_URL = 'https://evrakdogrula.uyap.gov.tr/';

/** Belgeden gelen değer HTML'e ve XML'e yazılır; beklenmeyen biçim atılır. */
const PATTERNS: Record<keyof UdfVerification, RegExp> = {
  webId: /^[\w+/=\- ]{1,80}$/,
  code: /^[\w-]{1,20}$/,
  registry: /^[\w-]{1,20}$/,
};

/** Tanınan alanları tutar; hiçbiri yoksa `undefined`. */
export function cleanVerification(source: { [Key in keyof UdfVerification]?: string | null }):
  UdfVerification | undefined {
  const kept = (Object.keys(PATTERNS) as Array<keyof UdfVerification>).flatMap((key) => {
    const value = source[key];
    return value && PATTERNS[key].test(value) ? [[key, value] as const] : [];
  });
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

/** `documentproperties.xml` (Java `Properties`) → doğrulama alanları. */
export function parseDocumentProperties(xml: string): Pick<UdfVerification, 'code' | 'registry'> {
  const entry = (key: string): string | undefined =>
    new RegExp(`<entry\\s+key="${key}"\\s*>([^<]*)</entry>`).exec(xml)?.[1].trim();
  return { code: entry('uyapdogrulamakodu'), registry: entry('uyapsicil') };
}

export function documentPropertiesXml({ code, registry }: UdfVerification): string | null {
  if (!code && !registry) return null;
  const entry = (key: string, value?: string): string =>
    value ? `<entry key="${key}">${value}</entry>\n` : '';
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="no"?>\n' +
    '<!DOCTYPE properties SYSTEM "http://java.sun.com/dtd/properties.dtd">\n<properties>\n' +
    `${entry('uyapdogrulamakodu', code)}${entry('uyapsicil', registry)}</properties>\n`
  );
}

/** Karekodun beyaz çerçevesi (pt): 29 karenin iki yanında 11'er pt. */
const QR_BOX = 51;
const QR_QUIET = 11;

/**
 * Bir sayfanın doğrulama katmanı: kâğıt boyunda SVG. Ölçüler UYAP'ın bastığı
 * sayfalardan alındı ve belgenin kenar boşluğuna bağlı değildir.
 */
export function verificationSvg(
  { webId, code, registry }: UdfVerification,
  options: { landscape?: boolean; watermark?: boolean } = {},
): string {
  const width = options.landscape ? A4_HEIGHT_PT : A4_WIDTH_PT;
  const height = options.landscape ? A4_WIDTH_PT : A4_HEIGHT_PT;
  const parts: string[] = [];
  if (options.watermark && registry) {
    parts.push(
      '<defs><pattern id="s" width="84" height="57" patternUnits="userSpaceOnUse">' +
        `<text x="8" y="50" font-family="Arial,sans-serif" font-size="15" font-weight="bold" fill="#f3f5f9" transform="rotate(-38 8 50)">${registry}</text>` +
        '</pattern></defs><rect width="100%" height="100%" fill="url(#s)"/>',
    );
  }
  if (webId) {
    const y = height - 5.2;
    const serif = `font-family="'Times New Roman','Liberation Serif',Tinos,serif" font-size="7"`;
    parts.push(
      `<path d="M54.5 ${height - 15}H${width - 60}" stroke="#000" stroke-width="0.75"/>` +
        `<text x="55" y="${y}" ${serif} textLength="228">UYAP Bilişim Sistemindeki bu dokümana http://vatandas.uyap.gov.tr adresinden</text>` +
        `<text x="287" y="${y}" font-family="Consolas,'Liberation Mono',Cousine,monospace" font-size="10" textLength="203.4" lengthAdjust="spacingAndGlyphs">${webId.replace(/\s+/g, ' ')}</text>` +
        `<text x="493.5" y="${y}" ${serif} textLength="48.6">ile erişebilirsiniz.</text>`,
    );
  }
  const modules = code ? qrModules(`${VERIFY_URL}${code}`) : null;
  if (modules) {
    const left = width - 60.28;
    const top = height - 52.89;
    const path = modules
      .flatMap((row, y) =>
        row.map((dark, x) => (dark ? `M${x + QR_QUIET} ${y + QR_QUIET}h1v1h-1z` : '')),
      )
      .join('');
    parts.push(
      `<g transform="translate(${left.toFixed(2)} ${top.toFixed(2)})"><path d="M0 0H${QR_BOX}V${QR_BOX}H0z" fill="#fff"/>` +
        `<path d="${path}" shape-rendering="crispEdges"/></g>`,
    );
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width.toFixed(2)} ${height.toFixed(2)}">${parts.join('')}</svg>`;
}

/** Katmanın `data:` adresi (CSS arka planı ya da `<img>`). */
export function verificationImage(
  verification: UdfVerification,
  options?: { landscape?: boolean; watermark?: boolean },
): string {
  return `data:image/svg+xml,${encodeURIComponent(verificationSvg(verification, options))
    .replace(/'/g, '%27')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')}`;
}
