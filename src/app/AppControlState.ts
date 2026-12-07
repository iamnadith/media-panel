'use client';

import { createContext, use } from 'react';
import type { AppStateContextType } from './AppState';

export type AppControlState = Pick<AppStateContextType, 'supportsHover' | 'confirmDialog'>;

export const AppControlStateContext = createContext<AppControlState>({});
export const useAppControlState = () => use(AppControlStateContext);
