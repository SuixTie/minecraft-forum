import { test } from 'node:test';
import assert from 'node:assert/strict';
import { minecraftVersions, validMinecraftVersion } from '../src/minecraft-versions.js';

test('Java and Bedrock use separate exact version allowlists', () => {
  assert.ok(validMinecraftVersion('Java', '1.21.4'));
  assert.ok(!validMinecraftVersion('Bedrock', '1.21.4'));
  assert.ok(validMinecraftVersion('Bedrock', '1.21.40'));
  assert.ok(!validMinecraftVersion('Java', '1.21.40'));
  for (const edition of ['Java', 'Bedrock'] as const) {
    for (const value of ['999.999.999', '1.21.xxx', '<script>', '1.21.40 ', '01.21.40'])
      assert.ok(!validMinecraftVersion(edition, value));
    assert.ok(validMinecraftVersion(edition, ''));
    assert.equal(new Set(minecraftVersions[edition].map(v => v.id)).size, minecraftVersions[edition].length);
  }
});
test('Catalog includes old releases and experimental builds without inventing numeric ranges', () => {
  assert.ok(validMinecraftVersion('Java', '1.0'));
  assert.ok(validMinecraftVersion('Java', '24w14a'));
  assert.ok(validMinecraftVersion('Java', 'b1.7.3'));
  assert.ok(validMinecraftVersion('Bedrock', '1.0.0'));
  assert.ok(validMinecraftVersion('Bedrock', '1.21.50.20'));
  assert.ok(validMinecraftVersion(undefined, '1.21.40'));
  assert.ok(!validMinecraftVersion(undefined, '1.21.999'));
  assert.ok(minecraftVersions.Java.length > 700);
  assert.ok(minecraftVersions.Bedrock.length > 600);
});
