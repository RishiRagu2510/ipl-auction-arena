# ADR 0014: `@arena/contracts`

- Status: accepted
- Date: 17 December 2026
- Task: P1-01

## Decisions

1. **Zod 4.6.7** (October 2026, as planned in the README). `@arena/contracts` may import only Zod (boundary check).
2. **Common values.** Money (`Lakh`) is a whole, non-negative number. Franchise ids run 1–10. Times are server epoch milliseconds, because the server owns every deadline. `PlayerSummary` matches `players.csv`.
3. **Room codes.** A code is 8 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, with no 0/O or 1/I, so it can be read aloud and typed without mistakes. That gives 32⁸ ≈ 1.1 × 10¹² codes. The README fixed only the length (`char(8)`).
4. **Room passwords.** A password is 8 to 128 characters, stored hashed and never logged. The README set no length.
5. **Error codes.** One list, `ERROR_CODES`. Every code `@arena/rules` can return must be in it. `tools/rules-lab/src/contracts-check.ts` checks this at compile time until the server exists (P1-05), so removing or renaming a code breaks that build. This was tested by removing `OVERSEAS_LIMIT`.
6. **WebSocket protocol, version 1.**
   - Server events are `{ v, seq, at, type, payload }`, so a client can resume from its last `seq`.
   - Client commands are `{ v, commandId, type, payload }`, so a repeated command gets the first answer.
   - A bid names `seenSeq`, so a stale click is refused with the new price.
   - Unknown fields are refused (strict objects).
   - `retention.submitted` carries a count only: picks stay hidden until the window closes.
   - `lot.opened.arenaRecord` is `null` until the Arena record exists (P5-02).
   - Live 3D match messages come with that phase.
7. **HTTP bodies** cover the league routes of P1-04. The generated OpenAPI client comes with the server (P1-05). Until then the client types are those inferred from the schemas.
8. **Build order.** In Turborepo, `typecheck` and `test` depend on the same task in the packages they use (`^typecheck`, `^test`). A change to `contracts` alone then re-checks every consumer instead of reusing an old cached result. This was tested.
