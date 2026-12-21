/* Local blog editor. Talks to editor.py on the same origin. */

const state = {
  slug: "",
  dirty: false,
  mode: "ir",
  vditor: null,
  saving: false,
};

const el = {
  status: document.getElementById("status"),
  list: document.getElementById("post-list"),
  newTitle: document.getElementById("new-title"),
  newButton: document.getElementById("new-button"),
  title: document.getElementById("f-title"),
  date: document.getElementById("f-date"),
  summary: document.getElementById("f-summary"),
  tags: document.getElementById("f-tags"),
  music: document.getElementById("f-music"),
  youtubeId: document.getElementById("f-youtube-id"),
  youtubeTitle: document.getElementById("f-youtube-title"),
  draft: document.getElementById("f-draft"),
  slug: document.getElementById("slug"),
  save: document.getElementById("save"),
  preview: document.getElementById("preview"),
  reloadPreview: document.getElementById("reload-preview"),
  togglePreview: document.getElementById("toggle-preview"),
  grid: document.querySelector(".editor-grid"),
  vditor: document.getElementById("vditor"),
};

/* ---------- helpers ---------------------------------------------------- */

function setStatus(text, isError) {
  el.status.textContent = text;
  el.status.classList.toggle("error", Boolean(isError));
}

function markDirty() {
  state.dirty = true;
  setStatus("Unsaved changes");
}

// A blank editor is hard to debug; put script errors in the status bar.
window.addEventListener("error", function (event) {
  setStatus("Script error: " + (event.message || "unknown"), true);
});

window.addEventListener("unhandledrejection", function (event) {
  const reason = event.reason;
  setStatus("Error: " + (reason && reason.message ? reason.message : String(reason)), true);
});

