// What "Share on WhatsApp" sends (docs/adr/0071): plain text, only this league's own results.
import type { HandView, PlayerOfMatch, SeasonTable } from '@arena/contracts';
import { outcomeLine, playerOfMatchLine, scoreLine } from './hand-view';

type Name = (franchiseId: number) => string;
type AwardRow = SeasonTable['awards'][number];

/** Opens WhatsApp (the app, or its web page) with the text ready; the person picks the chat. */
export const whatsappLink = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;

const HEAD = '🏏 Auction Arena';
const bestLine = (p: PlayerOfMatch | undefined, name: Name) =>
  p ? [`⭐ Player of the match: ${p.name} (${name(p.franchiseId)}), ${playerOfMatchLine(p)}`] : [];

/** A finished hand cricket match. */
export const matchShare = (
  v: Pick<HandView, 'innings' | 'playerOfMatch' | 'overs'>,
  name: Name,
  site: string,
): string =>
  [
    v.overs ? `${HEAD}: quick match, ${v.overs} overs` : HEAD,
    ...v.innings.map((i) => scoreLine(i, name)),
    outcomeLine(v, name),
    ...bestLine(v.playerOfMatch, name),
    site,
  ].join('\n');

/** A match from the season's history: its result line has both scores already. */
export const scorecardShare = (
  result: string,
  best: PlayerOfMatch | undefined,
  name: Name,
  site: string,
): string => [HEAD, result, ...bestLine(best, name), site].join('\n');

export const AWARD_WORDS: Record<AwardRow['award'], string> = {
  CHAMPION: 'Champion',
  RUNNER_UP: 'Runner-up',
  ORANGE_CAP: 'Orange Cap',
  PURPLE_CAP: 'Purple Cap',
  MOST_SIXES: 'Most Sixes',
  MVP: 'MVP',
};
const UNIT: Partial<Record<AwardRow['award'], [one: string, many: string]>> = {
  ORANGE_CAP: ['run', 'runs'],
  PURPLE_CAP: ['wicket', 'wickets'],
  MOST_SIXES: ['six', 'sixes'],
  MVP: ['point', 'points'],
};
export const awardValue = (a: AwardRow): string | null => {
  const unit = UNIT[a.award];
  return a.value === null || !unit ? null : `${a.value} ${unit[a.value === 1 ? 0 : 1]}`;
};

export const awardsShare = (
  v: Pick<SeasonTable, 'seasonNo' | 'awards'>,
  name: Name,
  site: string,
): string =>
  [
    `${HEAD}: season ${v.seasonNo}`,
    ...v.awards.map((a) => {
      const who = a.name ? `${a.name} (${name(a.franchiseId)})` : name(a.franchiseId);
      const value = awardValue(a);
      return `${a.award === 'CHAMPION' ? '🏆 ' : ''}${AWARD_WORDS[a.award]}: ${who}${value ? `, ${value}` : ''}`;
    }),
    site,
  ].join('\n');
