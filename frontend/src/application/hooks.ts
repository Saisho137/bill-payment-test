import type { ThunkDispatch, UnknownAction } from '@reduxjs/toolkit';
import { useDispatch, useSelector } from 'react-redux';

import type { ThunkExtra } from './checkout/checkout.thunks';
import type { RootState } from './root-reducer';

export type AppDispatch = ThunkDispatch<RootState, ThunkExtra, UnknownAction>;

/** Typed hooks: the UI talks to the store only through these */
export const useAppDispatch = useDispatch.withTypes<AppDispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();
