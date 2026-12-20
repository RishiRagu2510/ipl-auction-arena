// The parts of Sentry the error reports use (P7-04), imported by name so the rest is left out of
// the bundle. Loaded on demand by errors.ts.
export {
  browserApiErrorsIntegration,
  dedupeIntegration,
  functionToStringIntegration,
  globalHandlersIntegration,
  httpContextIntegration,
  init,
  linkedErrorsIntegration,
} from '@sentry/browser';
