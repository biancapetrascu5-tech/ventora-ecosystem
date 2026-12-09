import { describe, expect, it } from 'vitest';
import { encodeQr } from '@ventora/screens';
import { QR_QUIET, qrFileName, qrSvg } from './online-qr';

/* „Descarcă codul QR” (screen 8): the image comes out and reads back as the link. The modules are
   taken from the SVG file itself, then read the way a scanner does (ISO/IEC 18004, written here
   from the standard, not from the encoder): the fixed patterns, the format bits (level M), the
   data modules in zigzag order, Reed–Solomon (every syndrome 0), the byte-mode text. */

const ECC_M = [0, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOCKS_M = [0, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const ALIGN = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];
const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** The modules drawn in the SVG (without the quiet zone), as m[y][x]. */
function modulesOf(svg: string): boolean[][] {
  const n = Number(/viewBox="0 0 (\d+) \1"/.exec(svg)![1]);
  const size = n - 2 * QR_QUIET;
  const m = Array.from({ length: size }, () => new Array<boolean>(size).fill(false));
  for (const [, x, y] of svg.matchAll(/M(\d+) (\d+)h1v1h-1z/g))
    m[Number(y) - QR_QUIET]![Number(x) - QR_QUIET] = true;
  return m;
}

function gfMul(a: number, b: number): number {
  let r = 0;
  for (; b; b >>= 1, a = a & 0x80 ? ((a << 1) ^ 0x11d) & 0xff : a << 1) if (b & 1) r ^= a;
  return r;
}

/** Reads the code like a scanner; returns the text and what it checked on the way. */
function scan(m: boolean[][]) {
  const size = m.length;
  const ver = (size - 17) / 4;
  const at = (x: number, y: number) => m[y]![x]!;

  // the format bits, around the top-left finder
  let f = 0;
  const fmt: [number, number][] = [
    [8, 0],
    [8, 1],
    [8, 2],
    [8, 3],
    [8, 4],
    [8, 5],
    [8, 7],
    [8, 8],
    [7, 8],
    [5, 8],
    [4, 8],
    [3, 8],
    [2, 8],
    [1, 8],
    [0, 8],
  ];
  fmt.forEach(([x, y], i) => {
    if (at(x, y)) f |= 1 << i;
  });
  const d = (f ^ 0x5412) >>> 10;
  let rem = d;
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
  const formatOk = (((d << 10) | (rem & 0x3ff)) ^ 0x5412) === f;
  const level = d >>> 3; // 00 = M
  const mask = MASKS[d & 7]!;

  // which modules are not data
  const align = ALIGN[ver]!;
  const isFn = (x: number, y: number) => {
    if (x === 6 || y === 6) return true;
    if (x <= 8 && y <= 8) return true;
    if (x >= size - 8 && y <= 8) return true;
    if (x <= 8 && y >= size - 8) return true;
    if (
      ver >= 7 &&
      ((x >= size - 11 && x < size - 8 && y < 6) || (y >= size - 11 && y < size - 8 && x < 6))
    )
      return true;
    return align.some(
      (ay, i) =>
        Math.abs(y - ay) <= 2 &&
        align.some(
          (ax, j) =>
            !(
              (i === 0 && j === 0) ||
              (i === 0 && j === align.length - 1) ||
              (i === align.length - 1 && j === 0)
            ) && Math.abs(x - ax) <= 2,
        ),
    );
  };

  // the codewords, in zigzag order from the bottom right
  let raw = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    const k = Math.floor(ver / 7) + 2;
    raw -= (25 * k - 10) * k - 55;
    if (ver >= 7) raw -= 36;
  }
  const total = Math.floor(raw / 8);
  const cw = new Array<number>(total).fill(0);
  let bit = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++)
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
        if (isFn(x, y)) continue;
        if (bit < total * 8 && at(x, y) !== mask(x, y)) cw[bit >>> 3]! |= 0x80 >>> (bit & 7);
        bit++;
      }
  }

  // the blocks, de-interleaved; Reed–Solomon: c(α^k) = 0 for k < ecc
  const nb = BLOCKS_M[ver]!;
  const ecc = ECC_M[ver]!;
  const nShort = nb - (total % nb);
  const shortLen = Math.floor(total / nb);
  // short blocks first, then the ones with one data byte more; in the stream the data bytes of
  // all blocks are interleaved, then the ECC bytes
  const dataLens = Array.from({ length: nb }, (_, j) => shortLen - ecc + (j < nShort ? 0 : 1));
  const data: number[] = [];
  let k = 0;
  const parts: number[][] = dataLens.map(() => []);
  const maxData = Math.max(...dataLens);
  for (let i = 0; i < maxData; i++)
    dataLens.forEach((len, j) => {
      if (i < len) parts[j]!.push(cw[k++]!);
    });
  for (let i = 0; i < ecc; i++) parts.forEach((p) => p.push(cw[k++]!));
  parts.forEach((p, j) => data.push(...p.slice(0, dataLens[j])));
  const rsOk = parts.every((p) => {
    for (let r = 0, alpha = 1; r < ecc; r++, alpha = gfMul(alpha, 2)) {
      let s = 0;
      for (const c of p) s = gfMul(s, alpha) ^ c;
      if (s !== 0) return false;
    }
    return true;
  });

  // byte mode: 0100, the length, the bytes
  const bits = data.flatMap((b) => [7, 6, 5, 4, 3, 2, 1, 0].map((i) => (b >>> i) & 1));
  const read = (from: number, len: number) =>
    bits.slice(from, from + len).reduce((a, b) => a * 2 + b, 0);
  const countBits = ver <= 9 ? 8 : 16;
  const mode = read(0, 4);
  const count = read(4, countBits);
  const bytes = Array.from({ length: count }, (_, i) => read(4 + countBits + i * 8, 8));
  const finders = [
    [0, 0],
    [size - 7, 0],
    [0, size - 7],
  ].every(([fx, fy]) => {
    for (let y = 0; y < 7; y++)
      for (let x = 0; x < 7; x++) {
        const dd = Math.max(Math.abs(x - 3), Math.abs(y - 3));
        if (at(fx! + x, fy! + y) !== (dd !== 2)) return false;
      }
    return true;
  });
  let timing = true;
  for (let i = 8; i < size - 8; i++)
    timing &&= at(i, 6) === (i % 2 === 0) && at(6, i) === (i % 2 === 0);

  return {
    ver,
    formatOk,
    level,
    finders,
    timing,
    darkModule: at(8, size - 8),
    rsOk,
    mode,
    text: new TextDecoder().decode(new Uint8Array(bytes)),
  };
}

