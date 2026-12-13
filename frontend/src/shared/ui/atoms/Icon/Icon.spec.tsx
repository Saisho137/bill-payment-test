import { describe, expect, it } from '@jest/globals';
import { render } from '@testing-library/react';

import { Icon } from './Icon';

describe('Icon', () => {
  it('is decorative and sized', () => {
    const { container } = render(<Icon name='card' size={32} />);
    const svg = container.querySelector('svg');

    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).toHaveAttribute('width', '32');
    expect(svg?.querySelector('path')?.getAttribute('d')).toBeTruthy();
  });
});
