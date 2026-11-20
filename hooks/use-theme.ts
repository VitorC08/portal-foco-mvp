'use client';
import { useEffect, useSyncExternalStore } from 'react';

function snapshot() {
  try {
    const saved = localStorage.getItem('foco-theme');
    if (saved) return saved === 'dark';
  } catch { /* A browser may block local storage. The OS preference still works. */ }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}
function subscribe(listener: () => void) {
  const media = window.matchMedia('(prefers-color-scheme: dark)');
  window.addEventListener('storage', listener);
  window.addEventListener('foco-theme-change', listener);
  media.addEventListener('change', listener);
  return () => {
    window.removeEventListener('storage', listener);
    window.removeEventListener('foco-theme-change', listener);
    media.removeEventListener('change', listener);
  };
}
export function useTheme() {
  const dark = useSyncExternalStore(subscribe, snapshot, () => false);
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; }, [dark]);
  function toggleTheme() {
    try { localStorage.setItem('foco-theme', dark ? 'light' : 'dark'); } catch { return; }
    window.dispatchEvent(new Event('foco-theme-change'));
  }
  return { dark, toggleTheme };
}
