import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

/* ═══════════════════════════════════════════════════════════════════════════
   LOVE LAUNDRY — UNIFIED THEME KIT / APPROVED FAMILIES
   ───────────────────────────────────────────────────────────────────────────
   Eight selectable themes. Each preset pins a surface and an accent; body
   text is always the opposite pole of that surface, and accent controls carry
   a computed on-accent colour. WCAG AA (>= 4.5:1) is verified by the generator.
   Preference persists in localStorage and is applied to <html data-theme>
   before first paint via THEME_INIT_SCRIPT. Zero dependencies.
   ═══════════════════════════════════════════════════════════════════════════ */

export interface ThemeOption {
  id: string;
  label: string;
  mode: 'light' | 'dark';
  swatch: string;
  background: string;
}

export const THEMES: readonly ThemeOption[] = [
  { id: 'light', label: 'Graphite Light', mode: 'light', swatch: '#27272A', background: '#F5F5F4' },
  { id: 'dark', label: 'Graphite Dark', mode: 'dark', swatch: '#E4E4E7', background: '#0B0B0C' },
  { id: 'light-crimson', label: 'Crimson Light', mode: 'light', swatch: '#BE123C', background: '#F5F5F4' },
  { id: 'dark-crimson', label: 'Crimson Dark', mode: 'dark', swatch: '#FB7185', background: '#0B0B0C' },
  { id: 'light-emerald', label: 'Emerald Light', mode: 'light', swatch: '#047857', background: '#F5F5F4' },
  { id: 'dark-emerald', label: 'Emerald Dark', mode: 'dark', swatch: '#34D399', background: '#0B0B0C' },
  { id: 'light-navy', label: 'Navy Light', mode: 'light', swatch: '#1E3A8A', background: '#F5F5F4' },
  { id: 'dark-navy', label: 'Navy Dark', mode: 'dark', swatch: '#93C5FD', background: '#0B0B0C' },
] as const;

export type ThemeId = (typeof THEMES)[number]['id'];
export type Appearance = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'lovelaundry-theme';
const LEGACY_KEY = 'theme-preset';
const DARK_LEGACY = ['dark', 'nightblue', 'contrast-dark'];
const IDS: readonly string[] = THEMES.map(t => t.id);
const BY_ID = new Map(THEMES.map(t => [t.id, t] as const));
const RETIRED_THEME_IDS: Record<string, ThemeId> = {
  'light-ember': 'light-crimson',
  'dark-ember': 'dark-crimson',
  'light-amber': 'light-crimson',
  'dark-amber': 'dark-crimson',
  'light-gold': 'light-crimson',
  'dark-gold': 'dark-crimson',
  'light-lime': 'light-emerald',
  'dark-lime': 'dark-emerald',
  'light-forest': 'light-emerald',
  'dark-forest': 'dark-emerald',
  'light-teal': 'light-navy',
  'dark-teal': 'dark-navy',
  'light-rose': 'light-crimson',
  'dark-rose': 'dark-crimson',
};

function resolveThemeId(id: string | null): ThemeId | null {
  if (!id) return null;
  return BY_ID.get(id)?.id
    ?? (Object.prototype.hasOwnProperty.call(RETIRED_THEME_IDS, id) ? RETIRED_THEME_IDS[id] : null);
}

/** Inline this in <head> before stylesheets to eliminate theme flash. */
export const THEME_INIT_SCRIPT = `(function(){try{
var ids=['light','dark','light-crimson','dark-crimson','light-emerald','dark-emerald','light-navy','dark-navy'];
var aliases={'light-ember':'light-crimson','dark-ember':'dark-crimson','light-amber':'light-crimson','dark-amber':'dark-crimson','light-gold':'light-crimson','dark-gold':'dark-crimson','light-lime':'light-emerald','dark-lime':'dark-emerald','light-forest':'light-emerald','dark-forest':'dark-emerald','light-teal':'light-navy','dark-teal':'dark-navy','light-rose':'light-crimson','dark-rose':'dark-crimson'};
var stored=localStorage.getItem('${THEME_STORAGE_KEY}');
var migrated=Object.prototype.hasOwnProperty.call(aliases,stored)?aliases[stored]:null;
var t=migrated||stored;
if(migrated){try{localStorage.setItem('${THEME_STORAGE_KEY}',t)}catch(e){}}
if(!t || ids.indexOf(t)<0){
  var isDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  t = isDark ? 'dark-crimson' : 'light-crimson';
}
var mode=t.indexOf('dark')===0?'dark':'light';
var r=document.documentElement;
r.setAttribute('data-theme',t);r.style.colorScheme=mode;r.classList.toggle('dark',mode==='dark');
}catch(e){document.documentElement.setAttribute('data-theme','light-crimson')}})();`;

