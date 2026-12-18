// Words of real cricketers' names that the chat filter must never mask, though they are not yet
// in the player catalog (owner decision, 18 December 2026; docs/adr/0026). Every word of every
// catalog player and team name is allowed automatically; this list is only for real names that
// people will type before those players are in the data file. Add a word only for a real
// cricketer the filter wrongly masked, with who it is for.
export const REVIEWED_NAME_WORDS: readonly string[] = [
  'harshit', // Harshit Rana (India, KKR): masked by allprofanity 2.4.0, 18 December 2026
];
