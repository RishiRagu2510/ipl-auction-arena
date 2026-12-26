// League settings (P3-01; docs/adr/0037). Everyone sees them; the creator may change them at any
// time, and a change applies from the next season (the current one keeps its frozen rules).
import type { LeagueSettings, LeagueSettingsPatch } from '@arena/contracts';
import { seasonKind } from '@arena/rules';
import { Button, Card, Checkbox, TextField } from '@arena/ui';
import { type FormEvent, useState } from 'react';
import { api, formatLakh } from '../client';

type Form = {
  [K in keyof LeagueSettings]: LeagueSettings[K] extends number ? string : LeagueSettings[K];
};

/** The form's values: purses in crore. */
export function formOf(s: LeagueSettings): Form {
  return {
    megaEvery: String(s.megaEvery),
    bidTimerSeconds: String(s.bidTimerSeconds),
    lotGapSeconds: String(s.lotGapSeconds),
    acceleratedRound: s.acceleratedRound,
    miniMaxRetentions: String(s.miniMaxRetentions),
    rtmInMini: s.rtmInMini,
    retentionMinutes: String(s.retentionMinutes),
    retentionDefault: s.retentionDefault,
    purseBase: String(s.purseBase / 100),
    purseGrowth: String(s.purseGrowth / 100),
    groupMeetings: String(s.groupMeetings),
  };
}

const WHOLE: { key: keyof Form; min: number; max: number; words: string }[] = [
  { key: 'megaEvery', min: 2, max: 10, words: 'Mega auction every: 2 to 10 seasons.' },
  { key: 'bidTimerSeconds', min: 5, max: 60, words: 'Bid timer: 5 to 60 seconds.' },
  { key: 'lotGapSeconds', min: 0, max: 30, words: 'Gap between players: 0 to 30 seconds.' },
  { key: 'miniMaxRetentions', min: 0, max: 6, words: 'Mini-season retentions: 0 to 6 players.' },
  { key: 'retentionMinutes', min: 1, max: 10080, words: 'Retention window: 1 to 10080 minutes.' },
];
const CRORE: { key: keyof Form; min: number; max: number; words: string }[] = [
  {
    key: 'purseBase',
    min: 1000,
    max: 50000,
    words: 'Season 1 purse: ₹10 Cr to ₹500 Cr, in steps of ₹1 L.',
  },
  {
    key: 'purseGrowth',
    min: 0,
    max: 5000,
    words: 'Rise each season: ₹0 to ₹50 Cr, in steps of ₹1 L.',
  },
];

/** What changed (as the API wants it) and every value out of range. */
export function settingsPatch(
  current: LeagueSettings,
  f: Form,
): { patch: LeagueSettingsPatch; errors: string[] } {
  const next: Record<string, unknown> = {};
  const errors: string[] = [];
  for (const r of WHOLE) {
    const v = Number(f[r.key]);
    if (!/^\d+$/.test(String(f[r.key]).trim()) || v < r.min || v > r.max) errors.push(r.words);
    else next[r.key] = v;
  }
  for (const r of CRORE) {
    const lakh = Number(f[r.key]) * 100;
    const whole = Math.round(lakh);
    if (
      String(f[r.key]).trim() === '' ||
      !Number.isFinite(lakh) ||
      Math.abs(lakh - whole) > 1e-6 ||
      whole < r.min ||
      whole > r.max
    )
      errors.push(r.words);
    else next[r.key] = whole;
  }
  next.acceleratedRound = f.acceleratedRound;
  next.rtmInMini = f.rtmInMini;
  next.retentionDefault = f.retentionDefault;
  next.groupMeetings = f.groupMeetings === '2' ? 2 : 1;
  if (errors.length) return { patch: {}, errors };
  const patch: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(next))
    if (v !== current[k as keyof LeagueSettings]) patch[k] = v;
  return { patch: patch as LeagueSettingsPatch, errors };
}

/** The kinds of the next `count` seasons after `seasonNo`. */
export function nextKinds(seasonNo: number, megaEvery: number, count: number) {
  return Array.from({ length: count }, (_, i) => ({
    seasonNo: seasonNo + 1 + i,
    kind: seasonKind(seasonNo + 1 + i, megaEvery),
  }));
}

