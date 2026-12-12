// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { HourIcon } from './HourIcon.js';

afterEach(cleanup);

describe('HourIcon', () => {
  it('denní přeháňka má slunce, mrak a kapky; noc a silný déšť slunce nemají', () => {
    const day = render(<HourIcon c="rain" shower />);
    expect(day.container.querySelector('.wx-hi-sun')).not.toBeNull();
    expect(day.container.querySelector('.wx-hi-cloud')).not.toBeNull();
    expect(day.container.querySelectorAll('.wx-hi-drop')).toHaveLength(2);
    expect(day.container.querySelector('.wx-hi--night')).toBeNull();
    day.unmount();

    const night = render(<HourIcon c="rain" night shower />);
    expect(night.container.querySelector('.wx-hi-sun')).toBeNull();
    expect(night.container.querySelector('.wx-hi--night')).not.toBeNull();
    expect(night.container.querySelector('.wx-hi-moon')).not.toBeNull();
    night.unmount();

    const heavy = render(<HourIcon c="heavy_rain" />);
    expect(heavy.container.querySelector('.wx-hi-sun')).toBeNull();
    expect(heavy.container.querySelectorAll('.wx-hi-drop')).toHaveLength(3);
  });
});
