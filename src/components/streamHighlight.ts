import { create } from 'zustand';

// Transient focus is presentation-only. It must not invalidate the solver or undo stack.
export const useStreamHighlight = create<{ edgeId?: string }>(() => ({}));
