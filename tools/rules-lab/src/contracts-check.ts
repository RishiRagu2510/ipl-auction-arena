// Compile-time link between @arena/rules and @arena/contracts (ROADMAP P1-01): every refusal code
// the rules can return must be a contract ErrorCode. If a contract code is removed or renamed,
// this file stops compiling. The server takes over this check when it exists (P1-05).
import type { ErrorCode } from '@arena/contracts';
import type { AddPlayerError, BidError, RetentionError, SquadError } from '@arena/rules';

type MustBeContractCodes<T extends ErrorCode> = T;
export type RulesRefusalCodes = MustBeContractCodes<
  AddPlayerError | BidError | RetentionError | SquadError | 'BASE_PRICE_TOO_LOW'
>;
