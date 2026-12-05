import { describe, expect, it } from 'vitest';
import type { GatewayOutages } from '../types.js';
import { gatewayChartOutages } from './gatewayChartOutages.js';

const now = 100_000;
const counts: GatewayOutages = {
  count_24h: 2,
  count_7d: 2,
  longest_s_7d: null,
  last_start: null,
  last_end: null,
  ongoing: false,
  availability_7d_pct: 99,
};

describe('gatewayChartOutages', () => {
  it('uses the exact recent outage and infers an earlier one from missing samples', () => {
    const outages = { ...counts, last_start: now - 850, last_end: now - 350 };
    expect(
      gatewayChartOutages(
        outages,
        [
          [now - 3_000, 20],
          [now - 1_800, 22],
          [now - 1_200, 21],
          [now - 300, 21],
        ],
        false,
        now,
      ),
    ).toEqual([
      [now - 2_700, now - 1_800],
      [now - 850, now - 350],
    ]);
  });

  it('uses zero-valued ping samples when only a count is available', () => {
    expect(
      gatewayChartOutages(
        counts,
        [
          [now - 1_200, 20],
          [now - 900, 0],
          [now - 600, 22],
        ],
        false,
        now,
      ),
    ).toEqual([[now - 900, now - 600]]);
  });

  it('extends the recorded ongoing outage to now without inventing a second band', () => {
    expect(
      gatewayChartOutages(
        { ...counts, count_24h: 1, last_start: now - 725, ongoing: true },
        [[now - 900, 22]],
        true,
        now,
      ),
    ).toEqual([[now - 725, now]]);
  });

  it('leaves recorder gaps unshaded when there is no outage evidence', () => {
    expect(
      gatewayChartOutages(
        { ...counts, count_24h: 0 },
        [
          [now - 3_000, 20],
          [now - 1_800, 22],
        ],
        false,
        now,
      ),
    ).toEqual([]);
  });
});
