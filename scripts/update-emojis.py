#!/usr/bin/env python3
"""Generate a pinned, stable Unicode Emoji allowlist and Russian searchable labels."""
import json
import pathlib
import re
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
VERSION = '18.0'
SOURCES = [
    'https://www.unicode.org/Public/18.0.0/emoji/emoji-test.txt',
    'https://raw.githubusercontent.com/unicode-org/cldr-json/main/cldr-json/cldr-annotations-full/annotations/ru/annotations.json',
    'https://raw.githubusercontent.com/unicode-org/cldr-json/main/cldr-json/cldr-annotations-derived-full/annotationsDerived/ru/annotations.json',
]
GROUPS = {
    'Smileys & Emotion': 'Смайлы и эмоции', 'People & Body': 'Люди и жесты',
    'Animals & Nature': 'Животные и природа', 'Food & Drink': 'Еда и напитки',
    'Travel & Places': 'Путешествия и места', 'Activities': 'Занятия и праздники',
    'Objects': 'Предметы', 'Symbols': 'Символы', 'Flags': 'Флаги',
}

def fetch(url):
    with urllib.request.urlopen(url, timeout=45) as response:
        return response.read().decode('utf-8')

def generate(text, annotations, derived):
    assert '# Version: ' + VERSION in text, 'Unexpected Unicode release'
    names = {**annotations['annotations']['annotations'], **derived['annotationsDerived']['annotations']}
    groups, entries = list(GROUPS.values()), []
    group = ''
    for line in text.splitlines():
        if line.startswith('# group: '):
            group = line.removeprefix('# group: ')
        match = re.match(r'^([0-9A-F ]+)\s*;\s*fully-qualified\s*#\s*\S+\s+E[\d.]+\s+(.+)', line)
        if not match:
            continue
        emoji = ''.join(chr(int(c, 16)) for c in match[1].split())
        # PostgreSQL reaction.emoji is varchar(10), counted in Unicode code points, not UTF-16 units.
        assert len(emoji) <= 10
        label = names.get(emoji, names.get(emoji.replace('\ufe0f', ''), {}))
        name = label.get('tts', [match[2]])[0]
        folded_name = name.casefold().replace('ё', 'е')
        keywords = ' '.join(word for word in label.get('default', [])[:6]
                            if word.casefold().replace('ё', 'е') not in folded_name)
        entries.append([emoji, name, match[2] + ' ' + keywords, groups.index(GROUPS[group])])
    assert len(entries) == 3963 and len({v[0] for v in entries}) == len(entries)
    return {'version': VERSION, 'groups': groups, 'entries': entries}

if __name__ == '__main__':
    catalog = generate(fetch(SOURCES[0]), json.loads(fetch(SOURCES[1])), json.loads(fetch(SOURCES[2])))
    out = ROOT / 'backend/src/emoji-data.ts'
    out.write_text('// Generated from Unicode Emoji and CLDR. See docs/emojis.md and docs/UNICODE-LICENSE.txt.\n'
                   'export const emojiCatalog = ' + json.dumps(catalog, ensure_ascii=False, separators=(',', ':')) + ';\n')
    print('Saved', len(catalog['entries']), 'emoji; bytes:', out.stat().st_size)
