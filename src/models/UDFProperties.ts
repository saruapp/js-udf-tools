export interface UDFProperties {
  pageFormat: {
    mediaSizeName: string; // "A4", "LETTER"
    leftMargin: number;
    rightMargin: number;
    topMargin: number;
    bottomMargin: number;
    paperOrientation: 'portrait' | 'landscape';
    headerFOffset?: number;
    footerFOffset?: number;
  };
  /** UYAP `<bgImage>`: resim, kâğıt kenarına verilen uzaklıklar (pt) içine gerilir. */
  bgImage?: {
    /** base64 */
    imageData: string;
    marginTop: number;
    marginRight: number;
    marginBottom: number;
    marginLeft: number;
  };
}
