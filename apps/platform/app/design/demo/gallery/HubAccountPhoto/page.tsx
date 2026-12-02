/* eslint-disable i18next/no-literal-string -- titlurile planșelor din preview.html */
import { notFound } from 'next/navigation';
import { DesktopFrames } from '../_shared/ScreenFrames';
import { HubAccountPhotoFrame, type PhotoBoard } from './client';

// preview.html (HubAccount, S147) → „Contul tău — poza de profil”: planșele 1–5 (`?board=1…5`),
// Desktop · 1280 sau (`?w=390`) Telefon · 390, cu înălțimile din preview.
const BOARDS: Record<PhotoBoard, [string, number, number]> = {
  1: ['1 · Fără poză: inițialele', 620, 760],
  2: ['2 · Se încarcă', 620, 820],
  3: ['3 · Poză salvată', 620, 760],
  4: ['4 · Fișiere respinse: tip, mărime', 760, 980],
  5: ['5 · „Șterge poza”: confirmare', 620, 760],
};

export default async function HubAccountPhotoGallery({
  searchParams,
}: {
  searchParams: Promise<{ w?: string; board?: string }>;
}) {
  if (process.env.NODE_ENV !== 'development') notFound();
  const sp = await searchParams;
  const phone = sp.w === '390';
  const board = (Number(sp.board) in BOARDS ? Number(sp.board) : 1) as PhotoBoard;
  const [title, desktopH, phoneH] = BOARDS[board];
  return (
    <DesktopFrames
      title={title}
      height={phone ? phoneH : desktopH}
      width={phone ? 390 : undefined}
      render={() => <HubAccountPhotoFrame board={board} phone={phone} />}
    />
  );
}
