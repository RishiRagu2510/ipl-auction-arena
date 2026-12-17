// HTTP bodies for leagues (README "Planned API"; ROADMAP P1-04). All routes need sign-in.
import { z } from 'zod';
import { FranchiseId, RoomCode, SeasonNo, SeasonPhase, Uuid } from './common';
import { ApiError } from './errors';

/** At least 8 characters (docs/adr/0014). Stored hashed, never logged. */
export const RoomPassword = z.string().min(8).max(128);

/** The creator picks their franchise; the other nine start as bots (owner decision, ADR 0017). */
export const CreateLeagueRequest = z.strictObject({
  name: z.string().trim().min(1).max(60),
  password: RoomPassword,
  franchiseId: FranchiseId,
});
export const CreateLeagueResponse = z.strictObject({ leagueId: Uuid, roomCode: RoomCode });
export const JoinLeagueRequest = z.strictObject({
  roomCode: RoomCode,
  password: RoomPassword,
  franchiseId: FranchiseId.optional(),
});
export const JoinLeagueResponse = z.strictObject({ leagueId: Uuid, franchiseId: FranchiseId });
export const MyLeaguesResponse = z.strictObject({
  leagues: z
    .array(
      z.strictObject({
        leagueId: Uuid,
        name: z.string(),
        seasonNo: SeasonNo,
        phase: SeasonPhase,
        franchiseId: FranchiseId,
        isCreator: z.boolean(),
        /** A session is starting or a retention window is open. */
        needsYou: z.boolean(),
      }),
    )
    .max(10),
});
export const ChangePasswordRequest = z.strictObject({ password: RoomPassword });
export const RotateRoomCodeResponse = z.strictObject({ roomCode: RoomCode });
export const ErrorResponse = z.strictObject({ error: ApiError });

/** Completing sign-up (P1-03): the 18+ box and the terms version shown to the person. */
export const CompleteProfileRequest = z.strictObject({
  displayName: z.string().trim().min(1).max(60),
  ageConfirmed: z.boolean(),
  termsVersion: z.string().min(1).max(20),
});

export type CreateLeagueRequest = z.infer<typeof CreateLeagueRequest>;
export type CreateLeagueResponse = z.infer<typeof CreateLeagueResponse>;
export type JoinLeagueRequest = z.infer<typeof JoinLeagueRequest>;
export type JoinLeagueResponse = z.infer<typeof JoinLeagueResponse>;
export type MyLeaguesResponse = z.infer<typeof MyLeaguesResponse>;
export type ErrorResponse = z.infer<typeof ErrorResponse>;
export type CompleteProfileRequest = z.infer<typeof CompleteProfileRequest>;
