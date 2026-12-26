// League chat in the room (P1-13; docs/adr/0026): up to 300 characters, one message a second,
// filtered words masked by the server, Report with a reason (the message then disappears for you),
// and the creator's mutes (10 minutes, 1 hour, 24 hours or until unmuted).
import {
  type ChatMessage,
  type ErrorCode,
  REPORT_CATEGORIES,
  type ReportCategory,
  type ServerEvent,
} from '@arena/contracts';
import { ApiFailure } from '@arena/sdk';
import { Button, FranchiseBadge } from '@arena/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { MoreHorizontal, Send } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import type { Team } from '../auction/panel';
import { api } from '../client';
import {
  applyChat,
  type ChatState,
  emptyChat,
  isMuted,
  withHistory,
  withOlder,
  withoutMessage,
} from './state';

const MAX = 300;
const REASON_WORDS: Record<ReportCategory, string> = {
  ABUSE: 'Abuse or harassment',
  HATE: 'Hate',
  SEXUAL: 'Sexual content',
  SPAM: 'Spam',
  OTHER: 'Something else',
};
const MUTE_CHOICES: { minutes: 10 | 60 | 1440 | null; label: string }[] = [
  { minutes: 10, label: '10 minutes' },
  { minutes: 60, label: '1 hour' },
  { minutes: 1440, label: '24 hours' },
  { minutes: null, label: 'Until I unmute' },
];
/** Refusals that belong to the chat, in plain words. */
export const CHAT_REFUSALS: Partial<Record<ErrorCode, string>> = {
  MUTED: 'You are muted in this chat.',
  RATE_LIMITED: 'One message a second, please.',
  MESSAGE_TOO_LONG: 'Messages can be up to 300 characters.',
};

const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export interface ChatFeed {
  /** The room page passes every room event here. */
  listen(fn: (e: ServerEvent) => void): () => void;
}