describe('„Descarcă codul QR” (S146)', () => {
  it('the SVG is the code: white square, the quiet zone, the modules of encodeQr', () => {
    const url = 'https://app.ventora-hub.com/r/salon-ana';
    const svg = qrSvg(url, 512);
    const m = encodeQr(url);
    expect(svg.startsWith('<?xml')).toBe(true);
    expect(svg).toContain('width="512" height="512"');
    expect(svg).toContain(`viewBox="0 0 ${m.length + 8} ${m.length + 8}"`);
    expect(svg).toContain('fill="white"');
    expect(modulesOf(svg)).toEqual(m);
  });

  it.each([
    'https://app.ventora-hub.com/r/salon-ana',
    'https://app.ventora-hub.com/r/clinica-dentara-zambet-frumos-cluj-napoca',
    `https://app.ventora-hub.com/r/${'a'.repeat(150)}`,
  ])('reads back as the link: %s', (url) => {
    const r = scan(modulesOf(qrSvg(url)));
    expect(r.finders).toBe(true);
    expect(r.timing).toBe(true);
    expect(r.darkModule).toBe(true);
    expect(r.formatOk).toBe(true);
    expect(r.level).toBe(0); // M
    expect(r.rsOk).toBe(true);
    expect(r.mode).toBe(0b0100);
    expect(r.text).toBe(url);
  });

  it('a link too long for version 10 is refused, not drawn wrong', () => {
    expect(() => qrSvg(`https://x/${'a'.repeat(300)}`)).toThrow();
  });

  it('the file name is the page address', () => {
    expect(qrFileName('salon-ana')).toBe('salon-ana-qr.svg');
    expect(qrFileName('../x y')).toBe('xy-qr.svg');
    expect(qrFileName('')).toBe('booking-qr.svg');
  });
});
