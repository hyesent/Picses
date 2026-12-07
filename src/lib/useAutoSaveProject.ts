import { useEffect, useRef } from 'react';

/** Debounced local project autosave. The first render is treated as the restore baseline. */
export function useAutoSaveProject(name: string, data: string, onSave: (name: string, data: string) => void, delay = 1800) {
  const saveRef = useRef(onSave);
  const lastSaved = useRef<string | null>(null);
  useEffect(() => { saveRef.current = onSave; }, [onSave]);
  useEffect(() => {
    if (lastSaved.current === null) { lastSaved.current = data; return; }
    if (lastSaved.current === data) return;
    const timer = window.setTimeout(() => {
      lastSaved.current = data;
      saveRef.current(name, data);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [name, data, delay]);
}
