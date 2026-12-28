// shared/udf-converter/builders/XMLBuilder.ts
import { create } from 'xmlbuilder2';
import { UDFDocument } from '../models/UDFDocument';
import {
  decorationBlocks,
  paragraphContents,
  UDFElement,
  UDFFooter,
  UDFHeader,
  UDFImage,
  UDFPageBreak,
  UDFParagraph,
  UDFTable,
} from '../models/UDFElements';
import { UDFProperties } from '../models/UDFProperties';
import { UDFStyle } from '../models/UDFStyles';
import { uyapListType } from '../utils/list-types';

export class XMLBuilder {
  /**
   * UDFDocument modelini alır ve content.xml içeriğini string olarak döndürür.
   */
  build(doc: UDFDocument): string {
    const root = create({ version: '1.0', encoding: 'UTF-8' }).ele('template', {
      format_id: doc.template.format_id,
      webID: doc.template.webID,
      institutionID: doc.template.institutionID,
      description: doc.template.description,
    });

    // <content> bölümü: ham metin CDATA içinde
    root.ele('content').dat(doc.content);

    // <properties> bölümü
    this.buildProperties(root, doc.properties);

    // <elements> bölümü
    this.buildElements(root, doc.elements);

    // <styles> bölümü
    this.buildStyles(root, doc.styles);

    if (doc.verification?.webId) root.ele('webID', { id: doc.verification.webId });

    // Opsiyonel <data>
    if (doc.data) {
      // data yapısını da oluşturabiliriz, şimdilik atlıyoruz
    }

    // XML'i string olarak döndür
    return root.end({ prettyPrint: true });
  }

  private buildProperties(parent: any, properties: UDFProperties) {
    const propsElem = parent.ele('properties');
    const pf = properties.pageFormat;
    if (pf) {
      propsElem.ele('pageFormat', {
        mediaSizeName: pf.mediaSizeName,
        leftMargin: pf.leftMargin,
        rightMargin: pf.rightMargin,
        topMargin: pf.topMargin,
        bottomMargin: pf.bottomMargin,
        paperOrientation: pf.paperOrientation,
        headerFOffset: pf.headerFOffset,
        footerFOffset: pf.footerFOffset,
      });
    }
    const background = properties.bgImage;
    if (background) {
      // `Rigt` UYAP'ın kendi yazımıdır.
      propsElem.ele('bgImage', {
        bgImageSource: '',
        bgImageData: background.imageData,
        bgImageBottomMargin: background.marginBottom,
        bgImageUpMargin: background.marginTop,
        bgImageRigtMargin: background.marginRight,
        bgImageLeftMargin: background.marginLeft,
      });
    }
  }

  private buildElements(parent: any, elements: UDFElement[]) {
    const elementsElem = parent.ele('elements', { resolver: 'hvl-default' }); // varsayılan resolver

    for (const el of elements) {
      switch (el.type) {
        case 'paragraph':
          this.buildParagraph(elementsElem, el);
          break;
        case 'table':
          this.buildTable(elementsElem, el);
          break;
        case 'image':
          this.buildImage(elementsElem, el);
          break;
        case 'header':
          this.buildHeader(elementsElem, el);
          break;
        case 'footer':
          this.buildFooter(elementsElem, el);
          break;
        case 'page-break':
          this.buildPageBreak(elementsElem, el);
          break;
      }
    }
  }

  private buildParagraph(parent: any, p: UDFParagraph) {
    const attrs: Record<string, any> = { Alignment: p.alignment };
    attrs.LeftIndent = p.leftIndent ?? 0;
    attrs.RightIndent = p.rightIndent ?? 0;
    if (p.firstLineIndent !== undefined && p.firstLineIndent !== 0)
      attrs.FirstLineIndent = p.firstLineIndent;
    if (p.hanging) attrs.Hanging = p.hanging;
    if (p.spaceBefore) attrs.SpaceAbove = p.spaceBefore;
    if (p.spaceAfter) attrs.SpaceBelow = p.spaceAfter;
    // UDF, satır aralığını "ek aralık" olarak saklar: çarpan − 1.
    // 1.0 → atlanır (tek satır), 2.0 → 1.0, 2.5 → 1.5.
    if (p.lineSpacing !== undefined) {
      const extra = Math.round((p.lineSpacing - 1) * 1000) / 1000;
      if (extra > 0) attrs.LineSpacing = extra;
    }
    if (p.bulleted) attrs.Bulleted = p.bulleted;
    if (p.numbered) attrs.Numbered = p.numbered;
    if (p.bulletType) attrs.BulletType = uyapListType(p.bulletType);
    if (p.numberType) attrs.NumberType = uyapListType(p.numberType);
    if (p.listId !== undefined) attrs.ListId = p.listId;
    if (p.numberSetted !== undefined && p.numberSetted !== 0) attrs.NumberSetted = p.numberSetted;
    if (p.listLevel !== undefined && p.listLevel !== 0) attrs.ListLevel = p.listLevel;
    if (p.tabStops) attrs.TabSet = p.tabStops;

    const pElem = parent.ele('paragraph', attrs);

    for (const content of paragraphContents(p)) {
      if (content.image) {
        this.buildImage(pElem, content.image);
        continue;
      }
      if (content.isTab) {
        pElem.ele('tab', {
          startOffset: content.startOffset,
          length: content.length,
          ...(content.family ? { family: content.family } : {}),
          ...(content.size !== undefined ? { size: content.size } : {}),
        });
        continue;
      }
      const contentAttrs: Record<string, any> = {
        startOffset: content.startOffset,
        length: content.length,
      };
      if (content.family) contentAttrs.family = content.family;
      if (content.size !== undefined) contentAttrs.size = content.size;
      if (content.bold) contentAttrs.bold = content.bold;
      if (content.italic) contentAttrs.italic = content.italic;
      if (content.underline) contentAttrs.underline = content.underline;
      if (content.strikethrough) contentAttrs.strikethrough = content.strikethrough;
      if (content.subscript) contentAttrs.subscript = content.subscript;
      if (content.superscript) contentAttrs.superscript = content.superscript;
      if (content.foreground !== undefined) contentAttrs.foreground = content.foreground;
      if (content.background !== undefined) contentAttrs.background = content.background;
      pElem.ele('content', contentAttrs);
    }
  }

