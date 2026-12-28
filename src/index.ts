/**
 * @packageDocumentation
 * Converts HTML documents into UYAP UDF (Ulusal Yargı Ağı Projesi Doküman
 * Formatı) files. The converter parses HTML with inline CSS, serializes text
 * into a CDATA pool with offset references, and produces a ZIP archive
 * containing `content.xml` compatible with the UYAP UDF editor.
 *
 * @example
 * ```typescript
 * import { UDFConverter } from 'js-udf-tools';
 * import { NodeFileSystem } from 'js-udf-tools';
 *
 * const converter = new UDFConverter(new NodeFileSystem());
 * const html = '<p style="text-align:center">Merhaba dünya</p>';
 * const file = await converter.convert(html, "output.udf");
 * ```
 */

export { UDFConverter } from './core/UDFConverter';
export {
  parseUdf,
  renderUdfDecorations,
  renderUdfHtml,
  type ParsedUdfDocument,
  type UdfDecorations,
} from './parsers/UDFParser';
export {
  parseTabStops,
  parseTabStopList,
  parseTabStopsFull,
  tabSetToWordTabStops,
  TWIPS_PER_PT,
  type UdfTabStop,
  type WordTabStop,
  UDF_TAB_STOP_SCRIPT,
  injectTabStopScript,
  expandUdfTabStops,
} from './parsers/tab-stops';
export { LIST_MARKER_CSS } from './utils/list-types';
export { uyapLineHeightPt } from './utils/line-height';
export { findUnbreakableWords, splitAtJoints, type UnbreakableWord } from './utils/word-wrap';
export { IFile, IFileSystem } from './interfaces/IFileSystem';
export { NodeFileSystem } from './adapters/node/NodeFileSystem';
export { applyTabStopMarkers, injectTabStopMarkers } from './formats/docx-tab-stops';
export { htmlToUdfBytes, udfToHtml } from './formats/html';
export type { UDFSignature, UdfSignerSummary } from './models/UDFSignature';
export { attachUdfSignature, removeUdfSignature } from './formats/udf-signature';
export { sanitizeEditorHtml, editorA4Css, wrapEditorHtml } from './formats/editor-html';
export {
  createPageNumber,
  pageNumberCss,
  pageNumberView,
  parsePageNumber,
  type PageNumberAlign,
  type PageNumberView,
  type UDFPageNumber,
} from './utils/page-number';
export { verificationImage, type UdfVerification } from './utils/verification';
export { HEADING_SIZES_PT } from './utils/headings';
export { IMAGE_LINE_PT, fitImage, type BoxSize } from './utils/image-fit';
export {
  DEFAULT_BACKGROUND_MARGIN,
  DEFAULT_PAGE_SETUP,
  pageSetupHtml,
  takePageSetup,
  type PageBackground,
  type PageSetup,
} from './utils/page-setup';
export { isEmbeddableImageSource } from './utils/image-source';
export {
  CM_TO_PT,
  PT_TO_TWIP,
  DEFAULT_A4_MARGINS,
  cmToPt,
  cmToTwip,
  marginPtToCm,
  marginsToPt,
  marginsToTwip,
  udfMarginsCm,
  uyapSideMargins,
  A4_WIDTH_PT,
  A4_HEIGHT_PT,
  type CmMargins,
} from './formats/margins';
export {
  a4BaseCss,
  wrapA4Html,
  DOCUMENT_SPACING,
  type DocumentSpacingOptions,
  type WrapA4Options,
} from './utils/wrap-a4';
