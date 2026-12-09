"""Tidy paper_page/index.html for hand editing, without changing what the page renders.

1. Inline SVG icons of 50+ characters move into one sprite of <symbol>s at the top of <body>; every use
   becomes <svg ...><use href="#i-name"/></svg> with the original attributes (sizes, classes, stroke).
   Presentation attributes on the icon's <svg> (fill, stroke, ...) move into the symbol.
2. Lines longer than WIDTH are wrapped at spaces in running text (never inside a tag), where HTML collapses
   whitespace anyway. Lines that are mostly markup stay as they are. <pre>, <script>, <style>, comments and
   <head> are left alone.

Idempotent: a second run finds no new icons and no long lines it can break.
"""

from __future__ import annotations

import re
import sys
from pathlib import Path

WIDTH = 110
MIN_ICON = 50  # shorter inline SVGs (the animation controls) stay inline
MIN_TEXT_SHARE = 0.3  # lines that are mostly markup are laid out by hand, not wrapped
# presentation attributes of an icon's <svg> that move into its <symbol> (wrapped in a <g>)
PRESENTATION = ("fill", "stroke", "stroke-width", "stroke-linecap", "stroke-linejoin")
SPRITE_ID = "icon-sprite"

# icon names by a fragment unique to each path data
ICON_NAMES = {
    "M20 14.5A8": "moon",
    'cx="12" cy="12" r="4"': "sun",
    "#A6CE39": "orcid",
    'rect x="2.5" y="5"': "mail",
    "M8 7l-5 5 5 5": "code",
    "M7 7h4v4c0 3": "cite",
}


def icon_name(inner: str, used: set[str], context: str) -> str:
    for frag, name in ICON_NAMES.items():
        if frag in inner:
            return name
    base = {"arxiv": "paper", "zenodo": "code-doi", "hf/": "data", "bib": "copy", "github": "github"}
    for key, name in base.items():
        if key in context.lower():
            n, k = name, 2
            while n in used:
                n, k = f"{name}-{k}", k + 1
            return n
    k = 1
    while f"icon-{k}" in used:
        k += 1
    return f"icon-{k}"


def build_sprite(html: str) -> str:
    start = html.index("<body")
    body_open = html.index(">", start) + 1
    symbols: dict[str, tuple[str, str]] = {}  # inner -> (name, viewBox)
    existing = re.search(rf'<svg id="{SPRITE_ID}".*?</svg>\n', html[body_open:], re.S)
    if existing:  # second run: keep the symbols already there
        for m in re.finditer(r'<symbol id="i-([\w-]+)" viewBox="([^"]+)">(.*?)</symbol>', existing.group(0), re.S):
            symbols[m.group(3)] = (m.group(1), m.group(2))
        sprite_end = body_open + existing.end()
    else:
        sprite_end = body_open
    head, rest = html[:sprite_end], html[sprite_end:]

    def repl(m: re.Match) -> str:
        attrs, inner = m.group(1), m.group(2)
        if len(re.sub(r"\s+", " ", inner)) < MIN_ICON or "<use" in inner:
            return m.group(0)
        vb = re.search(r'viewBox="([^"]+)"', attrs).group(1)
        pres = "".join(f' {a}="{v}"' for a, v in re.findall(r'\s([\w-]+)="([^"]*)"', attrs) if a in PRESENTATION)
        attrs = re.sub(r'\s(%s)="[^"]*"' % "|".join(PRESENTATION), "", attrs)
        inner = re.sub(r"\s+", " ", inner).strip()
        if pres:
            inner = f"<g{pres}>{inner}</g>"
        if inner not in symbols:
            ctx = rest[max(0, m.start() - 300):m.start()]
            # nearest href before the icon names it
            hrefs = re.findall(r'href="([^"]+)"|class="(bib-copy)"', ctx)
            context = (hrefs[-1][0] or hrefs[-1][1]) if hrefs else ""
            name = icon_name(inner, {n for n, _ in symbols.values()}, context)
            symbols[inner] = (name, vb)
        return f'<svg{attrs}><use href="#i-{symbols[inner][0]}"/></svg>'

    rest = re.sub(r"<svg\b([^>]*)>(.*?)</svg>", repl, rest, flags=re.S)
    sprite = (f'<svg id="{SPRITE_ID}" aria-hidden="true" width="0" height="0" '
              'style="position:absolute;overflow:hidden">\n'
              + "".join(f'  <symbol id="i-{n}" viewBox="{vb}">{inner}</symbol>\n'
                        for inner, (n, vb) in symbols.items())
              + "</svg>\n")
    head = html[:body_open] + "\n" + sprite if symbols else html[:body_open]
    return head.rstrip("\n") + "\n" + rest.lstrip("\n") if symbols else html


def break_points(line: str) -> list[int]:
    """Indices of spaces in running text (outside every tag), where a newline renders the same."""
    pts, in_tag, quote = [], False, None
    for i, c in enumerate(line):
        if quote:
            if c == quote:
                quote = None
        elif in_tag and c in "\"'":
            quote = c
        elif c == "<":
            in_tag = True
        elif c == ">":
            in_tag = False
        elif c == " " and not in_tag and i > 0 and line[i - 1] != " ":
            pts.append(i)
    return pts


def text_share(line: str) -> float:
    """Fraction of the line's characters that are running text rather than markup."""
    text = re.sub(r"<[^>]*>", "", line).strip()
    return len(text) / max(1, len(line.strip()))


def wrap_line(line: str) -> list[str]:
    if len(line) <= WIDTH or text_share(line) < MIN_TEXT_SHARE:
        return [line]
    indent = line[: len(line) - len(line.lstrip())]
    cont = indent + "  "
    out, cur = [], line
    first = True
    while len(cur) > WIDTH:
        lead = len(indent if first else cont)
        pts = [p for p in break_points(cur) if p > lead]
        fit = [p for p in pts if p <= WIDTH]
        if not fit:
            if not pts:
                break
            fit = [pts[0]]  # a run of markup longer than WIDTH: break at the next text space
        p = fit[-1]
        out.append(cur[:p].rstrip())
        cur = cont + cur[p + 1:].lstrip()
        first = False
    out.append(cur)
    return out


def wrap(html: str) -> str:
    lines, out = html.split("\n"), []
    skip_until: str | None = None
    in_body = False
    for line in lines:
        s = line.strip()
        if not in_body:
            out.append(line)
            in_body = s.startswith("<body")
            continue
        if skip_until:
            out.append(line)
            if skip_until in line:
                skip_until = None
            continue
        opener = re.search(r"<(pre|script|style)\b|<!--|<svg id=\"%s\"" % SPRITE_ID, line)
        if opener:
            tag = opener.group(1)
            close = f"</{tag}>" if tag else ("-->" if opener.group(0) == "<!--" else "</svg>")
            if close not in line[opener.end():]:
                skip_until = close
            out.append(line)
            continue
        out.extend(wrap_line(line))
    return "\n".join(out)


def main(path: str) -> None:
    p = Path(path)
    html = p.read_text()
    p.write_text(wrap(build_sprite(html)))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else str(Path(__file__).resolve().parents[1] / "index.html"))
