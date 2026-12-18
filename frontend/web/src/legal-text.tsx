// Renders the plain-language legal drafts (a small subset of Markdown: headings, quotes, lists,
// bold, paragraphs) as React elements. No HTML is injected.
import type { ReactNode } from 'react';

/** Text with **bold** parts. Keys are stable ids: the text never reorders. */
function inline(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, n) => ({ id: `p${n}`, part }))
    .map(({ id, part }) =>
      part.startsWith('**') && part.endsWith('**') ? (
        <strong key={id}>{part.slice(2, -2)}</strong>
      ) : (
        part
      ),
    );
}

const HEADING_CLASS = ['text-2xl text-ink', 'text-xl text-ink mt-4', 'text-lg text-ink mt-2'];

function Block({ text }: { text: string }) {
  const h = /^(#{1,3})\s+(.*)$/.exec(text);
  if (h) {
    const level = (h[1] as string).length;
    const Tag = (['h2', 'h3', 'h4'] as const)[level - 1] as 'h2';
    return <Tag className={`font-bold ${HEADING_CLASS[level - 1]}`}>{inline(h[2] as string)}</Tag>;
  }
  if (text.startsWith('>')) {
    return (
      <blockquote className="rounded-xl bg-gold-400/10 px-4 py-3 text-gold-300 ring-1 ring-gold-400/40">
        {inline(text.replace(/^>\s?/gm, ''))}
      </blockquote>
    );
  }
  const lines = text.split('\n');
  if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
    const items = lines.map((l, n) => ({ id: `i${n}`, text: l.replace(/^\s*[-*]\s+/, '') }));
    return (
      <ul className="ml-5 list-disc">
        {items.map((item) => (
          <li key={item.id}>{inline(item.text)}</li>
        ))}
      </ul>
    );
  }
  return <p>{inline(text.replace(/\n/g, ' '))}</p>;
}

export function LegalText({ text }: { text: string }) {
  const blocks = text
    .replace(/\r/g, '')
    .split(/\n{2,}/)
    .map((b) => b.trim())
    .filter(Boolean)
    .map((b, n) => ({ id: `b${n}`, text: b }));
  return (
    <div className="flex flex-col gap-3 leading-relaxed text-ink-muted">
      {blocks.map((b) => (
        <Block key={b.id} text={b.text} />
      ))}
    </div>
  );
}
