// @arena/ui: the design system (README section 5). Components are small, accessible wrappers;
// colours come from theme.css.
import { type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, useId } from 'react';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
const VARIANTS: Record<Variant, string> = {
  primary:
    'bg-gold-400 text-night-950 hover:bg-gold-300 disabled:bg-night-600 disabled:text-ink-faint',
  secondary:
    'bg-night-700 text-ink hover:bg-night-600 ring-1 ring-night-500 disabled:text-ink-faint',
  ghost: 'bg-transparent text-ink-muted hover:text-ink hover:bg-night-800',
  danger: 'bg-transparent text-bad ring-1 ring-bad/60 hover:bg-bad/10',
};

export function Button({
  variant = 'primary',
  busy = false,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; busy?: boolean }) {
  return (
    <button
      type="button"
      {...rest}
      disabled={rest.disabled || busy}
      aria-busy={busy || undefined}
      className={cx(
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 py-2 font-semibold transition-colors disabled:cursor-not-allowed',
        VARIANTS[variant],
        className,
      )}
    >
      {busy ? <Spinner label="Working" /> : null}
      {children}
    </button>
  );
}

export function TextField({
  label,
  hint,
  error,
  className,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: ReactNode;
  error?: string | null;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  return (
    <div className={cx('flex flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      <input
        id={id}
        {...rest}
        aria-invalid={error ? true : undefined}
        aria-describedby={cx(hint ? hintId : null, error ? errorId : null) || undefined}
        className="min-h-11 rounded-xl bg-night-900 px-3 py-2 text-ink ring-1 ring-night-500 placeholder:text-ink-faint focus:ring-2 focus:ring-gold-400 focus:outline-none aria-[invalid=true]:ring-bad"
      />
      {hint ? (
        <p id={hintId} className="text-sm text-ink-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-sm text-bad" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Checkbox({
  label,
  ...rest
}: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  const id = useId();
  return (
    <div className="flex items-start gap-3">
      <input id={id} type="checkbox" {...rest} className="mt-1 size-5 shrink-0 accent-gold-400" />
      <label htmlFor={id} className="text-sm text-ink">
        {label}
      </label>
    </div>
  );
}

export function Card({
  className,
  children,
  as: Tag = 'section',
  'data-guide': guide,
}: {
  className?: string;
  children: ReactNode;
  as?: 'section' | 'div' | 'article';
  /** What the pointer tour calls it (docs/adr/0084). */
  'data-guide'?: string;
}) {
  return (
    <Tag
      data-guide={guide}
      className={cx(
        'rounded-2xl bg-night-900/90 p-5 ring-1 ring-night-700 shadow-xl shadow-black/30',
        className,
      )}
    >
      {children}
    </Tag>
  );
}

export function Alert({
  tone = 'info',
  children,
}: {
  tone?: 'info' | 'error' | 'success';
  children: ReactNode;
}) {
  const tones = {
    info: 'bg-night-800 text-ink ring-night-500',
    error: 'bg-bad/10 text-bad ring-bad/50',
    success: 'bg-good/10 text-good ring-good/50',
  };
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cx('rounded-xl px-4 py-3 text-sm ring-1', tones[tone])}
    >
      {children}
    </div>
  );
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return (
    <span
      role="status"
      aria-label={label}
      className="inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent"
    />
  );
}

/** Black or white text, whichever reads better on a franchise colour (WCAG relative luminance). */
/**
 * A wide table's own sideways scroll (WCAG 1.4.10 lets two-dimensional content scroll at 320 px).
 * Focusable and named, so keyboard users can scroll it with the arrow keys (P7-03).
 */
export function ScrollX({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must take focus to be scrolled by keyboard
    <section aria-label={label} tabIndex={0} data-scroll-x className="overflow-x-auto">
      {children}
    </section>
  );
}

export function textOn(hex: string): '#000000' | '#FFFFFF' {
  const c = [1, 3, 5]
    .map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const l = 0.2126 * (c[0] ?? 0) + 0.7152 * (c[1] ?? 0) + 0.0722 * (c[2] ?? 0);
  return (l + 0.05) / 0.05 > 1.05 / (l + 0.05) ? '#000000' : '#FFFFFF';
}

const BADGE_COLOURS: Record<string, string> = {
  CSK: '#FACC15',
  SRH: '#F97316',
  RCB: '#DC2626',
  RR: '#EC4899',
};

/** A franchise's short code on its own colour (never an official logo). */
export function FranchiseBadge({
  shortCode,
  name,
  colour,
  size = 'md',
}: {
  shortCode: string;
  name: string;
  colour: string | null;
  size?: 'sm' | 'md' | 'lg';
}) {
  const bg = BADGE_COLOURS[shortCode] ?? colour ?? '#26346A';
  const sizes = {
    sm: 'h-7 min-w-12 text-xs',
    md: 'h-9 min-w-14 text-sm',
    lg: 'h-14 min-w-20 text-lg',
  };
  return (
    <span
      title={name}
      role="img"
      aria-label={name}
      className={cx(
        'inline-flex items-center justify-center rounded-lg px-2 font-bold tracking-wide ring-1 ring-white/15',
        sizes[size],
      )}
      style={{ backgroundColor: bg, color: textOn(bg) }}
    >
      {shortCode}
    </span>
  );
}
