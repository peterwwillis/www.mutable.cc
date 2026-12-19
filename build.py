#!/usr/bin/env python3
"""Build mutable.cc from the markdown files in content/.

Everything is driven by files you write:

  content/index.md              -> /
  content/about.md              -> /about/
  content/blog/<name>.md        -> /blog/<name>/   (plus /blog/ index)
  content/projects/index.md     -> /projects/
  content/projects/<name>.md    -> /projects/<name>/ (listed on /projects/)
  content/knowledge/<name>.md   -> /knowledge/<name>/

Output goes to _site/. Run with `make build`, or `python3 build.py`.
"""

from __future__ import annotations

import argparse
import re
import shutil
import sys
import urllib.request
from datetime import date, datetime, timezone
from html import escape, unescape
from html.parser import HTMLParser
from pathlib import Path

from jinja2 import Environment, FileSystemLoader, StrictUndefined, select_autoescape
from markdown_it import MarkdownIt
from markupsafe import Markup

ROOT = Path(__file__).resolve().parent
CONTENT = ROOT / "content"
TEMPLATES = ROOT / "templates"
STATIC = ROOT / "static"

SITE = {
    "title": "mutable.cc",
    "url": "https://www.mutable.cc",
    "author": "mutable.cc",
    "description": "Writing, software, photography, and resume.",
    "since": 2022,
}

# Menu order. The text is what shows in the sidebar box.
NAV = [
    ("/", "Welcome"),
    ("/about/", "About"),
    ("/cv/", "CV"),
    ("/projects/", "Projects"),
    ("/knowledge/", "Knowledge"),
    ("/blog/", "Blog"),
    ("/contact/", "Contact"),
]

# Projects are grouped by section, then by this order of groups.
PROJECT_SECTIONS = [
    {"key": "programming", "title": "Programming", "show_groups": True},
    {"key": "hobbies", "title": "Hobbies / DIY", "show_groups": False},
]
SECTION_KEYS = [section["key"] for section in PROJECT_SECTIONS]
PROJECT_GROUP_ORDER = ["Shell", "Python", "Go", "Perl", "C", "Helm", "Other"]

CV_URL = (
    "https://raw.githubusercontent.com/peterwwillis/peterwwillis.github.io"
    "/main/index.html"
)
CV_DEST = CONTENT / "cv" / "cv.html"

# The AI subscription picker is a standalone page, copied from the
# calculate-ai-cost repo into wizard/. The build puts it beside the project
# page as wizard.html. Its own styles and scripts stay out of the site theme.
WIZARD_SRC = ROOT / "wizard"
WIZARD_URL = "/projects/calculate-ai-cost/"
WIZARD_ASSETS = ("app.js", "data.js", "style.css")
ASSET_LINK = re.compile(r'(href|src)="([^"]*)"')

WORDS_PER_MINUTE = 238

PAGE_KEYS = {"title", "show_heading", "include", "draft"}
POST_KEYS = {
    "title",
    "date",
    "summary",
    "tags",
    "draft",
    "music",
    "youtube_id",
    "youtube_title",
}
PROJECT_KEYS = {
    "title",
    "url",
    "summary",
    "section",
    "group",
    "status",
    "tags",
    "draft",
}


class BuildError(Exception):
    pass


def fail(where: Path | str, message: str) -> None:
    raise BuildError(f"{where}: {message}")


# --------------------------------------------------------------------------
# Front matter
# --------------------------------------------------------------------------


def _unquote(value: str) -> str:
    if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
        return value[1:-1]
    return value


def _value(raw: str):
    raw = raw.strip()
    if raw == "":
        return None
    if raw.startswith("[") and raw.endswith("]"):
        inner = raw[1:-1].strip()
        if not inner:
            return []
        return [_unquote(part.strip()) for part in inner.split(",")]
    if raw.lower() in ("true", "false"):
        return raw.lower() == "true"
    return _unquote(raw)


