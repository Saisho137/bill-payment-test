import { combineSlices } from '@reduxjs/toolkit';

import { baseApi } from '@/infrastructure/api/base-api';

import { checkoutSlice } from './checkout/checkout.slice';

export const rootReducer = combineSlices(baseApi, checkoutSlice);

export type RootState = ReturnType<typeof rootReducer>;
