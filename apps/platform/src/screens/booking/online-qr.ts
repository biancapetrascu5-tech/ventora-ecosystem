import { encodeQr } from '@ventora/screens';

/* Decision 7, screen 8 — „Descarcă codul QR” (S146): the link of the booking page as an SVG file,
   with the repo's encoder (packages/screens/src/qr.ts, the one of the 2FA setup; no new package,
   the founder's decision 09.12.2026). The file leaves the application (printed, put on a mirror),
   so it is black on white with the 4-module quiet zone of ISO/IEC 18004: design tokens do not
   exist outside the page and a scanner needs the contrast. */

/** The quiet zone around the code, in modules (ISO/IEC 18004 §6.3.8). */
export const QR_QUIET = 4;

/** The SVG document of the code: one path of dark modules on a white square. */
export function qrSvg(text: string, px = 1024): string {
  const m = encodeQr(text);
  const n = m.length + 2 * QR_QUIET;
  let d = '';
  m.forEach((row, y) =>
    row.forEach((dark, x) => {
      if (dark) d += `M${x + QR_QUIET} ${y + QR_QUIET}h1v1h-1z`;
    }),
  );
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges">` +
    `<rect width="${n}" height="${n}" fill="white"/>` +
    `<path d="${d}" fill="black"/>` +
    `</svg>\n`
  );
}

/** The file name: the page's address, without anything translated. */
export function qrFileName(slug: string): string {
  return `${slug.replace(/[^a-z0-9-]/gi, '') || 'booking'}-qr.svg`;
}

/** Downloads the code of `url` (browser only). */
export function downloadQr(url: string, slug: string): void {
  const blob = new Blob([qrSvg(url)], { type: 'image/svg+xml' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = qrFileName(slug);
  a.click();
  URL.revokeObjectURL(a.href);
}