def parse_document(
    text: str, where: Path | str, allowed: set[str]
) -> tuple[dict, str]:
    """Split markdown text into (front matter, body)."""
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        fail(where, "missing front matter: the first line must be '---'")
    end = None
    for index, line in enumerate(lines[1:], start=1):
        if line.strip() == "---":
            end = index
            break
    if end is None:
        fail(where, "front matter is not closed: add a second '---' line")

    meta: dict = {}
    for offset, line in enumerate(lines[1:end], start=2):
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if line[:1].isspace():
            fail(where, f"line {offset}: indented values are not supported")
        if ":" not in line:
            fail(where, f"line {offset}: expected 'key: value', got {line!r}")
        key, raw = line.split(":", 1)
        key = key.strip()
        if key not in allowed:
            fail(
                where,
                f"line {offset}: unknown key '{key}'. Allowed: "
                + ", ".join(sorted(allowed)),
            )
        meta[key] = _value(raw)

    body = "\n".join(lines[end + 1:]).strip()
    return meta, body + "\n" if body else ""


def read_document(path: Path, allowed: set[str]) -> tuple[dict, str]:
    return parse_document(path.read_text(encoding="utf-8"), path, allowed)


# --------------------------------------------------------------------------
# Markdown
# --------------------------------------------------------------------------


# CommonMark, the same rules the browser editor (Vditor/Lute) uses. That way
# nested lists and loose items look the same while editing and after a build.
MARKDOWN = (
    MarkdownIt("commonmark", {"html": True}).enable("table").enable("strikethrough")
)

HEADING = re.compile(r"<h([2-4])>(.*?)</h\1>", re.S)


def add_heading_ids(fragment: str) -> str:
    """Give markdown headings an id so they can be linked to."""
    seen: dict[str, int] = {}

    def replace(match: re.Match) -> str:
        level, inner = match.group(1), match.group(2)
        slug = anchor(plain_text(inner))
        if not slug:
            return match.group(0)
        if slug in seen:
            seen[slug] += 1
            slug = f"{slug}-{seen[slug]}"
        else:
            seen[slug] = 0
        return f'<h{level} id="{slug}">{inner}</h{level}>'

    return HEADING.sub(replace, fragment)


def markdown_to_html(text: str) -> str:
    return add_heading_ids(MARKDOWN.render(text))


def plain_text(fragment: str) -> str:
    without_tags = re.sub(r"<[^>]+>", " ", fragment)
    return unescape(without_tags)


def word_count(fragment: str) -> int:
    return len(re.findall(r"\w+", plain_text(fragment)))


def reading_minutes(fragment: str) -> int:
    return max(1, round(word_count(fragment) / WORDS_PER_MINUTE))


def clean_summary(value: str) -> str:
    """Summaries are plain text: drop any inline html and tidy the spaces."""
    text = unescape(re.sub(r"<[^>]+>", "", str(value)))
    return " ".join(text.split())


def first_paragraph(fragment: str, limit: int = 220) -> str:
    match = re.search(r"<p>(.*?)</p>", fragment, re.S)
    text = plain_text(match.group(1)) if match else plain_text(fragment)
    text = " ".join(text.split())
    if len(text) > limit:
        text = text[: limit - 1].rstrip() + "\u2026"
    return text


# --------------------------------------------------------------------------
# Content loading
# --------------------------------------------------------------------------


def parse_date(value, where: Path) -> date:
    if not value:
        fail(where, "missing 'date' in front matter (format: YYYY-MM-DD)")
    try:
        return datetime.strptime(str(value), "%Y-%m-%d").date()
    except ValueError:
        fail(where, f"bad date {value!r}; use YYYY-MM-DD")


def clean_tags(value) -> list[str]:
    """Tags are short lowercase words, with no repeats and no empty entries."""
    tags: list[str] = []
    for raw in value or []:
        tag = str(raw).strip().lower()
        if tag and tag not in tags:
            tags.append(tag)
    return tags