export function ChatPanel({
  leagueId,
  myUserId,
  isCreator,
  teams,
  live,
  feed,
  onSend,
}: {
  leagueId: string;
  myUserId: string | null;
  isCreator: boolean;
  teams: Team[];
  live: boolean;
  feed: ChatFeed;
  onSend: (body: string) => void;
}) {
  const qc = useQueryClient();
  const [chat, setChat] = useState<ChatState>(emptyChat);
  const [draft, setDraft] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null); // the message whose options are open
  const [now, setNow] = useState(Date.now());
  const lastSent = useRef('');
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true); // keep the newest message in view unless the person scrolled up
  const mutes = useQuery({
    queryKey: ['mutes', leagueId],
    queryFn: () => api.mutes(leagueId),
    enabled: isCreator,
  });

  const load = useRef(async () => {});
  load.current = async () => {
    try {
      const page = await api.chat(leagueId);
      setChat((s) => withHistory(s, page));
    } catch {
      setNote('Could not load the chat. It will try again when you reconnect.');
    }
  };

  useEffect(() => {
    void load.current();
    return feed.listen((e) => {
      if (e.type === 'room.state') void load.current(); // a fresh start: read the history again
      if (e.type === 'chat.muted' || e.type === 'chat.unmuted')
        void qc.invalidateQueries({ queryKey: ['mutes', leagueId] });
      if (e.type === 'error' && CHAT_REFUSALS[e.payload.code]) {
        setNote(CHAT_REFUSALS[e.payload.code] ?? null);
        const words = lastSent.current;
        lastSent.current = '';
        setDraft((d) => d || words); // give the words back
      }
      if (e.type === 'chat.message' && e.payload.userId === myUserId) lastSent.current = '';
      setChat((s) => applyChat(s, e, myUserId));
    });
  }, [feed, leagueId, myUserId, qc]);

  // A timed mute ends on its own: look again when it should.
  const until = chat.myMute?.until ?? null;
  useEffect(() => {
    if (until === null) return;
    const t = setTimeout(() => setNow(Date.now()), Math.max(0, until - Date.now()) + 50);
    return () => clearTimeout(t);
  }, [until]);

  // Scroll to the newest message when it arrives, if the person was at the bottom.
  const count = chat.messages.length;
  useEffect(() => {
    const el = list.current;
    if (el && stick.current && count) el.scrollTop = el.scrollHeight;
  }, [count]);

  const muted = isMuted(chat, now);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = draft.trim();
    if (!body || muted || !live) return;
    lastSent.current = body;
    setNote(null);
    setDraft('');
    onSend(body);
  };
  const team = (id: number | null) => teams.find((t) => t.franchiseId === id);

  return (
    <section
      aria-labelledby="chat-heading"
      className="flex flex-col gap-3 rounded-2xl bg-night-900/90 p-5 ring-1 ring-night-700"
    >
      <h2 id="chat-heading" className="text-lg font-bold">
        League chat
      </h2>
      {chat.more ? (
        <button
          type="button"
          className="self-start text-sm text-ink-muted underline hover:text-ink"
          onClick={async () => {
            const first = chat.messages[0]?.messageId;
            const page = await api.chat(leagueId, first);
            stick.current = false;
            setChat((s) => withOlder(s, page));
          }}
        >
          Show earlier messages
        </button>
      ) : null}
      {count ? (
        // The log wraps the list: role="log" on the <ol> itself would hide that it is a list from
        // screen readers (P7-03).
        <div
          ref={list}
          role="log"
          aria-label="Chat messages"
          data-testid="chat-log"
          className="max-h-80 overflow-y-auto pr-1"
          onScroll={(e) => {
            const el = e.currentTarget;
            stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
          }}
        >
          <ol className="flex flex-col gap-2">
            {chat.messages.map((m) => (
              <Message
                key={m.messageId}
                m={m}
                team={team(m.franchiseId)}
                mine={m.userId !== null && m.userId === myUserId}
                canMute={isCreator && m.userId !== null && m.userId !== myUserId}
                open={open === m.messageId}
                onToggle={() => setOpen(open === m.messageId ? null : m.messageId)}
                onReported={() => {
                  setOpen(null);
                  setChat((s) => withoutMessage(s, m.messageId));
                  setNote('Thanks. The message is hidden for you and an admin will look at it.');
                }}
                onMute={async (minutes) => {
                  if (!m.userId) return;
                  setOpen(null);
                  try {
                    await api.mute(leagueId, { userId: m.userId, minutes });
                    setNote(`${m.userName} is muted.`);
                  } catch (e) {
                    setNote(e instanceof ApiFailure ? e.message : 'Could not mute.');
                  }
                }}
              />
            ))}
          </ol>
        </div>
      ) : (
        <p className="text-sm text-ink-faint">No messages yet. Say hello.</p>
      )}
      {note ? (
        <p className="text-sm text-gold-300" role="status" data-testid="chat-note">
          {note}
        </p>
      ) : null}
      {muted ? (
        <p className="text-sm text-bad" data-testid="chat-muted">
          {chat.myMute?.until
            ? `The creator muted you until ${clock(chat.myMute.until)}.`
            : 'The creator muted you until they unmute you.'}
        </p>
      ) : null}
      <form onSubmit={submit} className="flex items-end gap-2">
        <label className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="sr-only">Message</span>
          <input
            className="min-h-11 w-full min-w-0 rounded-xl bg-night-800 px-3 text-ink ring-1 ring-night-600 placeholder:text-ink-faint focus:ring-2 focus:ring-gold-400 focus:outline-none disabled:opacity-60"
            placeholder={muted ? 'You are muted' : 'Message the league'}
            maxLength={MAX}
            value={draft}
            disabled={muted}
            onChange={(e) => setDraft(e.target.value)}
            aria-describedby="chat-count"
            data-testid="chat-input"
          />
        </label>
        <Button type="submit" disabled={!live || muted || !draft.trim()} aria-label="Send message">
          <Send aria-hidden="true" className="size-4" />
        </Button>
      </form>
      <p id="chat-count" className="-mt-2 text-right text-xs text-ink-faint">
        {draft.length}/{MAX}
      </p>
      {isCreator && mutes.data?.mutes.length ? (
        <div className="rounded-xl bg-night-800 p-3 ring-1 ring-night-700">
          <h3 className="mb-2 text-sm font-semibold">Muted members</h3>
          <ul className="flex flex-col gap-2 text-sm" data-testid="mute-list">
            {mutes.data.mutes.map((x) => (
              <li key={x.userId} className="flex items-center justify-between gap-2">
                <span>
                  {x.userName}{' '}
                  <span className="text-ink-faint">
                    {x.until ? `until ${clock(x.until)}` : 'until you unmute'}
                  </span>
                </span>
                <Button
                  variant="secondary"
                  onClick={async () => {
                    await api.unmute(leagueId, x.userId);
                    void qc.invalidateQueries({ queryKey: ['mutes', leagueId] });
                  }}
                >
                  Unmute {x.userName}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function Message({
  m,
  team,
  mine,
  canMute,
  open,
  onToggle,
  onReported,
  onMute,
}: {
  m: ChatMessage;
  team: Team | undefined;
  mine: boolean;
  canMute: boolean;
  open: boolean;
  onToggle: () => void;
  onReported: () => void;
  onMute: (minutes: 10 | 60 | 1440 | null) => void;
}) {
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState<ReportCategory | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (reporting) form.current?.scrollIntoView({ block: 'nearest' });
  }, [reporting]);
  const hasActions = !mine || canMute;
  return (
    <li className="rounded-xl bg-night-800/70 px-3 py-2" data-testid="chat-message">
      <div className="flex items-start gap-2">
        {team ? (
          <FranchiseBadge
            shortCode={team.shortCode}
            name={team.name}
            colour={team.primaryColour}
            size="sm"
          />
        ) : null}
        <div className="min-w-0 flex-1">
          <p className="text-xs text-ink-faint">
            <span className="font-semibold text-ink-muted">{m.userName}</span>
            {mine ? ' (you)' : ''} ·{' '}
            <time dateTime={new Date(m.sentAt).toISOString()}>{clock(m.sentAt)}</time>
          </p>
          <p className="break-words">{m.body}</p>
        </div>
        {hasActions ? (
          <button
            type="button"
            className="rounded-lg p-1 text-ink-faint hover:text-ink focus:ring-2 focus:ring-gold-400 focus:outline-none"
            aria-label={`Options for ${m.userName}'s message`}
            aria-expanded={open}
            onClick={onToggle}
          >
            <MoreHorizontal aria-hidden="true" className="size-5" />
          </button>
        ) : null}
      </div>
      {open && !reporting ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {!mine ? (
            <Button variant="secondary" onClick={() => setReporting(true)}>
              Report
            </Button>
          ) : null}
          {canMute
            ? MUTE_CHOICES.map((c) => (
                <Button key={c.label} variant="secondary" onClick={() => onMute(c.minutes)}>
                  Mute {c.label === 'Until I unmute' ? 'until I unmute' : `for ${c.label}`}
                </Button>
              ))
            : null}
        </div>
      ) : null}
      {open && reporting ? (
        <form
          ref={form}
          className="mt-2 flex flex-col gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!reason) return setError('Pick a reason.');
            setBusy(true);
            try {
              await api.report(m.messageId, {
                category: reason,
                ...(text.trim() ? { note: text.trim() } : {}),
              });
              onReported();
            } catch (x) {
              setError(x instanceof ApiFailure ? x.message : 'Could not send the report.');
            } finally {
              setBusy(false);
            }
          }}
        >
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-1 text-sm font-semibold">
              Why are you reporting this message?
            </legend>
            {REPORT_CATEGORIES.map((c) => (
              <label key={c} className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name={`reason-${m.messageId}`}
                  value={c}
                  checked={reason === c}
                  onChange={() => setReason(c)}
                />
                {REASON_WORDS[c]}
              </label>
            ))}
          </fieldset>
          <label className="flex flex-col gap-1 text-sm">
            Anything to add (optional)
            <input
              className="min-h-11 rounded-xl bg-night-900 px-3 ring-1 ring-night-600 focus:ring-2 focus:ring-gold-400 focus:outline-none"
              maxLength={300}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          {error ? (
            <p className="text-sm text-bad" role="alert">
              {error}
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button type="submit" busy={busy}>
              Send report
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setReporting(false);
                onToggle();
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
    </li>
  );
}