async function api(path, body) {
  const options = body === undefined ? {} : {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
  const response = await fetch(path, options);
  let data = {};
  try {
    data = await response.json();
  } catch (error) {
    data = {};
  }
  if (!response.ok) {
    throw new Error(data.error || response.status + " " + response.statusText);
  }
  return data;
}

function previewUrl(slug) {
  return "/blog/" + slug + "/?v=" + Date.now();
}

function isDark() {
  return document.documentElement.getAttribute("data-theme") === "dark";
}

function applyEditorTheme() {
  if (!state.vditor || !state.vditor.setTheme) {
    return;
  }
  // Vditor takes the editor chrome theme and the content theme separately.
  state.vditor.setTheme(isDark() ? "dark" : "classic", isDark() ? "dark" : "light");
}

/* ---------- preview visibility ------------------------------------------ */

function setPreviewHidden(hidden) {
  el.grid.classList.toggle("preview-hidden", hidden);
  el.togglePreview.setAttribute("aria-pressed", hidden ? "false" : "true");
  try {
    window.localStorage.setItem("editor.previewHidden", hidden ? "1" : "0");
  } catch (error) {
    /* Private mode may block storage; the toggle still works this session. */
  }
}

function readPreviewHidden() {
  try {
    return window.localStorage.getItem("editor.previewHidden") === "1";
  } catch (error) {
    return false;
  }
}

/* ---------- editor ----------------------------------------------------- */

function vditorOptions(mode, value) {
  return {
    mode: mode,
    value: value || "",
    theme: isDark() ? "dark" : "classic",
    lang: "en_US",
    cdn: "/editor/vendor/vditor",
    height: "calc(100vh - 17rem)",
    cache: { enable: false },
    counter: { enable: false },
    input: markDirty,
    after: function () {
      applyEditorTheme();
      setStatus("Ready");
    },
    toolbar: [
      "headings", "bold", "italic", "strike", "inline-code",
      "|", "list", "ordered-list", "check",
      "|", "quote", "line", "code", "link", "table",
      "|", "undo", "redo",
    ],
    toolbarConfig: { pin: true },
    preview: {
      theme: {
        current: isDark() ? "dark" : "light",
        path: "/editor/vendor/vditor/dist/css/content-theme",
      },
      hljs: { enable: false },
      math: { enable: false },
      mermaid: { enable: false },
      markmap: { enable: false },
      echarts: { enable: false },
      graphviz: { enable: false },
      plantuml: { enable: false },
      abcjs: { enable: false },
      smiles: { enable: false },
      wavedrom: { enable: false },
    },
  };
}

function createEditor(mode, value) {
  if (state.vditor) {
    try { state.vditor.destroy(); } catch (error) { /* ignore */ }
    state.vditor = null;
  }
  el.vditor.innerHTML = "";
  state.mode = mode;
  state.vditor = new Vditor("vditor", vditorOptions(mode, value));
  document.querySelectorAll("[data-mode]").forEach(function (button) {
    button.classList.toggle("active", button.dataset.mode === mode);
  });
}

function editorValue() {
  return state.vditor ? state.vditor.getValue() : "";
}

async function switchMode(mode) {
  if (!state.vditor || mode === state.mode) {
    return;
  }
  createEditor(mode, editorValue());
}

/* ---------- posts ------------------------------------------------------ */

function renderList(posts) {
  el.list.innerHTML = "";
  posts.forEach(function (post) {
    const item = document.createElement("li");
    if (post.slug === state.slug) {
      item.className = "active";
    }
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = post.title;
    button.addEventListener("click", function () { openPost(post.slug); });
    const meta = document.createElement("span");
    meta.textContent = (post.date || "no date") + (post.draft ? " · draft" : "");
    item.append(button, meta);
    el.list.append(item);
  });
}

async function refreshList() {
  const data = await api("/api/posts");
  renderList(data.posts);
  return data.posts;
}

async function openPost(slug) {
  if (state.dirty && !window.confirm("Discard unsaved changes?")) {
    return;
  }
  setStatus("Opening…");
  try {
    const post = await api("/api/post/" + encodeURIComponent(slug));
    state.slug = post.slug;
    state.dirty = false;
    el.title.value = post.title;
    el.date.value = post.date;
    el.summary.value = post.summary;
    el.tags.value = post.tags;
    el.music.value = post.music;
    el.youtubeId.value = post.youtube_id;
    el.youtubeTitle.value = post.youtube_title;
    el.draft.checked = post.draft;
    el.slug.textContent = "/blog/" + post.slug + "/";
    el.preview.src = previewUrl(post.slug);
    createEditor(state.mode, post.body);
    await refreshList();
    setStatus("Editing " + post.slug);
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function save() {
  if (!state.slug || state.saving) {
    return;
  }
  state.saving = true;
  setStatus("Saving…");
  try {
    const result = await api("/api/save", {
      slug: state.slug,
      title: el.title.value,
      date: el.date.value,
      summary: el.summary.value,
      tags: el.tags.value,
      music: el.music.value,
      youtube_id: el.youtubeId.value,
      youtube_title: el.youtubeTitle.value,
      draft: el.draft.checked,
      body: editorValue(),
    });
    state.dirty = false;
    el.preview.src = result.url + "?v=" + Date.now();
    await refreshList();
    setStatus("Saved and rebuilt");
  } catch (error) {
    setStatus(error.message, true);
  } finally {
    state.saving = false;
  }
}

async function createPost() {
  const title = el.newTitle.value.trim();
  if (!title) {
    setStatus("Type a title for the new post", true);
    return;
  }
  if (state.dirty && !window.confirm("Discard unsaved changes?")) {
    return;
  }
  try {
    const result = await api("/api/new", { title: title });
    el.newTitle.value = "";
    state.dirty = false;
    await openPost(result.slug);
    setStatus("Created " + result.slug + " as a draft");
  } catch (error) {
    setStatus(error.message, true);
  }
}

/* ---------- start ------------------------------------------------------ */

document.addEventListener("DOMContentLoaded", async function () {
  setPreviewHidden(readPreviewHidden());
  el.togglePreview.addEventListener("click", function () {
    setPreviewHidden(!el.grid.classList.contains("preview-hidden"));
  });
  document.querySelectorAll("[data-mode]").forEach(function (button) {
    button.addEventListener("click", function () { switchMode(button.dataset.mode); });
  });
  el.save.addEventListener("click", save);
  el.newButton.addEventListener("click", createPost);
  el.newTitle.addEventListener("keydown", function (event) {
    if (event.key === "Enter") {
      event.preventDefault();
      createPost();
    }
  });
  el.reloadPreview.addEventListener("click", function () {
    if (state.slug) { el.preview.src = previewUrl(state.slug); }
  });

  // theme.js handles the page first; match the editor chrome to it after.
  document.querySelectorAll("[data-theme-set]").forEach(function (button) {
    button.addEventListener("click", function () {
      window.setTimeout(applyEditorTheme, 0);
    });
  });

  [el.title, el.date, el.summary, el.tags, el.music, el.youtubeId, el.youtubeTitle, el.draft]
    .forEach(function (field) {
      field.addEventListener("input", markDirty);
      field.addEventListener("change", markDirty);
    });

  document.addEventListener("keydown", function (event) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      save();
    }
  });

  window.addEventListener("beforeunload", function (event) {
    if (state.dirty) {
      event.preventDefault();
      event.returnValue = "";
    }
  });

  try {
    const posts = await refreshList();
    if (posts.length) {
      await openPost(posts[0].slug);
    } else {
      setStatus("No posts yet");
    }
  } catch (error) {
    setStatus(error.message, true);
  }
});
