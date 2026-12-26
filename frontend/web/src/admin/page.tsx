// The admin page (P1-14; README "Admin page"; docs/adr/0027): chat reports, accounts and bans,
// player names, data imports with a preview, and the audit log. The server checks every call;
// this page only shows what an admin may do.
import type { AdminUsersResponse, ImportPreview } from '@arena/contracts';
import { ApiFailure } from '@arena/sdk';
import { Alert, Button, Card, ScrollX, TextField } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent, type KeyboardEvent, useRef, useState } from 'react';
import { api } from '../client';
import { useMe } from '../queries';
import { Loading, Title } from '../shell';

const TABS = [
  { id: 'problems', label: 'Problems' },
  { id: 'reports', label: 'Reports' },
  { id: 'accounts', label: 'Accounts' },
  { id: 'players', label: 'Players' },
  { id: 'import', label: 'Import' },
  { id: 'audit', label: 'Audit log' },
  { id: 'usage', label: 'Usage' },
] as const;
type Tab = (typeof TABS)[number]['id'];

const when = (ms: number) =>
  new Date(ms).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const problemOf = (e: unknown) =>
  e instanceof ApiFailure ? e.message : 'Something went wrong. Please try again.';

export function AdminPage() {
  const me = useMe();
  const [tab, setTab] = useState<Tab>('problems');
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  if (me.isPending) return <Loading />;
  if (!me.data?.isAdmin)
    return (
      <>
        <Title>Admin</Title>
        <Alert tone="error">This page is for admins only.</Alert>
      </>
    );
  // Arrow keys move between tabs (WAI-ARIA tabs pattern).
  const onKey = (e: KeyboardEvent, i: number) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    const next = (i + step + TABS.length) % TABS.length;
    setTab(TABS[next]?.id ?? 'problems');
    tabs.current[next]?.focus();
  };
  return (
    <div className="flex flex-col gap-6">
      <Title sub="Every action here is recorded in the audit log.">Admin</Title>
      <div role="tablist" aria-label="Admin tools" className="flex flex-wrap gap-2">
        {TABS.map((t, i) => (
          <button
            key={t.id}
            ref={(el) => {
              tabs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
            onKeyDown={(e) => onKey(e, i)}
            className={`min-h-11 rounded-xl px-4 font-semibold ring-1 ${tab === t.id ? 'bg-gold-400 text-night-950 ring-gold-400' : 'bg-night-800 text-ink-muted ring-night-600 hover:text-ink'}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <section role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
        {tab === 'problems' ? <Problems /> : null}
        {tab === 'reports' ? <Reports /> : null}
        {tab === 'accounts' ? <Accounts /> : null}
        {tab === 'players' ? <Players /> : null}
        {tab === 'import' ? <Import /> : null}
        {tab === 'audit' ? <Audit /> : null}
        {tab === 'usage' ? <Usage /> : null}
      </section>
    </div>
  );
}

/** What people sent with "Report a problem" (docs/adr/0073). */
function Problems() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'problems'], queryFn: api.admin.problems });
  const [problem, setProblem] = useState<string | null>(null);
  const close = async (id: number) => {
    setProblem(null);
    try {
      await api.admin.closeProblem(id);
      await qc.invalidateQueries({ queryKey: ['admin'] });
    } catch (e) {
      setProblem(problemOf(e));
    }
  };
  if (q.isPending) return <Loading />;
  if (q.error) return <Alert tone="error">{problemOf(q.error)}</Alert>;
  return (
    <div className="flex flex-col gap-4">
      {problem ? <Alert tone="error">{problem}</Alert> : null}
      {q.data.problems.length === 0 ? (
        <p className="text-ink-muted">No problems reported.</p>
      ) : null}
      <ul className="flex flex-col gap-4" data-testid="problem-list">
        {q.data.problems.map((p) => (
          <li key={p.problemId}>
            <Card>
              <p className="text-xs text-ink-faint">
                {p.userName} · {when(p.sentAt)}
                {p.leagueName ? ` · ${p.leagueName}` : ''}
              </p>
              <p className="my-2 whitespace-pre-wrap break-words text-lg">{p.message}</p>
              <dl className="mb-3 flex flex-col gap-1 break-words text-xs text-ink-muted">
                {(
                  [
                    ['Screen', `${p.page} (${p.screen})`],
                    ['Browser', p.browser],
                    ['Last error', p.lastError ?? 'none'],
                  ] as const
                ).map(([k, v]) => (
                  <div key={k}>
                    <dt className="inline font-semibold">{k}:</dt> <dd className="inline">{v}</dd>
                  </div>
                ))}
              </dl>
              <Button variant="secondary" onClick={() => close(p.problemId)}>
                Done
              </Button>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

const REASONS: Record<string, string> = {
  ABUSE: 'Abuse or harassment',
  HATE: 'Hate',
  SEXUAL: 'Sexual content',
  SPAM: 'Spam',
  OTHER: 'Something else',
};

function Reports() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['admin', 'reports'], queryFn: api.admin.reports });
  const [problem, setProblem] = useState<string | null>(null);
  const act = async (fn: () => Promise<unknown>) => {
    setProblem(null);
    try {
      await fn();
      await qc.invalidateQueries({ queryKey: ['admin'] });
    } catch (e) {
      setProblem(problemOf(e));
    }
  };
  if (q.isPending) return <Loading />;
  if (q.error) return <Alert tone="error">{problemOf(q.error)}</Alert>;
  const list = q.data.reports;
  return (
    <div className="flex flex-col gap-4">
      {problem ? <Alert tone="error">{problem}</Alert> : null}
      {list.length === 0 ? <p className="text-ink-muted">No open reports.</p> : null}
      <ul className="flex flex-col gap-4" data-testid="report-queue">
        {list.map((m) => (
          <li key={m.messageId}>
            <Card>
              <p className="text-xs text-ink-faint">
                {m.leagueName} · {m.senderName} · {when(m.sentAt)}
              </p>
              <blockquote className="my-2 border-l-4 border-gold-500 pl-3 text-lg">
                {m.body}
              </blockquote>
              <ul className="mb-3 flex flex-col gap-1 text-sm text-ink-muted">
                {m.reports.map((r) => (
                  <li key={`${r.reporterName}-${r.at}`}>
                    {REASONS[r.category] ?? r.category}, reported by {r.reporterName}
                    {r.note ? `: "${r.note}"` : ''}
                  </li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="danger"
                  onClick={() => act(() => api.admin.hideMessage(m.messageId))}
                >
                  Hide for everyone
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => act(() => api.admin.dismissReports(m.messageId))}
                >
                  Dismiss
                </Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Search({ label, onSearch }: { label: string; onSearch: (q: string) => void }) {
  const [q, setQ] = useState('');
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        if (q.trim()) onSearch(q.trim());
      }}
    >
      <TextField
        label={label}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        className="flex-1"
      />
      <Button type="submit">Search</Button>
    </form>
  );
}

function Accounts() {
  const [q, setQ] = useState('');
  const qc = useQueryClient();
  const users = useQuery({
    queryKey: ['admin', 'users', q],
    queryFn: () => api.admin.users(q),
  });
  return (
    <div className="flex flex-col gap-4">
      <Search label="Email, name or account id" onSearch={setQ} />
      {users.error ? <Alert tone="error">{problemOf(users.error)}</Alert> : null}
      {users.data?.users.length === 0 ? <p className="text-ink-muted">No accounts found.</p> : null}
      <ul className="flex flex-col gap-3" data-testid="account-results">
        {users.data?.users.map((u) => (
          <Account
            key={u.userId}
            u={u}
            onChanged={() => qc.invalidateQueries({ queryKey: ['admin'] })}
          />
        ))}
      </ul>
    </div>
  );
}

function Account({
  u,
  onChanged,
}: {
  u: AdminUsersResponse['users'][number];
  onChanged: () => void;
}) {
  const [banning, setBanning] = useState(false);
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await fn();
      setBanning(false);
      setReason('');
      onChanged();
    } catch (e) {
      setProblem(problemOf(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li>
      <Card>
        <p className="font-semibold">
          {u.name ?? '(sign-up not finished)'}{' '}
          {u.isAdmin ? <span className="text-gold-300">· admin</span> : null}
        </p>
        <p className="text-sm text-ink-muted">{u.email}</p>
        {u.banned ? (
          <p className="mt-1 text-sm text-bad">
            Banned {when(u.banned.at)}: {u.banned.reason}
          </p>
        ) : null}
        {problem ? <Alert tone="error">{problem}</Alert> : null}
        <div className="mt-3 flex flex-wrap items-end gap-2">
          {u.banned ? (
            <Button
              variant="secondary"
              busy={busy}
              onClick={() => run(() => api.admin.unban(u.userId))}
            >
              Lift the ban
            </Button>
          ) : u.isAdmin ? null : banning ? (
            <form
              className="flex w-full flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void run(() => api.admin.ban(u.userId, reason.trim()));
              }}
            >
              <TextField
                label="Why (the reason is kept in the audit log)"
                value={reason}
                minLength={3}
                maxLength={300}
                required
                onChange={(e) => setReason(e.target.value)}
              />
              <p className="text-sm text-ink-muted">
                They are signed out at once, cannot sign in, and bots take their franchises.
              </p>
              <div className="flex gap-2">
                <Button type="submit" variant="danger" busy={busy}>
                  Ban {u.name ?? u.email}
                </Button>
                <Button variant="secondary" onClick={() => setBanning(false)}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <Button variant="danger" onClick={() => setBanning(true)}>
              Ban…
            </Button>
          )}
        </div>
      </Card>
    </li>
  );
}

function Players() {
  const [q, setQ] = useState('');
  const qc = useQueryClient();
  const players = useQuery({
    queryKey: ['admin', 'players', q],
    queryFn: () => api.admin.players(q),
  });
  const [problem, setProblem] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<'BAT' | 'WK' | 'AR' | 'PACE' | 'SPIN'>('BAT');
  const [editSet, setEditSet] = useState('1');
  const [editPrice, setEditPrice] = useState('30');
  const act = async (fn: () => Promise<unknown>) => {
    setProblem(null);
    try {
      await fn();
      setRenaming(null);
      setEditing(null);
      await qc.invalidateQueries({ queryKey: ['admin'] });
    } catch (e) {
      setProblem(problemOf(e));
    }
  };

  const formatBasePrice = (lakh: number) => (lakh >= 100 ? `₹${lakh / 100} Cr` : `₹${lakh} L`);

  const sets = (() => {
    const list = players.data?.players ?? [];
    const map = new Map<string, { setNo: number; setCode: string; items: typeof list }>();
    for (const p of list) {
      const key = `${p.auctionSet}:${p.setCode}`;
      let g = map.get(key);
      if (!g) {
        g = { setNo: p.auctionSet, setCode: p.setCode, items: [] };
        map.set(key, g);
      }
      g.items.push(p);
    }
    return [...map.values()].sort((a, b) => a.setNo - b.setNo);
  })();

  return (
    <div className="flex flex-col gap-4">
      <Search label="Player name or id" onSearch={setQ} />
      {problem ? <Alert tone="error">{problem}</Alert> : null}
      {players.isLoading ? <p className="text-ink-muted">Loading players...</p> : null}
      {players.data?.players.length === 0 ? (
        <p className="text-ink-muted">No players found.</p>
      ) : null}
      <div className="flex flex-col gap-6" data-testid="player-results">
        {sets.map((s) => (
          <section key={`${s.setNo}-${s.setCode}`} className="flex flex-col gap-2">
            <div className="flex items-center justify-between border-b border-night-700 pb-1">
              <h3 className="text-sm font-semibold uppercase tracking-wide text-gold">
                Set {s.setNo} · {s.setCode}
              </h3>
              <span className="text-xs text-ink-faint">{s.items.length} players</span>
            </div>
            <ul className="flex flex-col gap-3">
              {s.items.map((p) => (
                <li key={p.playerId}>
                  <Card>
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="font-semibold">
                        {p.name}{' '}
                        <span className="text-sm text-ink-faint">
                          #{p.playerId} · {p.role} · {p.country}
                        </span>
                      </p>
                      <span className="text-sm font-semibold text-gold">
                        {formatBasePrice(p.basePriceLakh)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-ink-muted">
                      Set {p.auctionSet} ({p.setCode}) · {p.isCapped ? 'Capped' : 'Uncapped'}
                      {p.isOverseas ? ' · Overseas' : ' · Indian'}
                      {' · '}
                      {p.battingHand === 'L' ? 'LHB' : 'RHB'}
                      {p.bowlingStyle ? ` · ${p.bowlingStyle}` : ''}
                      {p.currentIplTeam ? ` · ${p.currentIplTeam}` : ''}
                    </p>
                    <p className="mt-1 text-sm text-ink-muted">
                      Shown as "{p.shownAs}"{p.hidden ? ' · hidden from future pools' : ''}
                      {p.listed ? '' : ' · not in the latest players.csv'}
                    </p>
                    {editing === p.playerId ? (
                      <form
                        className="mt-3 flex flex-wrap items-end gap-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void act(() =>
                            api.admin.editPlayer(p.playerId, {
                              name: editName.trim(),
                              role: editRole,
                              auctionSet: Number(editSet),
                              basePriceLakh: Number(editPrice),
                            }),
                          );
                        }}
                      >
                        <TextField
                          label="Name"
                          value={editName}
                          minLength={2}
                          maxLength={60}
                          required
                          onChange={(e) => setEditName(e.target.value)}
                          className="min-w-40 flex-1"
                        />
                        <label className="flex flex-col gap-1 text-xs font-medium text-ink-muted">
                          Role
                          <select
                            value={editRole}
                            onChange={(e) =>
                              setEditRole(e.target.value as 'BAT' | 'WK' | 'AR' | 'PACE' | 'SPIN')
                            }
                            className="rounded-xl bg-night-900 px-3 py-2 text-sm text-ink ring-1 ring-night-700"
                          >
                            {(['BAT', 'WK', 'AR', 'PACE', 'SPIN'] as const).map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        </label>
                        <TextField
                          label="Set"
                          type="number"
                          min={1}
                          required
                          value={editSet}
                          onChange={(e) => setEditSet(e.target.value)}
                          className="w-20"
                        />
                        <TextField
                          label="Price (L)"
                          type="number"
                          min={30}
                          required
                          value={editPrice}
                          onChange={(e) => setEditPrice(e.target.value)}
                          className="w-24"
                        />
                        <Button type="submit">Save</Button>
                        <Button variant="secondary" onClick={() => setEditing(null)}>
                          Cancel
                        </Button>
                      </form>
                    ) : renaming === p.playerId ? (
                      <form
                        className="mt-3 flex flex-wrap items-end gap-2"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void act(() => api.admin.renamePlayer(p.playerId, name.trim()));
                        }}
                      >
                        <TextField
                          label="Show as"
                          value={name}
                          minLength={2}
                          maxLength={60}
                          required
                          onChange={(e) => setName(e.target.value)}
                          className="flex-1"
                        />
                        <Button type="submit">Save</Button>
                        <Button variant="secondary" onClick={() => setRenaming(null)}>
                          Cancel
                        </Button>
                      </form>
                    ) : (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {p.hidden ? null : (
                          <Button
                            variant="danger"
                            onClick={() => act(() => api.admin.hidePlayer(p.playerId))}
                          >
                            Hide (show as "Player {p.playerId}")
                          </Button>
                        )}
                        <Button
                          variant="secondary"
                          onClick={() => {
                            setEditing(p.playerId);
                            setEditName(p.name);
                            setEditRole(p.role);
                            setEditSet(String(p.auctionSet));
                            setEditPrice(String(p.basePriceLakh));
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={() => {
                            setRenaming(p.playerId);
                            setName(p.shownAs);
                          }}
                        >
                          Rename…
                        </Button>
                        {p.hidden || p.shownAs !== p.name ? (
                          <Button
                            variant="secondary"
                            onClick={() => act(() => api.admin.restorePlayer(p.playerId))}
                          >
                            Restore
                          </Button>
                        ) : null}
                      </div>
                    )}
                  </Card>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function Import() {
  const qc = useQueryClient();
  const [kind, setKind] = useState<'players' | 'teams'>('players');
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setProblem(null);
    setDone(null);
    setPreview(null);
    setBusy(true);
    try {
      setPreview(await api.admin.previewImport({ kind, csv: await file.text() }));
    } catch (e) {
      setProblem(problemOf(e));
    } finally {
      setBusy(false);
    }
  };
  const apply = async () => {
    if (!preview) return;
    setBusy(true);
    try {
      await api.admin.applyImport(preview.importId);
      setDone(`${preview.kind === 'players' ? 'players.csv' : 'teams.csv'} applied.`);
      setPreview(null);
      await qc.invalidateQueries();
    } catch (e) {
      setProblem(problemOf(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-4">
      <Card>
        <fieldset className="flex flex-col gap-2">
          <legend className="text-xs font-semibold uppercase tracking-wider text-ink-faint">
            Which file?
          </legend>
          <div className="flex flex-wrap gap-2">
            {(['players', 'teams'] as const).map((k) => (
              <label
                key={k}
                className={`cursor-pointer rounded-xl px-4 py-2 text-sm font-semibold ring-1 transition ${
                  kind === k
                    ? 'bg-gold-400 text-night-950 ring-gold-400'
                    : 'bg-night-900 text-ink-muted ring-night-700 hover:text-ink'
                }`}
              >
                <input
                  type="radio"
                  name="kind"
                  checked={kind === k}
                  onChange={() => setKind(k)}
                  className="sr-only"
                />
                {k}.csv
              </label>
            ))}
          </div>
        </fieldset>
        <label className="mt-4 flex cursor-pointer flex-col gap-2 rounded-xl border border-dashed border-night-600 bg-night-900/60 p-4 text-sm font-medium text-ink transition hover:border-gold-400/60">
          <span>Choose CSV file</span>
          <span className="text-xs font-normal text-ink-faint">
            Nothing changes until you press Apply.
          </span>
          <input
            type="file"
            accept=".csv,text/csv"
            data-testid="import-file"
            onChange={(e) => void onFile(e.target.files?.[0])}
            className="mt-1 text-xs text-ink-muted file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-night-800 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-ink hover:file:bg-night-700"
          />
        </label>
      </Card>
      {busy ? <Loading label="Working" /> : null}
      {problem ? <Alert tone="error">{problem}</Alert> : null}
      {done ? (
        <Alert tone="success">
          <span data-testid="import-done">{done}</span>
        </Alert>
      ) : null}
      {preview ? (
        <Card>
          <h2 className="mb-2 text-lg font-bold">Preview</h2>
          <ul className="mb-3 text-sm text-ink-muted" data-testid="import-summary">
            <li>{preview.rows} rows in the file</li>
            <li>{preview.added.length} new</li>
            <li>{preview.changed.length} changed</li>
            <li>{preview.unchanged} unchanged</li>
            {preview.kind === 'players' ? (
              <li>{preview.notListed.length} no longer listed (they leave future pools)</li>
            ) : null}
            <li>{preview.errors.length} errors</li>
          </ul>
          <Details
            title="Errors"
            items={preview.errors.map((e) => `Line ${e.line}: ${e.message}`)}
          />
          <Details title="New" items={preview.added.map((p) => `#${p.playerId} ${p.name}`)} />
          <Details
            title="Changed"
            items={preview.changed.map(
              (c) =>
                `#${c.playerId} ${c.name}: ${c.fields.map((f) => `${f.field} ${f.from || '(blank)'} → ${f.to || '(blank)'}`).join('; ')}`,
            )}
          />
          <Details
            title="No longer listed"
            items={preview.notListed.map((p) => `#${p.playerId} ${p.name}`)}
          />
          <div className="mt-3 flex gap-2">
            <Button disabled={!preview.canApply} busy={busy} onClick={apply}>
              Apply
            </Button>
            <Button variant="secondary" onClick={() => setPreview(null)}>
              Discard
            </Button>
          </div>
          {preview.canApply ? null : (
            <p className="mt-2 text-sm text-bad">Fix the errors in the file and upload it again.</p>
          )}
        </Card>
      ) : null}
    </div>
  );
}

function Details({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <details className="mb-2">
      <summary className="cursor-pointer font-semibold">
        {title} ({items.length})
      </summary>
      <ul className="mt-1 max-h-60 overflow-y-auto text-sm text-ink-muted">
        {items.map((x) => (
          <li key={x}>{x}</li>
        ))}
      </ul>
    </details>
  );
}

function Audit() {
  const q = useQuery({ queryKey: ['admin', 'audit'], queryFn: api.admin.audit });
  if (q.isPending) return <Loading />;
  if (q.error) return <Alert tone="error">{problemOf(q.error)}</Alert>;
  return (
    <ScrollX label="Audit log">
      <table className="w-full text-left text-sm" data-testid="audit-log">
        <caption className="sr-only">The latest admin actions, newest first</caption>
        <thead className="text-ink-faint">
          <tr>
            <th scope="col" className="py-2 pr-3">
              When
            </th>
            <th scope="col" className="py-2 pr-3">
              Admin
            </th>
            <th scope="col" className="py-2 pr-3">
              Action
            </th>
            <th scope="col" className="py-2 pr-3">
              Target
            </th>
            <th scope="col" className="py-2">
              Details
            </th>
          </tr>
        </thead>
        <tbody>
          {q.data.entries.map((e) => (
            <tr key={e.id} className="border-t border-night-700 align-top">
              <td className="py-2 pr-3 whitespace-nowrap">{when(e.at)}</td>
              <td className="py-2 pr-3">{e.adminName}</td>
              <td className="py-2 pr-3 font-mono">{e.action}</td>
              <td className="py-2 pr-3 font-mono break-all">{e.target}</td>
              <td className="py-2 font-mono text-xs break-all text-ink-muted">
                {JSON.stringify(e.detail)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollX>
  );
}

const USAGE_WORDS: Record<string, string> = {
  SIGNED_UP: 'Signed up',
  LEAGUE_CREATED: 'League created',
  LEAGUE_JOINED: 'League joined',
  SESSION_SCHEDULED: 'Session scheduled',
  SESSION_STARTED: 'Session started',
  AUCTION_STARTED: 'Auction started',
  AUCTION_FINISHED: 'Auction finished',
  RETENTION_SUBMITTED: 'Retention submitted',
  MATCH_PLAYED: 'Match played',
  MATCH_PAUSED: 'Match paused',
  ERROR: 'Errors',
};

/** Usage analytics (P2-07): counts per week from accounts that opted in. No person is shown. */
function Usage() {
  const q = useQuery({ queryKey: ['admin', 'analytics'], queryFn: api.admin.analytics });
  if (q.isPending) return <Loading />;
  if (q.error) return <Alert tone="error">{problemOf(q.error)}</Alert>;
  const { weeks, consented, accounts } = q.data;
  const shown = Object.keys(USAGE_WORDS).filter((k) => weeks.some((w) => w.counts[k]));
  return (
    <div className="flex flex-col gap-3">
      <p data-testid="usage-consent">
        {consented} of {accounts} accounts share usage events. Counts below are only from them;
        events are kept 12 months.
      </p>
      {shown.length === 0 ? (
        <p className="text-ink-muted">No usage events in the last 12 weeks.</p>
      ) : (
        <ScrollX label="Usage">
          <table className="w-full text-left text-sm" data-testid="usage-table">
            <caption className="sr-only">Usage events per week, the last 12 weeks</caption>
            <thead className="text-ink-faint">
              <tr>
                <th scope="col" className="py-2 pr-3">
                  Week of
                </th>
                {shown.map((k) => (
                  <th key={k} scope="col" className="py-2 pr-3 text-right">
                    {USAGE_WORDS[k]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...weeks].reverse().map((w) => (
                <tr key={w.weekStart} className="border-t border-night-700">
                  <th scope="row" className="py-2 pr-3 font-normal whitespace-nowrap">
                    {new Date(`${w.weekStart}T00:00:00Z`).toLocaleDateString([], {
                      dateStyle: 'medium',
                      timeZone: 'UTC',
                    })}
                  </th>
                  {shown.map((k) => (
                    <td key={k} className="py-2 pr-3 text-right tabular-nums">
                      {w.counts[k] ?? 0}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollX>
      )}
    </div>
  );
}
