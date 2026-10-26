import { emojiCatalog } from './emoji-data.js';
export { emojiCatalog };
const allowedEmojis = new Set(emojiCatalog.entries.map(entry => entry[0]));
export function isAllowedReaction(emoji: string): boolean {
  return allowedEmojis.has(emoji);
}
