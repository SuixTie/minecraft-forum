import React from 'react';
export type GameVersion = { id: string; kind: string };
export type GameVersions = { updatedAt: string; Java: GameVersion[]; Bedrock: GameVersion[] };
export const emptyGameVersions: GameVersions = { updatedAt: '', Java: [], Bedrock: [] };
export function versionList(catalog: GameVersions, edition: string): GameVersion[] {
  if (edition === 'Java' || edition === 'Bedrock') return catalog[edition];
  return [...new Map([...catalog.Java, ...catalog.Bedrock].map(v => [v.id, v])).values()];
}
export function VersionOptions({ versions }: { versions: GameVersion[] }) {
  return <>{[
    ['release', 'Релизы'], ['snapshot', 'Snapshot / Pre-release / RC'],
    ['preview', 'Preview'], ['beta', 'Beta'], ['historical', 'Исторические версии'],
  ].map(([kind, label]) => {
    const items = versions.filter(v => v.kind === kind);
    return items.length ? <optgroup key={kind} label={label}>
      {items.map(v => <option key={v.id} value={v.id}>{v.id}</option>)}
    </optgroup> : null;
  })}</>;
}
