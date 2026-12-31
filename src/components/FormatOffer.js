// Shown once per account, the first time Add entry is opened: offers to turn on
// "Format notes when I paste". Closing it any other way leaves it off.
import React, { useEffect } from 'react';
import { useTheme, FONT, fs } from '../lib/theme';
import { closeFormatOffer as close, offerFormatOnPaste, setFormatOnPaste, useFormatOffer } from '../lib/autoFormatSetting';
import AIService from '../services/ai';
import Dialog from './Dialog';
import { PROFILE_CSS, mutedText } from './profile/fields';

export default function FormatOffer() {
  const { t } = useTheme();
  const open = useFormatOffer();
  useEffect(() => {
    if (AIService.isConfigured()) offerFormatOnPaste().catch(() => {});
  }, []);
  if (!open) return null;
  const text = { margin: 0, fontSize: fs(15), lineHeight: 1.6 };
  return (
    <Dialog t={t} title="Format notes when you paste?" onClose={close} footer={
      <div style={{ display: 'flex', gap: 10 }}>
        <button type="button" className="mb-pf-btn" style={{ flex: 1 }} onClick={close}>Not now</button>
        <button type="button" className="mb-pf-btn mb-pf-btn--primary" style={{ flex: 1 }} onClick={() => { setFormatOnPaste(true); close(); }}>Turn on</button>
      </div>}>
      <style>{PROFILE_CSS(t)}</style>
      <p style={text}>AI bolds the key terms and highlights the important sentences in the notes you paste. Your words stay the same, and you can undo it.</p>
      <p style={{ ...text, margin: '16px 0', padding: '14px 16px', borderRadius: 14, background: t.surface2 }}>
        <span style={{ background: t.name === 'dark' ? 'rgba(234,179,8,.32)' : '#fef08a', borderRadius: 4, padding: '2px 3px', WebkitBoxDecorationBreak: 'clone', boxDecorationBreak: 'clone' }}>
          <b>Iron deficiency</b> causes a <b>microcytic anemia</b></span> with <b>low ferritin</b>.
      </p>
      <p style={{ ...text, fontSize: FONT.size.base, color: mutedText(t) }}>It can miss things, so still read the full note. You can change this in My Profile.</p>
    </Dialog>
  );
}
