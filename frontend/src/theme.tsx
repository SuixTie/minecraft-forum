import React, { useEffect, useState } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';
const storageKey = 'minecraft-forum-theme';
const changeEvent = 'forum-theme-change';
let preference: ThemePreference = 'system';

function readPreference(): ThemePreference {
  try {
    const saved = localStorage.getItem(storageKey);
    return saved === 'light' || saved === 'dark' ? saved : 'system';
  } catch { return 'system'; }
}
function applyTheme() {
  const dark = preference === 'dark' || (preference === 'system' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#191919' : '#ffffff');
}
export function initializeTheme() {
  preference = readPreference();
  applyTheme();
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
  window.addEventListener('storage', (event) => {
    if (event.key === storageKey || event.key === null) {
      preference = readPreference();
      applyTheme();
      window.dispatchEvent(new Event(changeEvent));
    }
  });
}
export function AppearanceSettings() {
  const [value, setValue] = useState<ThemePreference>(preference);
  const [saved, setSaved] = useState(true);
  useEffect(() => {
    const sync = () => setValue(preference);
    window.addEventListener(changeEvent, sync);
    return () => window.removeEventListener(changeEvent, sync);
  }, []);
  return (
    <section className="appearance-settings" aria-labelledby="appearance-heading">
      <h2 id="appearance-heading">Оформление</h2>
      <label htmlFor="appearance-theme">
        Тема интерфейса
        <select aria-label="Тема интерфейса" id="appearance-theme" value={value} onChange={(event) => {
          preference = event.target.value as ThemePreference;
          setValue(preference);
          try { localStorage.setItem(storageKey, preference); setSaved(true); }
          catch { setSaved(false); }
          applyTheme();
          window.dispatchEvent(new Event(changeEvent));
        }} aria-describedby="appearance-hint">
          <option value="system">Как в системе</option>
          <option value="light">Светлая</option>
          <option value="dark">Тёмная</option>
        </select>
      </label>
      <p id="appearance-hint" className="muted">
        Тема применяется сразу и сохраняется в этом браузере. Режим «Как в системе» следует настройкам устройства.
      </p>
      {!saved && <p className="error" role="status">Браузер запретил сохранение. Тема действует до перезагрузки страницы.</p>}
    </section>
  );
}
