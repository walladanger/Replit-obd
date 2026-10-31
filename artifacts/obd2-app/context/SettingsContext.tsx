import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";

export const SETTINGS_KEY = "diagnosticSettings:v1";
export const DEFAULT_SETTINGS = {
  pollIntervalMs: 500 as 200 | 500 | 1000,
  staleAfterMs: 15000 as 5000 | 15000 | 30000,
  reduceGaugeMotion: false,
  redactVin: true,
};
export type Settings = typeof DEFAULT_SETTINGS;

export function parseSettings(raw: string | null): Settings {
  if (!raw) return { ...DEFAULT_SETTINGS };
  const data: unknown = JSON.parse(raw);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("Invalid settings");
  const value = data as Record<string, unknown>;
  return {
    pollIntervalMs: [200, 500, 1000].includes(value.pollIntervalMs as number)
      ? value.pollIntervalMs as Settings["pollIntervalMs"] : DEFAULT_SETTINGS.pollIntervalMs,
    staleAfterMs: [5000, 15000, 30000].includes(value.staleAfterMs as number)
      ? value.staleAfterMs as Settings["staleAfterMs"] : DEFAULT_SETTINGS.staleAfterMs,
    reduceGaugeMotion: typeof value.reduceGaugeMotion === "boolean" ? value.reduceGaugeMotion : false,
    redactVin: typeof value.redactVin === "boolean" ? value.redactVin : true,
  };
}

const SettingsContext = createContext({
  settings: DEFAULT_SETTINGS,
  ready: true,
  error: null as string | null,
  updateSettings: (_patch: Partial<Settings>) => {},
  resetSettings: () => {},
});

export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState<Settings>({ ...DEFAULT_SETTINGS });
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = useRef(settings);
  const queue = useRef(Promise.resolve());
  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(SETTINGS_KEY).then((raw) => {
      const loaded = parseSettings(raw);
      if (mounted) { current.current = loaded; setSettings(loaded); }
    }).catch(() => {
      if (mounted) setError("Saved settings could not be loaded. Safe defaults are in use; the original saved data has not been overwritten.");
    }).finally(() => { if (mounted) setReady(true); });
    return () => { mounted = false; };
  }, []);

  const updateSettings = (patch: Partial<Settings>) => {
    if (!ready) return;
    const next = parseSettings(JSON.stringify({ ...current.current, ...patch }));
    current.current = next;
    setSettings(next);
    // Serialize writes so rapid taps cannot leave an older preference on disk.
    queue.current = queue.current.then(async () => {
      try {
        await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
        setError(null);
      } catch {
        setError("Settings apply now but could not be saved. Try changing the setting again.");
      }
    });
  };
  return <SettingsContext.Provider value={{
    settings, ready, error, updateSettings, resetSettings: () => updateSettings(DEFAULT_SETTINGS),
  }}>{children}</SettingsContext.Provider>;
}

export const useSettings = () => useContext(SettingsContext);
