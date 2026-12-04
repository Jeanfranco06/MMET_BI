'use client';
import { createContext } from 'react';
import type { DashboardAiRequest } from '@/lib/api';
export const DashboardAiContext = createContext<{request:DashboardAiRequest;configured:boolean;ready:boolean;revision:number;prepostInstrument:'PSS-10'|'PCL-5'}|null>(null);
