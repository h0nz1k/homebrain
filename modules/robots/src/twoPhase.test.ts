import { describe, expect, it } from 'vitest';
import { parseHistory } from './history.js';
import { cancelTwoPhase, parseTwoPhase, twoPhaseCancelText } from './twoPhase.js';

describe('two-phase „Vysát, potom vytřít“ (#277)', () => {
  it('parses the backend state and drops anything else', () => {
    expect(parseTwoPhase({ state: 'vacuum' })).toEqual({ state: 'vacuum' });
    expect(parseTwoPhase({ state: 'waiting' })).toEqual({ state: 'waiting' });
    expect(parseTwoPhase({ state: 'cancelled', reason: 'expired', at: 'x' })).toEqual({
      state: 'cancelled',
      reason: 'expired',
      at: 'x',
    });
    expect(parseTwoPhase({ state: 'cancelled' })).toBeNull();
    expect(parseTwoPhase({ state: 'mop' })).toBeNull();
    expect(parseTwoPhase(null)).toBeNull();
  });

  it('history carries the state only when there is one (older backends: none)', () => {
    const parsed = parseHistory({
      robots: {
        '1': { last_cleaned: [], runs: [], active: null, two_phase: { state: 'waiting' } },
        '2': { last_cleaned: [], runs: [], active: null, two_phase: null },
        '3': { last_cleaned: [], runs: [], active: null },
      },
    });
    expect(parsed['1']?.two_phase).toEqual({ state: 'waiting' });
    expect(parsed['2']).toEqual({ last_cleaned: [], runs: [], active: null });
    expect(parsed['3']?.two_phase).toBeUndefined();
  });

  it('one short Czech sentence per automatic reason', () => {
    for (const reason of [
      'ended_early',
      'started_elsewhere',
      'robot_error',
      'dock_error',
      'completion_unknown',
      'expired',
      'timeout',
      'quiet_hours',
      'restart',
      'mop_start_failed',
      'new_start_failed',
      'stopped_elsewhere',
      'paused',
      'something_new',
    ]) {
      const text = twoPhaseCancelText(reason);
      expect(text).toMatch(/^Vytírání .+\.$/);
      expect(text.split('. ').length).toBe(1);
    }
    expect(twoPhaseCancelText('stopped_elsewhere')).toBe(
      'Vytírání zrušeno – úklid zastavil někdo mimo HomeBrain.',
    );
    expect(twoPhaseCancelText('paused')).toBe(
      'Vytírání zrušeno – po pozastavení už robot nevytře.',
    );
    expect(twoPhaseCancelText('quiet_hours')).toBe(
      'Vytírání zrušeno – spadlo by do nočního klidu.',
    );
  });

  it('cancel sends only the backend command', async () => {
    const sent: unknown[] = [];
    const ok = await cancelTwoPhase(
      {
        async sendMessagePromise<T>(message: unknown) {
          sent.push(message);
          return { cancelled: true } as T;
        },
      },
      2,
      'stop',
    );
    expect(ok).toBe(true);
    expect(sent).toEqual([{ type: 'homebrain/robots/two_phase/cancel', slot: 2, reason: 'stop' }]);
  });
});
