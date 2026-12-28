import {
  TWIPS_PER_PT,
  parseTabStopsFull,
  tabSetToWordTabStops,
} from '../src/parsers/tab-stops';

/**
 * UDF `TabSet` → OOXML `w:tab` eşlemesi.
 *
 * Sözleşme: `konum(align)(leader)`; `pos` pt cinsinden metin alanının sol
 * kenarından. `pos <= 0` ve sayısal olmayan parçalar atılır; bilinmeyen
 * `align`/`leader` kodları varsayılana (`left`, dolgu yok) düşer.
 */
describe('parseTabStopsFull', () => {
  it('üçlüyü çözer (pos pt, align, leader)', () => {
    expect(parseTabStopsFull('221.0:0:0')).toEqual([
      { pos: 221, align: 'left' },
    ]);
    expect(parseTabStopsFull('36:5:1')).toEqual([
      { pos: 36, align: 'left', leader: 'dot' },
    ]);
  });

  it('hizalama ve dolgu kodlarını eşler', () => {
    expect(parseTabStopsFull('10:1:0')[0]?.align).toBe('right');
    expect(parseTabStopsFull('10:2:0')[0]?.align).toBe('center');
    expect(parseTabStopsFull('10:4:0')[0]?.align).toBe('decimal');
    expect(parseTabStopsFull('10:0:2')[0]?.leader).toBe('hyphen');
    expect(parseTabStopsFull('10:0:3')[0]?.leader).toBe('underscore');
  });

  it('kısa yazımı (yalnız konum) kabul eder', () => {
    expect(parseTabStopsFull('221')).toEqual([{ pos: 221, align: 'left' }]);
  });

  it('virgüllü ve boşluklu listeyi kabul eder (editör `tab-stops`)', () => {
    expect(parseTabStopsFull('36,105')).toEqual([
      { pos: 36, align: 'left' },
      { pos: 105, align: 'left' },
    ]);
    expect(parseTabStopsFull('70.87pt 212.6pt')).toEqual([
      { pos: 70.87, align: 'left' },
      { pos: 212.6, align: 'left' },
    ]);
  });

  it('geçersizleri atar, konuma göre sıralar', () => {
    expect(parseTabStopsFull('105:0:0, x, 36:0:0, -5:0:0')).toEqual([
      { pos: 36, align: 'left' },
      { pos: 105, align: 'left' },
    ]);
    expect(parseTabStopsFull(null)).toEqual([]);
    expect(parseTabStopsFull('')).toEqual([]);
  });
});

describe('tabSetToWordTabStops', () => {
  it('pt → twip (1 pt = 20 twip) ve varsayılan hizalama', () => {
    expect(TWIPS_PER_PT).toBe(20);
    expect(tabSetToWordTabStops('221.0:0:0')).toEqual([
      { pos: 4420, val: 'left' },
    ]);
  });

  it('birden çok durağı korur ve dolguyu taşır', () => {
    expect(tabSetToWordTabStops('36:0:0,105:2:1')).toEqual([
      { pos: 720, val: 'left' },
      { pos: 2100, val: 'center', leader: 'dot' },
    ]);
  });

  it('kesirli konumu twip’e yuvarlar', () => {
    expect(tabSetToWordTabStops('36.6')[0]?.pos).toBe(732);
  });

  it('boş/geçersiz girdide boş dizi döner', () => {
    expect(tabSetToWordTabStops(undefined)).toEqual([]);
    expect(tabSetToWordTabStops('0:0:0,-1:0:0')).toEqual([]);
  });
});
