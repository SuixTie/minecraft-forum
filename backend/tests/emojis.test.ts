import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emojiCatalog, isAllowedReaction } from '../src/emojis.js';

test('Complete stable Unicode Emoji catalog accepts all qualified sequences', () => {
  assert.equal(emojiCatalog.version, '18.0');
  assert.equal(emojiCatalog.entries.length, 3963);
  assert.equal(new Set(emojiCatalog.entries.map(entry => entry[0])).size, 3963);
  assert.equal(emojiCatalog.groups.length, 9);
  for (const entry of emojiCatalog.entries) {
    const emoji = entry[0] as string;
    assert.ok(isAllowedReaction(emoji));
    assert.ok([...emoji].length <= 10, 'Fits PostgreSQL varchar(10) code points');
    assert.ok(emoji.length <= 32, 'Fits request validation UTF-16 units');
    assert.ok(entry[1]);
  }
});
test('Reaction allowlist supports flags, keycaps, skin tones and ZWJ sequences but not arbitrary text', () => {
  for (const emoji of ['👍', '❤️', '🇷🇺', '1️⃣', '👩🏿‍🚀', '🏳️‍🌈', '👩🏻‍❤️‍💋‍👨🏽'])
    assert.ok(isAllowedReaction(emoji), emoji);
  for (const emoji of ['', '<script>', 'hello', '😀😀', '👍text', '🏻', 'A'])
    assert.ok(!isAllowedReaction(emoji), emoji);
});
