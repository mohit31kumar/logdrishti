#!/usr/bin/env python3
"""Build and check the public documentation from an explicit Markdown allowlist."""

import html
import json
import posixpath
import shutil
import subprocess
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import quote, unquote, urlsplit, urlunsplit

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "website"
BRAND = ROOT / "apps" / "dashboard" / "public" / "brand"
OUT = SITE / "dist"
REPO = "https://github.com/mohit31kumar/logdrishti"
PUBLIC = "https://mohit31kumar.github.io/logdrishti/"
GROUPS = json.loads((SITE / "navigation.json").read_text(encoding="utf-8"))
PAGES = [dict(page, group=group["group"]) for group in GROUPS for page in group["pages"]]
BY_SOURCE = {page["source"]: page for page in PAGES}
ESC = lambda value: html.escape(str(value), quote=True)


def pandoc(args, content):
    result = subprocess.run(
        ["pandoc", *args], input=content, text=True, capture_output=True, check=True
    )
    return result.stdout


def relative(current, target):
    return posixpath.relpath(target, posixpath.dirname(current) or ".")


def rewrite_link(raw, page):
    parsed = urlsplit(raw)
    if parsed.scheme or parsed.netloc or not parsed.path:
        return raw
    if parsed.path.startswith("/"):
        raise ValueError(f"Root-relative link in {page['source']}: {raw}")
    target = posixpath.normpath(
        posixpath.join(posixpath.dirname(page["source"]), unquote(parsed.path))
    )
    if target.startswith("../") or target == "..":
        raise ValueError(f"Link escapes repository: {raw}")
    if target in BY_SOURCE:
        path = relative(page["route"], BY_SOURCE[target]["route"])
    else:
        if not (ROOT / target).exists():
            raise ValueError(f"Missing source link in {page['source']}: {raw}")
        kind = "tree" if (ROOT / target).is_dir() else "blob"
        path = f"{REPO}/{kind}/main/{quote(target, safe='/')}"
    return urlunsplit(("", "", path, parsed.query, parsed.fragment))


def walk(value):
    if isinstance(value, dict):
        yield value
        for child in value.values():
            yield from walk(child)
    elif isinstance(value, list):
        for child in value:
            yield from walk(child)


def text_of(value):
    if isinstance(value, list):
        return "".join(text_of(child) for child in value)
    if isinstance(value, dict):
        kind, content = value.get("t"), value.get("c")
        if kind in ("Space", "SoftBreak", "LineBreak"):
            return " "
        if kind == "Str":
            return content
        if kind in ("Code", "Math"):
            return content[-1]
        if kind in ("Link", "Image"):
            return text_of(content[1])
        return text_of(content)
    return ""


def render_markdown(page):
    source = (ROOT / page["source"]).read_text(encoding="utf-8")
    # Treat Markdown as content, not executable HTML. Raw HTML is disabled.
    ast = json.loads(pandoc(["-f", "gfm-raw_html", "-t", "json"], source))
    headings = []
    for node in walk(ast):
        if node.get("t") == "Link":
            node["c"][-1][0] = rewrite_link(node["c"][-1][0], page)
        elif node.get("t") == "Image":
            raise ValueError(f"Images must be curated as public site assets: {page['source']}")
        elif node.get("t") == "Header":
            level, attributes, inlines = node["c"]
            if level in (2, 3):
                headings.append((level, attributes[0], text_of(inlines)))
    if page["route"] == "index.html":
        # The home hero renders the same heading in a wider layout.
        blocks = ast["blocks"]
        if not blocks or blocks[0]["t"] != "Header":
            raise ValueError("Home Markdown must start with its heading")
        page["hero_title"] = text_of(blocks.pop(0)["c"][2])
    body = pandoc(["-f", "json", "-t", "html5", "--no-highlight"], json.dumps(ast))
    return body, headings, source


def navigation(page):
    sections = []
    for group in GROUPS:
        links = []
        for item in group["pages"]:
            active = ' aria-current="page"' if item["route"] == page["route"] else ""
            url = relative(page["route"], item["route"])
            links.append(f'<a href="{ESC(url)}"{active}>{ESC(item["title"])}</a>')
        sections.append(f'<section><h2>{ESC(group["group"])}</h2>{"".join(links)}</section>')
    return "".join(sections)


