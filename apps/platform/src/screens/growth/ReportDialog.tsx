'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Button, Dialog, DialogTrigger, FormField, Notice, Textarea } from '@ventora/ui';
import { useIsPhone } from '@ventora/screens';
import styles from './growth.module.css';

/*
 * S149 · „Nu e relevant pentru mine” (doar proprietarul): confirmarea cu motivul opțional, cel mult
 * 200 de caractere, cu contor. Prea lung: eroarea pe câmp și „Raportează” dezactivat. O eroare la
 * trimitere lasă dialogul deschis, cu textul păstrat. Trimiterea o face cine îl deschide
 * (growthInteraction `complaint`); serverul verifică iar rolul și lungimea.
 */

export const REPORT_NOTE_MAX = 200;

export function ReportDialog({
  onSubmit,
  onClose,
}: {
  /** true: trimis (recomandarea dispare, apare mulțumirea); false: eroarea din dialog. */
  onSubmit: (note: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const t = useTranslations('hub.growth.report');
  const ui = useTranslations('ui');
  const phone = useIsPhone();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const n = note.length;
  const tooLong = n > REPORT_NOTE_MAX;

  async function submit() {
    if (tooLong || busy) return;
    setBusy(true);
    setFailed(false);
    const ok = await onSubmit(note.trim());
    setBusy(false);
    if (!ok) setFailed(true);
  }

  return (
    <DialogTrigger isOpen onOpenChange={(o) => !o && !busy && onClose()}>
      <Dialog
        sheet={phone}
        icon="eye-off"
        title={t('title')}
        description={t('body')}
        closeLabel={ui('close')}
        onClose={() => !busy && onClose()}
        footer={
          <>
            <Button variant="quiet" isDisabled={busy} onPress={onClose}>
              {t('cancel')}
            </Button>
            <Button
              variant="primary"
              isPending={busy}
              isDisabled={tooLong}
              onPress={() => void submit()}
            >
              {t('submit')}
            </Button>
          </>
        }
      >
        <div className={styles.reportBody}>
          {failed && (
            <Notice tone="danger" icon="circle-alert">
              {t('error')}
            </Notice>
          )}
          <FormField
            label={t('reason')}
            isOptional
            optionalLabel={ui('optional')}
            hint={t('help')}
            counter={<span className="caption v-num">{t('count', { n })}</span>}
            error={tooLong ? t('tooLong', { n }) : undefined}
          >
            <Textarea
              rows={3}
              value={note}
              placeholder={t('placeholder')}
              isInvalid={tooLong}
              onChange={(e) => setNote(e.target.value)}
            />
          </FormField>
        </div>
      </Dialog>
    </DialogTrigger>
  );
}
