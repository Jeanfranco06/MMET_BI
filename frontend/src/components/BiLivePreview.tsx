'use client';
import { createContext, useContext, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
export const BiPreviewTarget=createContext<HTMLElement|null>(null);
export function BiLivePreview({children}:{children:ReactNode}){const target=useContext(BiPreviewTarget);return target?createPortal(children,target):children;}
