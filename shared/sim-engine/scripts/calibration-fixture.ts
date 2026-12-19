// Writes the calibration table from the real base rates as a test fixture for @arena/rules (which
// does not depend on the engine). A sim-engine test keeps the two equal. Run from the repo root:
// pnpm exec tsx shared/sim-engine/scripts/calibration-fixture.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { calibrationTable } from '../src/index';

const rates = JSON.parse(
  readFileSync(new URL('../../../data/out/base-rates.json', import.meta.url), 'utf8'),
);
writeFileSync(
  new URL('../../rules/test/fixtures/calibration.json', import.meta.url),
  `${JSON.stringify(calibrationTable(rates))}\n`,
);
