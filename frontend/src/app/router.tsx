import { createBrowserRouter, type RouteObject } from 'react-router';

import { StoreLayout } from '@/presentation/components/templates/StoreLayout';
import { CatalogPage } from '@/presentation/pages/CatalogPage';
import { NotFoundPage } from '@/presentation/pages/NotFoundPage';

export const routes: RouteObject[] = [
  {
    element: <StoreLayout />,
    children: [
      { index: true, element: <CatalogPage /> },
      // Step 2 (card and delivery modal) is mounted over the catalog in the checkout phase
      { path: 'checkout/:productId/details', element: <CatalogPage /> },
      { path: '*', element: <NotFoundPage /> }
    ]
  }
];

export const createRouter = () => createBrowserRouter(routes);
