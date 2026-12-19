// The 3D feasibility test's messages (ROADMAP P6-01; docs/adr/0054). A throwaway protocol on its
// own WebSocket path (/ws/spike, development only), not part of the room protocol: the match
// center will design its own from what the spike learns.
import { z } from 'zod';

const Whole = z.int();
export const SpikePick = z.strictObject({
  lineCm: Whole.min(-120).max(120),
  lengthM: Whole.min(0).max(12),
  paceKph: Whole.min(70).max(160),
  movementCm: Whole.min(-40).max(40),
});
export const SpikeShot = z.enum(['DEFEND', 'DRIVE', 'PULL', 'CUT', 'SWEEP', 'LOFT']);
export const SpikeRole = z.enum(['BAT', 'BOWL', 'SOLO']);

export const SpikeClientMessage = z.discriminatedUnion('t', [
  z.strictObject({
    t: z.literal('join'),
    room: z.string().regex(/^[a-z0-9-]{1,32}$/),
    role: SpikeRole,
  }),
  z.strictObject({ t: z.literal('ping'), c: z.number() }),
  z.strictObject({ t: z.literal('pick'), deliveryNo: Whole.min(1), pick: SpikePick }),
  z.strictObject({
    t: z.literal('press'),
    deliveryNo: Whole.min(1),
    stampedAt: z.number(),
    shot: SpikeShot,
    aimDeg: Whole.min(0).max(359),
  }),
]);

const Score = z.strictObject({ runs: Whole, wickets: Whole, balls: Whole });
export const SpikeServerMessage = z.discriminatedUnion('t', [
  z.strictObject({
    t: z.literal('joined'),
    room: z.string(),
    role: SpikeRole,
    score: Score,
    deliveryNo: Whole,
  }),
  z.strictObject({ t: z.literal('pong'), c: z.number(), s: z.number() }),
  z.strictObject({ t: z.literal('peer'), bat: z.boolean(), bowl: z.boolean() }),
  /** To the bowler: pick within the deadline (else the AI picks). To the batter: get ready. */
  z.strictObject({ t: z.literal('pick_now'), deliveryNo: Whole, deadline: z.number() }),
  z.strictObject({ t: z.literal('waiting'), deliveryNo: Whole }),
  /** To both, ahead of the release: the ball path and the server times. */
  z.strictObject({
    t: z.literal('delivery'),
    deliveryNo: Whole,
    releaseAt: z.number(),
    contactAt: z.number(),
    path: z.array(z.tuple([z.number(), z.number(), z.number()])).length(60),
    pickedBy: z.enum(['BOWLER', 'AI']),
  }),
  z.strictObject({
    t: z.literal('result'),
    deliveryNo: Whole,
    judgement: z.enum(['PERFECT', 'GOOD', 'EARLY', 'LATE', 'MISSED']),
    /** Trusted press minus contact, ms; null when there was no press in time. */
    deltaMs: z.number().nullable(),
    runs: Whole,
    out: z.boolean(),
    how: z.enum(['BOWLED', 'CAUGHT']).nullable(),
    directionDeg: Whole,
    score: Score,
  }),
  z.strictObject({ t: z.literal('error'), message: z.string() }),
]);
export type SpikeClientMessage = z.infer<typeof SpikeClientMessage>;
export type SpikeServerMessage = z.infer<typeof SpikeServerMessage>;
export type SpikePick = z.infer<typeof SpikePick>;