def hero(page):
    return f"""
    <div class="hero"><div class="hero-copy">
      <span class="release-label"><span class="status-dot"></span> Open source · Early access</span>
      <h1>{ESC(page["hero_title"])}</h1>
      <p>Application logs, process health and live debugging. Your infrastructure, your data.</p>
      <div class="hero-actions">
        <a class="primary" href="quickstart.html">Get started <span aria-hidden="true">→</span></a>
        <a class="secondary" href="{REPO}">View on GitHub</a>
      </div>
    </div><div class="terminal" aria-label="Synthetic terminal and SDK example">
       <div class="terminal-top"><span>Terminal</span><span>Node.js</span></div>
       <pre><code><span class="prompt">$</span> npm i @logdrishti/node@0.2.1

<span class="terminal-comment">// Initialize the SDK in your backend</span>
console.info("Server ready");

<span class="terminal-success">INFO</span>  Server ready
<span class="terminal-comment">      Synthetic event example</span></code></pre>
       <div class="terminal-foot"><span class="status-dot"></span> Original terminal output preserved</div>
    </div></div>
    """


def layout(page, body, headings):
    current = page["route"]
    root = relative(current, "index.html").removesuffix("index.html")
    index = current == "index.html"
    title = "LogDrishti — Application logging for Node.js" if index else f"{page['title']} | LogDrishti"
    toc = "".join(
        f'<a class="level-{level}" href="#{ESC(anchor)}">{ESC(label)}</a>'
        for level, anchor, label in headings
    )
    position = PAGES.index(page)
    adjacent = []
    if position:
        prev = PAGES[position - 1]
        adjacent.append(f'<a href="{ESC(relative(current, prev["route"]))}"><small>← Previous</small>{ESC(prev["title"])}</a>')
    if position + 1 < len(PAGES):
        nxt = PAGES[position + 1]
        adjacent.append(f'<a href="{ESC(relative(current, nxt["route"]))}"><small>Next →</small>{ESC(nxt["title"])}</a>')
    note = (
        '<p class="history-note">Historical record — read the current '
        f'<a href="{ESC(relative(current, "platform.html"))}">platform reference</a> for implemented behavior.</p>'
        if page.get("historical") else ""
    )
    return f"""<!doctype html>
<html lang="en" data-root="{ESC(root)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="{ESC(page['summary'])}">
<meta name="theme-color" content="#182a4a">
<title>{ESC(title)}</title>
<link rel="canonical" href="{ESC(PUBLIC + ('' if index else current))}">
<link rel="stylesheet" href="{root}assets/docs.css">
<link rel="icon" type="image/svg+xml" href="{root}assets/log-drishti-mark.svg">
<link rel="icon" type="image/svg+xml" href="{root}assets/log-drishti-mark-dark.svg" media="(prefers-color-scheme: dark)">
<script defer src="{root}assets/search-index.js"></script>
<script defer src="{root}assets/docs.js"></script>
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="topbar">
  <div class="brand-group">
    <button type="button" class="menu-button" id="menu-button" aria-label="Toggle documentation navigation" aria-controls="sidebar" aria-expanded="false">☰</button>
    <a href="{root}index.html" class="brand" aria-label="LogDrishti documentation home">
      <img class="brand-logo brand-logo-light" src="{root}assets/log-drishti.svg" alt="" width="412" height="88">
      <img class="brand-logo brand-logo-dark" src="{root}assets/log-drishti-dark.svg" alt="" width="412" height="88">
      <img class="brand-logo brand-mark-light" src="{root}assets/log-drishti-mark.svg" alt="" width="98" height="88">
      <img class="brand-logo brand-mark-dark" src="{root}assets/log-drishti-mark-dark.svg" alt="" width="98" height="88">
    </a>
    <span class="top-divider"></span><span class="docs-label">Docs</span>
  </div>
  <div class="top-actions">
    <div class="search" role="search">
      <label class="sr-only" for="doc-search">Search documentation</label>
      <input id="doc-search" type="search" placeholder="Search documentation…" autocomplete="off" aria-controls="search-results" aria-expanded="false"><kbd> / </kbd>
      <div id="search-results" class="search-results" hidden></div>
    </div>
    <button id="theme-toggle" type="button" aria-label="Toggle light and dark theme">☾</button>
    <a class="github-link" href="{REPO}">GitHub ↗</a>
  </div>
</header>
<div class="layout">
  <nav id="sidebar" aria-label="Documentation">{navigation(page)}</nav>
  <main id="main" class="{'home' if index else ''}">
    {'<div class="breadcrumb">' + ESC(page["group"]) + ' / ' + ESC(page["title"]) + '</div>' if not index else hero(page)}
    {note}<article>{body}</article>
    <div class="pagination">{"".join(adjacent)}</div>
    <footer><span>LogDrishti · MIT license</span><a href="{REPO}/blob/main/{quote(page['source'], safe='/')}">View source on GitHub ↗</a></footer>
  </main>
  <aside class="toc" aria-label="On this page"><h2>On this page</h2>{toc}</aside>
</div>
</body>
</html>"""


