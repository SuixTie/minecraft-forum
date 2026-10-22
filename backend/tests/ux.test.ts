import { test } from 'node:test';
import assert from 'node:assert/strict';
import { safeFilename, decodeFilename } from '../src/filename.js';
import { noun } from '../../frontend/src/russian.js';
import { emptyDraft, readDraft } from '../../frontend/src/topic-draft.js';

test('Filenames decode multipart UTF-8 once without corrupting real Unicode', () => {
  for (const name of ['Проверка-аудита.txt', 'name with spaces.txt', 'мир 🌍.txt', 'café.txt']) {
    assert.equal(safeFilename(Buffer.from(name).toString('latin1')), name);
    assert.equal(safeFilename(name), name);
  }
  assert.equal(decodeFilename('ÿ.txt'), 'ÿ.txt');
  assert.equal(safeFilename('../dir\\Проверка.txt'), 'Проверка.txt');
  assert.equal(safeFilename('\u0000'), 'download');
});
test('Russian counts include teen exceptions and compound numerals', () => {
  const cases: [number, string][] = [
    [0, 'ответов'],
    [1, 'ответ'],
    [2, 'ответа'],
    [4, 'ответа'],
    [5, 'ответов'],
    [11, 'ответов'],
    [14, 'ответов'],
    [21, 'ответ'],
    [22, 'ответа'],
    [25, 'ответов'],
    [101, 'ответ'],
    [111, 'ответов'],
  ];
  for (const [count, expected] of cases)
    assert.equal(noun(count, 'ответ', 'ответа', 'ответов'), expected);
  assert.equal(noun(1, 'тема', 'темы', 'тем'), 'тема');
  assert.equal(noun(4, 'сообщение', 'сообщения', 'сообщений'), 'сообщения');
});
test('Draft restoration rejects malformed data and expired uploads', () => {
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'sessionStorage', {
    configurable: true,
    value: { getItem: (key: string) => values.get(key) ?? null },
  });
  assert.deepEqual(readDraft('alice', '3'), emptyDraft('3'));
  values.set('alice', '{bad json');
  assert.deepEqual(readDraft('alice', '3'), emptyDraft('3'));
  const draft = {
    ...emptyDraft('1'),
    title: 'Мой черновик',
    body: '**Текст**',
    uploads: [
      {
        upload_id: 'fresh',
        file_name: 'мир.txt',
        file_type: 'text/plain',
        url: '/api/files/fresh',
        uploadedAt: Date.now(),
      },
      {
        upload_id: 'old',
        file_name: 'old.txt',
        file_type: 'text/plain',
        url: '/api/files/old',
        uploadedAt: Date.now() - 24 * 3600000,
      },
    ],
  };
  values.set('alice', JSON.stringify(draft));
  assert.equal(readDraft('alice', '').body, '**Текст**');
  assert.equal(readDraft('alice', '').uploads.length, 1);
  assert.equal(readDraft('bob', '').title, '');
});
