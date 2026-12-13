import { createBrowserRouter, type RouteObject } from 'react-router';

import { StoreLayout } from '@/presentation/components/templates/StoreLayout';
import { CatalogPage } from '@/presentation/pages/CatalogPage';
import { CheckoutDetailsPage } from '@/presentation/pages/CheckoutDetailsPage';
import { CheckoutSummaryPage } from '@/presentation/pages/CheckoutSummaryPage';
import { NotFoundPage } from '@/presentation/pages/NotFoundPage';
import { TransactionStatusPage } from '@/presentation/pages/TransactionStatusPage';

/** The 5 steps: product page → card/delivery → summary → status → product page */
export const routes: RouteObject[] = [
  {
    element: <StoreLayout />,
    children: [
      { index: true, element: <CatalogPage /> },
      { path: 'checkout/:productId/details', element: <CheckoutDetailsPage /> },
      { path: 'checkout/:productId/summary', element: <CheckoutSummaryPage /> },
      { path: 'checkout/status/:transactionId', element: <TransactionStatusPage /> },
      { path: '*', element: <NotFoundPage /> }
    ]
  }
];

export const createRouter = () => createBrowserRouter(routes);
