export interface V2FeatureFlags {
  mathliveV2: boolean;
  orcaV2: boolean;
  offlineSyncV2: boolean;
  syncAutoPush: boolean;
  opfsAssets: boolean;
}

export const DEFAULT_FLAGS: V2FeatureFlags = {
  mathliveV2: true,
  orcaV2: true,
  offlineSyncV2: true,
  syncAutoPush: false,
  opfsAssets: true,
};

const STORAGE_KEY = "mb_v2_flags";
const listeners = new Set<(flags: V2FeatureFlags) => void>();

function parseQueryOverrides(): Partial<V2FeatureFlags> {
  if (typeof window === "undefined" || !window.location?.search) return {};
  try {
    const raw = new URLSearchParams(window.location.search).get("flags");
    if (!raw) return {};
    const patch: Partial<V2FeatureFlags> = {};
    for (const part of raw.split(",")) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const off = trimmed.startsWith("!") || trimmed.startsWith("-");
      const keyRaw = off ? trimmed.slice(1) : trimmed.split("=")[0];
      const val = trimmed.includes("=")
        ? trimmed.split("=")[1] !== "false" && trimmed.split("=")[1] !== "0"
        : !off;
      if (keyRaw in DEFAULT_FLAGS) {
        patch[keyRaw as keyof V2FeatureFlags] = val;
      }
    }
    return patch;
  } catch {
    return {};
  }
}

export function getFlags(): V2FeatureFlags {
  let saved: Partial<V2FeatureFlags> = {};
  if (typeof localStorage !== "undefined") {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch {
      saved = {};
    }
  }
  return {
    ...DEFAULT_FLAGS,
    ...(saved && typeof saved === "object" ? saved : {}),
    ...parseQueryOverrides(),
  };
}

export function setFlags(patch: Partial<V2FeatureFlags>): V2FeatureFlags {
  const cur = getFlags();
  const next: V2FeatureFlags = { ...cur };
  for (const key of Object.keys(DEFAULT_FLAGS) as Array<keyof V2FeatureFlags>) {
    if (typeof patch[key] === "boolean") {
      next[key] = patch[key] as boolean;
    }
  }
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota / privacy mode errors
    }
  }
  for (const fn of listeners) {
    try {
      fn(next);
    } catch {
      // Ignore listener error
    }
  }
  return next;
}

export function subscribeFlags(
  fn: (flags: V2FeatureFlags) => void,
): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
