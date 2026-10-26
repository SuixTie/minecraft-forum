#!/usr/bin/env python3
"""Refresh the checked-in allowlists. Python 3 standard library only; no runtime web dependency."""
import datetime as dt
import html.parser
import json
import pathlib
import re
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
JAVA = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json'
BEDROCK = 'https://minecraft.wiki/w/Bedrock_Edition_version_history'
PREVIEW = BEDROCK + '/Development_versions'
TODAY = dt.datetime.now(dt.timezone.utc).date()


def fetch(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'MinecraftForumVersionCatalog/1.0'})
    with urllib.request.urlopen(req, timeout=45) as response:
        return response.read().decode('utf-8')


class WikiParser(html.parser.HTMLParser):
    def __init__(self):
        super().__init__()
        self.rows, self.links, self.row, self.cell = [], [], None, None
        self.anchor = None
        self.stop = False

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if attrs.get('id') in ('Trivia', 'Other', 'See_also', 'Navigation'):
            self.stop = True
        if self.stop:
            return
        if tag == 'tr':
            self.row = []
        if tag in ('td', 'th') and self.row is not None:
            self.cell = {'text': '', 'links': []}
        if tag == 'a':
            self.anchor = {'href': attrs.get('href', ''), 'text': ''}

    def handle_data(self, text):
        if self.stop:
            return
        if self.cell is not None:
            self.cell['text'] += text
        if self.anchor is not None:
            self.anchor['text'] += text

    def handle_endtag(self, tag):
        if self.stop:
            return
        if tag == 'a' and self.anchor is not None:
            self.links.append(self.anchor)
            if self.cell is not None:
                self.cell['links'].append(self.anchor)
            self.anchor = None
        if tag in ('td', 'th') and self.cell is not None:
            self.row.append(self.cell)
            self.cell = None
        if tag == 'tr' and self.row is not None:
            self.rows.append(self.row)
            self.row = None


def released(text):
    dates = re.findall(r'[A-Z][a-z]+ \d{1,2}, \d{4}', text)
    return any(dt.datetime.strptime(d, '%B %d, %Y').date() <= TODAY for d in dates)


def generate(java_text, release_text, preview_text):
    manifest = json.loads(java_text)
    java = [{'id': x['id'], 'kind': 'release' if x['type'] == 'release' else
             'historical' if x['type'].startswith('old_') else 'snapshot'}
            for x in manifest['versions']
            if dt.datetime.fromisoformat(x['releaseTime'].replace('Z', '+00:00')).date() <= TODAY]
    stable, development = WikiParser(), WikiParser()
    stable.feed(release_text)
    development.feed(preview_text)
    bedrock = {}
    for row in stable.rows:
        if not row:
            continue
        # Full-release dates only: a development-start date must not allow a future release.
        if not released(' '.join(c['text'] for c in row[2:])):
            # Older rows use rowspans for shared dates. These are already historical.
            if not row[0]['links'] or not re.match(r'(?:v?0\.|1\.)', row[0]['links'][0]['text']):
                continue
        for link in row[0]['links']:
            match = re.fullmatch(r'/w/(?:Bedrock_Edition_|Pocket_Edition_v?)(\d+(?:\.\d+){1,3})(?:_alpha)?', link['href'])
            if match:
                version = match[1]
                bedrock[version] = {'id': version, 'kind': 'historical' if version.startswith('0.') else 'release'}
    for link in development.links:
        match = re.fullmatch(r'/w/Bedrock_Edition_(Preview_|beta_)(\d+(?:\.\d+){2,3})', link['href'])
        if not match:
            continue
        ids = [match[2]]
        # The wiki sometimes labels a shared page "Preview 26.60.24/27".
        if re.fullmatch(r'(?:Preview |beta )?\d+(?:\.\d+){2,3}(?:/\d+)+', link['text'].strip()):
            ids += [match[2].rsplit('.', 1)[0] + '.' + suffix for suffix in link['text'].split('/')[1:]]
        for version in ids:
            bedrock.setdefault(version, {'id': version, 'kind': 'preview' if match[1] == 'Preview_' else 'beta'})
    bedrock = sorted(bedrock.values(), key=lambda x: tuple(map(int, x['id'].split('.'))), reverse=True)
    if len(java) < 700 or len(bedrock) < 600:
        raise ValueError('Unexpected source format or incomplete catalog; old snapshot has not been overwritten')
    for edition, entries in [('Java', java), ('Bedrock', bedrock)]:
        if len({x['id'] for x in entries}) != len(entries) or any(len(x['id']) > 20 for x in entries):
            raise ValueError('Invalid or duplicate identifiers in ' + edition)
    return {'updatedAt': TODAY.isoformat(), 'sources': [JAVA, BEDROCK, PREVIEW], 'Java': java, 'Bedrock': bedrock}


if __name__ == '__main__':
    catalog = generate(fetch(JAVA), fetch(BEDROCK), fetch(PREVIEW))
    output = ROOT / 'backend/src/minecraft-versions-data.ts'
    output.write_text('// Generated by scripts/update-minecraft-versions.py; do not edit by hand.\n'
                      'export const minecraftVersions = ' + json.dumps(catalog, ensure_ascii=False, separators=(',', ':')) + ' as const;\n')
    print('Saved catalog:', {key: len(catalog[key]) for key in ('Java', 'Bedrock')}, catalog['updatedAt'])
