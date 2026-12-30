// The words of the tour in pictures (docs/adr/0083). The README holds the rules; keep the numbers
// here and on How to play the same.
export type Scene = 'LEAGUE' | 'AUCTION' | 'SQUAD' | 'MATCH' | 'TABLE' | 'NEXT';

export const STEPS: readonly { scene: Scene; title: string; text: string }[] = [
  {
    scene: 'LEAGUE',
    title: 'Start a league',
    text: 'Create a league and send your friends the room code and password. Computer teams fill the other places, so you can also play alone.',
  },
  {
    scene: 'AUCTION',
    title: 'Bid in the live auction',
    text: 'You have ₹120 Cr of virtual money. Players come up one by one: press Bid before the time runs out. The highest bid wins.',
  },
  {
    scene: 'SQUAD',
    title: 'Build your squad',
    text: 'Buy 18 to 25 players, at most 8 from overseas. The coach tells you which position a player fills. After the auction you can trade.',
  },
  {
    scene: 'MATCH',
    title: 'Play your matches',
    text: 'Pick your eleven, then play every ball: both sides choose a number in secret. Different numbers score, the same number is out. Or simulate quickly.',
  },
  {
    scene: 'TABLE',
    title: 'Win the season',
    text: 'Ten teams, two tables. The top 2 of each table go to the playoffs, and the Final decides the champion.',
  },
  {
    scene: 'NEXT',
    title: 'Then do it again',
    text: 'Keep some of your players, take one back with a Right to Match card, and bid in the next auction. Your league keeps its history.',
  },
];
