// What goes with a problem report (docs/adr/0073).
import { ProblemRequest } from '@arena/contracts';
import { describe, expect, it } from 'vitest';
import { noteError, problemReport } from '../src/problem-info';

const at = { pathname: '/league/x/room', userAgent: 'B'.repeat(900), width: 390.4, height: 844 };

describe('a problem report', () => {
  it('has the words, the page and the browser; always a size the server takes', () => {
    const r = problemReport('  It is stuck  ', { ...at, pathname: `/${'p'.repeat(500)}` });
    expect(r).toMatchObject({ message: 'It is stuck', screen: '390x844' });
    expect(r).not.toHaveProperty('lastError');
    expect(ProblemRequest.safeParse(r).success).toBe(true);
  });
  it('adds the last error, without emails or room codes', () => {
    noteError(new TypeError('bad for asha@example.test in ABCD2345'));
    noteError(undefined);
    expect(problemReport('Stuck again', at).lastError).toBe('TypeError: bad for [email] in [code]');
  });
});
