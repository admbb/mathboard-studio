type StopFn = () => void;

const players = new Map<string, StopFn>();
let activeId: string | null = null;

export function registerPlayer(id: string, stop: StopFn): () => void {
  players.set(id, stop);
  return () => {
    if (players.get(id) === stop) players.delete(id);
    if (activeId === id) activeId = null;
  };
}

export function notifyPlay(id: string): void {
  activeId = id;
  for (const [otherId, stop] of Array.from(players.entries())) {
    if (otherId !== id) {
      try {
        stop();
      } catch {}
    }
  }
}

export function pauseAll(exceptId?: string): void {
  for (const [id, stop] of Array.from(players.entries())) {
    if (id !== exceptId) {
      try {
        stop();
      } catch {}
    }
  }
}

export function getActivePlayerId(): string | null {
  return activeId;
}
