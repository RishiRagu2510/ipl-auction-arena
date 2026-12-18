// The legal-text renderer turns the real drafts into elements, never raw HTML.
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { formatLakh } from '../src/client';
import { LegalText } from '../src/legal-text';

describe('LegalText', () => {
  it('renders the real terms draft with headings and the draft notice', () => {
    const text = readFileSync(new URL('../../../TERMS_OF_USE_DRAFT.md', import.meta.url), 'utf8');
    const html = renderToStaticMarkup(<LegalText text={text} />);
    expect(html).toMatch(/<h2[^>]*>/);
    expect(html).toMatch(/<blockquote[^>]*>.*Draft for a lawyer to review/);
  });

  it('never injects HTML from the text', () => {
    const html = renderToStaticMarkup(
      <LegalText text={'<script>alert(1)</script> and **bold**'} />,
    );
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('<strong>bold</strong>');
  });
});

describe('formatLakh', () => {
  it('shows lakh under a crore and crore above', () => {
    expect([
      formatLakh(30),
      formatLakh(100),
      formatLakh(1250),
      formatLakh(12000),
      formatLakh(1225),
    ]).toEqual(['₹30 L', '₹1 Cr', '₹12.5 Cr', '₹120 Cr', '₹12.25 Cr']);
  });
});