class PageCheck(HTMLParser):
    def __init__(self):
        super().__init__()
        self.ids = set()
        self.links = []

    def handle_starttag(self, tag, attrs):
        attributes = dict(attrs)
        if "id" in attributes:
            if attributes["id"] in self.ids:
                raise ValueError(f"Duplicate ID: {attributes['id']}")
            self.ids.add(attributes["id"])
        for name in ("href", "src"):
            if name in attributes:
                self.links.append(attributes[name])


def validate_output():
    documents = {}
    for filename in OUT.rglob("*.html"):
        check = PageCheck()
        check.feed(filename.read_text(encoding="utf-8"))
        documents[filename.relative_to(OUT).as_posix()] = check
    for path, document in documents.items():
        for link in document.links:
            parsed = urlsplit(link)
            if parsed.scheme or parsed.netloc:
                continue
            target = posixpath.normpath(posixpath.join(posixpath.dirname(path), unquote(parsed.path))) if parsed.path else path
            if target.startswith("../") or not (OUT / target).is_file():
                raise ValueError(f"Broken local link: {path} -> {link}")
            if parsed.fragment and target in documents and unquote(parsed.fragment) not in documents[target].ids:
                raise ValueError(f"Broken anchor: {path} -> {link}")
    print(f"Validated {len(documents)} documentation pages and all local links/anchors.")


def main():
    if not shutil.which("pandoc"):
        raise SystemExit("Install Pandoc 3.x to build the docs.")
    if len(BY_SOURCE) != len(PAGES) or len({p['route'] for p in PAGES}) != len(PAGES):
        raise ValueError("Duplicate documentation source or route")
    # Only the dedicated generated directory is cleared; never publish the checkout.
    if OUT.exists():
        if not (OUT / ".logdrishti-docs").is_file():
            raise ValueError(f"Will not remove an unrecognized output directory: {OUT}")
        shutil.rmtree(OUT)
    (OUT / "assets").mkdir(parents=True)
    (OUT / ".logdrishti-docs").touch()
    (OUT / ".nojekyll").touch()
    for asset in ("docs.css", "docs.js"):
        shutil.copyfile(SITE / asset, OUT / "assets" / asset)
    subprocess.run([sys.executable, str(ROOT / "scripts" / "brand-assets.py"), "--check"], check=True)
    for asset in ("log-drishti.svg", "log-drishti-dark.svg", "log-drishti-mark.svg", "log-drishti-mark-dark.svg"):
        shutil.copyfile(BRAND / asset, OUT / "assets" / asset)
    search = []
    for page in PAGES:
        if not page["route"].endswith(".html") or posixpath.normpath(page["route"]) != page["route"] or page["route"].startswith(("/", "../")):
            raise ValueError(f"Invalid output route: {page['route']}")
        body, headings, source = render_markdown(page)
        target = OUT / page["route"]
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(layout(page, body, headings), encoding="utf-8")
        search.append(dict(title=page["title"], summary=page["summary"], route=page["route"], group=page["group"], text=source))
    (OUT / "assets" / "search-index.js").write_text(
        "window.logDrishtiDocsIndex = " + json.dumps(search, ensure_ascii=True) + ";\n",
        encoding="utf-8",
    )
    validate_output()


if __name__ == "__main__":
    main()
