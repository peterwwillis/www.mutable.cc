---
name: sync-ai-cost-wizard
description: Copy the AI subscription picker wizard from the calculate-ai-cost repo into this site. Use when the wizard changed upstream and the /projects/calculate-ai-cost/wizard.html page needs the new version.
---

# Sync the AI cost wizard into this site

The wizard is a standalone page at `/projects/calculate-ai-cost/wizard.html`.
It comes from the calculate-ai-cost repo (local checkout at
`~/git/PERSONAL/calculate-ai-cost`). The wizard files are copied into this
repo, not linked to that checkout. This skill copies them again.

## Where things live here

- `wizard/` holds the copied wizard files: `index.html`, `app.js`, `data.js`,
  `style.css`. Keep them as exact copies of the upstream files.
- `build.py` (`copy_wizard`) writes the runtime files to
  `/projects/calculate-ai-cost/` in the build output. It renames `index.html`
  to `wizard.html` and makes the relative asset links in it absolute
  (`/projects/calculate-ai-cost/...`), because the link check rejects relative
  URLs. The asset file names are listed in `WIZARD_ASSETS`.
- The project page `content/projects/calculate-ai-cost.md` links to
  `/projects/calculate-ai-cost/wizard.html`.

The wizard is a full standalone page with its own dark theme, styles and
scripts. It does not use the site templates or `static/style.css`. Do not
inline it into the site template or embed it in an iframe.

## Update the copy

1. Fetch the latest commit from the calculate-ai-cost repo's remote. Do not
   run `git pull` in that checkout: the user may have unfinished work there,
   and a pull would change the working tree.

   ```sh
   git -C ~/git/PERSONAL/calculate-ai-cost fetch origin
   ```

2. Extract only the runtime files from the fetched `origin/main` branch into
   this repo's `wizard/` directory:

   ```sh
   mkdir -p wizard
   for file in index.html app.js data.js style.css; do
     git -C ~/git/PERSONAL/calculate-ai-cost show "origin/main:wizard/$file" \
       > "wizard/$file"
   done
   ```

   Do not copy `wizard/DESIGN.md`, the upstream tests, or the data sources.
   Upstream `data.js` is generated from `data/*.json` by upstream `make wizard`.
   Never hand-edit `data.js`.

3. If upstream added a new runtime file, add its name to the extraction loop
   and to `WIZARD_ASSETS` in `build.py` (`copy_wizard`). Check with:

   ```sh
   grep -n 'href="\|src="' wizard/index.html
   grep -n 'fetch(\|XMLHttpRequest\|url(' wizard/app.js wizard/style.css
   ```

   The page must still work without `fetch()`: upstream `DESIGN.md` requires
   `window.WIZARD_DATA` from `data.js` and no network requests. The build
   rewrites any relative `href`/`src` to `/projects/calculate-ai-cost/`, so do
   not edit `wizard/index.html` by hand.

4. Build and check this site:

   ```sh
   make check
   ```

   `make check` scans the generated `wizard.html` for tag balance and local
   links, so a missing asset fails here.

5. Preview it:

   ```sh
   make serve
   ```

   Open `http://127.0.0.1:8000/projects/calculate-ai-cost/wizard.html`. Confirm
   the wizard renders and the controls change the ranked list. The project
   page `http://127.0.0.1:8000/projects/calculate-ai-cost/` should link to it.
   Stop the server when you finish unless the user asked you to leave it
   running.

6. Commit. Do not push unless asked. Put the copied files in one commit, for
   example:

   ```
   Update the AI cost wizard

   Copy the latest wizard from calculate-ai-cost into wizard/ so
   /projects/calculate-ai-cost/wizard.html has the new picker.
   ```
