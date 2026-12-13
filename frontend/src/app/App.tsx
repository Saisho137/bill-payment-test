import { useEffect, useState } from 'react';
import { Provider } from 'react-redux';
import { RouterProvider } from 'react-router';

import { useStartSessionMutation } from '@/infrastructure/api/session.api';

import { createRouter } from './router';
import { makeStore, type AppStore } from './store';

/** Starts the anonymous session the API rate-limits by. Failing is harmless: the IP is used. */
function SessionBootstrap() {
  const [startSession] = useStartSessionMutation();
  useEffect(() => {
    void startSession();
  }, [startSession]);
  return null;
}

export function App({ store }: { readonly store?: AppStore }) {
  const [appStore] = useState(() => store ?? makeStore());
  const [router] = useState(createRouter);
  return (
    <Provider store={appStore}>
      <SessionBootstrap />
      <RouterProvider router={router} />
    </Provider>
  );
}
