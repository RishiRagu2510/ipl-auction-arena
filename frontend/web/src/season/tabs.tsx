// The room outside the auction, one part at a time in tabs from left to right (docs/adr/0076), rather
// than one long page. Every part stays in the page while hidden, so a match, the chat and a half-made
// lineup go on as they are.
import { type KeyboardEvent, type ReactNode, useRef } from 'react';
import type { RoomSection, SectionTab } from './sections';

export function SectionTabs({
  tabs,
  active,
  news,
  onOpen,
}: {
  tabs: SectionTab[];
  active: RoomSection;
  /** Parts where something happened since they were last open. */
  news: ReadonlySet<RoomSection>;
  onOpen: (id: RoomSection) => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const onKey = (e: KeyboardEvent) => {
    const at = tabs.findIndex((t) => t.id === active);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    const next = tabs[(to + tabs.length) % tabs.length];
    if (!next) return;
    onOpen(next.id);
    bar.current?.querySelector<HTMLElement>(`#tab-${next.id}`)?.focus();
  };
  return (
    <div
      ref={bar}
      role="tablist"
      aria-label="Season sections"
      data-testid="room-tabs"
      onKeyDown={onKey}
      // On a phone in rows, so that every tab is in sight.
      className={`grid gap-1 rounded-xl bg-night-900 p-1 ring-1 ring-night-700 sm:flex ${tabs.length > 3 ? 'grid-cols-4' : 'grid-cols-3'}`}
    >
      {tabs.map((t) => (
        <button
          key={t.id}
          id={`tab-${t.id}`}
          type="button"
          role="tab"
          aria-selected={active === t.id}
          aria-controls={`panel-${t.id}`}
          tabIndex={active === t.id ? 0 : -1}
          onClick={() => onOpen(t.id)}
          className={`relative min-h-9 whitespace-nowrap rounded-lg px-0.5 text-[11px] font-semibold transition sm:min-h-10 sm:flex-1 sm:px-3 sm:text-sm ${
            active === t.id ? 'bg-gold-400 text-night-950' : 'text-ink-muted hover:text-ink'
          }`}
        >
          {t.label}
          {news.has(t.id) ? (
            <span className="absolute right-1 top-1 size-2 rounded-full bg-gold-400">
              <span className="sr-only">, new</span>
            </span>
          ) : null}
        </button>
      ))}
    </div>
  );
}

/** One part. Without tabs (the auction, before it) it is a plain box that is always there. */
export function Section({
  id,
  tabbed,
  active,
  children,
}: {
  id: RoomSection;
  tabbed: boolean;
  active: RoomSection;
  children: ReactNode;
}) {
  return (
    <div
      {...(tabbed ? { role: 'tabpanel', id: `panel-${id}`, 'aria-labelledby': `tab-${id}` } : {})}
      hidden={tabbed && active !== id}
      className="flex flex-col gap-6 [&[hidden]]:hidden"
    >
      {children}
      {tabbed ? <p className="hidden text-ink-muted only:block">Nothing here yet.</p> : null}
    </div>
  );
}
