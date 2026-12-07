import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'lead-engine-theme';

export function storedTheme() {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'dark' || value === 'light' ? value : null;
  } catch {
    return null;
  }
}

export function systemTheme() {
  return window.matchMedia?.('(prefers-color-scheme: dark)')?.matches ? 'dark' : 'light';
}

export function resolveTheme() {
  return storedTheme() ?? systemTheme();
}

/**
 * System preference until the user picks a side; a choice is remembered.
 * Only an explicit choice is written, so an untouched app keeps following the OS.
 */
export function useTheme() {
  const [theme, setTheme] = useState(resolveTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const choose = useCallback((next) => {
    setTheme(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Private mode without storage still gets the theme for this visit.
    }
  }, []);

  const toggle = useCallback(() => {
    choose(theme === 'dark' ? 'light' : 'dark');
  }, [choose, theme]);

  return { theme, setTheme: choose, toggle };
}
