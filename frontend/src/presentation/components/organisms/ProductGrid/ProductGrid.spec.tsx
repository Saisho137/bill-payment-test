import { describe, expect, it, jest } from '@jest/globals';
import { render, screen } from '@testing-library/react';

import { aProduct } from '../../../../../test/builders';

import { ProductGrid, ProductGridSkeleton } from './ProductGrid';

describe('ProductGrid', () => {
  it('lists every product and prioritises only the first image', () => {
    const products = [aProduct(), aProduct({ id: 'p-2', name: 'Mouse ergonómico Orbit' })];
    render(<ProductGrid products={products} onPay={jest.fn()} />);

    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getAllByRole('img').map((image) => image.getAttribute('fetchpriority'))).toEqual([
      'high',
      null
    ]);
  });
});

describe('ProductGridSkeleton', () => {
  it('reserves the layout but stays out of the accessibility tree', () => {
    const { container } = render(<ProductGridSkeleton count={2} />);

    expect(container.querySelectorAll('li')).toHaveLength(2);
    expect(container.firstElementChild).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});