def collect_tags(items: list[dict]) -> list[dict]:
    """Count each tag across the items. Most used tags come first."""
    counts: dict[str, int] = {}
    for item in items:
        for tag in item["tags"]:
            counts[tag] = counts.get(tag, 0) + 1
    return [
        {"name": name, "count": count}
        for name, count in sorted(counts.items(), key=lambda pair: (-pair[1], pair[0]))
    ]


def make_page(path: Path, url: str, kind: str) -> dict:
    meta, body = read_document(path, allowed_keys(kind))
    title = meta.get("title")
    if not title:
        fail(path, "missing 'title' in front matter")

    body_html = markdown_to_html(body)
    if meta.get("include"):
        include_path = CONTENT / str(meta["include"])
        if not include_path.is_file():
            fail(path, f"include file not found: {include_path}")
        # The included file goes above the page body (the CV uses this).
        body_html = include_path.read_text(encoding="utf-8") + "\n" + body_html

    return {
        "kind": kind,
        "source": path,
        "url": url,
        "title": title,
        "heading": title if meta.get("show_heading", True) else "",
        "date": meta.get("date"),
        "draft": bool(meta.get("draft")),
        "body": Markup(body_html),
        "words": word_count(body_html),
        "reading": reading_minutes(body_html),
        "summary": clean_summary(meta["summary"])
        if meta.get("summary")
        else first_paragraph(body_html),
        "tags": clean_tags(meta.get("tags")),
        "music": meta.get("music"),
        "youtube_id": meta.get("youtube_id"),
        "youtube_title": meta.get("youtube_title"),
        "project_url": meta.get("url"),
        "section": meta.get("section"),
        "group": meta.get("group"),
        "status": meta.get("status"),
    }


def allowed_keys(kind: str) -> set[str]:
    if kind == "post":
        return POST_KEYS
    if kind == "project":
        return PROJECT_KEYS
    return PAGE_KEYS


def load_markdown_dir(directory: Path) -> list[Path]:
    """List the markdown files in one content directory, and nothing else."""
    for child in sorted(directory.iterdir()):
        if child.name.startswith("."):
            continue  # editor swap files, .DS_Store, and the like
        if child.is_dir():
            fail(child, f"no subdirectories here; put .md files in {directory.name}/")
        if child.suffix != ".md":
            fail(child, "only .md files belong in content/")
    return [path for path in sorted(directory.glob("*.md")) if not path.name.startswith(".")]


def blank_page(url: str, title: str) -> dict:
    """A page that exists only to host a generated listing."""
    return {
        "kind": "page",
        "source": f"generated:{url}",
        "url": url,
        "title": title,
        "heading": title,
        "date": None,
        "draft": False,
        "body": Markup(""),
        "words": 0,
        "reading": 1,
        "summary": "",
        "tags": [],
        "music": None,
        "youtube_id": None,
        "youtube_title": None,
        "project_url": None,
        "section": None,
        "group": None,
        "status": None,
    }


