# www.mutable.cc

## About

This is [my personal site / blog](https://mutable.cc/).

- CDN by CloudFlare
- Hosted on GitHub Pages
- Built from markdown with a small Python script (`build.py`)
- Deployed with GitHub Actions

## Building

You need Python 3 and Make. Everything else is installed into `.venv/`:

```sh
make build          # writes the site to _site/
make check          # builds, then checks tags and local links
make serve          # builds, then serves on http://127.0.0.1:8000
make push           # pushes the branch, only if all files are committed
make clean          # removes _site/ and .venv/
```

Rebuild and reload the browser to see changes.

## Editing in the browser

```sh
make edit          # http://127.0.0.1:8001/editor/
```

Pick a post on the left, edit it in the middle, and the right pane shows the
real built page. Save (or `Ctrl+S`) writes `content/blog/<slug>.md` and rebuilds
`_site`. "New" creates a draft with today's date.

- Three modes: **Instant** (Typora-like), **WYSIWYG**, and **Markdown**.
- The **Preview** button in the top bar shows or hides the preview pane, and
  remembers your choice.
- `make edit` stops an editor already listening on the port, then starts a
  fresh one.
- The server listens on loopback only. No accounts, no network.
- The preview is built into `_site-editor/`, with drafts included. Saving
  also rebuilds the public `_site/`, without drafts, so `make serve` shows
  published posts right away.
- If the port is taken: `make edit EDIT_PORT=8002`.
- The editor is [Vditor](https://github.com/Vanessa219/vditor) (MIT), vendored
  under `editor/vendor/` so it works offline. It is not part of the published
  site.

## Adding a blog post

Create one markdown file in `content/blog/`. The file name becomes the URL:

```
content/blog/my-new-post.md   ->   /blog/my-new-post/
```

Start the file with front matter:

```markdown
---
title: My new post
date: 2026-01-31
summary: One line for the blog index. Optional.
---

The body, in normal markdown.
```

| Key | Needed | Meaning |
| --- | --- | --- |
| `title` | yes | Page heading and post list title |
| `date` | yes | `YYYY-MM-DD`. Sorts the blog list |
| `summary` | no | One line under the title in lists, and at the top of the post. Lists default to the first paragraph |
| `tags` | no | List for the tag cloud on `/blog/`, for example `[devops, web]` |
| `music` | no | Shows "listening to" under the title |
| `youtube_id` | no | Embeds a video at the top of the post |
| `youtube_title` | no | Title for that video |
| `draft` | no | `true` keeps the post out of the build |

Post lists and `feed.xml` are generated. Reading time is counted at build time.

## Adding a project

Create one markdown file in `content/projects/`:

```markdown
---
title: my-project
url: https://github.com/me/my-project
section: programming
group: Python
summary: What it does, in one line.
tags: [example, tools]
---

Optional longer text. This becomes the project page.
```

`section` is `programming` or `hobbies`. `group` is the heading it sits under
(for example `Python`, `Shell`, `Garden`). The `/projects/` page groups and
sorts them for you. `tags` is an optional list for the tag cloud that filters
the projects page.

## Adding a page

Create `content/<name>.md` for `/name/`, or `content/<section>/<name>.md` for
`/<section>/<name>/`. Front matter uses `title`, and the same body rules as
above. Raw HTML is allowed in the body.

The sidebar menu is the `NAV` list at the top of `build.py`.

## The CV page

`/cv/` is built from `content/cv/cv.html`, which is a copy of the CV site's
page body. To update it:

```sh
make cv-pull
```

That fetches `peterwwillis.github.io` and keeps its content. The file is
checked in, so a build always works without network access. GitHub Actions
also runs this before each deploy, with `continue-on-error: true`.

## Publishing

1. Edit or add files under `content/`
2. `git add` any new files
3. `git commit` and `git push`
4. The [deploy workflow](.github/workflows/deploy.yml) builds and publishes

The site is served from the artifact built in CI. Nothing is written to a
`gh-pages` branch.

## Layout

```
build.py          the whole generator
content/          markdown you write
  blog/           posts
  projects/       one file per project
  knowledge/      notes (new)
  cv/             pulled CV content
templates/        Jinja2 templates
static/           style.css and theme.js
editor/           local browser editor (editor.py + vendored Vditor)
_site/            build output (not committed)
```

Images and other files belong in `static/`. The build refuses anything in
`content/` that is not a `.md` file.
