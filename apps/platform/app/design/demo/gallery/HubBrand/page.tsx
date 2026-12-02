/* eslint-disable i18next/no-literal-string -- titlurile planșelor din preview.html */
import { notFound } from 'next/navigation';
import { DesktopFrames } from '../_shared/ScreenFrames';
import { HubBrandFrame, type HubBrandBoard } from './client';

// preview.html (HubBrand, S148) → „Hub — Setări › Brand”: planșele 1–12 (`?board=1…12`; 10–12: S150, telefonul), Desktop · 1280
// sau (`?w=390`) Telefon · 390, cu înălțimile din preview.
const BOARDS: Record<HubBrandBoard, [string, number, number]> = {
  1: ['1 · Brand complet · previzualizarea paginii de programări', 2050, 3550],
  2: ['2 · Brand complet · previzualizarea e-mailului', 2050, 3600],
  3: ['3 · Fără brand: aspectul Ventora', 2100, 3500],
  4: ['4 · Culoare cu contrast slab: avertismentul și nuanța propusă', 2150, 3800],
  5: ['5 · Logo: se încarcă', 2150, 3700],
  6: ['6 · Logo: fișiere respinse', 2300, 3950],
  7: ['7 · „Șterge logo-ul”: confirmare', 1000, 900],
  8: ['8 · Salvat', 1000, 900],
  9: ['9 · Membru: doar citire', 2050, 3500],
  10: ['10 · Telefon completat', 2200, 3750],
  11: ['11 · Fără telefon (gol)', 2200, 3750],
  12: ['12 · Eroare: număr fără prefixul țării', 2200, 3750],
};

export default async function HubBrandGallery({
  searchParams,
}: {
  searchParams: Promise<{ w?: string; board?: string }>;
}) {
  if (process.env.NODE_ENV !== 'development') notFound();
  const sp = await searchParams;
  const phone = sp.w === '390';
  const board = (Number(sp.board) in BOARDS ? Number(sp.board) : 1) as HubBrandBoard;
  const [title, desktopH, phoneH] = BOARDS[board];
  return (
    <DesktopFrames
      title={title}
      height={phone ? phoneH : desktopH}
      width={phone ? 390 : undefined}
      render={() => <HubBrandFrame board={board} phone={phone} />}
    />
  );
}