def load_site() -> tuple[list[dict], list[dict], list[dict]]:
    pages: list[dict] = []
    posts: list[dict] = []
    projects: list[dict] = []

    known_dirs = {"blog", "projects", "knowledge", "cv"}

    for path in sorted(CONTENT.glob("*.md")):
        url = "/" if path.stem == "index" else f"/{path.stem}/"
        pages.append(make_page(path, url, "page"))

    blog_dir = CONTENT / "blog"
    if blog_dir.is_dir():
        blog_index = blog_dir / "index.md"
        if blog_index.is_file():
            pages.append(make_page(blog_index, "/blog/", "page"))
        else:
            pages.append(blank_page("/blog/", "Blog"))
        for path in load_markdown_dir(blog_dir):
            if path.name == "index.md":
                continue
            post = make_page(path, f"/blog/{path.stem}/", "post")
            post["date"] = parse_date(post["date"], path)
            posts.append(post)
    else:
        pages.append(blank_page("/blog/", "Blog"))

    if (CONTENT / "knowledge").is_dir():
        for path in load_markdown_dir(CONTENT / "knowledge"):
            url = "/knowledge/" if path.stem == "index" else f"/knowledge/{path.stem}/"
            pages.append(make_page(path, url, "page"))

    if (CONTENT / "projects").is_dir():
        index = CONTENT / "projects" / "index.md"
        if index.is_file():
            pages.append(make_page(index, "/projects/", "page"))
        for path in load_markdown_dir(CONTENT / "projects"):
            if path.name == "index.md":
                continue
            project = make_page(path, f"/projects/{path.stem}/", "project")
            if project["section"] not in SECTION_KEYS:
                fail(
                    path,
                    "missing or unknown 'section'. Allowed: "
                    + ", ".join(SECTION_KEYS),
                )
            if not project["group"] and shows_groups(project["section"]):
                fail(path, "missing 'group' (for example: Shell, Python, Helm)")
            projects.append(project)

    for child in sorted(CONTENT.iterdir()):
        if child.name.startswith("."):
            continue
        if child.is_file() and child.suffix != ".md":
            fail(child, "unexpected file in content/ (only .md files belong here)")
        if child.is_dir() and child.name not in known_dirs:
            fail(child, "unexpected directory in content/; see build.py for known ones")

    posts.sort(key=lambda post: (post["date"], post["title"]), reverse=True)

    seen: dict[str, Path] = {}
    for item in pages + posts + projects:
        if item["url"] in seen:
            fail(
                item["source"],
                f"duplicate URL {item['url']} (also used by {seen[item['url']]})",
            )
        seen[item["url"]] = item["source"]

    return (
        [page for page in pages if not page["draft"]],
        [post for post in posts if not post["draft"]],
        [project for project in projects if not project["draft"]],
    )


# --------------------------------------------------------------------------
# Rendering
# --------------------------------------------------------------------------


