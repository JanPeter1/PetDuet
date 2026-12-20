#!/usr/bin/env python3
"""Build the per-language device rules files and refresh the OTA manifest.

data/rules.json is the single source of truth (EN in `name`/`description`/..., DE in `*_de`).
The ESP32 only needs ONE language, so the server ships:
  php_server/rules.en.json   - English only (all *_de keys dropped)
  php_server/rules.de.json   - German only (*_de values moved into the base keys)
Descriptions are shortened to fit the firmware's 80 byte buffers. Output is compact JSON.

Usage:  python3 tools/build_device_rules.py        (run after every change of data/rules.json)
"""
import hashlib, json, os, sys, datetime

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'data', 'rules.json')
COPIES = ['src/engine/config/rules.json', 'esp32_firmware/rules.json', 'php_server/rules.json']
MANIFEST = os.path.join(ROOT, 'php_server', 'ota_manifest.json')
DESC_MAX = 78  # firmware: char desc[80]


def shorten(text, limit=DESC_MAX):
    b = text.encode('utf-8')
    if len(b) <= limit:
        return text
    cut = b[: limit - 2].decode('utf-8', 'ignore')
    if ' ' in cut:
        cut = cut.rsplit(' ', 1)[0]
    return cut.rstrip(' ,;:.-') + '..'


def localize(node, lang):
    if isinstance(node, dict):
        out = {}
        for k, v in node.items():
            if k.endswith('_de'):
                continue
            out[k] = localize(v, lang)
        if lang == 'de':
            for k, v in node.items():
                if k.endswith('_de') and isinstance(v, str):
                    out[k[:-3]] = v
        for k in ('description',):
            if isinstance(out.get(k), str):
                out[k] = shorten(out[k])
        return out
    if isinstance(node, list):
        return [localize(v, lang) for v in node]
    return node


def sha_size(path):
    data = open(path, 'rb').read()
    return len(data), hashlib.sha256(data).hexdigest()


def main():
    src_bytes = open(SRC, 'rb').read()
    rules = json.loads(src_bytes.decode('utf-8'))
    for c in COPIES:
        p = os.path.join(ROOT, c)
        if open(p, 'rb').read() != src_bytes:
            print('WARNING: %s differs from data/rules.json (copy it first)' % c)
            sys.exit(1)

    manifest = json.load(open(MANIFEST, encoding='utf-8'))
    today = datetime.date.today().isoformat()
    version = rules.get('version') or rules.get('meta', {}).get('version')
    size, sha = sha_size(SRC)
    manifest['rules'].update({'latest_version': version, 'file_size': size, 'sha256': sha, 'release_date': today})

    for lang in ('en', 'de'):
        out = localize(rules, lang)
        out['version'] = '%s-%s' % (version, lang)  # language is part of the version -> switching language re-downloads
        path = os.path.join(ROOT, 'php_server', 'rules.%s.json' % lang)
        with open(path, 'w', encoding='utf-8', newline='\n') as f:
            json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
        s, h = sha_size(path)
        entry = dict(manifest['rules'])
        entry.update({'latest_version': out['version'], 'download_url': 'ota_download.php?type=rules&lang=%s' % lang, 'file_size': s, 'sha256': h})
        manifest['rules_' + lang] = entry
        print('rules.%s.json: %d bytes, sha256 %s' % (lang, s, h))
    print('rules.json: %d bytes (version %s)' % (size, version))
    with open(MANIFEST, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(manifest, f, indent=4, ensure_ascii=False)
        f.write('\n')


if __name__ == '__main__':
    main()