  private buildTable(parent: any, t: UDFTable) {
    const columnCount = t.columnCount ?? t.rows[0]?.cells.length ?? 1;
    // UYAP tablo çizgisini tablo düzeyindeki `border="borderCell"`ten okur;
    // geometri öznitelikleri (borderStyle/Width/...) yalnız özel kenarlıkta
    // yazılır, varsayılan tabloda yazılmaz. Hücreler çıplaktır.
    const tableElem = parent.ele('table', {
      tableName: 'Sabit',
      columnCount,
      columnSpans: t.columnSpans,
      border: t.border ?? 'borderCell',
    });
    t.rows.forEach((row, index) => {
      const rowElem = tableElem.ele('row', {
        rowName: `row${index + 1}`,
        rowType: 'dataRow',
        ...(row.columnSpans ? { columnSpans: row.columnSpans } : {}),
      });
      for (const cell of row.cells) {
        const attrs: Record<string, any> = {};
        if (cell.fillColor !== undefined) attrs.fillColor = cell.fillColor;
        if (cell.colspan) attrs.colspan = cell.colspan;
        if (cell.rowspan && cell.rowspan > 1) attrs.rowspan = cell.rowspan;
        const cellElem = rowElem.ele('cell', attrs);
        this.buildDecorationBlocks(cellElem, cell);
      }
    });
  }

  private buildImage(parent: any, img: UDFImage) {
    parent.ele('image', {
      family: img.family,
      size: img.size,
      imageData: img.imageData,
      startOffset: img.startOffset,
      length: img.length,
      width: img.width,
      height: img.height,
      alignment: img.alignment,
      description: img.description,
    });
  }

  private buildHeader(parent: any, h: UDFHeader) {
    const headerElem = parent.ele('header', { ...h.pageNumber });
    this.buildDecorationBlocks(headerElem, h);
  }

  private buildFooter(parent: any, f: UDFFooter) {
    const attrs: Record<string, any> = { ...f.pageNumber };
    if (f.pageNumberSpec) attrs['pageNumber-spec'] = f.pageNumberSpec;
    const footerElem = parent.ele('footer', attrs);
    this.buildDecorationBlocks(footerElem, f);
  }

  /** Üst/alt bilgi ya da hücre içeriği: paragraf ve tablo, sırasıyla. */
  private buildDecorationBlocks(parent: any, decoration: Pick<UDFHeader, 'paragraphs' | 'blocks'>) {
    for (const block of decorationBlocks(decoration)) {
      if (block.type === 'table') this.buildTable(parent, block);
      else this.buildParagraph(parent, block);
    }
  }

  private buildPageBreak(parent: any, pb: UDFPageBreak) {
    const breakElem = parent.ele('page-break');
    for (const paragraph of pb.paragraphs ?? []) this.buildParagraph(breakElem, paragraph);
  }

  private buildStyles(parent: any, styles: UDFStyle[]) {
    const stylesElem = parent.ele('styles');
    stylesElem.ele('style', {
      name: 'default',
      description: 'Geçerli',
      family: 'Dialog',
      size: 12,
      bold: false,
      italic: false,
      foreground: -13421773,
      FONT_ATTRIBUTE_KEY:
        'javax.swing.plaf.FontUIResource[family=Dialog,name=Dialog,style=plain,size=12]',
    });
    stylesElem.ele('style', {
      name: 'hvl-default',
      description: 'Gövde',
      family: 'Times New Roman',
      size: 12,
    });
    for (const s of styles) {
      stylesElem.ele('style', {
        name: s.name,
        description: s.description,
        family: s.family,
        size: s.size,
        bold: s.bold,
        italic: s.italic,
        underline: s.underline,
        strikethrough: s.strikethrough,
        foreground: s.foreground,
        background: s.background,
        parent: s.parent || 'hvl-default',
      });
    }
  }
}