def anchor(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def shows_groups(section_key: str) -> bool:
    for section in PROJECT_SECTIONS:
        if section["key"] == section_key:
            return bool(section["show_groups"])
    return True


def group_projects(projects: list[dict]) -> list[dict]:
    sections = []
    for config in PROJECT_SECTIONS:
        key = config["key"]
        title = config["title"]
        show_groups = bool(config["show_groups"])
        groups: dict[str, list[dict]] = {}
        for project in projects:
            if project["section"] != key:
                continue
            bucket = str(project["group"]) if show_groups else ""
            groups.setdefault(bucket, []).append(project)
        if show_groups:
            order = {name: index for index, name in enumerate(PROJECT_GROUP_ORDER)}
            names = sorted(groups, key=lambda name: (order.get(name, 99), name))
        else:
            names = sorted(groups)
        sections.append(
            {
                "key": key,
                "title": title,
                "anchor": anchor(key),
                "show_groups": show_groups,
                "groups": [
                    {
                        "name": name,
                        "anchor": f"{anchor(key)}-{anchor(name)}",
                        "projects": sorted(
                            groups[name], key=lambda item: item["title"].lower()
                        ),
                    }
                    for name in names
                ],
            }
        )
    return [section for section in sections if section["groups"]]


def nav_items(url: str) -> list[dict]:
    items = []
    for href, title in NAV:
        if href == "/":
            active = url == "/"
        else:
            active = url == href or url.startswith(href)
        items.append({"href": href, "title": title, "active": active})
    return items


def output_path(output: Path, url: str) -> Path:
    if url.endswith("/"):
        return output / url.strip("/") / "index.html"
    return output / url.lstrip("/")


def write_file(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def render(env: Environment, template: str, context: dict) -> str:
    return env.get_template(template).render(**context)


def copy_wizard(output: Path) -> None:
    """Copy the standalone wizard to /projects/calculate-ai-cost/wizard.html."""
    if not WIZARD_SRC.is_dir():
        fail(WIZARD_SRC, "missing wizard/ directory")
    dest = output / "projects" / "calculate-ai-cost"
    dest.mkdir(parents=True, exist_ok=True)
    for name in WIZARD_ASSETS:
        source = WIZARD_SRC / name
        if not source.is_file():
            fail(source, "missing wizard file")
        shutil.copyfile(source, dest / name)

    def absolute_link(match: re.Match) -> str:
        attr, value = match.group(1), match.group(2)
        if value.startswith(("/", "#")) or "://" in value or value.startswith("mailto:"):
            return match.group(0)
        return f'{attr}="{WIZARD_URL}{value}"'

    page = (WIZARD_SRC / "index.html").read_text(encoding="utf-8")
    write_file(dest / "wizard.html", ASSET_LINK.sub(absolute_link, page))


def build_site(output: Path) -> None:
    pages, posts, projects = load_site()
    env = Environment(
        loader=FileSystemLoader(str(TEMPLATES)),
        autoescape=select_autoescape(["html", "xml"]),
        undefined=StrictUndefined,
        trim_blocks=True,
        lstrip_blocks=True,
    )
    sections = group_projects(projects)
    year = datetime.now(timezone.utc).year

    if output.exists():
        shutil.rmtree(output)
    output.mkdir(parents=True)

    def base_context(url: str, title: str) -> dict:
        return {
            "site": SITE,
            "nav": nav_items(url),
            "doc_title": SITE["title"] if url == "/" else f"{title} — {SITE['title']}",
            "year": year,
            "copyright": f"{SITE['since']}–{year}"
            if year > SITE["since"]
            else str(SITE["since"]),
        }

    templates_for = {
        "/blog/": "blog-index.html",
        "/projects/": "projects.html",
    }
    for page in pages:
        template = templates_for.get(page["url"], "page.html")
        context = base_context(page["url"], page["title"])
        context.update(
            page=page,
            heading=page["heading"],
            body=page["body"],
            posts=posts,
            latest_posts=posts[:5] if page["url"] == "/" else [],
            project_sections=sections,
            project_tags=collect_tags(projects),
            post_tags=collect_tags(posts),
            projects=projects,
        )
        write_file(output_path(output, page["url"]), render(env, template, context))

    for post in posts:
        context = base_context(post["url"], post["title"])
        context.update(
            page=post, heading=post["heading"], body=post["body"], posts=posts
        )
        write_file(output_path(output, post["url"]), render(env, "post.html", context))

    for project in projects:
        context = base_context(project["url"], project["title"])
        context.update(page=project, heading=project["heading"], body=project["body"])
        write_file(
            output_path(output, project["url"]), render(env, "project.html", context)
        )

    if STATIC.is_dir():
        shutil.copytree(STATIC, output / "static")

    copy_wizard(output)

    if posts:
        feed_posts = [
            {
                "title": post["title"],
                "url": post["url"],
                "date": post["date"],
                "summary": Markup(escape(str(post["summary"]))),
                "content": Markup(escape(str(post["body"]))),
            }
            for post in posts
        ]
        feed = render(
            env,
            "feed.xml",
            {
                "site": SITE,
                "feed_posts": feed_posts,
                "updated": posts[0]["date"].isoformat() + "T00:00:00Z",
            },
        )
        write_file(output / "feed.xml", feed)

    sitemap_urls = [SITE["url"] + page["url"] for page in pages + posts + projects]
    sitemap = render(env, "sitemap.xml", {"urls": sitemap_urls})
    write_file(output / "sitemap.xml", sitemap)

    context = base_context("/404.html", "Page not found")
    write_file(
        output / "404.html",
        render(env, "404.html", context),
    )
    (output / ".nojekyll").write_text("", encoding="utf-8")

    print(
        f"Built {len(pages)} pages, {len(posts)} posts, "
        f"{len(projects)} projects into {output}"
    )


# --------------------------------------------------------------------------
# Output check
# --------------------------------------------------------------------------

VOID_ELEMENTS = {
    "area",
    "base",
    "br",
    "col",
    "embed",
    "hr",
    "img",
    "input",
    "link",
    "meta",
    "param",
    "source",
    "track",
    "wbr",
}


class TagBalance(HTMLParser):
    """Report tags that close in the wrong order or never close."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.stack: list[str] = []
        self.errors: list[str] = []

    def handle_starttag(self, tag: str, attrs) -> None:
        if tag not in VOID_ELEMENTS:
            self.stack.append(tag)

    def handle_endtag(self, tag: str) -> None:
        if tag in VOID_ELEMENTS:
            return
        if not self.stack:
            self.errors.append(f"unexpected </{tag}>")
        elif self.stack[-1] == tag:
            self.stack.pop()
        else:
            self.errors.append(f"</{tag}> closes <{self.stack[-1]}>")
            if tag in self.stack:
                while self.stack and self.stack.pop() != tag:
                    continue


def check_output(output: Path) -> tuple[list[str], list[str]]:
    """Check tag balance and local links. Returns (errors, warnings)."""
    errors: list[str] = []
    warnings: list[str] = []

    for path in sorted(output.rglob("*.html")):
        name = path.relative_to(output)
        text = path.read_text(encoding="utf-8")

        balance = TagBalance()
        balance.feed(text)
        for error in balance.errors:
            errors.append(f"{name}: {error}")
        if balance.stack:
            errors.append(f"{name}: unclosed <{balance.stack[-1]}>")

        for value in re.findall(r'(?:href|src)="([^"]+)"', text):
            if value.startswith(("//", "#", "mailto:")) or "://" in value:
                continue
            if " " in value:
                warnings.append(f"{name}: not a URL: {value[:60]}")
                continue
            if not value.startswith("/"):
                errors.append(f"{name}: relative link {value!r} (use /path/)")
                continue
            target = output / value.lstrip("/")
            if value.endswith("/") or target.is_dir():
                target = target / "index.html"
            if not target.exists():
                errors.append(f"{name}: missing {value}")

    return errors, warnings


# --------------------------------------------------------------------------
# CV refresh
# --------------------------------------------------------------------------


def pull_cv() -> None:
    """Fetch the CV page and keep only its body, for content/cv/cv.html."""
    print(f"Fetching {CV_URL}")
    with urllib.request.urlopen(CV_URL, timeout=30) as response:
        document = response.read().decode("utf-8")

    match = re.search(r"<body[^>]*>(.*)</body>", document, re.S)
    if not match:
        fail(CV_URL, "no <body> found in the fetched page")
    fragment = match.group(1)

    # Drop generator notes that should not appear on a public page.
    fragment = re.sub(r"<!--.*?-->", "", fragment, flags=re.S)
    fragment = re.sub(
        r"<blockquote>\s*<p><strong>Not included in generated resumes</strong>"
        r".*?</blockquote>",
        "",
        fragment,
        flags=re.S,
    )
    fragment = fragment.strip() + "\n"
    if "<h1" not in fragment:
        fail(CV_URL, "fetched page has no heading; refusing to overwrite the CV")

    CV_DEST.parent.mkdir(parents=True, exist_ok=True)
    CV_DEST.write_text(
        "<!-- Pulled from "
        + CV_URL
        + " by 'make cv-pull'. Do not edit by hand. -->\n"
        + fragment,
        encoding="utf-8",
    )
    print(f"Wrote {CV_DEST}")


# --------------------------------------------------------------------------
# Entry point
# --------------------------------------------------------------------------


def main() -> int:
    parser = argparse.ArgumentParser(description="Build the mutable.cc site.")
    parser.add_argument(
        "--output", default="_site", help="output directory (default: _site)"
    )
    parser.add_argument(
        "--pull-cv", action="store_true", help="refresh content/cv/cv.html"
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="build, then check tag balance and local links",
    )
    args = parser.parse_args()

    try:
        if args.pull_cv:
            pull_cv()
        else:
            output = (ROOT / args.output).resolve()
            build_site(output)
            if args.check:
                errors, warnings = check_output(output)
                for warning in warnings:
                    print(f"warning: {warning}")
                for error in errors:
                    print(f"error: {error}", file=sys.stderr)
                if errors:
                    print(f"check failed: {len(errors)} problem(s)", file=sys.stderr)
                    return 1
                print("check passed")
    except BuildError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
