// The per-process read cache (P7-01 follow-up; docs/adr/0055).
import { describe, expect, it } from 'vitest';
import { Memo } from '../src/services/memo';

describe('Memo', () => {
  it('concurrent reads of one key share one load; it is kept until the limit, then read again', async () => {
    let t = 0;
    let loads = 0;
    const m = new Memo<number>(1000, 10, () => t);
    const load = async () => ++loads;
    expect(await Promise.all([m.get('a', load), m.get('a', load), m.get('a', load)])).toEqual([
      1, 1, 1,
    ]);
    t = 999;
    expect(await m.get('a', load)).toBe(1);
    t = 1000;
    expect(await m.get('a', load)).toBe(2);
    expect(loads).toBe(2);
  });
  it('a failed load is not kept', async () => {
    const m = new Memo<number>(60_000);
    await expect(m.get('a', () => Promise.reject(new Error('down')))).rejects.toThrow('down');
    expect(await m.get('a', async () => 7)).toBe(7);
  });
  it('holds at most max entries, dropping the oldest', async () => {
    const m = new Memo<number>(60_000, 2);
    let loads = 0;
    const load = async () => ++loads;
    await m.get('a', load);
    await m.get('b', load);
    await m.get('c', load);
    await m.get('a', load); // dropped, loaded again
    expect(loads).toBe(4);
  });
  it('forget drops one key', async () => {
    const m = new Memo<number>(60_000);
    let loads = 0;
    await m.get('a', async () => ++loads);
    m.forget('a');
    await m.get('a', async () => ++loads);
    expect(loads).toBe(2);
  });
});
