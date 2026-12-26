// The "Share on WhatsApp" link: a match, a scorecard or a season's awards.
import { Share2 } from 'lucide-react';
import { whatsappLink } from './share';

export function ShareLink({ text }: { text: string }) {
  return (
    <a
      href={whatsappLink(text)}
      target="_blank"
      rel="noreferrer"
      data-testid="share"
      className="inline-flex min-h-11 items-center gap-2 self-start rounded-xl bg-night-800 px-4 text-sm font-semibold text-ink ring-1 ring-night-600 hover:ring-gold-400"
    >
      <Share2 size={16} aria-hidden="true" />
      Share on WhatsApp
    </a>
  );
}
