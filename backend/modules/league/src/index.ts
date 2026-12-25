// @arena/league: public entry point. Other modules import only this file (README section 4).
/** This module's SQL migrations; the server applies them in a fixed module order (docs/adr/0015). */
export const MIGRATIONS = {
  module: 'league',
  dir: new URL('../migrations/', import.meta.url),
} as const;
export { onAccountBanned, onAccountDeleted } from './accounts';
export type { ChatFilter, OpenReport, StoredMessage } from './chat';
export {
  activeMute,
  activeMutes,
  CHAT,
  CHAT_FILTER_LANGUAGES,
  chatBody,
  chatHistory,
  closeReports,
  createChatFilter,
  hideMessage,
  muteMember,
  openReports,
  purgeOldChat,
  reportMessage,
  saveMessage,
  unmuteMember,
} from './chat';
export { EXTRA_BLOCKED_WORDS, MILD_ALLOWED_WORDS } from './chat-names';
export type { NewContract, SeasonRow } from './contracts';
export {
  auctionSeasons,
  completeAuctionSeason,
  holdSeason,
  seasonById,
  writeContracts,
} from './contracts';
export { drawSeasonTables, seasonTables } from './draw';
export type { SeasonContract, SeasonSummary } from './history';
export { leagueSeasons, seasonContracts } from './history';
export type { LeagueDb, LeagueDeps, MyLeague } from './leagues';
export {
  changePassword,
  createLeague,
  FRANCHISE_IDS,
  joinLeague,
  LeagueError,
  leaveLeague,
  MAX_LEAGUES_PER_ACCOUNT,
  myLeagues,
  newRoomCode,
  removeMember,
  rotateRoomCode,
} from './leagues';
export type { AttemptRule, JoinAttemptKey, JoinAttempts } from './limits';
export { JOIN_LIMITS, networkOf } from './limits';
export type { SeasonRating } from './ratings';
export { currentRatings, seasonRatings, writeSeasonRatings } from './ratings';
export type { RetentionSeason, SquadPlayer, StoredPicks } from './retention';
export {
  applyRetentions,
  currentSquads,
  dueRetentions,
  humanOwners,
  markRetentionClosed,
  releasedPlayers,
  retentionPicks,
  retentionSeason,
  savePicks,
} from './retention';
export type { NewSeason, SeasonCreated } from './rollover';
export { startNextSeason } from './rollover';
export type { LeagueDetail, RoomRoster } from './room';
export {
  leagueDetail,
  leagueName,
  memberFranchise,
  pursesLeft,
  roomRoster,
  touchMember,
} from './room';
export type { AuctionSettings, Award, SeasonInfo } from './seasons';
export {
  archiveSeason,
  auctionSettings,
  completeSeasons,
  moveSeason,
  saveSeasonArchive,
  seasonArchive,
  seasonAwards,
  seasonInfo,
  seasonPlaces,
  startSeasonAuction,
} from './seasons';
export type { DueReminder, ReminderKind, Session } from './sessions';
export {
  cancelSession,
  claimReminders,
  dueReminders,
  listSessions,
  MAX_SESSION_AHEAD_MS,
  MAX_UPCOMING_SESSIONS,
  REMINDER_LEAD_MS,
  scheduleSession,
} from './sessions';
export { leagueSettings, updateLeagueSettings } from './settings';
export type { SqlClient } from './sql';
export type { CareerSeason, StatLineOf } from './stats';
export {
  addMatchStats,
  arenaRecords,
  leagueCareers,
  playerCareer,
  playerContracts,
  playerSeasons,
  seasonStats,
} from './stats';
export type { TradeRow, TradeSeason, TradeStatus } from './trades';
export {
  closeTradeWindow,
  decideTrade,
  dueTradeWindows,
  insertTrade,
  moveContracts,
  openTradeWindow,
  seasonTrades,
  tradeById,
  tradeSeason,
  voidTradesWith,
} from './trades';