export function SettingsCard({
  leagueId,
  seasonNo,
  settings,
  isCreator,
  act,
}: {
  leagueId: string;
  seasonNo: number;
  settings: LeagueSettings;
  isCreator: boolean;
  act: (fn: () => Promise<unknown>, ok: string) => Promise<void>;
}) {
  const [form, setForm] = useState<Form>(() => formOf(settings));
  const [errors, setErrors] = useState<string[]>([]);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const coming = nextKinds(seasonNo, settings.megaEvery, 3)
    .map((s) => `season ${s.seasonNo} ${s.kind === 'MEGA' ? 'mega' : 'mini'}`)
    .join(', ');
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const r = settingsPatch(settings, form);
    setErrors(r.errors);
    if (r.errors.length || Object.keys(r.patch).length === 0) return;
    await act(
      () => api.updateSettings(leagueId, r.patch),
      'Settings saved. They apply from the next season.',
    );
  };

  if (!isCreator)
    return (
      <Card>
        <h2 className="mb-2 text-lg font-bold">League settings</h2>
        <ul
          className="grid grid-cols-1 gap-1 text-sm text-ink-muted sm:grid-cols-2"
          data-testid="settings"
        >
          <li>
            Mega auction every {settings.megaEvery} seasons ({coming})
          </li>
          <li>
            Bid timer {settings.bidTimerSeconds} s, gap {settings.lotGapSeconds} s
          </li>
          <li>Accelerated round {settings.acceleratedRound ? 'on' : 'off'}</li>
          <li>
            Mini seasons: keep up to {settings.miniMaxRetentions}, RTM{' '}
            {settings.rtmInMini ? 'on' : 'off'}
          </li>
          <li>
            Retention window {settings.retentionMinutes} min; if you miss it:{' '}
            {settings.retentionDefault === 'AUTO_TOP'
              ? 'keep the best who are worth it'
              : 'keep nobody'}
          </li>
          <li>
            Purse {formatLakh(settings.purseBase)} in season 1, +{formatLakh(settings.purseGrowth)}{' '}
            a season
          </li>
          <li>
            League stage: each team meets its table rivals{' '}
            {settings.groupMeetings === 2 ? 'twice (8 matches)' : 'once (4 matches)'}
          </li>
        </ul>
      </Card>
    );

  return (
    <Card>
      <h2 className="mb-1 text-lg font-bold">League settings</h2>
      <p className="mb-4 text-sm text-ink-muted">
        Changes apply from the next season; season {seasonNo} keeps its rules. Coming up: {coming}.
      </p>
      <form
        onSubmit={save}
        className="grid grid-cols-1 gap-4 sm:grid-cols-2"
        data-testid="settings-form"
      >
        <TextField
          label="Mega auction every (seasons)"
          inputMode="numeric"
          value={form.megaEvery}
          onChange={(e) => set('megaEvery', e.target.value)}
          hint="2 to 10. Season 1 is always a mega auction."
        />
        <TextField
          label="Bid timer (seconds)"
          inputMode="numeric"
          value={form.bidTimerSeconds}
          onChange={(e) => set('bidTimerSeconds', e.target.value)}
          hint="5 to 60. Also the time for each right-to-match step."
        />
        <TextField
          label="Gap between players (seconds)"
          inputMode="numeric"
          value={form.lotGapSeconds}
          onChange={(e) => set('lotGapSeconds', e.target.value)}
        />
        <TextField
          label="Players kept in a mini season"
          inputMode="numeric"
          value={form.miniMaxRetentions}
          onChange={(e) => set('miniMaxRetentions', e.target.value)}
          hint="0 to 6 (at most 5 capped, 2 uncapped), at fixed prices. RTM cards are this number less the players kept. Nobody is kept in a mega season."
        />
        <TextField
          label="Retention window (minutes)"
          inputMode="numeric"
          value={form.retentionMinutes}
          onChange={(e) => set('retentionMinutes', e.target.value)}
          hint="1 minute to 7 days (10080)."
        />
        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-sm font-medium text-ink">If an owner misses the window</legend>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="retention-default"
              checked={form.retentionDefault === 'AUTO_TOP'}
              onChange={() => set('retentionDefault', 'AUTO_TOP')}
              className="accent-gold-400"
            />
            Keep their best players who are worth the price
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="retention-default"
              checked={form.retentionDefault === 'NONE'}
              onChange={() => set('retentionDefault', 'NONE')}
              className="accent-gold-400"
            />
            Keep nobody
          </label>
        </fieldset>
        <TextField
          label="Season 1 purse (₹ Cr)"
          inputMode="decimal"
          value={form.purseBase}
          onChange={(e) => set('purseBase', e.target.value)}
          hint="Changing it moves every later season's purse."
        />
        <TextField
          label="Purse rise each season (₹ Cr)"
          inputMode="decimal"
          value={form.purseGrowth}
          onChange={(e) => set('purseGrowth', e.target.value)}
        />
        <fieldset className="flex flex-col gap-1.5">
          <legend className="text-sm font-medium text-ink">League stage</legend>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="group-meetings"
              checked={form.groupMeetings !== '2'}
              onChange={() => set('groupMeetings', '1')}
              className="accent-gold-400"
            />
            Meet each table rival once (4 matches each)
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="group-meetings"
              checked={form.groupMeetings === '2'}
              onChange={() => set('groupMeetings', '2')}
              className="accent-gold-400"
            />
            Twice, home and away (8 matches each)
          </label>
        </fieldset>
        <Checkbox
          label="Accelerated round for unsold players"
          checked={form.acceleratedRound}
          onChange={(e) => set('acceleratedRound', e.target.checked)}
        />
        <Checkbox
          label="Right to match in mini auctions"
          checked={form.rtmInMini}
          onChange={(e) => set('rtmInMini', e.target.checked)}
        />
        {errors.length ? (
          <ul className="text-sm text-bad sm:col-span-2" role="alert">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        ) : null}
        <div className="sm:col-span-2">
          <Button type="submit">Save settings</Button>
        </div>
      </form>
    </Card>
  );
}