const modeOf = (id: string): Appearance => BY_ID.get(id)?.mode ?? 'light';

function systemTheme(): ThemeId {
  if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches) {
    return 'dark-crimson';
  }
  return 'light-crimson';
}

function readTheme(): ThemeId {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    const resolved = resolveThemeId(stored);
    if (resolved) {
      if (stored !== resolved) {
        try {
          localStorage.setItem(THEME_STORAGE_KEY, resolved);
        } catch { /* ignore */ }
      }
      return resolved;
    }
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) {
      const legacyTheme = resolveThemeId(legacy);
      if (legacyTheme) return legacyTheme;
      if (DARK_LEGACY.indexOf(legacy) >= 0) return 'dark-crimson';
    }
  } catch {
    /* storage unavailable — fall through to system preference */
  }
  return systemTheme();
}

function applyTheme(id: ThemeId) {
  const root = document.documentElement;
  const mode = modeOf(id);
  root.setAttribute('data-theme', id);
  root.style.colorScheme = mode;
  root.classList.toggle('dark', mode === 'dark');
}

interface ThemeContextValue {
  theme: ThemeId;
  appearance: Appearance;
  isDark: boolean;
  setTheme: (value: ThemeId) => void;
  setAppearance: (value: Appearance) => void;
  toggleAppearance: () => void;
}

const fallback: ThemeContextValue = {
  theme: 'light-crimson',
  appearance: 'light',
  isDark: false,
  setTheme: () => {},
  setAppearance: () => {},
  toggleAppearance: () => {},
};

const ThemeContext = createContext<ThemeContextValue>(fallback);

export function useAppearance(): ThemeContextValue {
  return useContext(ThemeContext);
}

/** Legacy alias used by apps that already call useTheme(). */
export const useTheme = useAppearance;

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>(readTheme);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const media = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (!media) return;
    const onChange = (event: MediaQueryListEvent) => {
      let shouldFollowSystem = false;
      try {
        let stored = localStorage.getItem(THEME_STORAGE_KEY);
        if (!resolveThemeId(stored)) stored = localStorage.getItem(LEGACY_KEY);
        shouldFollowSystem = !resolveThemeId(stored) && DARK_LEGACY.indexOf(stored ?? '') < 0;
      } catch { shouldFollowSystem = true; }
      if (shouldFollowSystem) {
        setThemeState(event.matches ? 'dark-crimson' : 'light-crimson');
      }
    };
    media.addEventListener?.('change', onChange);
    return () => media.removeEventListener?.('change', onChange);
  }, []);

  const setTheme = useCallback((value: ThemeId) => {
    if (IDS.indexOf(value) < 0) return;
    setThemeState(value);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, value);
      localStorage.removeItem(LEGACY_KEY);
    } catch { /* ignore */ }
    applyTheme(value);
  }, []);

  const setAppearance = useCallback((value: Appearance) => setTheme(value), [setTheme]);

  const toggleAppearance = useCallback(() => {
    setTheme(modeOf(readTheme()) === 'dark' ? 'light' : 'dark');
  }, [setTheme]);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, appearance: modeOf(theme), isDark: modeOf(theme) === 'dark', setTheme, setAppearance, toggleAppearance }),
    [theme, setTheme, setAppearance, toggleAppearance],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

const SunIcon = () => (
  <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
  </svg>
);

export interface ThemeSwitcherProps {
  className?: string;
  compact?: boolean;
}

/** Accessible theme picker: every preset is a native option with a swatch. */
export function ThemeSwitcher({ className = '', compact = false }: ThemeSwitcherProps) {
  const { theme, setTheme } = useAppearance();
  const current = BY_ID.get(theme);
  return (
    <label className={`ll-theme-switcher ${className}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <span style={{ color: 'var(--text-primary)', display: 'inline-flex' }} aria-hidden="true"><SunIcon /></span>
      <select
        value={theme}
        onChange={event => setTheme(event.target.value as ThemeId)}
        aria-label="Choose theme"
        title={current?.label ?? 'Choose theme'}
        style={{
          height: 38,
          maxWidth: compact ? 132 : 190,
          padding: '0 8px',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border-2)',
          background: 'var(--surface)',
          color: 'var(--text-primary)',
          fontSize: 12,
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        <optgroup label="Light themes">
          {THEMES.filter(t => t.mode === 'light').map(t => (
            <option key={t.id} value={t.id}>● {t.label}</option>
          ))}
        </optgroup>
        <optgroup label="Dark themes">
          {THEMES.filter(t => t.mode === 'dark').map(t => (
            <option key={t.id} value={t.id}>● {t.label}</option>
          ))}
        </optgroup>
      </select>
    </label>
  );
}
