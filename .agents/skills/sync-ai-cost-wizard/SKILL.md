---
name: sync-ai-cost-wizard
description: Copy the AI subscription picker wizard from the calculate-ai-cost repo into this site. Use when the wizard changed upstream and the /projects/calculate-ai-cost/ page needs the new version.
---

# Sync the AI cost wizard into this site

The project page `/projects/calculate-ai-cost/` shows the wizard from
`https://codeberg.org/mutablecc/calculate-ai-cost`. The wizard files are copied
into this repo, not linked to Codeberg. This skill copies them again.

## Where things live here

- `static/calculate-ai-cost/` holds the copied wizard: `index.html`, `app.js`,
  `data.js`, `style.css`. The build copies `static/` to `_site/static/`, so the
  page is served at `/static/calculate-ai-cost/`.
- `content/projects/calculate-ai-cost.md` is the project page. It embeds the
  wizard in an iframe with `id="ai-cost-wizard-frame"` and loads
  `static/wizard-embed.js`.
- `static/wizard-embed.js` sets the iframe height to fit the wizard page
  inside it. `static/style.css` has the `.wizard-embed` and `.wizard-frame`
  rules.

The wizard keeps its own dark theme and CSS variables, which clash with the
site styles. That is why the project page uses an iframe. Do not inline the
wizard markup into the site template.

## Update the copy

1. Get the upstream repo in a scratch directory outside this repo:

   ```sh
   git clone https://codeberg.org/mutablecc/calculate-ai-cost ~/.cache/tmp/ai-cost-<session-id>/repo
   # If you already cloned it:
   # git -C ~/.cache/tmp/ai-cost-<session-id>/repo pull
   ```

2. Copy only the runtime files from `wizard/`:

   ```sh
   cp <clone>/wizard/{index.html,app.js,data.js,style.css} static/calculate-ai-cost/
   ```

   Do not copy `wizard/DESIGN.md`, the upstream tests, or the data sources.
   Upstream `data.js` is generated from `data/*.json` by upstream `make wizard`.
   Never hand-edit `data.js`.

3. Make the asset paths in `static/calculate-ai-cost/index.html` absolute.
   The build's `make check` rejects relative `href` and `src` values. Change
   these three lines back to absolute paths:

   ```html
   <link rel="stylesheet" href="/static/calculate-ai-cost/style.css">
   <script src="/static/calculate-ai-cost/data.js"></script>
   <script src="/static/calculate-ai-cost/app.js"></script>
   ```

4. Check the copied files for other relative links or new assets:

   ```sh
   grep -n 'href="\|src="' static/calculate-ai-cost/index.html
   grep -n 'fetch(\|XMLHttpRequest\|url(' static/calculate-ai-cost/app.js static/calculate-ai-cost/style.css
   ```

   If upstream adds a file, copy it into `static/calculate-ai-cost/` and use an
   absolute `/static/calculate-ai-cost/...` path for it in `index.html`. The
   page must still work without `fetch()`: upstream `DESIGN.md` requires
   `window.WIZARD_DATA` from `data.js` and no network requests.

5. Check what the wizard page expects. `wizard/DESIGN.md` in the upstream repo
   is the design contract. If it says the payload shape or DOM ids changed,
   check that `static/wizard-embed.js` still finds the iframe
   (`ai-cost-wizard-frame`) and that `content/projects/calculate-ai-cost.md`
   still embeds `/static/calculate-ai-cost/`.

6. Build and check this site:

   ```sh
   make check
   ```

   `make check` also scans `static/calculate-ai-cost/index.html` for tag balance
   and local links, so a missing asset fails here.

7. Preview it:

   ```sh
   make serve
   ```

   Open `http://127.0.0.1:8000/projects/calculate-ai-cost/`. Confirm the wizard
   renders, the controls change the ranked list, and the iframe has no inner
   scroll bar. Stop the server when you finish unless the user asked you to
   leave it running.

8. Commit. Do not push unless asked. Include the copied files and the project
   page change in one commit, for example:

   ```
   Update the AI cost wizard

   Copy the latest wizard from calculate-ai-cost into static/ so the
   project page shows the new picker.
   ```

## Changing the page itself

If the page layout needs to change, edit
`content/projects/calculate-ai-cost.md` and `static/style.css`. Keep the asset
directory `static/calculate-ai-cost/` and the iframe id
`ai-cost-wizard-frame` so the next sync only needs the copy step.
