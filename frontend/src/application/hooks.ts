import type { ThunkDispatch, UnknownAction } from '@reduxjs/toolkit';
import { useDispatch, useSelector } from 'react-redux';

import type { RootState } from './root-reducer';

export type AppDispatch = ThunkDispatch<RootState, undefined, UnknownAction>;

/** Typed hooks: the UI talks to the store only through these */
export const useAppDispatch = useDispatch.withTypes<AppDispatch>();
export const useAppSelector = useSelector.withTypes<RootState>();
