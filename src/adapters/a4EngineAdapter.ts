import type { CanvasEngineAdapter } from './types';

/** Bind the shared chrome contract to the current A4 editor state and actions. */
export function createA4EngineAdapter(opts: Omit<CanvasEngineAdapter, 'mode'>): CanvasEngineAdapter {
  return { ...opts, mode: 'a4' };
}
