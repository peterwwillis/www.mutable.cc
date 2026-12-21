#!/usr/bin/env python3
"""Local browser editor for content/blog.

Run `make edit`, then open http://127.0.0.1:8001/editor/.
It binds to loopback only. There are no accounts and no outside requests.

Saving writes content/blog/<slug>.md with the same parser the build uses,
rebuilds _site, and the preview pane shows the real built page.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import threading
import traceback
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent))

import build  # noqa: E402  (needs the path above)

ROOT = build.ROOT
EDITOR_DIR = ROOT / "editor"
BLOG_DIR = build.CONTENT / "blog"
# The editor builds its own copy of the site there. It includes drafts, so the
# preview pane can show a post before it is published. It also rebuilds the
# public _site/ so `make serve` shows saved posts, but without drafts.
OUTPUT = ROOT / "_site-editor"
PUBLIC_OUTPUT = ROOT / "_site"

HOST = "127.0.0.1"
PORT = 8001
MAX_BODY = 2 * 1024 * 1024
SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{0,79}$")
TEXT_FIELDS = ("summary", "music", "youtube_id", "youtube_title")
TAG_FIELD = "tags"
BUILD_LOCK = threading.Lock()

CONTENT_TYPES = {
    ".css": "text/css; charset=utf-8",
    ".gif": "image/gif",
    ".html": "text/html; charset=utf-8",
    ".ico": "image/x-icon",
    ".jpeg": "image/jpeg",
    ".jpg": "image/jpeg",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".ttf": "font/ttf",
    ".txt": "text/plain; charset=utf-8",
    ".webp": "image/webp",
    ".woff": "font/woff",
    ".woff2": "font/woff2",
    ".xml": "application/xml; charset=utf-8",
}


# --------------------------------------------------------------------------
# Files
# --------------------------------------------------------------------------


def rebuild() -> None:
    with BUILD_LOCK:
        build.build_site(PUBLIC_OUTPUT)
        build.build_site(OUTPUT, include_drafts=True)


def post_path(slug: str) -> Path:
    if not SLUG.match(slug or ""):
        raise build.BuildError(f"bad post name: {slug!r}")
    return BLOG_DIR / f"{slug}.md"


def slugify(title: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    slug = re.sub(r"-{2,}", "-", slug)
    return slug[:80] or "post"


def dump_value(value) -> str:
    """One front-matter value, quoted only when the parser needs it."""
    text = " ".join(str(value or "").split())
    if not text:
        return ""
    if text[0] in "[\"'" or text.lower() in ("true", "false"):
        return '"' + text + '"'
    return text


def split_tags(value) -> list[str]:
    """Accept "a, b" or a list, and return clean tag names."""
    if isinstance(value, list):
        raw = value
    else:
        raw = str(value or "").replace(",", " ").split()
    return build.clean_tags(raw)


def dump_document(fields: dict, body: str) -> str:
    lines = ["---", f"title: {dump_value(fields['title'])}"]
    lines.append(f"date: {dump_value(fields['date'])}")
    for key in TEXT_FIELDS:
        value = dump_value(fields.get(key))
        if value:
            lines.append(f"{key}: {value}")
    tags = split_tags(fields.get(TAG_FIELD))
    if tags:
        lines.append(f"{TAG_FIELD}: [{', '.join(tags)}]")
    if fields.get("draft"):
        lines.append("draft: true")
    lines.append("---")
    header = "\n".join(lines) + "\n"
    return header + "\n" + body.strip() + "\n"


def read_post(slug: str) -> dict:
    path = post_path(slug)
    if not path.is_file():
        raise build.BuildError(f"no such post: {slug}")
    meta, body = build.read_document(path, build.POST_KEYS)
    return {
        "slug": slug,
        "title": meta.get("title") or "",
        "date": str(meta.get("date") or ""),
        "summary": meta.get("summary") or "",
        TAG_FIELD: ", ".join(meta.get(TAG_FIELD) or []),
        "music": meta.get("music") or "",
        "youtube_id": meta.get("youtube_id") or "",
        "youtube_title": meta.get("youtube_title") or "",
        "draft": bool(meta.get("draft")),
        "body": body,
    }


def list_posts() -> list[dict]:
    posts = []
    for path in sorted(BLOG_DIR.glob("*.md")):
        if path.name == "index.md":
            continue
        meta, _ = build.read_document(path, build.POST_KEYS)
        posts.append(
            {
                "slug": path.stem,
                "title": meta.get("title") or path.stem,
                "date": str(meta.get("date") or ""),
                "draft": bool(meta.get("draft")),
            }
        )
    posts.sort(key=lambda post: post["date"], reverse=True)
    return posts


def save_post(payload: dict) -> dict:
    slug = str(payload.get("slug") or "")
    path = post_path(slug)

    title = " ".join(str(payload.get("title") or "").split())
    if not title:
        raise build.BuildError("title is required")
    raw_date = str(payload.get("date") or "").strip()
    build.parse_date(raw_date, f"content/blog/{slug}.md")

    fields = {"title": title, "date": raw_date, "draft": bool(payload.get("draft"))}
    fields[TAG_FIELD] = split_tags(payload.get(TAG_FIELD))
    for key in TEXT_FIELDS:
        fields[key] = payload.get(key) or ""

    text = dump_document(fields, str(payload.get("body") or ""))
    # Check it the same way the build will, before touching the file.
    build.parse_document(text, f"content/blog/{slug}.md", build.POST_KEYS)

    previous = path.read_text(encoding="utf-8") if path.exists() else None
    path.write_text(text, encoding="utf-8")
    try:
        rebuild()
    except Exception:
        if previous is None:
            path.unlink()
        else:
            path.write_text(previous, encoding="utf-8")
        rebuild()
        raise

    return {"ok": True, "slug": slug, "url": f"/blog/{slug}/"}


def new_post(title: str) -> dict:
    title = " ".join(str(title or "").split())
    if not title:
        raise build.BuildError("title is required")
    slug = slugify(title)
    if post_path(slug).exists():
        raise build.BuildError(f"a post already uses the name {slug!r}")
    save_post(
        {
            "slug": slug,
            "title": title,
            "date": date.today().isoformat(),
            "draft": True,
            "body": "",
        }
    )
    return {"ok": True, "slug": slug}


# --------------------------------------------------------------------------
# HTTP
# --------------------------------------------------------------------------


class Handler(BaseHTTPRequestHandler):
    server_version = "mutable-editor/1.0"

    def log_message(self, fmt: str, *args) -> None:
        sys.stderr.write("%s %s\n" % (self.address_string(), fmt % args))

    # -- helpers ----------------------------------------------------------

    def _loopback_only(self) -> bool:
        client = self.client_address[0]
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0].lower()
        if client not in ("127.0.0.1", "::1") or host not in ("127.0.0.1", "localhost"):
            self.send_error(403, "local access only")
            return False
        return True

    def _json(self, payload: dict, status: int = 200) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_file(self, base: Path, relative: str) -> None:
        base = base.resolve()
        target = (base / relative).resolve()
        if base != target and base not in target.parents:
            self.send_error(404)
            return
        if target.is_dir():
            target = target / "index.html"
        if not target.is_file():
            self.send_error(404)
            return
        data = target.read_bytes()
        self.send_response(200)
        self.send_header(
            "Content-Type",
            CONTENT_TYPES.get(target.suffix.lower(), "application/octet-stream"),
        )
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length") or 0)
        if length > MAX_BODY:
            raise build.BuildError("request body is too large")
        if length == 0:
            return {}
        try:
            data = json.loads(self.rfile.read(length))
        except json.JSONDecodeError:
            raise build.BuildError("request body is not JSON") from None
        if not isinstance(data, dict):
            raise build.BuildError("request body must be an object")
        return data

    # -- routes -----------------------------------------------------------

    def do_GET(self) -> None:
        if not self._loopback_only():
            return
        path = urlparse(self.path).path
        try:
            if path == "/api/posts":
                self._json({"posts": list_posts()})
            elif path.startswith("/api/post/"):
                slug = unquote(path[len("/api/post/"):]).strip("/")
                self._json(read_post(slug))
            elif path.startswith("/editor/"):
                self._send_file(EDITOR_DIR, unquote(path[len("/editor/"):]))
            elif path in ("/", ""):
                self.send_response(302)
                self.send_header("Location", "/editor/")
                self.send_header("Content-Length", "0")
                self.end_headers()
            else:
                self._send_file(OUTPUT, unquote(path).lstrip("/"))
        except build.BuildError as error:
            self._json({"error": str(error)}, status=400)
        except Exception:
            traceback.print_exc()
            self._json({"error": "internal error; see the terminal"}, status=500)

    def do_POST(self) -> None:
        if not self._loopback_only():
            return
        path = urlparse(self.path).path
        try:
            payload = self._read_json()
            if path == "/api/save":
                self._json(save_post(payload))
            elif path == "/api/new":
                self._json(new_post(payload.get("title", "")))
            elif path == "/api/rebuild":
                rebuild()
                self._json({"ok": True})
            else:
                self.send_error(404)
        except build.BuildError as error:
            self._json({"error": str(error)}, status=400)
        except Exception:
            traceback.print_exc()
            self._json({"error": "internal error; see the terminal"}, status=500)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Local blog editor.")
    parser.add_argument("--port", type=int, default=PORT)
    args = parser.parse_args(argv)

    try:
        rebuild()
    except build.BuildError as error:
        print(f"warning: build failed: {error}")
        print("warning: the preview stays as it was until you save a valid post")

    try:
        server = ThreadingHTTPServer((HOST, args.port), Handler)
    except OSError as error:
        print(f"error: cannot listen on {HOST}:{args.port}: {error}")
        print("hint: something else may hold the port; try 'make edit EDIT_PORT=8002'")
        return 1

    print(f"Editing at http://{HOST}:{args.port}/editor/  (Ctrl+C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print()
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
