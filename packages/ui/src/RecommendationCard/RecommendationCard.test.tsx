import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RecommendationCard, type RecommendationCardLabels } from './RecommendationCard';

/* S149: „Nu e relevant pentru mine” în meniul ⋯, după „Amintește-mi…”, doar pentru proprietar. */

const LABELS: RecommendationCardLabels = {
  recommendation: 'Recomandare',
  recommendSend: 'Recomandă aplicația',
  decides: (who) => `Ajunge la ${who}.`,
  recommendSent: (who) => `Am trimis recomandarea către ${who}.`,
  recoActivated: 'Activată',
  recoDeclined: 'Refuzată',
  recoPending: 'În așteptare',
  remind: {
    moreOptions: 'Mai multe opțiuni',
    remindLater: 'Amintește-mi mai târziu',
    remindWeek: 'Peste o săptămână',
    remindMonth: 'Peste o lună',
    notInterested: 'Nu mă interesează',
    reportIrrelevant: 'Nu e relevant pentru mine',
  },
};

async function openMenu() {
  const btn = screen.getByRole('button', { name: 'Mai multe opțiuni' });
  await act(async () => {
    fireEvent.mouseDown(btn);
  });
  await act(async () => {
    fireEvent.mouseUp(btn);
    fireEvent.click(btn);
  });
}

describe('RecommendationCard · S149 report', () => {
  it('the owner sees the item after the remind options; choosing it calls onReport', async () => {
    const onReport = vi.fn();
    render(
      <RecommendationCard
        title="DataView"
        onRemindLater={() => {}}
        onReport={onReport}
        labels={LABELS}
      />,
    );
    await openMenu();
    const items = screen.getAllByRole('menuitem').map((el) => el.textContent);
    expect(items).toEqual(['Peste o săptămână', 'Peste o lună', 'Nu e relevant pentru mine']);
    const report = screen.getByRole('menuitem', { name: 'Nu e relevant pentru mine' });
    await act(async () => {
      fireEvent.click(report);
    });
    expect(onReport).toHaveBeenCalledTimes(1);
  });

  it('a member never gets it: onReport is ignored', async () => {
    render(
      <RecommendationCard
        title="CampaignKit"
        role="member"
        onRemindLater={() => {}}
        onReport={() => {}}
        labels={LABELS}
      />,
    );
    await openMenu();
    expect(screen.queryByRole('menuitem', { name: 'Nu e relevant pentru mine' })).toBeNull();
  });
});
