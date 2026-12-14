import { createBrowserRouter, type RouteObject } from 'react-router';

import { StoreLayout } from '@/presentation/components/templates/StoreLayout';
import { CatalogPage } from '@/presentation/pages/CatalogPage';

/**
 * The 5 steps: product page → card/delivery → summary → status → product page.
 * Only the catalog is needed for the first paint; the checkout steps are separate chunks,
 * fetched when the customer starts paying.
 */
export const routes: RouteObject[] = [
  {
    element: <StoreLayout />,
    // Opening a checkout URL directly waits for its chunk: show the frame meanwhile, not a blank page
    hydrateFallbackElement: <StoreLayout />,
    children: [
      { index: true, element: <CatalogPage /> },
      {
        path: 'checkout/:productId/details',
        lazy: async () => ({
          Component: (await import('@/presentation/pages/CheckoutDetailsPage')).CheckoutDetailsPage
        })
      },
      {
        path: 'checkout/:productId/summary',
        lazy: async () => ({
          Component: (await import('@/presentation/pages/CheckoutSummaryPage')).CheckoutSummaryPage
        })
      },
      {
        path: 'checkout/status/:transactionId',
        lazy: async () => ({
          Component: (await import('@/presentation/pages/TransactionStatusPage'))
            .TransactionStatusPage
        })
      },
      {
        path: '*',
        lazy: async () => ({
          Component: (await import('@/presentation/pages/NotFoundPage')).NotFoundPage
        })
      }
    ]
  }
];

export const createRouter = () => createBrowserRouter(routes);
