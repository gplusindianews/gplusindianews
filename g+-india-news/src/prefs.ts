import { useSyncExternalStore } from "react";
import type { Lang } from "./i18n";

// Reader settings, kept on the device so guests have them too.
export type Prefs = {
  lang: Lang;
  stateId: string;
  districtId: string;
  allIndia: boolean;
  theme: "light" | "dark" | "auto";
  dataSaver: boolean;
  textSize: 0 | 1 | 2;
  alerts: boolean;
  onboarded: boolean;
  alertsSeenAt: number;
};
const DEFAULTS: Prefs = {
  lang: "en", stateId: "", districtId: "", allIndia: false, theme: "light", dataSaver: false, textSize: 1,
  alerts: true, onboarded: false, alertsSeenAt: 0,
};

export type Saved = { id: string; title: string; summary: string; kind: string; savedAt: number };

function store<T>(key: string, initial: T, revive: (raw: unknown) => T) {
  let value = initial;
  try {
    const raw = localStorage.getItem(key);
    if (raw) value = revive(JSON.parse(raw));
  } catch {
    /* blocked storage or bad data: fall back to defaults */
  }
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next: T) {
      value = next;
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* still applies for this visit */
      }
      listeners.forEach((l) => l());
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}

const prefs = store<Prefs>("gplus:prefs", DEFAULTS, (raw) => ({ ...DEFAULTS, ...(raw as Partial<Prefs>) }));
const saved = store<Saved[]>("gplus:saved", [], (raw) => (Array.isArray(raw) ? (raw as Saved[]) : []));

export const setPrefs = (patch: Partial<Prefs>) => prefs.set({ ...prefs.get(), ...patch });
export const usePrefs = () => useSyncExternalStore(prefs.subscribe, prefs.get);
export const useSaved = () => useSyncExternalStore(saved.subscribe, saved.get);
export function toggleSaved(item: Omit<Saved, "savedAt">) {
  const list = saved.get();
  saved.set(list.some((s) => s.id === item.id) ? list.filter((s) => s.id !== item.id) : [{ ...item, savedAt: Date.now() }, ...list].slice(0, 200));
}
