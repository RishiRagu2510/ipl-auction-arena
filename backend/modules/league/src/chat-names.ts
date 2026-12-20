// Words of real cricketers' names that the chat filter must never mask, though they are not yet
// in the player catalog (owner decision, 18 December 2026; docs/adr/0026). Every word of every
// catalog player and team name is allowed automatically; this list is only for real names that
// people will type before those players are in the data file. Add a word only for a real
// cricketer the filter wrongly masked, with who it is for.
export const REVIEWED_NAME_WORDS: readonly string[] = [
  'harshit', // Harshit Rana (India, KKR): masked by allprofanity 2.4.0, 18 December 2026
];

// The owner's chat tone (owner decisions, 20 December 2026; P7-06, docs/adr/0059). Change these
// lists only with the owner, adding when and why for each word; tests cover every entry.

/** Common abusive spellings allprofanity 2.4.0 misses: always masked. */
export const EXTRA_BLOCKED_WORDS: readonly string[] = [
  'fuk', // misspelling of a listed English swear word
  'fvck', // the same, v for u
  'wanker', // English insult, not in the library's list
  'bsdk', // Hindi abuse, abbreviated
  'bsdka', // the same, longer form
  'lodu', // Hindi abuse
  'kamine', // plural of "kamina", which the library masks
];

/** Mild banter friends use about bids and players: never masked. */
export const MILD_ALLOWED_WORDS: readonly string[] = [
  'suck', // "that bid sucks"
  'sucks',
  'saala', // Hindi, mild ("brother-in-law"), common banter
  'sala',
  'saale',
  'pagal', // Hindi, "crazy"
  'ullu', // Hindi, "owl" (fool)
  'gadha', // Hindi, "donkey"
  'bewakoof', // Hindi, "fool"
  'butt',
  'chamcha', // Hindi, "yes-man"
];
