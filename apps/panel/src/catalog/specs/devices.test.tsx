import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ComponentSection } from '../ComponentSection';
import { deviceSpecs } from './devices';

it('shows printer sizes and states in both catalog themes', () => {
  const { container } = render(
    <>
      {deviceSpecs.map((spec) => (
        <ComponentSection key={spec.id} s={spec} mode="both" />
      ))}
    </>,
  );
  for (const theme of ['dark', 'light']) {
    const icons = (id: string) =>
      Array.from(
        container.querySelectorAll(`#${id} [data-theme="${theme}"] svg[data-kind="printer"]`),
      );
    expect(icons('device-icon').map((icon) => icon.getAttribute('width'))).toEqual([
      '24',
      '32',
      '40',
      '64',
    ]);
    expect(
      icons('device-icon-state').map((icon) => [
        icon.getAttribute('width'),
        icon.getAttribute('data-detail'),
        icon.getAttribute('data-state'),
      ]),
    ).toEqual(
      [24, 32, 40, 64].flatMap((size) =>
        ['idle', 'running', 'error'].map((state) => [
          String(size),
          size <= 32 ? 'simple' : 'full',
          state,
        ]),
      ),
    );
  }
});
