#!/usr/bin/env python3
"""Build a 100% self-contained single-file HTML bundle of Write Then Publish (Local Mode)."""

from __future__ import annotations

import base64
import mimetypes
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "写了就发-四宫格实况独立版.html"


def data_uri(rel_path: str) -> str:
    path = ROOT / rel_path
    mime, _ = mimetypes.guess_type(str(path))
    if path.suffix.lower() == ".svg":
        mime = "image/svg+xml"
    elif path.suffix.lower() == ".webp":
        mime = "image/webp"
    mime = mime or "application/octet-stream"
    encoded = base64.b64encode(path.read_bytes()).decode("ascii")
    return f"data:{mime};base64,{encoded}"


def safe_inline_css(text: str) -> str:
    return re.sub(r"</(style)", r"\\3c /\1", text, flags=re.IGNORECASE)


def safe_inline_js(text: str) -> str:
    return re.sub(r"</(script)", r"<\\/\1", text, flags=re.IGNORECASE)


def build() -> Path:
    html = (ROOT / "index.html").read_text(encoding="utf-8")

    # 1. Replace small UI image assets referenced in HTML with data URIs so the file works anywhere
    asset_map = {
        "ui-assets/obsidian-entry-framed-v2.png": data_uri("ui-assets/obsidian-entry-framed-v2.png"),
        "home-assets/logo.svg": data_uri("home-assets/logo.svg"),
        "home-assets/verified.svg": data_uri("home-assets/verified.svg"),
    }
    for rel, uri in asset_map.items():
        html = html.replace(f'src="{rel}"', f'src="{uri}"')
        html = html.replace(f'href="{rel}"', f'href="{uri}"')

    # Make "← 返回首页" harmlessly stay in workspace when used as a standalone single file
    html = html.replace('<a href="home.html">← 返回首页</a>', '<span style="font-weight:700;color:var(--ink)">写了就发 · 本地独立版（四宫格实况 + TXT 展示卡）</span>')

    # 2. Inline stylesheets
    css_files = [
        "src/styles.css",
        "src/toolbar-layout.css",
        "src/card-writing.css",
        "src/workspace-layout.css",
        "src/site-shell.css",
    ]
    for css_rel in css_files:
        css_content = safe_inline_css((ROOT / css_rel).read_text(encoding="utf-8"))
        pattern = re.compile(rf'<link\s+rel="stylesheet"\s+href="{re.escape(css_rel)}(?:\?[^"]*)?"\s*/?>')
        html, count = pattern.subn(lambda _: f"<style>/* {css_rel} */\n{css_content}\n</style>", html, count=1)
        if count != 1:
            raise RuntimeError(f"Failed to inline stylesheet: {css_rel}")

    # Force direct workspace + local deployment mode on open
    html = re.sub(
        r"<script>\(\(\)=>\{const p=new URLSearchParams.*?</script>",
        '<script>window.WRITE_THEN_PUBLISH_LOCAL_MODE=true;document.documentElement.dataset.writeThenPublishLocalMode="true";document.documentElement.dataset.siteView="workspace";try{if(!localStorage.getItem("writeThenPublishOnboarding.v1"))localStorage.setItem("writeThenPublishOnboarding.v1","completed");}catch(e){}</script>',
        html,
        count=1,
        flags=re.DOTALL,
    )

    # 3. Prepare JS files (patch guide image paths in app.js & home.css in site-shell.js so zero external local files are requested)
    app_js = (ROOT / "src/app.js").read_text(encoding="utf-8")
    app_js = app_js.replace(
        'const GUIDE_STATIC_IMAGE_SRC = "docs/guide-assets/guide-static-image.jpg";',
        f'const GUIDE_STATIC_IMAGE_SRC = "{data_uri("docs/guide-assets/guide-static-image.jpg")}";',
    )
    app_js = app_js.replace(
        'const GUIDE_LIVE_POSTER_SRC = "docs/guide-assets/guide-live-poster.jpg";',
        f'const GUIDE_LIVE_POSTER_SRC = "{data_uri("docs/guide-assets/guide-live-poster.jpg")}";',
    )
    # In standalone single-file mode, if user has no saved draft yet, start directly in a fresh editable blank draft
    app_js = app_js.replace(
        'state.currentProjectId = store.activeId || store.projects[0]?.id || GUIDE_CARDS_PROJECT_ID;',
        'if (!store.projects.length) { const initialBlank = createProject(blankFormState()); store.projects.unshift(initialBlank); store.activeId = initialBlank.id; } state.currentProjectId = store.activeId || store.projects[0]?.id || GUIDE_CARDS_PROJECT_ID;',
    )

    site_shell_js = (ROOT / "src/site-shell.js").read_text(encoding="utf-8")
    home_css = safe_inline_css((ROOT / "src/home.css").read_text(encoding="utf-8"))
    site_shell_js = site_shell_js.replace(
        "const style=document.createElement('link');\n  style.rel='stylesheet';style.href='src/home.css?v=20261201-account-avatar';",
        f"const style=document.createElement('style');\n  style.textContent={home_css!r};",
    )

    # Replace bottom script block in index.html with inlined scripts in exact execution order
    tail_start = html.index('<script src="src/vendor/jszip.min.js')
    tail_end = html.rindex("</body>")

    ordered_scripts = [
        ("src/vendor/jszip.min.js", (ROOT / "src/vendor/jszip.min.js").read_text(encoding="utf-8")),
        ("src/vendor/mp4box.all.min.js", (ROOT / "src/vendor/mp4box.all.min.js").read_text(encoding="utf-8")),
        ("src/vendor/mp4muxer.js", (ROOT / "src/vendor/mp4muxer.js").read_text(encoding="utf-8")),
        ("src/live-photo-browser.js", (ROOT / "src/live-photo-browser.js").read_text(encoding="utf-8")),
        ("src/vendor/lucide.min.js", (ROOT / "src/vendor/lucide.min.js").read_text(encoding="utf-8")),
        (
            "local-mode-init",
            'window.WRITE_THEN_PUBLISH_LOCAL_MODE = true;\n'
            'document.documentElement.dataset.writeThenPublishLocalMode = "true";\n'
            'document.body.classList.add("local-deployment");\n'
            'document.title = "写了就发（独立单文件版）";\n',
        ),
        ("src/site-shell.js", site_shell_js),
        ("src/app.js", app_js),
        ("src/toolbar-layout.js", (ROOT / "src/toolbar-layout.js").read_text(encoding="utf-8")),
        ("src/avatar-upload.js", (ROOT / "src/avatar-upload.js").read_text(encoding="utf-8")),
        ("src/card-writing.js", (ROOT / "src/card-writing.js").read_text(encoding="utf-8")),
        ("src/workspace-layout.js", (ROOT / "src/workspace-layout.js").read_text(encoding="utf-8")),
    ]

    inlined_blocks = [
        '    <script src="https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js" async></script>'
    ]
    for label, code in ordered_scripts:
        inlined_blocks.append(f"    <script>/* {label} */\n{safe_inline_js(code)}\n    </script>")

    bundled_html = html[:tail_start] + "\n".join(inlined_blocks) + "\n  " + html[tail_end:]
    OUTPUT.write_text(bundled_html, encoding="utf-8")
    return OUTPUT


if __name__ == "__main__":
    out = build()
    print(f"Built standalone HTML: {out} ({out.stat().st_size / 1024 / 1024:.2f} MB)")
