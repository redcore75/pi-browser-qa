"""문서 검사.

사용: 저장소 루트에서 npm run docs:check

검사:
  1. 문서 머리에 `- Type ·` · `- Status ·`(한국어판은 `- 구분 ·` · `- 상태 ·`) 줄이 있다 (첫 10줄 안)
  2. 상대 링크의 파일이 있다 (코드 블록 · 백틱 안은 제외)
  3. `#앵커` 가 대상 문서의 제목에서 만든 GitHub 슬러그와 맞다
  4. 영어판 `이름.md` 와 한국어판 `이름.ko.md` 가 짝을 이루고, 제목의 단계와 번호가 같다
종료 코드: 오류가 있으면 1. 루트의 README.md · AGENTS.md 는 검사하지 않는다.
"""
import os
import re
import sys
import unicodedata
from urllib.parse import unquote

FENCE = re.compile(r'^\s*(```|~~~)')
LINK = re.compile(r'(?<!!)\[([^\]]*)\]\(([^)\s]+)\)')
HEAD = re.compile(r'^(#{1,6})\s+(.*?)\s*#*\s*$')
EXTERNAL = re.compile(r'^(https?:|mailto:|webcal:|tel:|\{)')


def slug(text):
    """GitHub 제목 앵커 규칙: 소문자, 글자 · 숫자 · 공백 · `-` · `_` 만 남기고, 공백은 `-`."""
    out = []
    for ch in text.replace('`', '').strip().lower():
        cat = unicodedata.category(ch)
        if ch == ' ':
            out.append('-')
        elif ch in '-_' or cat[0] in 'LN' or cat in ('Mn', 'Mc'):
            out.append(ch)
    return ''.join(out)


def parse(path):
    anchors, links, counts = set(), [], {}
    lines = open(path, encoding='utf-8').read().split('\n')
    infence = False
    for no, line in enumerate(lines, 1):
        if FENCE.match(line):
            infence = not infence
            continue
        if infence:
            continue
        m = HEAD.match(line)
        if m:
            s = slug(m.group(2))
            n = counts.get(s, 0)
            anchors.add(s if n == 0 else f'{s}-{n}')
            counts[s] = n + 1
        for lm in LINK.finditer(re.sub(r'`[^`]*`', '', line)):
            links.append((no, lm.group(2)))
    return anchors, links, lines


def outline(lines):
    """제목의 단계와 앞 번호. 두 언어판의 구조를 비교하는 데 쓴다."""
    out, infence = [], False
    for line in lines:
        if FENCE.match(line):
            infence = not infence
        elif not infence and (m := HEAD.match(line)):
            num = re.match(r'[\d.]+', m.group(2))
            out.append((len(m.group(1)), num.group(0) if num else ''))
    return out


def main(root):
    root = os.path.abspath(root)
    files = [os.path.join(d, f)
             for d, dirs, fs in os.walk(root)
             if not any(p.startswith('.') for p in os.path.relpath(d, root).split(os.sep) if p != '.')
             for f in fs if f.endswith('.md')]
    parsed = {p: parse(p) for p in files}
    errors, nlinks = [], 0
    for p, (_, links, lines) in sorted(parsed.items()):
        rel = os.path.relpath(p, root)
        head = '\n'.join(lines[:10])
        korean = p.endswith('.ko.md')
        pair = p[:-6] + '.md' if korean else p[:-3] + '.ko.md'
        if pair not in parsed:
            errors.append(f'{rel}: 짝 문서 없음 {os.path.basename(pair)}')
        elif not korean and outline(lines) != outline(parsed[pair][2]):
            errors.append(f'{rel}: 한국어판과 제목 구조가 다름')
        for key in ('구분', '상태') if korean else ('Type', 'Status'):
            if not re.search(rf'^- {key} · ', head, re.M):
                errors.append(f'{rel}: 문서 머리 "- {key} ·" 없음')
        for no, target in links:
            if EXTERNAL.match(target):
                continue
            nlinks += 1
            path_part, _, anchor = target.partition('#')
            tp = os.path.normpath(os.path.join(os.path.dirname(p), unquote(path_part))) if path_part else p
            if not os.path.exists(tp):
                errors.append(f'{rel}:{no}: 없는 파일 {target}')
                continue
            if anchor:
                if tp not in parsed:
                    errors.append(f'{rel}:{no}: 앵커 대상이 md 아님 {target}')
                elif unquote(anchor) not in parsed[tp][0]:
                    errors.append(f'{rel}:{no}: 없는 앵커 {target}')
    print(f'files={len(files)} links={nlinks} errors={len(errors)}')
    for e in errors:
        print(e)
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else '.'))
