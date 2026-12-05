import { createContext, useContext } from 'react';

export type CanvasPersistenceNotice = Readonly<{
  message: string;
  tone: 'warning' | 'danger';
}>;

export type CanvasPersistenceNoticeContextValue = Readonly<{
  notice: CanvasPersistenceNotice | null;
  dismiss: () => void;
}>;

export const CanvasPersistenceNoticeContext = createContext<CanvasPersistenceNoticeContextValue>({
  notice: null,
  dismiss: () => undefined,
});

export function useCanvasPersistenceNotice() {
  return useContext(CanvasPersistenceNoticeContext);
}
