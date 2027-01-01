// How to play (owner request, 26 December 2026): the whole game on one short page, for a friend's
// first time. Open to everyone. The README holds the full rules; keep the numbers here the same.
import { Button, Card } from '@arena/ui';
import { type ReactNode, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMe } from '../queries';
import { Title } from '../shell';
import { startGuide } from '../tour/guide-steps';
import { TourDialog } from '../tour/tour';

const PARTS: Array<{ id: string; title: string; points: ReactNode[] }> = [
  {
    id: 'auction',
    title: '1. The auction',
    points: [
      'You start with ₹120 Cr of virtual money. Buy 18 to 25 players, at most 8 of them from overseas.',
      'Press Bid (or B on a keyboard) to bid the amount shown. Each bid starts the timer again, usually 10 seconds. When it runs out, the highest bid wins.',
      'Bots bid for every team without an owner.',
      'Unsold players come up once more at the end.',
    ],
  },
  {
    id: 'trades',
    title: '2. Trades',
    points: [
      'After the auction you can swap players with other teams. A player keeps his price when he moves.',
      'A bot accepts only a fair swap. The league’s creator then starts the season.',
    ],
  },
  {
    id: 'season',
    title: '3. The season',
    points: [
      'Ten teams play in two tables of five. The top 2 of each table reach the playoffs.',
      'Before each match, pick 11 players in batting order (at most 4 from overseas) and up to 5 substitutes. You have 3 minutes; if you miss it, your last team or the computer’s choice plays.',
      'Then choose how to play it: Play in 3D (5 overs a side, you bat and bowl yourself), Play hand cricket (20 overs a side, a number for every ball), or Simulate quickly to see the result at once. All three count. Two owners play each other in 3D only if both choose it; otherwise it is hand cricket. In 3D you begin with the toss in the middle: one captain calls, the winner chooses. Once in the match, before an innings, between overs or after a wicket, you can bring on one of your substitutes as Impact Player.',
    ],
  },
  {
    id: 'hand-cricket',
    title: '4. Hand cricket',
    points: [
      'On every ball, both sides pick 1, 2, 3, 4 or 6 in secret.',
      'Different numbers: the batter scores his number. The same number: he is out.',
      'You can pick 4 and 6 only twice each in an over, so choose when to use them.',
      'Your 3 dearest players are stars (⭐), and so are up to 2 others in form (🔥: 35 runs or 2 wickets a match lately). Once a match a star batter survives his first out, and a star bowler has a danger ball: his number and the ones beside it are all out. An all-rounder has whichever comes first.',
      'Playing a friend, you have 7 seconds a ball. Miss one while batting and you lose 5 runs; miss one while bowling and it is a no-ball, with a free hit next.',
      'My team, during the match: change who bats next, and once a match bring on an Impact substitute, at the start of an over or right after a wicket.',
      'Miss two in a row and the computer plays for you until you pick again.',
    ],
  },
  {
    id: 'predictions',
    title: '5. Match predictions',
    points: [
      'Pick the winner of any match before it starts, for points only: 1 in the league stage, 2 in the playoffs. In your own match you can only back your own team.',
      'Nobody sees your pick until the match starts. The leaderboard is in the room, and the season’s best predictor is on the awards card.',
    ],
  },
  {
    id: 'retention',
    title: '6. The next season',
    points: [
      'Before a mini auction you may keep up to 6 players: at most 5 capped (they have played for their country) and 2 uncapped.',
      'Capped players cost ₹18, 14, 11, 18 and 14 Cr in the order you pick them; uncapped players cost ₹4 Cr each. Keep only those worth the price.',
      'Every place you do not use is a Right to Match card. When someone wins one of your old players, you can take him back by naming your price: that bid or more. The other team may pay more once and keep him; if they do not, he is yours.',
      'About every third season is a mega auction: nobody is kept and every player is for sale. The league’s creator can change this.',
    ],
  },
  {
    id: 'quick',
    title: 'Want to practise?',
    points: [
      'Once the auction is over, open Quick match in the room and choose a game. Neither counts in the table. Hand cricket is 5 overs a side, against the computer or a friend.',
      'The match in 3D is 2 overs a side with the players you bought, against the computer: swipe as the ball reaches the gold line to wherever in the ground you want to hit it (tap to block), look for the gaps on the small map; with a mouse, flick it; to bowl, drag the cursor to where the ball is to pitch, choose the ball (swing for fast bowlers, a spinner’s own kinds for spinners) from the round buttons at the side. Then tap the speed meter and tap again to stop it: near the white line is fastest, but misses its spot more often; over the line his foot is over the crease, a no-ball. That is a run, and the next ball is a free hit: the batter can only be run out. Change your pace to surprise the batter. After a wicket you choose who comes in. “Pause” stops the match until you go on. “Over” and “Around” choose the side of the stumps he bowls from. Choose the pitch before you start: flat helps batters, green fast bowlers, dry spinners. While you bowl, “Set field” puts your nine men where you want them. If an LBW decision goes against you, you have one review in each innings. Star batters have a little more time to hit; star bowlers leave a little less.',
    ],
  },
];

export function HowToPlayPage() {
  const me = useMe();
  const navigate = useNavigate();
  const [tour, setTour] = useState(false);
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-4" data-testid="how-to-play">
      <Title sub="Buy a team, play your friends, win the season, then do it again.">
        How to play
      </Title>
      <div className="flex flex-wrap gap-2">
        {me.data?.state === 'READY' ? (
          <Button
            onClick={() => {
              startGuide();
              void navigate('/home');
            }}
          >
            Show me around the screens
          </Button>
        ) : null}
        <Button variant="secondary" onClick={() => setTour(true)}>
          The game in 6 pictures
        </Button>
      </div>
      {tour ? <TourDialog onClose={() => setTour(false)} /> : null}
      {PARTS.map((p) => (
        <Card key={p.id}>
          <h2 className="mb-2 text-lg font-bold" id={p.id}>
            {p.title}
          </h2>
          <ul className="flex list-disc flex-col gap-2 pl-5 text-ink-muted">
            {p.points.map((x, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list
              <li key={i}>{x}</li>
            ))}
          </ul>
        </Card>
      ))}
      <Link
        to={me.data ? '/home' : '/sign-in'}
        className="inline-flex min-h-11 items-center justify-center self-start rounded-xl bg-gold-400 px-5 font-semibold text-night-950 hover:bg-gold-300"
      >
        {me.data ? 'Go to my leagues' : 'Sign in to play'}
      </Link>
    </div>
  );
}
