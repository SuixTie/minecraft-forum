import React, { useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api';

type EmojiEntry = [emoji: string, name: string, keywords: string, group: number];
type EmojiCatalog = { version: string; groups: string[]; entries: EmojiEntry[] };
let pending: Promise<EmojiCatalog> | undefined;
function loadCatalog() {
  return pending ??= api<EmojiCatalog>('/emoji-catalog').catch(error => {
    pending = undefined;
    throw error;
  });
}
const normalize = (value: string) => value.normalize('NFKC').toLocaleLowerCase('ru').replace(/ё/g, 'е');
const pageSize = 120;
export default function EmojiPicker({ onSelect, busy }: { onSelect: (emoji: string) => void; busy: boolean }) {
  const [catalog, setCatalog] = useState<EmojiCatalog | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const [tone, setTone] = useState('');
  const [limit, setLimit] = useState(pageSize);
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let alive = true;
    setError('');
    loadCatalog().then(value => { if (alive) setCatalog(value); }).catch(e => { if (alive) setError(e.message); });
    return () => { alive = false; };
  }, [retry]);
  const searchable = useMemo(() => catalog?.entries.map(entry => ({ entry, text: normalize(entry[0] + ' ' + entry[1] + ' ' + entry[2]) })) ?? [], [catalog]);
  const results = useMemo(() => {
    const words = normalize(query).trim().split(/\s+/).filter(Boolean);
    return searchable.filter(({ entry, text }) =>
      (group === '' || entry[3] === Number(group)) &&
      (tone === '' || (tone === 'base' ? !/[\u{1F3FB}-\u{1F3FF}]/u.test(entry[0]) : entry[0].includes(String.fromCodePoint(0x1f3fa + Number(tone))))) &&
      words.every(word => text.includes(word))).map(value => value.entry);
  }, [searchable, query, group, tone]);
  useEffect(() => { setLimit(pageSize); scroll.current?.scrollTo(0, 0); }, [query, group, tone]);
  if (error) return <div><p className="error" role="alert">Не удалось загрузить эмодзи: {error}</p><button type="button" className="secondary" onClick={() => setRetry(value => value + 1)}>Повторить</button></div>;
  if (!catalog) return <p role="status">Загрузка эмодзи…</p>;
  return <div className="emoji-browser">
    <label>Поиск эмодзи
      <input autoFocus type="search" value={query} maxLength={100} onChange={event => setQuery(event.target.value)} placeholder="Название на русском, английском или эмодзи" />
    </label>
    <div className="emoji-browser-controls">
      <label>Категория
        <select value={group} onChange={event => setGroup(event.target.value)}>
          <option value="">Все категории</option>
          {catalog.groups.map((name, index) => <option key={name} value={index}>{name}</option>)}
        </select>
      </label>
      <label>Оттенок кожи
        <select value={tone} onChange={event => setTone(event.target.value)}>
          <option value="">Все оттенки</option>
          <option value="base">Без оттенка</option>
          <option value="1">Очень светлый</option>
          <option value="2">Светлый</option>
          <option value="3">Средний</option>
          <option value="4">Смуглый</option>
          <option value="5">Тёмный</option>
        </select>
      </label>
    </div>
    <p className="muted emoji-result-count" role="status">Найдено: {results.length} · Всего: {catalog.entries.length}</p>
    <div className="emoji-results" ref={scroll}>
      <div className="emoji-grid" aria-label="Эмодзи">
        {results.slice(0, limit).map(([emoji, name]) => <button type="button" className="emoji-choice" disabled={busy} key={emoji} title={name} aria-label={name + ' ' + emoji} onClick={() => onSelect(emoji)}>{emoji}</button>)}
      </div>
      {!results.length && <p className="muted">Ничего не найдено. Попробуйте другое название или измените фильтры.</p>}
      {results.length > limit && <button className="secondary emoji-more" type="button" onClick={() => setLimit(value => value + pageSize)}>Показать ещё ({Math.min(limit, results.length)} из {results.length})</button>}
    </div>
    <p className="muted emoji-note">Unicode Emoji {catalog.version}. Вид эмодзи зависит от устройства; самые новые могут пока не отображаться.</p>
  </div>;
}
