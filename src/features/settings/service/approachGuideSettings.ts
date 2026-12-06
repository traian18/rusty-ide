// Approach guide delivery settings (spec 0003, T13). Stored in localStorage;
// loading never throws and unknown values fall back to the defaults, which
// match rusty-core's `ApproachSettings::default()`.

export interface ApproachGuideSettings {
  /** The host hands guides to the model when a step, signal or guideline asks for one. */
  hostDelivery: boolean;
  /** At most this many host deliveries per agent per run. */
  maxHostDeliveries: number;
  /** At most this many guide tokens per agent per run. */
  maxTokens: number;
  /** `approach.find` asks the smart tools model instead of the lexical ranking. */
  useHelper: boolean;
}

/** The wire shape (`rusty_protocol::approaches::ApproachSettings`). */
export interface ApproachSettingsWire {
  host_delivery: boolean;
  max_host_deliveries: number;
  max_tokens: number;
  host_find: boolean;
}

export const APPROACH_GUIDE_DEFAULTS: ApproachGuideSettings = {
  hostDelivery: true,
  maxHostDeliveries: 3,
  maxTokens: 3000,
  useHelper: false,
};

const STORAGE_KEY = "rusty.approachGuides";
const listeners = new Set<(settings: ApproachGuideSettings) => void>();

function bounded(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback;
}

export function normalizeApproachGuideSettings(value: unknown): ApproachGuideSettings {
  const raw = (value !== null && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    hostDelivery: typeof raw.hostDelivery === "boolean" ? raw.hostDelivery : APPROACH_GUIDE_DEFAULTS.hostDelivery,
    maxHostDeliveries: bounded(raw.maxHostDeliveries, APPROACH_GUIDE_DEFAULTS.maxHostDeliveries, 0, 20),
    maxTokens: bounded(raw.maxTokens, APPROACH_GUIDE_DEFAULTS.maxTokens, 0, 50_000),
    useHelper: typeof raw.useHelper === "boolean" ? raw.useHelper : APPROACH_GUIDE_DEFAULTS.useHelper,
  };
}

export function loadApproachGuideSettings(): ApproachGuideSettings {
  if (typeof localStorage === "undefined") return { ...APPROACH_GUIDE_DEFAULTS };
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored === null ? { ...APPROACH_GUIDE_DEFAULTS } : normalizeApproachGuideSettings(JSON.parse(stored));
  } catch {
    return { ...APPROACH_GUIDE_DEFAULTS };
  }
}

export function saveApproachGuideSettings(settings: ApproachGuideSettings): ApproachGuideSettings {
  const normalized = normalizeApproachGuideSettings(settings);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Keep the in-memory setting usable when browser storage is unavailable.
  }
  for (const listener of listeners) listener(normalized);
  return normalized;
}

export function subscribeApproachGuideSettings(listener: (settings: ApproachGuideSettings) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function approachSettingsWire(settings: ApproachGuideSettings = loadApproachGuideSettings()): ApproachSettingsWire {
  return {
    host_delivery: settings.hostDelivery,
    max_host_deliveries: settings.maxHostDeliveries,
    max_tokens: settings.maxTokens,
    host_find: settings.useHelper,
  };
}
