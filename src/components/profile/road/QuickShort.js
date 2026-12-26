// components/profile/road/QuickShort.js — "Short on time?" opened from the
// Dashboard: the same sheet as on My Profile. Loaded when it is first needed.
import React, { useState } from 'react';
import { saveProfile } from '../../../lib/profile';
import Sheet from './Sheet';
import { LighterSheet, ShortSheet } from './sheets';
import './road.css';

export default function QuickShort({ userId, study, onClose, onNotify }) {
  const { sum, plan, reviewedToday, api } = study;
  const [lighter, setLighter] = useState(false);
  const setDate = (value) => saveProfile(userId, { exam_date: value }).catch(e => onNotify(e.message, 'err'));
  if (!plan) return null;
  return (
    <Sheet label={lighter ? 'Lighter days' : 'Short on time'} onClose={onClose}>
      {(close) => (lighter ? <LighterSheet plan={plan} api={api} onDate={setDate} />
        : <ShortSheet sum={sum} plan={plan} reviewedToday={reviewedToday} onLighter={() => setLighter(true)} onPick={patch => { api.setSettings(patch); close(); }} />)}
    </Sheet>
  );
}
