/**
 * Küçük QR üreteci (sürüm 3, düzey L, bayt kipi; en çok 53 karakter).
 *
 * UYAP doğrulama adresi 41 karakterdir ve UYAP da bu sürümü basar. Tek boyut
 * yettiği için genel amaçlı bir QR kütüphanesi eklenmedi.
 */
const SIZE = 29;
const DATA_WORDS = 55;
const CHECK_WORDS = 15;

const EXP: number[] = [];
const LOG: number[] = [];
for (let index = 0, value = 1; index < 255; index += 1) {
  EXP[index] = value;
  LOG[value] = index;
  value <<= 1;
  if (value & 0x100) value ^= 0x11d;
}
const multiply = (a: number, b: number): number => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);

function checkWords(data: number[]): number[] {
  let generator = [1];
  for (let degree = 0; degree < CHECK_WORDS; degree += 1) {
    const next = [...generator, 0];
    generator.forEach((value, index) => {
      next[index + 1] ^= multiply(value, EXP[degree]);
    });
    generator = next;
  }
  const rest = [...data, ...Array<number>(CHECK_WORDS).fill(0)];
  for (let index = 0; index < data.length; index += 1) {
    const lead = rest[index];
    if (lead) generator.forEach((value, step) => (rest[index + step] ^= multiply(value, lead)));
  }
  return rest.slice(data.length);
}

function codewords(text: string): number[] | null {
  const bytes = Array.from(text, (letter) => letter.charCodeAt(0));
  if (bytes.length > DATA_WORDS - 2 || bytes.some((byte) => byte > 126)) return null;
  const bits = [bytes.length, ...bytes].reduce(
    (out, byte) => out + byte.toString(2).padStart(8, '0'),
    '0100',
  );
  const padded = `${bits}0000`;
  const words: number[] = [];
  for (let index = 0; index + 8 <= padded.length; index += 8) {
    words.push(parseInt(padded.slice(index, index + 8), 2));
  }
  for (let pad = 0; words.length < DATA_WORDS; pad += 1) words.push(pad % 2 ? 0x11 : 0xec);
  return [...words, ...checkWords(words)];
}

const MASKS: Array<(row: number, column: number) => boolean> = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function formatBits(mask: number): number {
  const data = (0b01 << 3) | mask;
  let rest = data << 10;
  for (let bit = 14; bit >= 10; bit -= 1) if (rest & (1 << bit)) rest ^= 0x537 << (bit - 10);
  return ((data << 10) | rest) ^ 0x5412;
}

function draw(words: number[], mask: number): boolean[][] {
  const cells: Array<Array<boolean | undefined>> = Array.from({ length: SIZE }, () =>
    Array<boolean | undefined>(SIZE).fill(undefined),
  );
  const finder = (top: number, left: number): void => {
    for (let row = -1; row <= 7; row += 1) {
      for (let column = -1; column <= 7; column += 1) {
        const [y, x] = [top + row, left + column];
        if (y < 0 || x < 0 || y >= SIZE || x >= SIZE) continue;
        const ring = Math.max(Math.abs(row - 3), Math.abs(column - 3));
        cells[y][x] = ring !== 2 && ring < 4;
      }
    }
  };
  finder(0, 0);
  finder(0, SIZE - 7);
  finder(SIZE - 7, 0);
  for (let row = -2; row <= 2; row += 1) {
    for (let column = -2; column <= 2; column += 1) {
      cells[22 + row][22 + column] = Math.max(Math.abs(row), Math.abs(column)) !== 1;
    }
  }
  for (let index = 8; index < SIZE - 8; index += 1) {
    cells[6][index] = index % 2 === 0;
    cells[index][6] = index % 2 === 0;
  }
  const format = formatBits(mask);
  for (let index = 0; index < 15; index += 1) {
    const dark = ((format >> index) & 1) === 1;
    const near = index < 6 ? index : index < 8 ? index + 1 : SIZE - 15 + index;
    cells[near][8] = dark;
    const across = index < 8 ? SIZE - 1 - index : index === 8 ? 7 : 14 - index;
    cells[8][across] = dark;
  }
  cells[SIZE - 8][8] = true;

  const bits = words.flatMap((word) => [7, 6, 5, 4, 3, 2, 1, 0].map((bit) => (word >> bit) & 1));
  let next = 0;
  let upward = true;
  for (let right = SIZE - 1; right > 0; right -= 2) {
    if (right === 6) right -= 1;
    for (let step = 0; step < SIZE; step += 1) {
      const row = upward ? SIZE - 1 - step : step;
      for (const column of [right, right - 1]) {
        if (cells[row][column] !== undefined) continue;
        cells[row][column] = (bits[next] === 1) !== MASKS[mask](row, column);
        next += 1;
      }
    }
    upward = !upward;
  }
  return cells as boolean[][];
}

/** Okunması zor desenlerin cezası; en düşük cezalı maske seçilir. */
function penalty(cells: boolean[][]): number {
  const lines = [...cells, ...cells.map((_, index) => cells.map((row) => row[index]))].map((line) =>
    line.map((dark) => (dark ? '1' : '0')).join(''),
  );
  let score = 0;
  for (const line of lines) {
    for (const run of line.match(/0{5,}|1{5,}/g) ?? []) score += run.length - 2;
    for (let index = 0; index + 11 <= SIZE; index += 1) {
      if (/^(?:10111010000|00001011101)$/.test(line.slice(index, index + 11))) score += 40;
    }
  }
  let dark = 0;
  for (let row = 0; row < SIZE; row += 1) {
    for (let column = 0; column < SIZE; column += 1) {
      const cell = cells[row][column];
      if (cell) dark += 1;
      if (
        row + 1 < SIZE &&
        column + 1 < SIZE &&
        cell === cells[row + 1][column] &&
        cell === cells[row][column + 1] &&
        cell === cells[row + 1][column + 1]
      ) {
        score += 3;
      }
    }
  }
  return score + Math.floor(Math.abs((dark * 100) / (SIZE * SIZE) - 50) / 5) * 10;
}

/** Metnin QR kareleri (29×29, `true` koyu); metin sığmıyorsa `null`. */
export function qrModules(text: string): boolean[][] | null {
  const words = codewords(text);
  if (!words) return null;
  const drawings = MASKS.map((_, mask) => draw(words, mask));
  return drawings.reduce((best, cells) => (penalty(cells) < penalty(best) ? cells : best));
}
