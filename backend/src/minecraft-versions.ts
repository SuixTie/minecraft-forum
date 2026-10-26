import { minecraftVersions } from './minecraft-versions-data.js';
export { minecraftVersions };
const versions = {
  Java: new Set<string>(minecraftVersions.Java.map(v => v.id)),
  Bedrock: new Set<string>(minecraftVersions.Bedrock.map(v => v.id)),
};
/** Empty means an edition-wide discussion; non-empty must be a known exact identifier. */
export function validMinecraftVersion(edition: 'Java' | 'Bedrock' | undefined, version: string) {
  return version === '' || (edition ? versions[edition].has(version) :
    versions.Java.has(version) || versions.Bedrock.has(version));
}
