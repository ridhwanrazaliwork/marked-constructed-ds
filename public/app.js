import { buildStudyPlan, localDateKey } from "/study-plan.mjs";
import { buildLearningMap, masteryBand } from "/learning-map.mjs";
import { bayesLabResult, bayesPpvCurve, supportsBayesLab } from "/bayes-lab.mjs";

const appEl = document.querySelector("#app");
const aiStatusEl = document.querySelector("#aiStatus");
const aiStatusText = document.querySelector("#aiStatusText");
const sourceDialog = document.querySelector("#sourceDialog");
const sourceDialogContent = document.querySelector("#sourceDialogContent");
const toastEl = document.querySelector("#toast");

const TYPE_LABEL = { mcq: "Multiple choice", numeric: "Calculation", short: "Written answer" };
const JSON_HEADERS = { "content-type": "application/json", accept: "application/json" };

let state = {
  seq: 0,
  health: null,
  route: { name: "home" },
  notebooks: [],
  subjects: [],
  pendingUploadSubjectId: null,
  currentSubject: null,
  currentNotebook: null,
  sourceLookup: {},
  upload: emptyUpload()
};

let examCtx = null;
let examTimer = null;
let toastTimer = null;
let visual3dCleanup = null;

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function emptyUpload() {
  return {
    files: [],
    title: "",
    subjectMode: "existing",
    subjectId: "",
    subject: "",
    uploading: false,
    error: null
  };
}

function subjectNameKey(value) {
  return String(value || "").replace(/\s+/g, " ").trim().toLowerCase();
}

function breadcrumbTemplate(items) {
  return `
    <nav class="breadcrumbs" aria-label="Breadcrumb">
      ${items
        .map((item, index) => {
          const separator = index ? `<span class="crumb-sep" aria-hidden="true">/</span>` : "";
          return `${separator}${
            item.href
              ? `<a href="${item.href}">${esc(item.label)}</a>`
              : `<span class="crumb-current" aria-current="page">${esc(item.label)}</span>`
          }`;
        })
        .join("")}
    </nav>
  `;
}

function navIcon(name) {
  const icons = {
    sources: `<path d="M3.5 7h6l2 2h9v9.5h-17Z"/><path d="M3.5 7V5.5h7l2 2h7V7"/>`,
    brief: `<path d="M6.5 3.5h7.5l4 4v13h-11.5Z"/><path d="M14 3.5v4h4M9.5 12h5M9.5 15.5h5"/>`,
    cards: `<rect x="3.5" y="7" width="12.5" height="10.5" rx="1.4"/><path d="M7 4.5h13.5v10"/>`,
    exams: `<path d="M8 5H5.5v15.5h13V5H16"/><rect x="8.5" y="3" width="7" height="4" rx="1"/><path d="m9 13 2 2 4-4"/>`,
    mistakes: `<path d="M12 3.5 21.5 20h-19Z"/><path d="M12 9v5M12 17h.01"/>`,
    plan: `<rect x="3.5" y="5.5" width="17" height="15" rx="1.5"/><path d="M3.5 10h17M8 3.5v4M16 3.5v4"/>`,
    overview: `<rect x="4" y="4" width="6" height="6"/><rect x="14" y="4" width="6" height="6"/><rect x="4" y="14" width="6" height="6"/><rect x="14" y="14" width="6" height="6"/>`,
    papers: `<path d="M7 3.5h8l4 4v13H7Z"/><path d="M15 3.5v4h4M10 12h5M10 15.5h5"/><path d="M4 7v13.5h3"/>`,
    topic: `<path d="M4 5.5c3-1 5.5-.5 8 1 2.5-1.5 5-2 8-1v13c-3-1-5.5-.5-8 1-2.5-1.5-5-2-8-1Z"/><path d="M12 6.5v13"/>`
  };
  return `<svg class="rail-svg" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${icons[name] || icons.overview}</svg>`;
}

function workspaceRailTemplate(groups, activeKey, ariaLabel = "Section navigation") {
  return `
    <aside class="workspace-rail" aria-label="${esc(ariaLabel)}">
      ${groups
        .filter((group) => group.items?.length)
        .map(
          (group) => `
            <section class="rail-group">
              <p class="rail-group-title">${esc(group.label)}</p>
              <div class="rail-group-items">
                ${group.items
                  .map(
                    (item) => `
                      <a class="rail-link ${item.key === activeKey ? "is-active" : ""} ${item.topic ? "rail-topic-link" : ""}" href="${item.href}" ${item.key === activeKey ? 'aria-current="page"' : ""}>
                        <span class="rail-icon">${navIcon(item.icon)}</span>
                        <span class="rail-label">${esc(item.label)}</span>
                        ${item.ready ? `<span class="rail-mark" aria-label="ready">✓</span>` : ""}
                        ${item.count !== undefined && item.count !== null ? `<span class="rail-count">${item.count}</span>` : ""}
                      </a>
                    `
                  )
                  .join("")}
              </div>
            </section>
          `
        )
        .join("")}
    </aside>
  `;
}

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function inlineRich(raw) {
  return esc(raw)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\$([^$\n]{1,240})\$/g, (_, tex) => {
      const safe = esc(tex);
      return `<span class="inline-math" data-tex-inline="${safe}">${safe}</span>`;
    });
}

/* Worked answers are long plain text. Split them into readable paragraphs on
   existing line breaks and on inline (a)/(b)/(c) sub-part markers, keep bold
   and inline maths, and never dump one wall of text. */
function richParagraphs(text) {
  const clean = String(text ?? "").replace(/\r\n?/g, "\n").trim();
  if (!clean) return "";
  const lines = clean
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);
  const blocks = [];
  for (const line of lines) {
    if (blockLikeList(line)) {
      blocks.push(`<p class="rich-li">${inlineRich(line)}</p>`);
      continue;
    }
    const markers = line.match(/(?:^|\s)\([a-hA-H][.)]\s/g) || [];
    if (line.length > 120 && markers.length >= 2) {
      const parts = line
        .split(/\s+(?=\([a-hA-H][.)]\s)/)
        .map((part) => part.trim())
        .filter(Boolean);
      for (const part of parts) blocks.push(`<p>${inlineRich(part)}</p>`);
    } else {
      blocks.push(`<p>${inlineRich(line)}</p>`);
    }
  }
  return blocks.join("");
}

function blockLikeList(line) {
  return /^([-–•*]|\d+[.)])\s+/.test(line) && line.length < 600;
}

function clip(text, length = 130) {
  const clean = String(text ?? "").replace(/\s+/g, " ").trim();
  return clean.length > length ? `${clean.slice(0, length - 1).trimEnd()}…` : clean;
}

function formatDate(value) {
  if (!value) return "";
  try {
    return new Intl.DateTimeFormat(undefined, {
      day: "numeric",
      month: "short",
      year: "numeric"
    }).format(new Date(value));
  } catch {
    return "";
  }
}

function formatDateTime(value) {
  if (!value) return "";
  try {
    return new Intl.DateTimeFormat(undefined, {
      day: "numeric",
      month: "short",
      hour: "numeric",
      minute: "2-digit"
    }).format(new Date(value));
  } catch {
    return "";
  }
}

function formatBytes(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

function formatClock(totalSeconds) {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const minutes = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function formatTimeUsed(seconds) {
  if (seconds === null || seconds === undefined) return "—";
  const value = Math.max(0, Math.round(Number(seconds) || 0));
  const mins = Math.floor(value / 60);
  const secs = value % 60;
  return mins ? `${mins}m ${secs}s` : `${secs}s`;
}

function percentText(value) {
  if (value === null || value === undefined) return "—";
  const number = Number(value);
  return Number.isInteger(number) ? `${number}%` : `${number.toFixed(1)}%`;
}

function daysUntil(dateString) {
  if (!dateString) return null;
  const target = new Date(`${dateString}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.ceil((target - today) / 86400000);
}

function plural(count, one, many = `${one}s`) {
  return count === 1 ? one : many;
}

function aiEnabled() {
  return Boolean(state.health?.ai?.enabled);
}

function aiModelLabel() {
  return state.health?.ai?.model || "the configured model";
}

function markBand(percentage) {
  if (percentage >= 85) return "Excellent";
  if (percentage >= 70) return "Good";
  if (percentage >= 50) return "Fair";
  return "Needs work";
}

async function api(path, options = {}) {
  const response = await fetch(path, options);
  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok) {
    const error = new Error(data?.error || `Request failed (${response.status}).`);
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

function showToast(message) {
  if (!toastEl) return;
  toastEl.textContent = message;
  toastEl.hidden = false;
  toastEl.classList.add("is-visible");
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toastEl.classList.remove("is-visible");
    toastEl.hidden = true;
  }, 3500);
}

/* ------------------------------------------------------------------ */
/* Routing                                                             */
/* ------------------------------------------------------------------ */

function parseRoute() {
  const raw = window.location.hash.replace(/^#\/?/, "").split("?")[0];
  if (!raw) return { name: "home" };
  if (raw === "library") return { name: "library" };
  let parts;
  try {
    parts = raw.split("/").filter(Boolean).map((part) => decodeURIComponent(part));
  } catch {
    return { name: "not-found" };
  }
  if (parts[0] === "subject" && parts[1]) {
    const id = parts[1];
    if (parts.length === 2) return { name: "subject", id, tab: "overview" };
    if (parts.length === 3 && ["papers", "exams"].includes(parts[2])) {
      return { name: "subject", id, tab: parts[2] };
    }
    if (parts.length === 4 && parts[2] === "exam") {
      return { name: "subjectExam", id, examId: parts[3] };
    }
    if (parts.length === 5 && parts[2] === "result") {
      return { name: "subjectResult", id, examId: parts[3], attemptId: parts[4] };
    }
  }
  if (parts[0] !== "notebook" || !parts[1]) return { name: "not-found" };
  const id = parts[1];
  if (parts.length === 2) return { name: "notebook", id, tab: "sources" };
  if (parts.length === 3 && parts[2] === "brief") return { name: "notebook", id, tab: "brief" };
  if (parts.length === 3 && parts[2] === "exams") return { name: "notebook", id, tab: "exams" };
  if (parts.length === 3 && parts[2] === "flashcards") return { name: "notebook", id, tab: "cards" };
  if (parts.length === 3 && parts[2] === "plan") return { name: "notebook", id, tab: "plan" };
  if (parts.length === 3 && parts[2] === "mistakes") return { name: "notebook", id, tab: "mistakes" };
  if (parts.length === 4 && parts[2] === "exam") return { name: "exam", id, examId: parts[3] };
  if (parts.length === 5 && parts[2] === "result") {
    return { name: "result", id, examId: parts[3], attemptId: parts[4] };
  }
  return { name: "not-found" };
}

function routePath(route) {
  if (route.name === "home") return "/";
  if (route.name === "library") return "/library";
  if (route.name === "subject") {
    return `/subject/${encodeURIComponent(route.id)}${route.tab && route.tab !== "overview" ? `/${route.tab}` : ""}`;
  }
  if (route.name === "subjectExam") {
    return `/subject/${encodeURIComponent(route.id)}/exam/${encodeURIComponent(route.examId)}`;
  }
  if (route.name === "subjectResult") {
    return `/subject/${encodeURIComponent(route.id)}/result/${encodeURIComponent(route.examId)}/${encodeURIComponent(route.attemptId)}`;
  }
  if (route.name === "notebook") {
    const tab = route.tab === "cards" ? "flashcards" : route.tab;
    return `/notebook/${encodeURIComponent(route.id)}${tab && tab !== "sources" ? `/${tab}` : ""}`;
  }
  if (route.name === "exam") return `/notebook/${encodeURIComponent(route.id)}/exam/${encodeURIComponent(route.examId)}`;
  if (route.name === "result") {
    return `/notebook/${encodeURIComponent(route.id)}/result/${encodeURIComponent(route.examId)}/${encodeURIComponent(route.attemptId)}`;
  }
  return "/";
}

function navigate(path, { replace = false } = {}) {
  const hash = `#/${path.replace(/^\/+/, "")}`;
  if (replace) {
    window.history.replaceState(null, "", hash);
    handleRoute();
  } else if (window.location.hash === hash) {
    handleRoute();
  } else {
    window.location.hash = hash;
  }
}

function replaceRoute(route) {
  const hash = `#${routePath(route)}`;
  window.history.replaceState(null, "", hash);
  handleRoute();
}

function clearExamClock() {
  if (examTimer) {
    window.clearInterval(examTimer);
    examTimer = null;
  }
}

async function handleRoute() {
  const seq = ++state.seq;
  clearExamClock();
  cleanupVisual3d();
  examCtx = null;
  const route = parseRoute();
  state.route = route;
  document.body.dataset.route = route.name;
  state.sourceLookup = {};
  closeSourceDialog();
  window.scrollTo({ top: 0, behavior: "instant" });

  if (route.name === "home" && !state.upload.uploading) {
    state.upload = emptyUpload();
  }

  if (route.name === "home") {
    renderLoading("Opening your library");
    try {
      const [data, libraryData] = await Promise.all([
        api("/api/notebooks"),
        api("/api/library")
      ]);
      if (seq !== state.seq) return;
      state.notebooks = data.notebooks || [];
      state.subjects = libraryData.subjects || [];
      if (state.pendingUploadSubjectId) {
        const match = state.subjects.find((subject) => subject.id === state.pendingUploadSubjectId);
        if (match) {
          state.upload.subjectMode = "existing";
          state.upload.subjectId = match.id;
          state.upload.subject = match.name;
        }
        state.pendingUploadSubjectId = null;
      }
      renderHome();
    } catch (error) {
      if (seq !== state.seq) return;
      renderError(error);
    }
    return;
  }

  if (route.name === "library") {
    renderLoading("Opening the library");
    try {
      const data = await api("/api/library");
      if (seq !== state.seq) return;
      state.subjects = data.subjects || [];
      renderLibrary();
    } catch (error) {
      if (seq !== state.seq) return;
      renderError(error);
    }
    return;
  }

  if (route.name === "subject") {
    renderLoading("Opening subject");
    try {
      const data = await api(`/api/subjects/${encodeURIComponent(route.id)}`);
      if (seq !== state.seq) return;
      state.currentSubject = data;
      state.sourceLookup = Object.fromEntries(
        (data.pastPaperSources || []).map((source) => [source.id, source])
      );
      renderSubject(data, route.tab || "overview");
    } catch (error) {
      if (seq !== state.seq) return;
      renderError(error);
    }
    return;
  }

  if (route.name === "subjectExam") {
    renderLoading("Preparing your subject exam");
    try {
      const data = await api(
        `/api/subjects/${encodeURIComponent(route.id)}/exams/${encodeURIComponent(route.examId)}`
      );
      if (seq !== state.seq) return;
      if (data.exam.status === "completed" && data.exam.latestAttemptId) {
        replaceRoute({
          name: "subjectResult",
          id: route.id,
          examId: route.examId,
          attemptId: data.exam.latestAttemptId
        });
        return;
      }
      openExamScreen(data.subject, data.exam, { kind: "subject" });
    } catch (error) {
      if (seq !== state.seq) return;
      renderError(error);
    }
    return;
  }

  if (route.name === "subjectResult") {
    renderLoading("Opening your marked subject exam");
    try {
      const data = await api(
        `/api/subjects/${encodeURIComponent(route.id)}/exams/${encodeURIComponent(route.examId)}/attempts/${encodeURIComponent(route.attemptId)}`
      );
      if (seq !== state.seq) return;
      state.sourceLookup = Object.fromEntries((data.sources || []).map((source) => [source.id, source]));
      state.currentNotebook = {
        id: data.notebook.id,
        title: data.notebook.title,
        subject: data.notebook.subject,
        sources: data.sources || []
      };
      renderResult(data);
    } catch (error) {
      if (seq !== state.seq) return;
      renderError(error);
    }
    return;
  }

  if (route.name === "notebook") {
    renderLoading("Opening topic");
    try {
      const data = await api(`/api/notebooks/${encodeURIComponent(route.id)}`);
      if (seq !== state.seq) return;
      state.currentNotebook = data;
      state.sourceLookup = Object.fromEntries(data.sources.map((source) => [source.id, source]));
      renderNotebook(data, route.tab);
    } catch (error) {
      if (seq !== state.seq) return;
      renderError(error);
    }
    return;
  }

  if (route.name === "exam") {
    renderLoading("Preparing your exam");
    try {
      const data = await api(
        `/api/notebooks/${encodeURIComponent(route.id)}/exams/${encodeURIComponent(route.examId)}`
      );
      if (seq !== state.seq) return;
      if (data.exam.status === "completed" && data.exam.latestAttemptId) {
        replaceRoute({
          name: "result",
          id: route.id,
          examId: route.examId,
          attemptId: data.exam.latestAttemptId
        });
        return;
      }
      openExamScreen(data.notebook, data.exam);
    } catch (error) {
      if (seq !== state.seq) return;
      renderError(error);
    }
    return;
  }

  if (route.name === "result") {
    renderLoading("Opening your marked exam");
    try {
      const data = await api(
        `/api/notebooks/${encodeURIComponent(route.id)}/exams/${encodeURIComponent(route.examId)}/attempts/${encodeURIComponent(route.attemptId)}`
      );
      if (seq !== state.seq) return;
      state.sourceLookup = Object.fromEntries((data.sources || []).map((source) => [source.id, source]));
      state.currentNotebook = {
        id: data.notebook.id,
        title: data.notebook.title,
        subject: data.notebook.subject,
        sources: data.sources || []
      };
      renderResult(data);
    } catch (error) {
      if (seq !== state.seq) return;
      renderError(error);
    }
    return;
  }

  renderNotFound();
}

/* ------------------------------------------------------------------ */
/* Header, loading, dialogs                                            */
/* ------------------------------------------------------------------ */

async function refreshHealth() {
  try {
    state.health = await api("/api/health");
  } catch {
    state.health = {
      ok: false,
      ai: { enabled: false, model: null },
      acceptedExtensions: [".pdf", ".pptx", ".docx", ".png", ".jpg", ".jpeg", ".webp", ".txt", ".md"],
      maxFileBytes: 15 * 1024 * 1024,
      demoNotebookId: "demo-bayes"
    };
  }
  updateAiPill();
}

function updateAiPill() {
  if (!aiStatusEl) return;
  const configured = aiEnabled();
  aiStatusEl.classList.toggle("is-online", configured);
  aiStatusEl.classList.toggle("is-checking", state.health === null);
  aiStatusText.textContent = configured ? "AI connected" : state.health === null ? "Checking" : "Preview mode";
  aiStatusEl.title = configured
    ? `AI generation is connected (${aiModelLabel()}).`
    : "AI generation is not connected. Uploads parse locally and the sample topic works fully.";
}

function renderLoading(label) {
  document.title = "Marked";
  appEl.innerHTML = `
    <section class="boot-screen">
      <span class="boot-mark" aria-hidden="true"></span>
      <p class="kicker">${esc(label)}</p>
      <h1>One moment.</h1>
    </section>
  `;
}

function renderError(error) {
  document.title = "Not available — Marked";
  const notFound = error?.status === 404;
  appEl.innerHTML = `
    <section class="empty-view shell">
      <p class="kicker">${notFound ? "Nothing here" : "Something went wrong"}</p>
    <h1>${notFound ? "Topic not found." : "Could not open this page."}</h1>
      <p class="empty-lead">${esc(error?.message || "Try again in a moment.")}</p>
      <div class="empty-actions">
        <a class="btn btn-primary" href="#/library">Back to library</a>
      </div>
    </section>
  `;
}

function renderNotFound() {
  document.title = "Not found — Marked";
  appEl.innerHTML = `
    <section class="empty-view shell">
      <p class="kicker">Not found</p>
    <h1>Page not found.</h1>
      <p class="empty-lead">Head back to the library and choose a topic.</p>
      <div class="empty-actions"><a class="btn btn-primary" href="#/library">Back to library</a></div>
    </section>
  `;
}

function closeSourceDialog() {
  if (sourceDialog?.open) sourceDialog.close();
}

function showSource(id) {
  const source = state.sourceLookup[id];
  if (!source) return;
  const originNotebookId = source.originNotebookId || state.route?.id;
  const originSourceId = source.originSourceId || id;
  const canShowPage = Boolean(source.pageImageAvailable && originNotebookId);
  const pageImageUrl = canShowPage
    ? `/api/notebooks/${encodeURIComponent(originNotebookId)}/sources/${encodeURIComponent(originSourceId)}/page-image`
    : "";
  const rawText = `<div class="source-raw-block"><p class="kicker">Extracted text</p><blockquote class="source-full">${esc(source.text)}</blockquote></div>`;
  sourceDialog.classList.toggle("is-page", canShowPage);
  if (canShowPage) {
    sourceDialogContent.innerHTML = `
      <div class="dialog-head">
        <span class="kicker">Source page · ${esc(source.locator)}</span>
        <button class="dialog-close" type="button" data-dialog-close>Close</button>
      </div>
      <h2>${esc(source.fileName || "Source")}</h2>
      <p class="dialog-note">Original page from the uploaded PDF. Formulas and layout appear as they did in your notes.</p>
      <div class="source-page-shell">
        <img class="source-page-img" src="${pageImageUrl}" alt="${esc(source.fileName || "Source")} ${esc(source.locator)}" loading="eager" />
      </div>
      <details class="source-raw-details">
        <summary>View extracted text — layout may be imperfect</summary>
        ${rawText}
      </details>
    `;
    const image = sourceDialog.querySelector(".source-page-img");
    image?.addEventListener("error", () => {
      const shell = sourceDialog.querySelector(".source-page-shell");
      if (shell) {
        shell.innerHTML = `<p class="source-image-error">Page preview could not be rendered. The extracted text is shown below instead.</p>`;
      }
      sourceDialog.querySelector(".source-raw-details")?.setAttribute("open", "");
    });
  } else {
    sourceDialogContent.innerHTML = `
      <div class="dialog-head">
        <span class="kicker">Source excerpt · ${esc(source.locator)}</span>
        <button class="dialog-close" type="button" data-dialog-close>Close</button>
      </div>
      <h2>${esc(source.fileName || "Source")}</h2>
      <p class="dialog-note">Extracted passage from the uploaded file.</p>
      <blockquote class="source-full">${esc(source.text)}</blockquote>
    `;
  }
  if (typeof sourceDialog.showModal === "function") sourceDialog.showModal();
  else sourceDialog.setAttribute("open", "");
  sourceDialog.querySelector("[data-dialog-close]")?.focus();
}

function citationChips(ids) {
  return (ids || [])
    .map((id) => {
      const source = state.sourceLookup[id];
      if (!source) return "";
      return `<button type="button" class="cite-link" data-cite="${esc(id)}" title="${esc(source.fileName || "Source")} · ${esc(source.locator)}" aria-label="Open source: ${esc(source.fileName || "source")}, ${esc(source.locator)}">${esc(source.locator)}</button>`;
    })
    .join("");
}

function renderMath(root = appEl) {
  if (!window.katex) return;
  root.querySelectorAll("[data-tex]").forEach((node) => {
    try {
      window.katex.render(node.dataset.tex, node, {
        displayMode: true,
        throwOnError: false,
        strict: "ignore"
      });
    } catch {
      node.textContent = node.dataset.tex;
    }
  });
  root.querySelectorAll("[data-tex-inline]").forEach((node) => {
    try {
      window.katex.render(node.dataset.texInline, node, {
        displayMode: false,
        throwOnError: false,
        strict: "ignore"
      });
    } catch {
      node.textContent = node.dataset.texInline;
    }
  });
}

/* ------------------------------------------------------------------ */
/* Home                                                                */
/* ------------------------------------------------------------------ */

function notebookCardTemplate(notebook, options = {}) {
  const last = notebook.lastAttempt;
  const examLine = last
    ? `<span class="card-result"><b>${percentText(last.percentage)}</b> last mock exam</span>`
    : notebook.examCount > 0
      ? `<span class="card-result">Mock exam ready</span>`
      : notebook.briefReady
        ? `<span class="card-result is-muted">Brief ready · no exam yet</span>`
        : `<span class="card-result is-muted">Sources ready</span>`;
  const remaining = daysUntil(notebook.examDate);
  return `
    <a class="notebook-card" href="#/notebook/${encodeURIComponent(notebook.id)}">
      ${!options.hideSubject || notebook.isDemo
        ? `<div class="notebook-card-top">
            ${options.hideSubject ? "" : `<span class="subject-pill">${esc(notebook.subject || "General")}</span>`}
            ${notebook.isDemo ? `<span class="sample-pill">Sample</span>` : ""}
          </div>`
        : ""}
      <h3>${esc(notebook.title)}</h3>
      <p class="notebook-card-meta">${notebook.sourceCount} ${plural(notebook.sourceCount, "source")} · ${notebook.unitCount} ${plural(notebook.unitCount, "section")} extracted</p>
      <div class="notebook-card-foot">
        ${examLine}
        <span class="card-arrow" aria-hidden="true">→</span>
      </div>
      ${remaining !== null && remaining >= 0 ? `<span class="exam-countdown">${remaining === 0 ? "Exam today" : `${remaining} ${plural(remaining, "day")} to exam`}</span>` : ""}
    </a>
  `;
}

function renderHome() {
  document.title = "Marked — notes in, real exam out";
  const demoId = state.health?.demoNotebookId || "demo-bayes";
  const fileList = state.upload.files.length
    ? `
      <ul class="selected-files" aria-label="Files to upload">
        ${state.upload.files
          .map(
            (file, index) => `
              <li>
                <span class="file-kind">${esc((file.name.split(".").pop() || "file").toUpperCase())}</span>
                <span class="selected-file-name">${esc(file.name)}</span>
                <span class="selected-file-size">${formatBytes(file.size)}</span>
                <button class="file-remove" type="button" data-remove-file="${index}" aria-label="Remove ${esc(file.name)}">×</button>
              </li>
            `
          )
          .join("")}
      </ul>
    `
    : "";
  const uploadDisabled = state.upload.uploading ? "disabled" : "";
  const subjects = state.subjects || [];
  const subjectMode = !subjects.length || state.upload.subjectMode === "new" ? "new" : "existing";
  const selectedSubjectId = subjects.some((subject) => subject.id === state.upload.subjectId)
    ? state.upload.subjectId
    : subjects[0]?.id || "";
  const matchedSubject = subjects.find(
    (subject) => subjectNameKey(subject.name) === subjectNameKey(state.upload.subject)
  );
  const subjectHint = matchedSubject
    ? `“${matchedSubject.name}” already exists — this topic will be added there.`
    : state.upload.subject.trim()
      ? "New subject — names are matched ignoring letter case, so an existing spelling will be reused."
      : "New subject — names are matched ignoring letter case.";
  appEl.innerHTML = `
    <section class="home-hero shell">
      <div class="hero-copy">
        <p class="kicker">A study system built from your own material</p>
        <h1>Notes in.<br><em>Marks out.</em></h1>
        <p class="hero-lead">
          Upload topic notes or slides. Get a cited study brief, a visual
          explainer and flashcards, then sit a marked mock exam built only from your sources.
        </p>
        <ul class="hero-points">
          <li><span>01</span>Create or pick a subject</li>
          <li><span>02</span>Add a topic & its notes</li>
          <li><span>03</span>Brief → cards / exam</li>
        </ul>
        <a class="quiet-link" href="#/library">Open the subject library <span aria-hidden="true">→</span></a><br />
        <a class="sample-link" href="#/notebook/${encodeURIComponent(demoId)}">
          Try the sample topic without uploading
          <span aria-hidden="true">→</span>
        </a>
      </div>

      <div class="upload-card" aria-labelledby="uploadTitle">
        <div class="upload-card-head">
          <p class="kicker">Start a topic</p>
          <h2 id="uploadTitle">Add topic notes.</h2>
        </div>
        <form id="uploadForm" novalidate>
          <label class="dropzone ${state.upload.uploading ? "is-disabled" : ""}" for="fileInput">
            <span class="dropzone-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24"><path d="M12 16V4m0 0L7.5 8.5M12 4l4.5 4.5M4 15v3.5A1.5 1.5 0 005.5 20h13a1.5 1.5 0 001.5-1.5V15" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
            </span>
            <strong>Drop your files here</strong>
            <span>or <u>browse</u> your computer</span>
            <small>PDF, PPTX, DOCX, image (PNG/JPG/WEBP), TXT or Markdown · up to 5 files · 15 MB each</small>
          </label>
          <input class="sr-only" id="fileInput" type="file" multiple accept=".pdf,.pptx,.docx,.png,.jpg,.jpeg,.webp,.txt,.md,.markdown" ${uploadDisabled} />
          ${fileList}
          <div class="field-grid upload-topic-fields">
            <label class="field">
              <span>Topic title <small>optional</small></span>
              <input id="uploadTitleInput" type="text" maxlength="100" placeholder="e.g. Cell respiration" value="${esc(state.upload.title)}" ${uploadDisabled} />
            </label>
          </div>
          <fieldset class="upload-subject-picker">
            <legend>Subject / group <small>required</small></legend>
            <div class="subject-mode-options">
              <label class="subject-mode-option ${subjectMode === "existing" ? "is-selected" : ""}">
                <input type="radio" name="uploadSubjectMode" value="existing" ${subjectMode === "existing" ? "checked" : ""} ${uploadDisabled || !subjects.length ? "disabled" : ""} />
                <span><strong>Existing subject</strong><small>${subjects.length ? "Add to a group you already have" : "Create your first subject below"}</small></span>
              </label>
              <label class="subject-mode-option ${subjectMode === "new" ? "is-selected" : ""}">
                <input type="radio" name="uploadSubjectMode" value="new" ${subjectMode === "new" ? "checked" : ""} ${uploadDisabled ? "disabled" : ""} />
                <span><strong>New subject</strong><small>Create a new group for this topic</small></span>
              </label>
            </div>
            <div class="subject-mode-panel" id="uploadExistingSubject" ${subjectMode === "existing" ? "" : "hidden"}>
              <label class="field">
                <span>Choose a subject / group</span>
                <select id="uploadSubjectSelect" ${uploadDisabled || !subjects.length ? "disabled" : ""}>
                  ${subjects.length
                    ? subjects
                        .map(
                          (subject) => `<option value="${esc(subject.id)}" ${subject.id === selectedSubjectId ? "selected" : ""}>${esc(subject.name)} · ${subject.topicCount} ${plural(subject.topicCount, "topic")}</option>`
                        )
                        .join("")
                    : `<option value="">No subjects yet</option>`}
                </select>
              </label>
            </div>
            <div class="subject-mode-panel" id="uploadNewSubject" ${subjectMode === "new" ? "" : "hidden"}>
              <label class="field">
                <span>New subject name</span>
                <input id="uploadSubjectInput" type="text" maxlength="80" placeholder="e.g. Biology" value="${esc(subjectMode === "new" ? state.upload.subject : "")}" ${uploadDisabled} />
              </label>
              <p class="subject-name-hint" id="uploadSubjectHint" aria-live="polite">${esc(subjectHint)}</p>
            </div>
          </fieldset>
          <div class="notice notice-error" id="uploadError" role="alert" ${state.upload.error ? "" : "hidden"}>${esc(state.upload.error || "")}</div>
          <div class="upload-submit-row">
            <button class="btn btn-primary" id="uploadSubmit" type="submit" ${state.upload.uploading ? "disabled" : ""}>
              ${state.upload.uploading ? `<span class="btn-spinner" aria-hidden="true"></span>Reading your notes…` : `Add topic <span aria-hidden="true">→</span>`}
            </button>
            <span class="quiet-note">${state.upload.uploading ? "Extracting text and page references." : "No sign-up. Files stay in this app's local data folder."}</span>
          </div>
        </form>
      </div>
    </section>

    <section class="home-flow shell" aria-labelledby="homeFlowHeading">
      <div class="section-heading">
        <div>
          <p class="kicker">Start here · the path is yours</p>
          <h2 id="homeFlowHeading">Subject → topic → proof.</h2>
        </div>
        <a class="quiet-link" href="#/library">Open library <span aria-hidden="true">→</span></a>
      </div>
      <div class="home-flow-grid">
        <a class="home-flow-step" href="#/library">
          <span>01</span><h3>Create a subject</h3>
          <p>One subject holds its topics, past papers and mixed-topic mock exams.</p>
        </a>
        <article class="home-flow-step">
          <span>02</span><h3>Add a topic & notes</h3>
          <p>Use the form above, or open a subject and choose “Add a topic”. You can append more files later.</p>
        </article>
        <article class="home-flow-step">
          <span>03</span><h3>Choose your next step</h3>
          <p>Generate the cited brief, then branch into flashcards, study plan or a mock exam. Nothing is locked.</p>
        </article>
      </div>
    </section>

    <section class="how-section shell" id="how-it-works" aria-labelledby="howHeading">
      <div class="how-copy">
        <p class="kicker">How Marked works</p>
        <h2 id="howHeading">Less re-reading.<br><em>More evidence.</em></h2>
        <p>
          Marked follows the whole study loop: your messy material becomes a study brief,
          then a timed mock exam, then a mark with the reasoning and source behind it.
          Written answers get rubric-based feedback; multiple-choice and calculation answers are marked immediately.
        </p>
      </div>
      <div class="how-steps">
        <article><span>01</span><h3>Upload your notes</h3><p>PDFs, slides, documents or plain text. Marked extracts the text and keeps the page or slide reference.</p></article>
        <article><span>02</span><h3>Read the brief</h3><p>Get a concise, cited study brief — not a summary that quietly drops the important detail.</p></article>
        <article><span>03</span><h3>Sit and get marked</h3><p>Answer without seeing the key. Then see your mark, per-question feedback and the exact source for every answer.</p></article>
      </div>
    </section>
  `;
  bindHome();
  if (typeof state.upload.uploading === "boolean" && state.upload.uploading) {
    window.requestAnimationFrame(() => appEl.querySelector("#uploadSubmit")?.focus());
  }
}

function allowedUploadFile(file) {
  const allowed = state.health?.acceptedExtensions || [".pdf", ".pptx", ".docx", ".png", ".jpg", ".jpeg", ".webp", ".txt", ".md"];
  return allowed.some((extension) => file.name.toLowerCase().endsWith(extension));
}

function bindHome() {
  const fileInput = appEl.querySelector("#fileInput");
  const form = appEl.querySelector("#uploadForm");
  const dropzone = appEl.querySelector(".dropzone");
  const titleInput = appEl.querySelector("#uploadTitleInput");
  const subjectInput = appEl.querySelector("#uploadSubjectInput");
  const subjectSelect = appEl.querySelector("#uploadSubjectSelect");
  const subjectHint = appEl.querySelector("#uploadSubjectHint");
  const subjectModes = [...appEl.querySelectorAll("input[name='uploadSubjectMode']")];
  const selectedMode = () =>
    !state.subjects.length
      ? "new"
      : subjectModes.find((input) => input.checked)?.value || state.upload.subjectMode || "existing";
  const syncDraft = () => {
    state.upload.title = titleInput?.value ?? state.upload.title;
    state.upload.subjectMode = selectedMode();
    if (subjectSelect?.value) state.upload.subjectId = subjectSelect.value;
    if (selectedMode() === "new") state.upload.subject = subjectInput?.value ?? state.upload.subject;
  };
  const updateSubjectHint = () => {
    if (!subjectHint) return;
    const value = subjectInput?.value || "";
    const match = state.subjects.find(
      (subject) => subjectNameKey(subject.name) === subjectNameKey(value)
    );
    subjectHint.textContent = match
      ? `“${match.name}” already exists — this topic will be added there.`
      : value.trim()
        ? "New subject — names are matched ignoring letter case, so an existing spelling will be reused."
        : "New subject — names are matched ignoring letter case.";
    subjectHint.classList.toggle("is-existing", Boolean(match));
  };

  const acceptFiles = (fileList) => {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;
    const unsupported = incoming.find((file) => !allowedUploadFile(file));
    if (unsupported) {
      state.upload.error = `“${unsupported.name}” is not a supported file. Use PDF, PPTX, DOCX, image (PNG/JPG/WEBP), TXT or Markdown.`;
      state.upload.files = [];
    } else if (incoming.length > 5) {
      state.upload.error = "Choose up to 5 files at a time.";
      state.upload.files = incoming.slice(0, 5);
    } else {
      state.upload.error = null;
      state.upload.files = incoming;
    }
    syncDraft();
    renderHome();
  };

  fileInput?.addEventListener("change", (event) => acceptFiles(event.target.files));
  titleInput?.addEventListener("input", (event) => {
    state.upload.title = event.target.value;
  });
  subjectInput?.addEventListener("input", (event) => {
    state.upload.subject = event.target.value;
    updateSubjectHint();
  });
  subjectSelect?.addEventListener("change", (event) => {
    state.upload.subjectId = event.target.value;
  });
  subjectModes.forEach((input) => {
    input.addEventListener("change", (event) => {
      if (!event.target.checked) return;
      syncDraft();
      state.upload.subjectMode = event.target.value;
      renderHome();
      appEl.querySelector(
        event.target.value === "new" ? "#uploadSubjectInput" : "#uploadSubjectSelect"
      )?.focus();
    });
  });
  appEl.querySelectorAll("[data-remove-file]").forEach((button) => {
    button.addEventListener("click", () => {
      const index = Number(button.dataset.removeFile);
      state.upload.files.splice(index, 1);
      state.upload.error = null;
      renderHome();
    });
  });
  appEl.querySelector("[data-scroll-top]")?.addEventListener("click", (event) => {
    event.preventDefault();
    window.scrollTo({ top: 0, behavior: "smooth" });
    fileInput?.focus();
  });
  dropzone?.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (!state.upload.uploading) dropzone.classList.add("is-over");
  });
  dropzone?.addEventListener("dragleave", () => dropzone.classList.remove("is-over"));
  dropzone?.addEventListener("drop", (event) => {
    event.preventDefault();
    dropzone.classList.remove("is-over");
    if (!state.upload.uploading) acceptFiles(event.dataTransfer.files);
  });
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (state.upload.uploading) return;
    syncDraft();
    const subjectMode = selectedMode();
    if (subjectMode === "new" && !state.upload.subject.trim()) {
      state.upload.error = "Name the new subject first.";
      renderHome();
      return;
    }
    if (subjectMode === "existing" && !state.upload.subjectId) {
      state.upload.error = "Choose a subject for this topic.";
      renderHome();
      return;
    }
    if (!state.upload.files.length) {
      state.upload.error = "Choose at least one file first.";
      renderHome();
      return;
    }
    const seq = state.seq;
    state.upload.uploading = true;
    state.upload.error = null;
    renderHome();
    try {
      const formData = new FormData();
      if (state.upload.title.trim()) formData.append("title", state.upload.title.trim());
      if (subjectMode === "existing") formData.append("subjectId", state.upload.subjectId);
      else formData.append("subject", state.upload.subject.trim());
      for (const file of state.upload.files) formData.append("files", file, file.name);
      const response = await fetch("/api/notebooks", { method: "POST", body: formData });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "The upload could not be read.");
      if (seq !== state.seq) return;
      state.upload = emptyUpload();
      navigate(`notebook/${encodeURIComponent(data.id)}`);
    } catch (error) {
      if (seq !== state.seq) return;
      state.upload.uploading = false;
      state.upload.error = error.message || "The upload could not be read.";
      renderHome();
      appEl.querySelector("#uploadError")?.scrollIntoView({ block: "nearest" });
    }
  });
}

/* ------------------------------------------------------------------ */
/* Library and subject containers                                      */
/* ------------------------------------------------------------------ */

function librarySubjectCardTemplate(subject) {
  const topics = subject.topics || [];
  const topicList = topics.length
    ? `<ul class="subject-topic-list">${topics
        .map(
          (topic) => `
            <li>
              <a href="#/notebook/${encodeURIComponent(topic.id)}">${esc(topic.title)}</a>
              <span>${topic.briefReady ? "Brief ready" : "Sources only"}${topic.flashcardCount ? ` · ${topic.flashcardCount} cards` : ""}${topic.examCount ? ` · ${topic.examCount} ${plural(topic.examCount, "exam")}` : ""}</span>
            </li>
          `
        )
        .join("")}</ul>`
    : `<p class="subject-card-empty">No topics yet. Open the subject to add your first set of notes.</p>`;
  return `
    <article class="subject-card">
      <div class="subject-card-head">
        <div>
          <p class="kicker">Subject</p>
          <h2>${esc(subject.name)}</h2>
        </div>
        <a class="subject-open-arrow" href="#/subject/${encodeURIComponent(subject.id)}" aria-label="Open ${esc(subject.name)}">↗</a>
      </div>
      <p class="subject-card-meta">${subject.topicCount} ${plural(subject.topicCount, "topic")} · ${subject.pastPaperCount} ${plural(subject.pastPaperCount, "past paper")} · ${subject.examCount} ${plural(subject.examCount, "subject exam")}</p>
      ${topicList}
      <a class="btn btn-outline btn-small" href="#/subject/${encodeURIComponent(subject.id)}">Open subject <span aria-hidden="true">→</span></a>
    </article>
  `;
}

function renderLibrary() {
  document.title = "Library — Marked";
  const subjects = state.subjects || [];
  appEl.innerHTML = `
    <section class="library-view shell">
      <div class="page-top">
        <a class="back-link" href="#/"><span aria-hidden="true">←</span> Home</a>
        <span class="page-top-meta">${subjects.length} ${plural(subjects.length, "subject")}</span>
      </div>
      <header class="library-head">
        <p class="kicker">Library</p>
        <h1>Your subjects.</h1>
        <p class="lede">Each subject holds its topics, past papers and mock exams. Open a topic for its brief, flashcards and study plan.</p>
      </header>
      <div class="library-guide">
        <span><b>01</b> Create a subject</span>
        <span><b>02</b> Add topics and notes</span>
        <span><b>03</b> Generate brief, flashcards or exams</span>
      </div>
      <details class="subject-create-details" ${subjects.length ? "" : "open"}>
        <summary class="btn btn-outline btn-small">New subject <span aria-hidden="true">＋</span></summary>
        <form id="libraryCreateForm" class="subject-create">
          <label class="field">
            <span>New subject</span>
            <input id="librarySubjectName" type="text" maxlength="80" placeholder="e.g. Machine Learning" required />
          </label>
          <button class="btn btn-primary" type="submit">Create subject <span aria-hidden="true">→</span></button>
          <p class="subject-name-hint" id="librarySubjectHint">Existing names are matched ignoring letter case.</p>
        </form>
      </details>
      <div class="notice notice-error" id="libraryError" role="alert" hidden></div>
      ${
        subjects.length
          ? `<div class="subject-grid">${subjects.map(librarySubjectCardTemplate).join("")}</div>`
          : `<div class="library-empty"><p class="kicker">No subjects yet</p><h3>Create your first subject.</h3><p>Create a subject to group its topics, past papers and exams.</p></div>`
      }
    </section>
  `;
  const form = appEl.querySelector("#libraryCreateForm");
  const libraryNameInput = appEl.querySelector("#librarySubjectName");
  const libraryHint = appEl.querySelector("#librarySubjectHint");
  libraryNameInput?.addEventListener("input", () => {
    if (!libraryHint) return;
    const match = state.subjects.find(
      (subject) => subjectNameKey(subject.name) === subjectNameKey(libraryNameInput.value)
    );
    libraryHint.textContent = match
      ? `“${match.name}” already exists — creating this will open that subject.`
      : "Existing names are matched ignoring letter case.";
    libraryHint.classList.toggle("is-existing", Boolean(match));
  });
  form?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const errorBox = appEl.querySelector("#libraryError");
    errorBox.hidden = true;
    const input = appEl.querySelector("#librarySubjectName");
    const name = input?.value.trim() || "";
    if (!name) {
      errorBox.textContent = "Name the subject first.";
      errorBox.hidden = false;
      input?.focus();
      return;
    }
    const button = form.querySelector("button[type='submit']");
    setButtonBusy(button, "Creating subject…");
    const seq = state.seq;
    try {
      const data = await api("/api/subjects", {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ name })
      });
      if (seq !== state.seq) return;
      navigate(`subject/${encodeURIComponent(data.subject.id)}`);
    } catch (error) {
      if (seq !== state.seq) return;
      resetButton(button, "Create subject →");
      errorBox.textContent = error.message || "The subject could not be created.";
      errorBox.hidden = false;
    }
  });
}

function pastPaperStale(entry, subject) {
  return Boolean(entry && (entry.paperRevision ?? 1) < (subject.paperRevision ?? 1));
}

function pastPaperAnalysisTemplate(entry, subject) {
  if (!entry) return "";
  const data = entry.data;
  const stale = pastPaperStale(entry, subject);
  return `
    <section class="paper-report">
      <div class="paper-report-head">
        <div>
          <p class="kicker">Pattern analysis${entry.model ? ` · ${esc(entry.model)}` : ""}</p>
          <h3>Pattern summary.</h3>
          <p>${esc(data.overview)}</p>
        </div>
        <span class="visual-count">${entry.coverage?.truncated ? "Partial source" : "All uploaded papers"}</span>
      </div>
      ${stale ? `<div class="notice notice-info">You uploaded more past papers after this report. Re-analyze to include them.</div>` : ""}
      <div class="paper-focus-grid">
        ${(data.focus || [])
          .map(
            (item) => `
              <article class="paper-focus is-${esc(item.priority)}">
                <span class="kicker">${esc(item.priority)} priority</span>
                <h4>${esc(item.topic)}</h4>
                <p>${esc(item.why)}</p>
                <span class="citations">${citationChips(item.sourceIds)}</span>
              </article>
            `
          )
          .join("")}
      </div>
      <div class="paper-report-columns">
        <section>
          <p class="kicker">Question formats</p>
          <ul>${(data.questionFormats || [])
            .map(
              (item) => `<li><strong>${esc(item.format)}</strong><p>${esc(item.detail)}</p><span class="citations">${citationChips(item.sourceIds)}</span></li>`
            )
            .join("")}</ul>
        </section>
        <section>
          <p class="kicker">Recurring patterns</p>
          <ul>${(data.recurringPatterns || [])
            .map(
              (item) => `<li><strong>${esc(item.pattern)}</strong><p>${esc(item.detail)}</p><span class="citations">${citationChips(item.sourceIds)}</span></li>`
            )
            .join("")}</ul>
        </section>
      </div>
      <section class="paper-recommendations">
        <p class="kicker">What to do next</p>
        <ol>${(data.recommendations || []).map((item) => `<li>${esc(item)}</li>`).join("")}</ol>
      </section>
    </section>
  `;
}

function pastPaperAnswersTemplate(entry, data) {
  if (!entry) return "";
  const paperName = new Map((data.pastPapers || []).map((paper) => [paper.id, paper.name]));
  const stale = pastPaperStale(entry, data.subject);
  return `
    <section class="paper-report paper-answers-report">
      <div class="paper-report-head">
        <div>
          <p class="kicker">Worked answers${entry.model ? ` · ${esc(entry.model)}` : ""}</p>
          <h3>Worked answers.</h3>
          <p>Restated questions, final answers and the working between them. Open an item to see the full solution and the passage behind it.</p>
        </div>
        <span class="visual-count">${entry.items?.length || 0} worked items</span>
      </div>
      ${stale ? `<div class="notice notice-info">New past papers were added after these answers. Generate them again to cover the new papers.</div>` : ""}
      <ol class="paper-answer-list">
        ${(entry.items || [])
          .map(
            (item, index) => `
              <li>
                <details class="paper-answer-item">
                  <summary>
                    <span class="paper-answer-no">${esc(item.number || String(index + 1).padStart(2, "0"))}</span>
                    <span class="paper-answer-q"><strong>${esc(paperName.get(item.paperId) || "Past paper")}</strong>${esc(clip(item.question, 155))}</span>
                  </summary>
                  <div class="paper-answer-body">
                    <div class="paper-answer-question"><span class="kicker">Question</span>${richParagraphs(item.question)}</div>
                    <div class="paper-answer-final"><span class="kicker">Answer</span>${richParagraphs(item.answer)}</div>
                    ${item.steps?.length ? `<div class="paper-answer-steps"><span class="kicker">Working</span><ol>${item.steps.map((step) => `<li>${inlineRich(step)}</li>`).join("")}</ol></div>` : ""}
                    <span class="citations">${citationChips(item.sourceIds)}</span>
                  </div>
                </details>
              </li>
            `
          )
          .join("")}
      </ol>
    </section>
  `;
}

function subjectPapersTemplate(data) {
  const subject = data.subject;
  const papers = data.pastPapers || [];
  const offline = !aiEnabled();
  return `
    <div class="tab-head">
      <div>
        <p class="kicker">Subject material</p>
        <h2>Past papers</h2>
        <p class="lede">Upload past papers to find repeated topics, question formats and common traps. Marked can also write worked answers and use the pattern in a new mock exam.</p>
      </div>
    </div>

    <form id="paperUploadForm" class="paper-upload">
      <label class="field">
        <span>Add past papers <small>multiple files OK</small></span>
        <input id="paperUploadInput" type="file" multiple accept=".pdf,.pptx,.docx,.png,.jpg,.jpeg,.webp,.txt,.md,.markdown" />
      </label>
      <button class="btn btn-outline" type="submit">Upload past papers <span aria-hidden="true">→</span></button>
    </form>
    <p class="inline-note">Past papers are kept separate from topic notes. Duplicate files are skipped by content hash. Scanned PDFs and photos are OCR'd page by page with the vision model. Existing reports stay visible but are marked out of date if you add another paper.</p>

    ${
      papers.length
        ? `<ul class="paper-file-list">
            ${papers.map((paper) => `<li><span class="source-id">PP</span><strong>${esc(paper.name)}</strong><span>${paper.blockCount} excerpt${plural(paper.blockCount, "")} · ${esc(paper.kind.toUpperCase())}</span></li>`).join("")}
          </ul>
          <div class="paper-actions">
            <button class="btn btn-primary" type="button" data-paper-action="analyze" ${offline ? "disabled" : ""}>${data.pastPaperAnalysis ? "Re-analyze pattern" : "Analyze pattern"} <span aria-hidden="true">→</span></button>
            <button class="btn btn-outline" type="button" data-paper-action="answers" ${offline ? "disabled" : ""}>${data.pastPaperAnswers ? "Refresh worked answers" : "Write worked answers"} <span aria-hidden="true">→</span></button>
          </div>
          ${offline ? `<p class="inline-note">AI is offline. Uploaded papers stay available; reconnect AI to generate analysis and answers.</p>` : ""}
          ${data.pastPaperAnalysis ? pastPaperAnalysisTemplate(data.pastPaperAnalysis, subject) : `<p class="inline-note">No pattern analysis yet. Press “Analyze pattern”.</p>`}
          ${data.pastPaperAnswers ? pastPaperAnswersTemplate(data.pastPaperAnswers, data) : ""}
          ${data.pastPaperAnalysis ? `<p class="paper-next-link"><a class="btn btn-outline" href="#/subject/${encodeURIComponent(subject.id)}/exams">Build an exam from this pattern <span aria-hidden="true">→</span></a></p>` : ""}
        `
        : `<div class="plan-empty"><p class="kicker">Past papers</p><h3>No past papers yet.</h3><p>Upload one or more papers above. The analysis cites the page or slide it uses.</p></div>`
    }
  `;
}

function subjectExamRowTemplate(subject, exam) {
  const last = exam.attempts?.at(-1) || null;
  const completed = exam.status === "completed" && last;
  const base = encodeURIComponent(subject.id);
  const action = completed
    ? `<a class="btn btn-outline btn-small" href="#/subject/${base}/result/${encodeURIComponent(exam.id)}/${encodeURIComponent(last.id)}">View result</a>`
    : `<a class="btn btn-primary btn-small" href="#/subject/${base}/exam/${encodeURIComponent(exam.id)}">Start exam <span aria-hidden="true">→</span></a>`;
  return `
    <article class="exam-row ${completed ? "is-completed" : ""}">
      <div class="exam-row-main">
        <div class="exam-row-title">
          <span class="exam-number">${esc(exam.title)}</span>
          ${completed ? `<span class="badge is-good">Marked</span>` : `<span class="badge is-neutral">Ready</span>`}
          ${exam.usedPattern ? `<span class="badge is-neutral">Past-paper pattern</span>` : ""}
        </div>
        <p>${esc((exam.topicTitles || []).join(" · "))} · ${exam.questionCount} questions · ${exam.totalMarks} marks · ${exam.durationMinutes} min</p>
      </div>
      ${completed ? `<div class="exam-row-mark"><strong>${last.marksEarned}/${last.totalMarks}</strong><span>${percentText(last.percentage)}</span></div>` : ""}
      <div class="exam-row-action">${action}</div>
    </article>
  `;
}

function subjectExamsTemplate(data) {
  const subject = data.subject;
  const topics = subject.topics || [];
  const exams = [...(data.exams || [])].reverse();
  const offline = !aiEnabled();
  const hasPattern = Boolean(data.pastPaperAnalysis?.data);
  if (!topics.length) {
    return `<div class="plan-empty"><p class="kicker">Subject mock exams</p><h3>Add a topic first.</h3><p>A subject exam needs at least one topic with notes. Add a topic from the Overview tab.</p></div>`;
  }
  return `
    <div class="tab-head">
      <div>
        <p class="kicker">Subject mock exams</p>
        <h2>Create a subject mock exam.</h2>
        <p class="lede">Pick one or more topics. Marked builds one timed exam from their sources. You can also use the past-paper pattern.</p>
      </div>
    </div>
    <form id="subjectExamForm" class="exam-setup subject-exam-setup">
      <fieldset class="subject-topic-picker">
        <legend>Topics to include</legend>
        ${topics
          .map(
            (topic) => `<label><input type="checkbox" name="subjectTopic" value="${esc(topic.id)}" checked /> <span>${esc(topic.title)}</span><small>${topic.sourceBlockCount} sources</small></label>`
          )
          .join("")}
      </fieldset>
      <div class="exam-setup-form">
        <label class="field">
          <span>Questions</span>
          <select id="subjectQuestionCount">
            <option value="5">5 questions</option>
            <option value="10" selected>10 questions</option>
            <option value="15">15 questions</option>
          </select>
        </label>
        <label class="field">
          <span>Time limit</span>
          <select id="subjectDurationMinutes">
            <option value="10">10 minutes</option>
            <option value="20" selected>20 minutes</option>
            <option value="30">30 minutes</option>
            <option value="45">45 minutes</option>
            <option value="60">60 minutes</option>
          </select>
        </label>
        <label class="subject-pattern-toggle ${hasPattern ? "" : "is-disabled"}">
          <input id="subjectUsePattern" type="checkbox" ${hasPattern ? "" : "disabled"} />
          <span>Use past-paper pattern${hasPattern ? "" : " · analyze a paper first"}</span>
        </label>
        <button class="btn btn-primary" type="submit" ${offline ? "disabled" : ""}>Generate subject exam <span aria-hidden="true">→</span></button>
      </div>
      ${offline ? `<p class="inline-note">${esc(aiOffMessage())}</p>` : `<p class="inline-note">The question mix always contains multiple choice, calculation and written answers.</p>`}
    </form>
    <div class="exam-history">
      <div class="subhead-row"><h3>${exams.length ? "Subject exam history" : "No subject exams yet"}</h3></div>
      ${
        exams.length
          ? exams.map((exam) => subjectExamRowTemplate(subject, exam)).join("")
          : `<p class="empty-inline">Generated subject exams will appear here.</p>`
      }
    </div>
  `;
}

function subjectOverviewTemplate(data) {
  const subject = data.subject;
  const topics = subject.topics || [];
  let next;
  if (!topics.length) {
    next = {
      title: "Add a topic to this subject.",
      copy: "Start with one set of notes. You can add more topics later.",
      action: `<button class="btn btn-primary" type="button" data-add-topic>Add a topic <span aria-hidden="true">→</span></button>`
    };
  } else if (!subject.pastPaperAnalysisReady) {
    next = {
      title: "Add past papers or open a topic.",
      copy: "Upload past papers to see exam patterns. Or open a topic to read its brief, flashcards and study plan.",
      action: `<a class="btn btn-primary" href="#/subject/${encodeURIComponent(subject.id)}/papers">Add past papers <span aria-hidden="true">→</span></a><a class="btn btn-outline" href="#/notebook/${encodeURIComponent(topics[0].id)}/brief">Open a study brief</a>`
    };
  } else if (!subject.examCount) {
    next = {
      title: "Create a subject mock exam.",
      copy: "Pick one or more topics. You can also use the past-paper pattern.",
      action: `<a class="btn btn-primary" href="#/subject/${encodeURIComponent(subject.id)}/exams">Build a subject exam <span aria-hidden="true">→</span></a><a class="btn btn-outline" href="#/subject/${encodeURIComponent(subject.id)}/papers">Review the pattern</a>`
    };
  } else {
    next = {
      title: "Choose a topic or subject exam.",
      copy: "Open a topic to review its brief, flashcards, mistakes and study plan. You can add more files at any time.",
      action: `<a class="btn btn-outline" href="#/subject/${encodeURIComponent(subject.id)}/exams">Subject exams <span aria-hidden="true">→</span></a>`
    };
  }
  return `
    <div class="subject-next">
      <div>
        <p class="kicker">Next step</p>
        <h2>${esc(next.title)}</h2>
        <p>${esc(next.copy)}</p>
      </div>
      <div class="subject-next-actions">${next.action}</div>
    </div>
    <div class="subject-flow" aria-label="Subject workflow">
      <span class="${topics.length ? "is-done" : "is-current"}"><b>01</b> Topic notes</span>
      <span class="${subject.pastPaperCount ? "is-done" : ""}"><b>02</b> Past papers</span>
      <span class="${subject.examCount ? "is-done" : ""}"><b>03</b> Subject exam</span>
    </div>
    <div class="subhead-row subject-topics-heading">
      <div><p class="kicker">Topics</p><h2>Your topics</h2></div>
      ${topics.length ? `<button class="btn btn-outline btn-small" type="button" data-add-topic>Add a topic</button>` : ""}
    </div>
    ${
      topics.length
          ? `<div class="library-grid subject-topic-grid">${topics.map((topic) => notebookCardTemplate(topic, { hideSubject: true })).join("")}</div>`
        : `<div class="plan-empty"><p class="kicker">No topics yet</p><h3>Add your first set of notes.</h3><p>Upload one or more files. You can add more files to this topic later.</p></div>`
    }
  `;
}

function renderSubject(data, tab = "overview") {
  cleanupVisual3d();
  const subject = data.subject;
  document.title = `${subject.name} — Marked`;
  const base = `#/subject/${encodeURIComponent(subject.id)}`;
  const railGroups = [
    {
      label: "Subject",
      items: [
        { key: "overview", label: "Overview", icon: "overview", href: base },
        { key: "papers", label: "Past papers", icon: "papers", href: `${base}/papers`, count: subject.pastPaperCount || null },
        { key: "exams", label: "Subject exams", icon: "exams", href: `${base}/exams`, count: subject.examCount || null }
      ]
    },
    {
      label: "Topics",
      items: (subject.topics || []).map((topic) => ({
        key: `topic-${topic.id}`,
        label: topic.title,
        icon: "topic",
        href: `#/notebook/${encodeURIComponent(topic.id)}`,
        topic: true
      }))
    }
  ];
  const body =
    tab === "papers"
      ? subjectPapersTemplate(data)
      : tab === "exams"
        ? subjectExamsTemplate(data)
        : subjectOverviewTemplate(data);
  appEl.innerHTML = `
    <section class="subject-view shell">
      <div class="page-top">
        ${breadcrumbTemplate([{ label: "Library", href: "#/library" }, { label: subject.name }])}
        <span class="page-top-meta">Subject · ${subject.topicCount} ${plural(subject.topicCount, "topic")}</span>
      </div>
      <header class="subject-head">
        <p class="kicker">Subject</p>
        <h1>${esc(subject.name)}</h1>
        <p class="notebook-meta">${subject.topicCount} ${plural(subject.topicCount, "topic")} · ${subject.pastPaperCount} ${plural(subject.pastPaperCount, "past paper")} · ${subject.examCount} ${plural(subject.examCount, "subject exam")}</p>
      </header>
      <div class="workspace-layout">
        ${workspaceRailTemplate(railGroups, tab, "Subject sections")}
        <div class="workspace-main">
          <div class="notice notice-error" id="subjectError" role="alert" hidden></div>
          <div class="subject-body">${body}</div>
        </div>
      </div>
    </section>
  `;
  bindSubject(data, tab);
}

async function loadSubjectIntoView(id, tab = "overview") {
  const data = await api(`/api/subjects/${encodeURIComponent(id)}`);
  state.currentSubject = data;
  state.sourceLookup = Object.fromEntries(
    (data.pastPaperSources || []).map((source) => [source.id, source])
  );
  renderSubject(data, tab);
}

function showSubjectError(message) {
  const box = appEl.querySelector("#subjectError");
  if (!box) return;
  box.textContent = message;
  box.hidden = false;
  box.scrollIntoView({ block: "nearest" });
}

function hideSubjectError() {
  const box = appEl.querySelector("#subjectError");
  if (box) box.hidden = true;
}

function bindSubject(data, tab) {
  const subject = data.subject;
  const id = subject.id;
  const seq = state.seq;
  appEl.querySelectorAll("[data-add-topic]").forEach((button) => {
    button.addEventListener("click", () => {
      state.pendingUploadSubjectId = subject.id;
      navigate("/");
      window.setTimeout(() => {
        appEl.querySelector(".upload-card")?.scrollIntoView({ behavior: "smooth", block: "center" });
        appEl.querySelector("#uploadTitleInput")?.focus();
      }, 150);
    });
  });

  const paperUpload = appEl.querySelector("#paperUploadForm");
  paperUpload?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (paperUpload.dataset.busy === "true") return;
    const input = appEl.querySelector("#paperUploadInput");
    const files = Array.from(input?.files || []);
    if (!files.length) {
      showSubjectError("Choose one or more past-paper files first.");
      return;
    }
    hideSubjectError();
    const button = paperUpload.querySelector("button[type='submit']");
    const label = button.innerHTML;
    paperUpload.dataset.busy = "true";
    setButtonBusy(button, "Reading papers…");
    try {
      const body = new FormData();
      for (const file of files) body.append("files", file, file.name);
      const response = await fetch(`/api/subjects/${encodeURIComponent(id)}/papers`, { method: "POST", body });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || "The past papers could not be read.");
      if (seq !== state.seq) return;
      await loadSubjectIntoView(id, "papers");
      const skipped = payload.skipped?.length
        ? ` ${payload.skipped.length} duplicate${plural(payload.skipped.length, "")} skipped.`
        : "";
      showToast(`${payload.added?.length || 0} past paper${plural(payload.added?.length || 0, "")} added.${skipped}`);
    } catch (error) {
      if (seq !== state.seq) return;
      paperUpload.dataset.busy = "false";
      button.disabled = false;
      button.classList.remove("is-busy");
      button.innerHTML = label;
      showSubjectError(error.message || "The past papers could not be uploaded.");
    }
  });

  appEl.querySelectorAll("[data-paper-action]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (button.disabled) return;
      hideSubjectError();
      const action = button.dataset.paperAction;
      const label = button.innerHTML;
      setButtonBusy(button, action === "analyze" ? "Reading the pattern…" : "Writing worked answers…");
      try {
        await api(
          `/api/subjects/${encodeURIComponent(id)}/papers/${action === "analyze" ? "analyze" : "answers"}`,
          { method: "POST", headers: JSON_HEADERS, body: "{}" }
        );
        if (seq !== state.seq) return;
        await loadSubjectIntoView(id, "papers");
        showToast(action === "analyze" ? "Past-paper pattern ready." : "Worked answers ready.");
      } catch (error) {
        if (seq !== state.seq) return;
        button.disabled = false;
        button.classList.remove("is-busy");
        button.innerHTML = label;
        showSubjectError(error.message || "That paper report could not be generated.");
      }
    });
  });

  const examForm = appEl.querySelector("#subjectExamForm");
  examForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!aiEnabled()) return;
    hideSubjectError();
    const topicIds = [...examForm.querySelectorAll("input[name='subjectTopic']:checked")].map(
      (input) => input.value
    );
    if (!topicIds.length) {
      showSubjectError("Choose at least one topic for the subject exam.");
      return;
    }
    const button = examForm.querySelector("button[type='submit']");
    const label = button.innerHTML;
    const questionCount = Number(appEl.querySelector("#subjectQuestionCount")?.value || 10);
    const durationMinutes = Number(appEl.querySelector("#subjectDurationMinutes")?.value || 20);
    const usePattern = Boolean(appEl.querySelector("#subjectUsePattern")?.checked);
    setButtonBusy(button, "Writing a subject exam…");
    try {
      const result = await api(`/api/subjects/${encodeURIComponent(id)}/exams`, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ topicIds, questionCount, durationMinutes, usePattern })
      });
      if (seq !== state.seq) return;
      navigate(`subject/${encodeURIComponent(id)}/exam/${encodeURIComponent(result.examId)}`);
    } catch (error) {
      if (seq !== state.seq) return;
      button.disabled = false;
      button.classList.remove("is-busy");
      button.innerHTML = label;
      showSubjectError(error.message || "The subject exam could not be generated.");
    }
  });
}

/* ------------------------------------------------------------------ */
/* Notebook                                                            */
/* ------------------------------------------------------------------ */

function fileSummaryTemplate(file) {
  return `
    <div class="file-summary">
      <span class="file-kind">${esc(file.kind.toUpperCase())}</span>
      <div><strong>${esc(file.name)}</strong><span>${file.unitCount} ${esc(file.unit || "sections")} · ${formatBytes(file.bytes)}</span></div>
    </div>
  `;
}

function sourceListTemplate(sources) {
  return sources
    .map(
      (source) => `
        <details class="source-block">
          <summary>
            <span class="source-id">${esc(source.id)}</span>
            <span class="source-locator">${esc(source.fileName || "Source")} · ${esc(source.locator)}</span>
            <span class="source-preview">${esc(clip(source.text, 96))}</span>
          </summary>
          <div class="source-text">${esc(source.text)}</div>
        </details>
      `
    )
    .join("");
}

function sourceArtifactStale(notebook, artifact) {
  return Boolean(
    artifact && (artifact.sourceRevision ?? 1) < (notebook.sourceRevision ?? 1)
  );
}

function sourcesTabTemplate(data) {
  const files = data.files || [];
  return `
    <div class="tab-head">
      <div>
        <p class="kicker">Sources</p>
        <h2>Topic sources</h2>
        <p class="lede">These are the passages Marked uses for citations. Open a row to read the extracted text.</p>
      </div>
      <a class="btn btn-outline" href="#/notebook/${encodeURIComponent(data.notebook.id)}/brief">Study brief <span aria-hidden="true">→</span></a>
    </div>
    <div class="file-row">${files.map(fileSummaryTemplate).join("")}</div>
    <form id="appendFilesForm" class="append-files">
      <label class="field">
        <span>Add more notes to this topic <small>PDF, PPTX, DOCX, image (PNG/JPG/WEBP), TXT or Markdown · several files OK</small></span>
        <input id="appendFilesInput" type="file" multiple accept=".pdf,.pptx,.docx,.png,.jpg,.jpeg,.webp,.txt,.md,.markdown" />
      </label>
      <button class="btn btn-outline" type="submit">Append files <span aria-hidden="true">→</span></button>
    </form>
    <p class="inline-note">Existing files and notes stay in place. A file with the same content hash is skipped. After an append, the old brief, flashcards and exams remain until you regenerate them and are marked as out of date.</p>
    <div class="source-list">${sourceListTemplate(data.sources)}</div>
    ${
      !data.brief
        ? `<div class="next-card">
            <div><span class="kicker">Next</span><h3>Generate a study brief.</h3><p>A short brief with key ideas, formulas, definitions and citations.</p></div>
            <a class="btn btn-primary" href="#/notebook/${encodeURIComponent(data.notebook.id)}/brief">Open study brief <span aria-hidden="true">→</span></a>
          </div>`
        : ""
    }
  `;
}

function briefSectionTemplate(section) {
  const examples = Array.isArray(section.workedExamples) ? section.workedExamples : [];
  const formulas = section.formula
    ? String(section.formula)
        .split(/\r?\n+/)
        .map((formula) => formula.trim())
        .filter(Boolean)
    : [];
  return `
    <section class="brief-section">
      <div class="brief-section-head">
        <h3>${esc(section.heading)}</h3>
        <span class="citations">${citationChips(section.sourceIds)}</span>
      </div>
      <p class="brief-summary">${esc(section.summary)}</p>
      ${formulas.map((formula) => `<div class="formula" data-tex="${esc(formula)}">${esc(formula)}</div>`).join("")}
      <ul class="brief-bullets">${section.bullets.map((bullet) => `<li>${esc(bullet)}</li>`).join("")}</ul>
      ${
        examples.length
          ? `<div class="worked-examples">
              ${examples
                .map(
                  (example) => `
                    <article class="worked-example">
                      <div class="worked-example-head">
                        <div>
                          <p class="kicker">Worked example · from your notes</p>
                          <h4>${esc(example.title)}</h4>
                        </div>
                        <span class="citations">${citationChips(example.sourceIds)}</span>
                      </div>
                      <p class="worked-example-question"><strong>Question.</strong> ${esc(example.question)}</p>
                      <ol class="worked-example-steps">${example.steps.map((step) => `<li>${esc(step)}</li>`).join("")}</ol>
                      <p class="worked-example-answer"><span>Final answer</span>${esc(example.answer)}</p>
                    </article>
                  `
                )
                .join("")}
            </div>`
          : ""
      }
    </section>
  `;
}

function briefVisualToolbarTemplate(data) {
  if (!aiEnabled()) return "";
  const current = data.brief?.diagram?.type || "";
  const manual = Boolean(data.brief?.visualMeta?.manual);
  const choices = [
    ["auto", "Auto"],
    ["flow", "Process flow"],
    ["compare", "Compare"],
    ["plot", "Try a plot"]
  ];
  return `
    <section class="brief-visual-tools" aria-label="Visual note controls">
      <div class="brief-visual-tools-copy">
        <p class="kicker">Visual note controls</p>
        <strong>Choose what Marked should draw from your notes.</strong>
        <span>This rebuilds only the visual. Your written study notes stay as they are.</span>
      </div>
      <div class="brief-visual-choices" role="group" aria-label="Visual format">
        ${choices
          .map(([kind, label]) => {
            const active = kind === "auto" ? !manual : manual && current === kind;
            return `<button class="visual-choice${active ? " is-active" : ""}" type="button" data-brief-visual="${kind}" aria-pressed="${active ? "true" : "false"}">${label}</button>`;
          })
          .join("")}
      </div>
      <p class="brief-visual-hint">Auto lets Marked choose. Try a plot asks for a chart only when your notes contain real numeric values. Interactive 3D appears automatically when the notes fit a supported structure.</p>
    </section>
  `;
}

function briefDiagramTemplate(diagram) {
  if (!diagram) return "";
  if (diagram.type === "plot") return plotDiagramTemplate(diagram);
  if (diagram.type === "scene3d") return scene3dDiagramTemplate(diagram);
  if (!["flow", "compare"].includes(diagram.type)) return "";
  const caption = diagram.caption
    ? `<p class="visual-caption">${esc(diagram.caption)}</p>`
    : "";

  if (diagram.type === "flow") {
    const steps = Array.isArray(diagram.steps) ? diagram.steps : [];
    if (steps.length < 2) return "";
    return `
      <figure class="visual-note visual-flow" style="--visual-cols:${steps.length}">
        <figcaption class="visual-head">
          <div>
            <p class="kicker">Visual note · Process flow</p>
            <h3>${esc(diagram.title)}</h3>
            ${caption}
          </div>
          <span class="visual-count">${steps.length} steps</span>
        </figcaption>
        <ol class="visual-flow-list">
          ${steps
            .map(
              (step, index) => `
                <li class="visual-step">
                  <div class="visual-step-top">
                    <span class="visual-step-index">${String(index + 1).padStart(2, "0")}</span>
                    <span class="visual-step-label">${esc(step.label)}</span>
                  </div>
                  <p>${esc(step.detail)}</p>
                  <span class="citations">${citationChips(step.sourceIds)}</span>
                </li>
              `
            )
            .join("")}
        </ol>
        ${diagram.cycle ? `<p class="visual-cycle"><span aria-hidden="true">↺</span> The process then repeats from the first step.</p>` : ""}
      </figure>
    `;
  }

  const columns = Array.isArray(diagram.columns) ? diagram.columns : [];
  if (columns.length < 2) return "";
  return `
    <figure class="visual-note visual-compare" style="--visual-cols:${columns.length}">
      <figcaption class="visual-head">
        <div>
          <p class="kicker">Visual note · Side by side</p>
          <h3>${esc(diagram.title)}</h3>
          ${caption}
        </div>
        <span class="visual-count">${columns.length} concepts</span>
      </figcaption>
      <div class="visual-compare-grid">
        ${columns
          .map(
            (column) => `
              <section class="visual-column">
                <h4>${esc(column.heading)}</h4>
                <ul>${(column.items || []).map((item) => `<li>${esc(item)}</li>`).join("")}</ul>
                <span class="citations">${citationChips(column.sourceIds)}</span>
              </section>
            `
          )
          .join("")}
      </div>
    </figure>
  `;
}

const PLOT_COLORS = ["#abff02", "#72ddc6", "#f4e4a5", "#ff9c69"];
const PLOT_WIDTH = 860;
const PLOT_HEIGHT = 430;
const PLOT_MARGIN = { top: 30, right: 28, bottom: 67, left: 76 };

function plotFormatNumber(value, step = 1) {
  const absolute = Math.abs(value);
  if (absolute >= 1000000) return `${Number((value / 1000000).toFixed(1))}M`;
  if (absolute >= 1000) return `${Number((value / 1000).toFixed(1))}k`;
  if (step > 0 && step < 1) {
    const decimals = Math.min(4, Math.max(0, Math.ceil(-Math.log10(step))));
    return String(Number(value.toFixed(decimals)));
  }
  return String(Number(value.toFixed(absolute < 1 ? 2 : 0)));
}

function plotTicks(min, max, count = 5) {
  let low = Number(min);
  let high = Number(max);
  if (!Number.isFinite(low) || !Number.isFinite(high)) return { min: 0, max: 1, ticks: [0, 1], step: 1 };
  if (low === high) {
    high = low + 1;
    low -= 1;
  }
  const rough = (high - low) / Math.max(1, count - 1);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const normalized = rough / magnitude;
  const step =
    (normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 2.5 ? 2.5 : normalized <= 5 ? 5 : 10) *
    magnitude;
  const start = Math.floor(low / step) * step;
  const end = Math.ceil(high / step) * step;
  const ticks = [];
  for (let value = start, guard = 0; value <= end + step * 1e-8 && guard < 30; value += step, guard += 1) {
    ticks.push(Number(value.toPrecision(12)));
  }
  return { min: start, max: end, ticks, step };
}

function plotSvg(plot) {
  const { width, height, top, right, bottom, left } = {
    width: PLOT_WIDTH,
    height: PLOT_HEIGHT,
    ...PLOT_MARGIN
  };
  const innerW = width - left - right;
  const innerH = height - top - bottom;
  const chart = plot.chart;
  let yDomain;
  let xDomain;
  const parts = [];

  function yScale(value, domain) {
    return top + (1 - (value - domain.min) / (domain.max - domain.min)) * innerH;
  }
  function xScale(value, domain) {
    return left + ((value - domain.min) / (domain.max - domain.min)) * innerW;
  }
  function grid(value, domain, label) {
    const y = yScale(value, domain);
    parts.push(`<line class="plot-gridline" x1="${left}" y1="${y.toFixed(1)}" x2="${width - right}" y2="${y.toFixed(1)}"></line>`);
    parts.push(`<text class="plot-tick" x="${left - 12}" y="${(y + 4).toFixed(1)}" text-anchor="end">${esc(label)}</text>`);
  }
  function axisTitles() {
    parts.push(`<text class="plot-axis-label" x="${left + innerW / 2}" y="${height - 12}" text-anchor="middle">${esc(plot.xLabel)}</text>`);
    parts.push(
      `<text class="plot-axis-label" transform="rotate(-90 18 ${top + innerH / 2})" x="18" y="${top + innerH / 2}" text-anchor="middle">${esc(plot.yLabel)}</text>`
    );
    parts.push(`<line class="plot-axisline" x1="${left}" y1="${top + innerH}" x2="${width - right}" y2="${top + innerH}"></line>`);
  }

  if (chart === "bar") {
    const bars = plot.bars || [];
    const values = bars.map((bar) => bar.value);
    yDomain = plotTicks(
      plot.yMin ?? Math.min(0, ...values),
      plot.yMax ?? Math.max(0, ...values),
      5
    );
    for (const value of yDomain.ticks) grid(value, yDomain, plotFormatNumber(value, yDomain.step));
    const slot = innerW / bars.length;
    const barWidth = Math.min(64, slot * 0.58);
    const baseY = Math.min(top + innerH, Math.max(top, yScale(0, yDomain)));
    bars.forEach((bar, index) => {
      const center = left + slot * (index + 0.5);
      const yValue = yScale(bar.value, yDomain);
      const y = Math.min(baseY, yValue);
      const barHeight = Math.max(1, Math.abs(baseY - yValue));
      parts.push(
        `<rect class="plot-bar" x="${(center - barWidth / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${barWidth.toFixed(1)}" height="${barHeight.toFixed(1)}" fill="${PLOT_COLORS[index % PLOT_COLORS.length]}"></rect>`
      );
      parts.push(
        `<text class="plot-value" x="${center.toFixed(1)}" y="${(bar.value >= 0 ? y - 8 : y + barHeight + 14).toFixed(1)}" text-anchor="middle">${esc(plotFormatNumber(bar.value, 0.01))}</text>`
      );
      parts.push(
        `<text class="plot-tick plot-bar-label" x="${center.toFixed(1)}" y="${top + innerH + 20}" text-anchor="end" transform="rotate(-26 ${center.toFixed(1)} ${top + innerH + 20})">${esc(clip(bar.label, 24))}</text>`
      );
    });
    axisTitles();
  } else {
    const series = plot.series || [];
    const guides = plot.guides || [];
    const xs = series.flatMap((item) => item.points.map((point) => point.x));
    const ys = series.flatMap((item) => item.points.map((point) => point.y));
    guides.forEach((guide) => {
      xs.push(guide.from[0], guide.to[0]);
      ys.push(guide.from[1], guide.to[1]);
    });
    if (plot.xMin !== undefined) xs.push(plot.xMin);
    if (plot.xMax !== undefined) xs.push(plot.xMax);
    if (plot.yMin !== undefined) ys.push(plot.yMin);
    if (plot.yMax !== undefined) ys.push(plot.yMax);
    xDomain = plotTicks(plot.xMin ?? Math.min(...xs), plot.xMax ?? Math.max(...xs), 5);
    yDomain = plotTicks(plot.yMin ?? Math.min(...ys), plot.yMax ?? Math.max(...ys), 5);
    for (const value of yDomain.ticks) grid(value, yDomain, plotFormatNumber(value, yDomain.step));
    for (const value of xDomain.ticks) {
      const x = xScale(value, xDomain);
      parts.push(`<line class="plot-gridline" x1="${x.toFixed(1)}" y1="${top}" x2="${x.toFixed(1)}" y2="${top + innerH}"></line>`);
      parts.push(`<text class="plot-tick" x="${x.toFixed(1)}" y="${top + innerH + 20}" text-anchor="middle">${esc(plotFormatNumber(value, xDomain.step))}</text>`);
    }
    for (const guide of guides) {
      const x1 = xScale(guide.from[0], xDomain);
      const y1 = yScale(guide.from[1], yDomain);
      const x2 = xScale(guide.to[0], xDomain);
      const y2 = yScale(guide.to[1], yDomain);
      parts.push(`<line class="plot-guide" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}"></line>`);
      if (guide.label) {
        parts.push(`<text class="plot-guide-label" x="${((x1 + x2) / 2).toFixed(1)}" y="${((y1 + y2) / 2 - 9).toFixed(1)}" text-anchor="middle">${esc(guide.label)}</text>`);
      }
    }
    series.forEach((item, index) => {
      const color = PLOT_COLORS[index % PLOT_COLORS.length];
      const points = item.points.map((point) => ({
        x: xScale(point.x, xDomain),
        y: yScale(point.y, yDomain)
      }));
      if (chart === "line") {
        parts.push(
          `<polyline class="plot-line" points="${points.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(" ")}" fill="none" stroke="${color}"></polyline>`
        );
      }
      for (const point of points) {
        parts.push(
          `<circle class="plot-point" cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="${chart === "line" ? 3.2 : 4.2}" fill="${color}"></circle>`
        );
      }
    });
    axisTitles();
  }

  return `<svg class="plot-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(plot.title)}" preserveAspectRatio="xMidYMid meet"><title>${esc(plot.title)}</title>${parts.join("")}</svg>`;
}

function plotDiagramTemplate(plot) {
  const caption = plot.caption ? `<p class="visual-caption">${esc(plot.caption)}</p>` : "";
  const chartLabel = { bar: "Bar chart", line: "Line plot", scatter: "Scatter plot" }[plot.chart] || "Plot";
  const countLabel = plot.chart === "bar"
    ? `${(plot.bars || []).length} bars`
    : `${(plot.series || []).length} series`;
  const legend = plot.chart === "bar"
    ? ""
    : `<div class="visual-plot-legend">${(plot.series || [])
        .map(
          (series, index) =>
            `<span><i style="--plot-color:${PLOT_COLORS[index % PLOT_COLORS.length]}"></i>${esc(series.label)}</span>`
        )
        .join("")}</div>`;
  return `
    <figure class="visual-note visual-plot">
      <figcaption class="visual-head">
        <div>
          <p class="kicker">Visual note · ${esc(chartLabel)}</p>
          <h3>${esc(plot.title)}</h3>
          ${caption}
        </div>
        <span class="visual-count">${esc(countLabel)}</span>
      </figcaption>
      ${legend}
      <div class="visual-plot-scroll">${plotSvg(plot)}</div>
      <div class="visual-plot-source"><span class="citations">${citationChips(plot.sourceIds)}</span></div>
    </figure>
  `;
}

const SCENE3D_PRESET_NAMES = {
  atom: "Atom",
  solar_system: "Solar system",
  cell: "Cell",
  volcano: "Volcano"
};

function scene3dDiagramTemplate(scene) {
  const caption = scene.caption ? `<p class="visual-caption">${esc(scene.caption)}</p>` : "";
  const presetName = SCENE3D_PRESET_NAMES[scene.preset] || "3D model";
  const labels = Array.isArray(scene.labels) ? scene.labels : [];
  return `
    <figure class="visual-note visual-scene3d">
      <figcaption class="visual-head">
        <div>
          <p class="kicker">Visual note · Interactive 3D</p>
          <h3>${esc(scene.title)}</h3>
          ${caption}
        </div>
        <span class="visual-count">Preset · ${esc(presetName)}</span>
      </figcaption>
      <div
        class="visual-3d-stage"
        data-visual3d="${esc(JSON.stringify(scene))}"
        tabindex="0"
        role="group"
        aria-label="${esc(`${scene.title}. ${scene.caption || "A 3D study model."} Drag or use arrow keys to rotate.`)}"
      >
        <canvas class="visual-3d-canvas" aria-hidden="true"></canvas>
        <div class="visual-3d-pins" aria-hidden="true"></div>
        <p class="visual-3d-fallback" hidden>3D view unavailable in this browser. The labelled parts below still explain the model.</p>
        <span class="visual-3d-hint" aria-hidden="true">Drag to rotate · scroll to zoom</span>
      </div>
      <ol class="visual-3d-labels">
        ${labels
          .map(
            (label, index) => `
              <li class="visual-3d-label">
                <span class="visual-3d-label-index">${String(index + 1).padStart(2, "0")}</span>
                <div class="visual-3d-label-copy">
                  <strong>${esc(label.label)}</strong>
                  ${label.detail ? `<p>${esc(label.detail)}</p>` : ""}
                  <span class="citations">${citationChips(label.sourceIds)}</span>
                </div>
              </li>
            `
          )
          .join("")}
      </ol>
    </figure>
  `;
}

function seededRandom(seed) {
  let value = Math.abs(Number(seed) || 1) % 2147483647 || 1;
  return () => {
    value = (value * 16807) % 2147483647;
    return (value - 1) / 2147483646;
  };
}

function buildThreePreset(spec, THREE) {
  const group = new THREE.Group();
  const anchors = {};
  const add = (geometry, material, position = [0, 0, 0], rotation = [0, 0, 0], scale = null) => {
    const object = new THREE.Mesh(geometry, material);
    object.position.set(...position);
    object.rotation.set(...rotation);
    if (scale) object.scale.set(...scale);
    group.add(object);
    return object;
  };

  if (spec.preset === "atom") {
    const electronCount = Number.isInteger(spec.params?.electronCount)
      ? spec.params.electronCount
      : 8;
    const shellCounts =
      electronCount <= 2
        ? [electronCount]
        : electronCount <= 10
          ? [2, electronCount - 2]
          : [2, 8, electronCount - 10];
    const protonMaterial = new THREE.MeshStandardMaterial({
      color: 0xabff02,
      emissive: 0x314d00,
      emissiveIntensity: 0.35,
      roughness: 0.38,
      metalness: 0.12
    });
    const neutronMaterial = new THREE.MeshStandardMaterial({
      color: 0xe4eee0,
      roughness: 0.52,
      metalness: 0.06
    });
    const nucleonGeometry = new THREE.SphereGeometry(0.2, 20, 16);
    const nucleons = [];
    for (let index = 0; index < 8; index += 1) {
      const y = 1 - ((index + 0.5) / 8) * 2;
      const radius = Math.sqrt(Math.max(0, 1 - y * y)) * 0.3;
      const angle = index * 2.399963;
      const mesh = add(
        nucleonGeometry,
        index % 2 === 0 ? protonMaterial : neutronMaterial,
        [Math.cos(angle) * radius, y * 0.3, Math.sin(angle) * radius]
      );
      nucleons.push(mesh);
    }
    add(
      new THREE.SphereGeometry(0.32, 24, 18),
      new THREE.MeshBasicMaterial({
        color: 0xabff02,
        transparent: true,
        opacity: 0.13,
        depthWrite: false
      })
    );
    group.add(new THREE.PointLight(0xabff02, 8, 4));

    const electronGeometry = new THREE.SphereGeometry(0.065, 12, 10);
    const electronMaterial = new THREE.MeshStandardMaterial({
      color: 0xabff02,
      emissive: 0x9edb00,
      emissiveIntensity: 1.8,
      roughness: 0.3
    });
    let maximumRadius = 0;
    let firstElectron = null;
    shellCounts.forEach((count, shellIndex) => {
      const radius = 1.25 + shellIndex * 0.7;
      maximumRadius = Math.max(maximumRadius, radius);
      add(
        new THREE.TorusGeometry(radius, 0.012, 6, 100),
        new THREE.MeshBasicMaterial({
          color: 0xabff02,
          transparent: true,
          opacity: 0.4,
          depthWrite: false
        }),
        [0, 0, 0],
        [Math.PI / 2, 0, 0]
      );
      for (let electronIndex = 0; electronIndex < count; electronIndex += 1) {
        const angle = (electronIndex / count) * Math.PI * 2 + shellIndex * 0.6;
        const position = [
          Math.cos(angle) * radius,
          Math.sin(angle * 2 + shellIndex) * 0.06,
          Math.sin(angle) * radius
        ];
        add(electronGeometry, electronMaterial, position);
        if (!firstElectron) firstElectron = new THREE.Vector3(...position);
      }
    });
    anchors.nucleus = new THREE.Vector3(0, 0, 0);
    anchors.proton = nucleons[0].position.clone();
    anchors.neutron = nucleons[1].position.clone();
    anchors.shell = new THREE.Vector3(
      Math.cos(2.2) * maximumRadius,
      0.14,
      Math.sin(2.2) * maximumRadius
    );
    anchors.electron = firstElectron || new THREE.Vector3(maximumRadius, 0, 0);
    return {
      group,
      anchors,
      cameraDistance: Math.max(6.3, maximumRadius * 2.9 + 1.1),
      targetY: 0
    };
  }

  if (spec.preset === "solar_system") {
    const planetCount = Number.isInteger(spec.params?.planetCount) ? spec.params.planetCount : 4;
    const starMaterial = new THREE.MeshStandardMaterial({
      color: 0xffefad,
      emissive: 0xffb62d,
      emissiveIntensity: 1.6,
      roughness: 0.45,
      metalness: 0.05
    });
    add(new THREE.SphereGeometry(0.58, 32, 24), starMaterial);
    add(
      new THREE.SphereGeometry(0.76, 24, 18),
      new THREE.MeshBasicMaterial({
        color: 0xffd75e,
        transparent: true,
        opacity: 0.07,
        depthWrite: false
      })
    );
    group.add(new THREE.PointLight(0xffc45a, 32, 16));
    anchors.star = new THREE.Vector3(0, 0, 0);
    const planetColors = [0xabff02, 0x65d9c3, 0xf4e5a3, 0xff9d5c, 0xa6c9ff, 0xc0abff];
    let maximumRadius = 0;
    for (let index = 0; index < planetCount; index += 1) {
      const radius = 1.3 + index * 0.68;
      maximumRadius = Math.max(maximumRadius, radius);
      add(
        new THREE.TorusGeometry(radius, 0.008, 6, 120),
        new THREE.MeshBasicMaterial({
          color: 0xabff02,
          transparent: true,
          opacity: 0.25,
          depthWrite: false
        }),
        [0, 0, 0],
        [Math.PI / 2, 0, 0]
      );
      const angle = index * 1.55 + 0.35;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const planet = add(
        new THREE.SphereGeometry(0.12 + (index % 3) * 0.035, 24, 18),
        new THREE.MeshStandardMaterial({
          color: planetColors[index % planetColors.length],
          roughness: 0.52,
          metalness: 0.05,
          emissive: planetColors[index % planetColors.length],
          emissiveIntensity: 0.12
        }),
        [x, 0.04, z]
      );
      anchors[`planet_${index + 1}`] = planet.position.clone();
      if (index < 3) anchors[`orbit_${index + 1}`] = new THREE.Vector3(radius, 0.07, 0.02);
    }
    const random = seededRandom(42);
    const starPositions = [];
    for (let index = 0; index < 190; index += 1) {
      const radius = 10 + random() * 12;
      const phi = Math.acos(1 - 2 * random());
      const theta = random() * Math.PI * 2;
      starPositions.push(
        radius * Math.sin(phi) * Math.cos(theta),
        radius * Math.cos(phi),
        radius * Math.sin(phi) * Math.sin(theta)
      );
    }
    const starsGeometry = new THREE.BufferGeometry();
    starsGeometry.setAttribute("position", new THREE.Float32BufferAttribute(starPositions, 3));
    group.add(
      new THREE.Points(
        starsGeometry,
        new THREE.PointsMaterial({
          color: 0xcde6da,
          size: 0.055,
          transparent: true,
          opacity: 0.55,
          depthWrite: false
        })
      )
    );
    return {
      group,
      anchors,
      cameraDistance: Math.max(9.1, maximumRadius * 2.9 + 1.3),
      targetY: 0
    };
  }

  if (spec.preset === "cell") {
    add(
      new THREE.SphereGeometry(2, 48, 32),
      new THREE.MeshStandardMaterial({
        color: 0x52c9b4,
        roughness: 0.3,
        metalness: 0.05,
        transparent: true,
        opacity: 0.14,
        depthWrite: false
      })
    );
    add(
      new THREE.SphereGeometry(2.01, 24, 16),
      new THREE.MeshBasicMaterial({
        color: 0x8be9d3,
        wireframe: true,
        transparent: true,
        opacity: 0.07,
        depthWrite: false
      })
    );
    add(
      new THREE.SphereGeometry(1.85, 40, 26),
      new THREE.MeshStandardMaterial({
        color: 0x83c9a2,
        transparent: true,
        opacity: 0.06,
        depthWrite: false,
        roughness: 0.5
      })
    );
    const nucleus = add(
      new THREE.SphereGeometry(0.69, 40, 28),
      new THREE.MeshStandardMaterial({
        color: 0x99cf63,
        emissive: 0x21330d,
        emissiveIntensity: 0.32,
        roughness: 0.42,
        metalness: 0.04
      }),
      [0.25, 0.1, 0]
    );
    add(
      new THREE.SphereGeometry(0.24, 24, 18),
      new THREE.MeshStandardMaterial({
        color: 0xabff02,
        emissive: 0x5f9400,
        emissiveIntensity: 0.45,
        roughness: 0.4
      }),
      [0.43, 0.23, 0.38]
    );
    const mitochondrionPositions = [
      [[-0.92, 0.52, 0.58], [0.3, 0.5, 0.5]],
      [[-0.86, -0.54, 0.48], [-0.2, 0.2, -0.7]],
      [[0.35, 0.96, -0.15], [0.8, 0.2, 0.3]],
      [[0.92, -0.22, 0.66], [0.2, 0.4, 1]],
      [[-0.18, -1.0, 0.45], [0.4, 0.5, 0.2]]
    ];
    const mitochondrionGeometry = new THREE.CapsuleGeometry(0.14, 0.38, 6, 16);
    let firstMitochondrion = null;
    mitochondrionPositions.forEach(([position, rotation], index) => {
      const mesh = add(
        mitochondrionGeometry,
        new THREE.MeshStandardMaterial({
          color: index % 2 === 0 ? 0xffb35c : 0x6ed6be,
          roughness: 0.55,
          metalness: 0.04,
          emissive: index % 2 === 0 ? 0x5b2b08 : 0x0c3a32,
          emissiveIntensity: 0.25
        }),
        position,
        rotation
      );
      if (!firstMitochondrion) firstMitochondrion = mesh;
    });
    const ribosomeGeometry = new THREE.SphereGeometry(0.035, 8, 6);
    const ribosomeMaterial = new THREE.MeshStandardMaterial({
      color: 0xe7f1d8,
      roughness: 0.6,
      emissive: 0x1a2a14,
      emissiveIntensity: 0.2
    });
    const random = seededRandom(17);
    const ribosomes = [];
    for (let index = 0; index < 42; index += 1) {
      const phi = Math.acos(1 - 2 * random());
      const theta = random() * Math.PI * 2;
      const radius = 0.55 + random() * 1.0;
      const ribosome = add(ribosomeGeometry, ribosomeMaterial, [
        radius * Math.sin(phi) * Math.cos(theta),
        radius * Math.cos(phi),
        radius * Math.sin(phi) * Math.sin(theta)
      ]);
      ribosomes.push(ribosome);
    }
    anchors.membrane = new THREE.Vector3(1.1, 1.5, 0.8);
    anchors.cytoplasm = new THREE.Vector3(-0.62, -0.58, 0.62);
    anchors.nucleus = nucleus.position.clone().add(new THREE.Vector3(0.08, 0.03, 0.76));
    anchors.mitochondrion = firstMitochondrion.position.clone().add(new THREE.Vector3(0, -0.08, 0.18));
    anchors.ribosome = ribosomes[0].position.clone();
    return { group, anchors, cameraDistance: 7.45, targetY: 0 };
  }

  // volcano
  add(
    new THREE.CircleGeometry(3.35, 64),
    new THREE.MeshStandardMaterial({ color: 0x123d37, roughness: 1, metalness: 0 }),
    [0, -1.67, 0],
    [-Math.PI / 2, 0, 0]
  );
  add(
    new THREE.CylinderGeometry(0.55, 2.25, 2.45, 72, 10, false),
    new THREE.MeshStandardMaterial({
      color: 0x3c6258,
      roughness: 0.9,
      metalness: 0.03,
      flatShading: true,
      transparent: true,
      opacity: 0.7,
      depthWrite: false
    }),
    [0, -0.37, 0]
  );
  add(
    new THREE.TorusGeometry(0.56, 0.075, 12, 60),
    new THREE.MeshStandardMaterial({
      color: 0x80988a,
      roughness: 0.72,
      metalness: 0.08
    }),
    [0, 0.865, 0],
    [Math.PI / 2, 0, 0]
  );
  add(
    new THREE.CylinderGeometry(0.4, 0.4, 0.05, 48),
    new THREE.MeshStandardMaterial({
      color: 0xffae4f,
      emissive: 0xff6a12,
      emissiveIntensity: 1.6,
      roughness: 0.45
    }),
    [0, 0.885, 0]
  );
  const lavaPoints = [
    [0, -1.42, 0.1],
    [0.02, -0.8, 0.14],
    [0.03, -0.15, 0.18],
    [0.06, 0.5, 0.12],
    [0.11, 0.84, 0.06],
    [0.36, 0.83, 0.18],
    [0.85, 0.55, 0.35],
    [1.25, 0.1, 0.55],
    [1.6, -0.6, 0.8],
    [1.85, -1.5, 1.0]
  ].map((point) => new THREE.Vector3(...point));
  const lavaCurve = new THREE.CatmullRomCurve3(lavaPoints, false, "catmullrom", 0.45);
  add(
    new THREE.TubeGeometry(lavaCurve, 84, 0.055, 8, false),
    new THREE.MeshStandardMaterial({
      color: 0xffb24a,
      emissive: 0xff7016,
      emissiveIntensity: 1.5,
      roughness: 0.42
    })
  );
  add(
    new THREE.SphereGeometry(0.38, 28, 20),
    new THREE.MeshStandardMaterial({
      color: 0xffa14a,
      emissive: 0xff6410,
      emissiveIntensity: 1.5,
      roughness: 0.45
    }),
    [0, -1.4, 0.15]
  );
  group.add(new THREE.PointLight(0xff7a1a, 17, 8));
  const random = seededRandom(93);
  const plumePositions = [];
  for (let index = 0; index < 240; index += 1) {
    const height = random();
    const spread = 0.2 + height * 0.6;
    plumePositions.push(
      (random() - 0.5) * spread,
      0.95 + height * 1.7,
      (random() - 0.5) * spread
    );
  }
  const plumeGeometry = new THREE.BufferGeometry();
  plumeGeometry.setAttribute("position", new THREE.Float32BufferAttribute(plumePositions, 3));
  group.add(
    new THREE.Points(
      plumeGeometry,
      new THREE.PointsMaterial({
        color: 0xd5dfd5,
        size: 0.055,
        transparent: true,
        opacity: 0.5,
        depthWrite: false
      })
    )
  );
  anchors.magma_chamber = new THREE.Vector3(-0.28, -1.4, 0.18);
  anchors.vent = lavaPoints[2].clone();
  anchors.crater = new THREE.Vector3(0, 0.86, 0.11);
  anchors.lava_flow = lavaPoints[7].clone();
  anchors.ash_plume = new THREE.Vector3(0.12, 2.05, 0);
  return { group, anchors, cameraDistance: 8.15, targetY: -0.12 };
}

function mountVisual3d(stage, spec, THREE) {
  const canvas = stage.querySelector(".visual-3d-canvas");
  const pinsRoot = stage.querySelector(".visual-3d-pins");
  if (!canvas || !pinsRoot) throw new Error("The 3D viewport is missing.");

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: "high-performance"
  });
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 130);
  const built = buildThreePreset(spec, THREE);
  scene.add(built.group);
  scene.add(new THREE.HemisphereLight(0xd9ffea, 0x031a17, 1.35));
  const keyLight = new THREE.DirectionalLight(0xffffff, 2.35);
  keyLight.position.set(4, 6, 5);
  scene.add(keyLight);
  const rimLight = new THREE.DirectionalLight(0x9bffda, 0.65);
  rimLight.position.set(-5, 1, -3);
  scene.add(rimLight);

  let theta = spec.preset === "volcano" ? 0.45 : 0.68;
  let phi = spec.preset === "atom" ? 1.1 : 1.14;
  let distance = built.cameraDistance;
  const target = new THREE.Vector3(0, built.targetY || 0, 0);
  const minimumDistance = distance * 0.58;
  const maximumDistance = distance * 1.62;
  const pins = [];
  (spec.labels || []).forEach((label, index) => {
    const anchor = built.anchors[label.slot];
    if (!anchor) return;
    const pin = document.createElement("span");
    pin.className = "visual-3d-pin";
    pin.textContent = String(index + 1).padStart(2, "0");
    pinsRoot.appendChild(pin);
    pins.push({ pin, anchor });
  });

  function updateCamera() {
    camera.position.set(
      target.x + distance * Math.sin(phi) * Math.sin(theta),
      target.y + distance * Math.cos(phi),
      target.z + distance * Math.sin(phi) * Math.cos(theta)
    );
    camera.lookAt(target);
  }

  function updatePins() {
    const width = stage.clientWidth || 1;
    const height = stage.clientHeight || 1;
    for (const item of pins) {
      const projected = item.anchor.clone().project(camera);
      const x = (projected.x * 0.5 + 0.5) * width;
      const y = (-projected.y * 0.5 + 0.5) * height;
      const inView = projected.z > -1 && projected.z < 1 && x >= 0 && x <= width && y >= 0 && y <= height;
      item.pin.style.opacity = inView ? "1" : "0";
      item.pin.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translate(-50%, -50%)`;
    }
  }

  function resize() {
    const width = Math.max(1, stage.clientWidth);
    const height = Math.max(1, stage.clientHeight);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
  }
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(stage);
  resize();

  let visible = true;
  const intersectionObserver =
    typeof IntersectionObserver === "function"
      ? new IntersectionObserver(
          (entries) => {
            visible = entries.some((entry) => entry.isIntersecting);
          },
          { threshold: 0.02 }
        )
      : null;
  intersectionObserver?.observe(stage);

  let dragging = false;
  let pointerId = null;
  let lastX = 0;
  let lastY = 0;
  const controller = new AbortController();
  const { signal } = controller;
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  canvas.addEventListener(
    "pointerdown",
    (event) => {
      dragging = true;
      pointerId = event.pointerId;
      lastX = event.clientX;
      lastY = event.clientY;
      stage.classList.add("is-dragging");
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        /* pointer capture is optional */
      }
    },
    { signal }
  );
  canvas.addEventListener(
    "pointermove",
    (event) => {
      if (!dragging) return;
      theta -= (event.clientX - lastX) * 0.007;
      phi = clamp(phi - (event.clientY - lastY) * 0.005, 0.3, 2.45);
      lastX = event.clientX;
      lastY = event.clientY;
    },
    { signal }
  );
  const finishPointer = (event) => {
    if (!dragging) return;
    dragging = false;
    stage.classList.remove("is-dragging");
    try {
      if (pointerId !== null) canvas.releasePointerCapture(pointerId);
    } catch {
      /* ignore */
    }
    pointerId = null;
    if (event?.pointerId === undefined) return;
  };
  canvas.addEventListener("pointerup", finishPointer, { signal });
  canvas.addEventListener("pointercancel", finishPointer, { signal });
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      distance = clamp(distance * (1 + event.deltaY * 0.001), minimumDistance, maximumDistance);
    },
    { signal, passive: false }
  );
  stage.addEventListener(
    "keydown",
    (event) => {
      const keys = ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "+", "=", "-", "_"];
      if (!keys.includes(event.key)) return;
      event.preventDefault();
      if (event.key === "ArrowLeft") theta -= 0.14;
      if (event.key === "ArrowRight") theta += 0.14;
      if (event.key === "ArrowUp") phi = clamp(phi - 0.1, 0.3, 2.45);
      if (event.key === "ArrowDown") phi = clamp(phi + 0.1, 0.3, 2.45);
      if (event.key === "+" || event.key === "=") distance = clamp(distance * 0.92, minimumDistance, maximumDistance);
      if (event.key === "-" || event.key === "_") distance = clamp(distance / 0.92, minimumDistance, maximumDistance);
    },
    { signal }
  );

  const reduceMotion =
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;
  let lastTime = performance.now();
  let frameId = 0;
  function frame(now) {
    frameId = window.requestAnimationFrame(frame);
    if (!visible || document.hidden) return;
    const delta = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    if (!dragging && !reduceMotion) theta += 0.115 * delta;
    updateCamera();
    renderer.render(scene, camera);
    updatePins();
  }
  updateCamera();
  renderer.render(scene, camera);
  updatePins();
  frameId = window.requestAnimationFrame(frame);
  stage.classList.add("is-ready");

  return () => {
    window.cancelAnimationFrame(frameId);
    resizeObserver.disconnect();
    intersectionObserver?.disconnect();
    controller.abort();
    pinsRoot.replaceChildren();
    const geometries = new Set();
    const materials = new Set();
    scene.traverse((object) => {
      if (object.geometry) geometries.add(object.geometry);
      const list = Array.isArray(object.material) ? object.material : object.material ? [object.material] : [];
      list.forEach((material) => materials.add(material));
    });
    geometries.forEach((geometry) => geometry.dispose());
    materials.forEach((material) => {
      for (const value of Object.values(material)) {
        if (value && typeof value === "object" && value.isTexture) value.dispose();
      }
      material.dispose();
    });
    renderer.dispose();
    try {
      renderer.forceContextLoss();
    } catch {
      /* ignore */
    }
    stage.classList.remove("is-dragging", "is-ready");
  };
}

function cleanupVisual3d() {
  if (visual3dCleanup) {
    try {
      visual3dCleanup();
    } catch {
      /* cleanup must never break navigation */
    }
    visual3dCleanup = null;
  }
}

function showVisual3dFallback(stage) {
  stage.classList.add("is-unavailable");
  const fallback = stage.querySelector(".visual-3d-fallback");
  if (fallback) fallback.hidden = false;
}

async function mountVisuals(root) {
  cleanupVisual3d();
  const stage = root.querySelector("[data-visual3d]");
  if (!stage) return;
  let spec;
  try {
    spec = JSON.parse(stage.dataset.visual3d || "{}");
  } catch {
    showVisual3dFallback(stage);
    return;
  }
  let THREE;
  try {
    THREE = await import("/vendor/three/three.module.js");
  } catch {
    showVisual3dFallback(stage);
    return;
  }
  if (!stage.isConnected) return;
  try {
    visual3dCleanup = mountVisual3d(stage, spec, THREE);
  } catch (error) {
    console.warn("[visual] 3D preview unavailable:", error?.message || error);
    showVisual3dFallback(stage);
  }
}

function formatBayesPercent(value) {
  return `${Math.round(Number(value) * 10) / 10}%`;
}

function bayesChartSvg(result, curve, maxPrevalence = 30) {
  const width = 860;
  const height = 300;
  const left = 62;
  const right = 24;
  const top = 22;
  const bottom = 49;
  const innerW = width - left - right;
  const innerH = height - top - bottom;
  const x = (value) => left + (value / maxPrevalence) * innerW;
  const y = (value) => top + (1 - Math.max(0, Math.min(100, value)) / 100) * innerH;
  const parts = [];
  const yTicks = [0, 25, 50, 75, 100];
  const xTicks = [1, 5, 10, 15, 20, 25, 30];
  for (const tick of yTicks) {
    parts.push(`<line class="bayes-grid" x1="${left}" y1="${y(tick).toFixed(1)}" x2="${width - right}" y2="${y(tick).toFixed(1)}"></line>`);
    parts.push(`<text class="bayes-tick" x="${left - 12}" y="${(y(tick) + 4).toFixed(1)}" text-anchor="end">${tick}%</text>`);
  }
  for (const tick of xTicks) {
    parts.push(`<line class="bayes-grid" x1="${x(tick).toFixed(1)}" y1="${top}" x2="${x(tick).toFixed(1)}" y2="${top + innerH}"></line>`);
    parts.push(`<text class="bayes-tick" x="${x(tick).toFixed(1)}" y="${top + innerH + 19}" text-anchor="middle">${tick}%</text>`);
  }
  parts.push(
    `<path class="bayes-curve" d="${curve.map((point, index) => `${index ? "L" : "M"} ${x(point.prevalence).toFixed(1)} ${y(point.ppv).toFixed(1)}`).join(" ")}"></path>`
  );
  const currentX = x(result.prevalence);
  const currentY = y(result.positivePredictiveValue);
  parts.push(
    `<line class="bayes-reader-line" x1="${currentX.toFixed(1)}" y1="${currentY.toFixed(1)}" x2="${currentX.toFixed(1)}" y2="${top + innerH}" stroke-dasharray="4 4"></line>`,
    `<circle class="bayes-point" cx="${currentX.toFixed(1)}" cy="${currentY.toFixed(1)}" r="5.2"></circle>`
  );
  const labelAnchor = currentX > width - 120 ? "end" : "start";
  const labelX = currentX + (labelAnchor === "end" ? -10 : 10);
  parts.push(
    `<text class="bayes-point-label" x="${labelX.toFixed(1)}" y="${Math.max(top + 12, currentY - 10).toFixed(1)}" text-anchor="${labelAnchor}">${esc(formatBayesPercent(result.positivePredictiveValue))}</text>`,
    `<text class="bayes-axis-label" x="${left + innerW / 2}" y="${height - 9}" text-anchor="middle">Prevalence (%)</text>`,
    `<text class="bayes-axis-label" transform="rotate(-90 17 ${top + innerH / 2})" x="17" y="${top + innerH / 2}" text-anchor="middle">PPV (%)</text>`
  );
  return `<svg class="bayes-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Positive predictive value rises with prevalence from ${esc(formatBayesPercent(result.positivePredictiveValue))} at ${esc(String(result.prevalence))} percent.">${parts.join("")}</svg>`;
}

function bayesLabTemplate(data) {
  if (!supportsBayesLab(data.sources)) return "";
  const initial = bayesLabResult({ prevalence: 1, sensitivity: 90, specificity: 90 });
  const curve = bayesPpvCurve({ sensitivity: 90, specificity: 90 });
  return `
    <section class="bayes-lab" data-bayes-lab aria-labelledby="bayesLabHeading">
      <header class="bayes-lab-head">
        <div>
          <p class="kicker">Live model</p>
          <h3 id="bayesLabHeading">Prevalence and <em>positive predictive value</em></h3>
          <p>Use the three sliders to change the screening example. The 1,000-person counts and positive predictive value update instantly. No model call, no hidden step.</p>
        </div>
        <span class="visual-count">1,000-person model</span>
      </header>
      <div class="bayes-lab-interior">
        <div class="bayes-controls">
          <label class="bayes-control" for="bayesPrevalence">
            <span><strong>Prevalence</strong><output data-bayes-output="prevalence">1%</output></span>
            <small>How common the disease is</small>
            <input id="bayesPrevalence" type="range" min="0.5" max="30" step="0.5" value="1" data-bayes-slider="prevalence" />
          </label>
          <label class="bayes-control" for="bayesSensitivity">
            <span><strong>Sensitivity</strong><output data-bayes-output="sensitivity">90%</output></span>
            <small>P(test positive | disease)</small>
            <input id="bayesSensitivity" type="range" min="50" max="100" step="1" value="90" data-bayes-slider="sensitivity" />
          </label>
          <label class="bayes-control" for="bayesSpecificity">
            <span><strong>Specificity</strong><output data-bayes-output="specificity">90%</output></span>
            <small>P(test negative | no disease)</small>
            <input id="bayesSpecificity" type="range" min="50" max="100" step="1" value="90" data-bayes-slider="specificity" />
          </label>
          <button class="text-button bayes-reset" type="button" data-bayes-reset>Reset to the notes’ 1% · 90% · 90%</button>
        </div>
        <div class="bayes-readout">
          <p class="kicker">Positive predictive value</p>
          <strong class="bayes-ppv" data-bayes-ppv>${esc(formatBayesPercent(initial.positivePredictiveValue))}</strong>
          <p class="bayes-ppv-note">of positive tests are true positives.</p>
          <dl class="bayes-counts">
            <div><dt>True positives</dt><dd data-bayes-count="truePositives">${Math.round(initial.truePositives)}</dd></div>
            <div><dt>False positives</dt><dd data-bayes-count="falsePositives">${Math.round(initial.falsePositives)}</dd></div>
            <div><dt>All positives</dt><dd data-bayes-count="positiveTests">${Math.round(initial.positiveTests)}</dd></div>
          </dl>
        </div>
      </div>
      <div class="bayes-chart-shell" data-bayes-chart-shell>${bayesChartSvg(initial, curve)}</div>
      <p class="bayes-lab-foot">A deterministic Bayes model using the 1,000-person example in these notes. Move prevalence from 1% to 10% to see the same test become a 50% signal; the test itself has not changed.</p>
    </section>
  `;
}

function briefDocumentTemplate(data) {
  const brief = data.brief;
  const workedExampleCount = (brief.sections || []).reduce(
    (count, section) => count + (Array.isArray(section.workedExamples) ? section.workedExamples.length : 0),
    0
  );
  const guided = brief.pipeline === "guided-sections-v1";
  const reviewLabel =
    brief.quality?.coverageReview === "complete"
      ? "coverage checked"
      : brief.quality?.coverageReview === "needs_revision"
        ? "review notes available"
        : "";
  return `
    <article class="brief-document">
      <header class="brief-header">
        <p class="kicker">Study brief · ${esc(data.notebook.subject || "General")}</p>
        <h2>${esc(data.notebook.title)}</h2>
        <p class="brief-overview">${esc(brief.overview)}</p>
${brief.coverage?.truncated ? `<p class="inline-note">This topic was longer than the generation window, so the brief used a selection of its source excerpts. Every citation still points to an original passage.</p>` : ""}
      </header>
      ${briefDiagramTemplate(brief.diagram)}
      ${briefVisualToolbarTemplate(data)}
      ${bayesLabTemplate(data)}
      <div class="brief-sections">${brief.sections.map(briefSectionTemplate).join("")}</div>
      ${
        brief.keyTerms?.length
          ? `<section class="key-terms-section">
              <p class="kicker">Key terms</p>
              <dl class="key-terms">
                ${brief.keyTerms
                  .map(
                    (item) => `
                      <div class="key-term">
                        <dt>${esc(item.term)}</dt>
                        <dd>${esc(item.definition)} <span class="citations">${citationChips(item.sourceIds)}</span></dd>
                      </div>
                    `
                  )
                  .join("")}
              </dl>
            </section>`
          : ""
      }
      <footer class="brief-footer">
        <span>Generated ${brief.model ? `with ${esc(brief.model)} · ` : ""}${formatDateTime(brief.generatedAt)}</span>
        ${
          guided
            ? `<span class="brief-quality">Guided notes · ${brief.sections.length} sections · ${workedExampleCount} worked ${plural(workedExampleCount, "example")}${reviewLabel ? ` · ${reviewLabel}` : ""}</span>`
            : ""
        }
      </footer>
    </article>
  `;
}

function aiOffMessage() {
  return "AI generation is offline. Add Azure endpoint, key and deployment in .env, restart the server, then come back.";
}

function briefBranchTemplate(data) {
  return `
    <div class="brief-branch">
      <div><p class="kicker">Next</p><h3>Choose a next step.</h3></div>
      <div class="brief-branch-actions">
        <a class="btn btn-primary" href="#/notebook/${encodeURIComponent(data.notebook.id)}/flashcards">Review flashcards <span aria-hidden="true">→</span></a>
        <a class="btn btn-outline" href="#/notebook/${encodeURIComponent(data.notebook.id)}/exams">Sit a mock exam <span aria-hidden="true">→</span></a>
        <a class="btn btn-outline" href="#/notebook/${encodeURIComponent(data.notebook.id)}/plan">Study plan <span aria-hidden="true">→</span></a>
      </div>
    </div>
  `;
}

function briefTabTemplate(data) {
  if (data.brief) {
    const stale = sourceArtifactStale(data.notebook, data.brief);
    return `${briefBranchTemplate(data)}${stale ? `<div class="notice notice-info">New files were appended to this topic. This brief was built from the earlier sources. Regenerate it to include the new notes.</div>` : ""}${briefDocumentTemplate(data)}`;
  }
  const offline = !aiEnabled();
  return `
    <div class="generate-panel">
      <div class="generate-icon" aria-hidden="true">✦</div>
      <p class="kicker">Study brief</p>
      <h2>Generate a study brief.</h2>
      <p class="generate-copy">
        Marked plans the topics, writes each section separately, keeps worked examples,
        and checks the result against your notes. Every section stays tied to its source.
      </p>
      <button class="btn btn-primary btn-large" type="button" data-action="generate-brief" data-label="Generate study brief" ${offline ? "disabled" : ""}>
        Build guided study notes <span aria-hidden="true">→</span>
      </button>
      ${offline ? `<p class="inline-note">${esc(aiOffMessage())}</p>` : `<p class="inline-note">Uses ${esc(aiModelLabel())} · written section by section and reviewed for gaps, so it takes longer than a one-shot summary.</p>`}
    </div>
  `;
}

function examSetupTemplate(data) {
  const offline = !aiEnabled();
  return `
    <div class="exam-setup" aria-labelledby="newExamTitle">
      <div class="exam-setup-copy">
        <p class="kicker">New mock exam</p>
        <h3 id="newExamTitle">Generate a mock exam</h3>
        <p>New questions are generated from this topic's sources. Multiple-choice and calculation answers are marked automatically; written answers are marked against a rubric.</p>
      </div>
      <form id="createExamForm" class="exam-setup-form">
        <label class="field">
          <span>Questions</span>
          <select id="questionCount" name="questionCount">
            <option value="5">5 questions</option>
            <option value="10" selected>10 questions</option>
            <option value="15">15 questions</option>
          </select>
        </label>
        <label class="field">
          <span>Time limit</span>
          <select id="durationMinutes" name="durationMinutes">
            <option value="10">10 minutes</option>
            <option value="20" selected>20 minutes</option>
            <option value="30">30 minutes</option>
            <option value="45">45 minutes</option>
            <option value="60">60 minutes</option>
          </select>
        </label>
        <button class="btn btn-primary" type="submit" ${offline ? "disabled" : ""}>Generate mock exam <span aria-hidden="true">→</span></button>
      </form>
${offline ? `<p class="inline-note">${esc(aiOffMessage())} The sample topic below already has a ready exam you can sit now.</p>` : `<p class="inline-note">Marks: multiple choice 1 · calculation 2 · written answer 3.</p>`}
    </div>
  `;
}

function examRowTemplate(data, exam) {
  const last = exam.attempts?.at(-1) || null;
  const completed = exam.status === "completed" && last;
  const action = completed
    ? `<a class="btn btn-outline btn-small" href="#/notebook/${encodeURIComponent(data.notebook.id)}/result/${encodeURIComponent(exam.id)}/${encodeURIComponent(last.id)}">View result</a>`
    : `<a class="btn btn-primary btn-small" href="#/notebook/${encodeURIComponent(data.notebook.id)}/exam/${encodeURIComponent(exam.id)}">Start exam <span aria-hidden="true">→</span></a>`;
  return `
    <article class="exam-row ${completed ? "is-completed" : ""}">
      <div class="exam-row-main">
        <div class="exam-row-title">
          <span class="exam-number">${esc(exam.title)}</span>
          ${completed ? `<span class="badge is-good">Marked</span>` : `<span class="badge is-neutral">Ready</span>`}
        </div>
        <p>${exam.questionCount} questions · ${exam.totalMarks} marks · ${exam.durationMinutes} min · created ${formatDate(exam.createdAt)}</p>
      </div>
      ${completed ? `<div class="exam-row-mark"><strong>${last.marksEarned}/${last.totalMarks}</strong><span>${percentText(last.percentage)}</span></div>` : ""}
      <div class="exam-row-action">${action}</div>
    </article>
  `;
}

function examsTabTemplate(data) {
  const exams = [...(data.exams || [])].reverse();
  const stale = (data.exams || []).some((exam) => sourceArtifactStale(data.notebook, exam));
  return `
    <div class="tab-head">
      <div>
        <p class="kicker">Practice</p>
        <h2>Mock exams</h2>
        <p class="lede">Choose a question count and time limit. Answer without notes; marking and explanations come after you submit.</p>
      </div>
    </div>
    ${stale ? `<div class="notice notice-info">New files were appended to this topic after these exams were generated. Regenerate a fresh exam to include them.</div>` : ""}
    ${examSetupTemplate(data)}
    <div class="exam-history">
      <div class="subhead-row"><h3>${exams.length ? "Exam history" : "No exams yet"}</h3>${data.notebook.isDemo ? `<span class="sample-note">Sample topic · ready to try</span>` : ""}</div>
      ${
        exams.length
          ? exams.map((exam) => examRowTemplate(data, exam)).join("")
          : `<p class="empty-inline">Generated exams will appear here. The sample topic includes one you can try offline.</p>`
      }
    </div>
  `;
}

const PLAN_TARGET_LABEL = {
  brief: "Open brief",
  exams: "Open exams",
  cards: "Open flashcards",
  mistakes: "Open mistakes"
};

function planTargetHref(notebookId, target) {
  if (target === "cards") return `#/notebook/${encodeURIComponent(notebookId)}/cards`;
  if (target === "exams") return `#/notebook/${encodeURIComponent(notebookId)}/exams`;
  if (target === "mistakes") return `#/notebook/${encodeURIComponent(notebookId)}/mistakes`;
  return `#/notebook/${encodeURIComponent(notebookId)}/brief`;
}

function planDayTemplate(notebookId, day) {
  return `
    <article class="plan-day ${day.isExam ? "is-exam" : ""} ${day.relative === "Today" ? "is-today" : ""}">
      <header class="plan-day-head">
        <div>
          <time datetime="${esc(day.date)}">${esc(day.label)}</time>
          <span class="plan-phase">${esc(day.phase)}</span>
        </div>
        <span class="plan-total">${day.totalMinutes} min</span>
      </header>
      ${day.relative ? `<p class="plan-relative">${esc(day.relative)}</p>` : ""}
      <ul class="plan-sessions">
        ${day.sessions
          .map(
            (session) => `
              <li class="plan-session session-${esc(session.kind)}">
                <span class="plan-session-kind">${esc(session.kind === "flashcards" || session.kind === "recall" ? "Recall" : session.kind === "learn" ? "Study" : session.kind === "exam" ? "Exam" : session.kind === "review" ? "Review" : "Practice")} · ${session.minutes} min</span>
                <h4>${esc(session.title)}</h4>
                <p>${esc(session.detail)}</p>
                <a class="plan-session-link" href="${planTargetHref(notebookId, session.target)}">${PLAN_TARGET_LABEL[session.target] || "Open"} <span aria-hidden="true">↗</span></a>
              </li>
            `
          )
          .join("")}
      </ul>
    </article>
  `;
}

function learningMapSvg(graph) {
  const width = 1120;
  const left = 28;
  const right = width - 28;
  const sectionWidth = 350;
  const topicWidth = 350;
  const topicX = right - topicWidth;
  const top = 56;
  const bottom = 20;
  const sectionHeight = 52;
  const topicHeight = 54;
  const sectionGap = 12;
  const topicGap = 12;
  const sectionTotal = graph.sections.length
    ? graph.sections.length * sectionHeight + (graph.sections.length - 1) * sectionGap
    : 0;
  const topicTotal = graph.topics.length * topicHeight + (graph.topics.length - 1) * topicGap;
  const height = top + Math.max(sectionTotal, topicTotal) + bottom;
  const sectionTop = top + (height - top - bottom - sectionTotal) / 2;
  const topicTop = top + (height - top - bottom - topicTotal) / 2;
  const sectionY = new Map();
  const topicY = new Map();
  graph.sections.forEach((section, index) => {
    sectionY.set(section.id, sectionTop + index * (sectionHeight + sectionGap));
  });
  graph.topics.forEach((topic, index) => {
    topicY.set(topic.id, topicTop + index * (topicHeight + topicGap));
  });
  const parts = [
    `<text class="map-column-label" x="${left}" y="24">Study brief sections</text>`,
    `<text class="map-column-label" x="${topicX}" y="24">Exam topics · mastery</text>`
  ];
  for (const edge of graph.edges) {
    const y1 = sectionY.get(edge.from);
    const y2 = topicY.get(edge.to);
    if (y1 === undefined || y2 === undefined) continue;
    const topic = graph.topics.find((item) => item.id === edge.to);
    const x1 = left + sectionWidth;
    const x2 = topicX;
    const c1 = x1 + (x2 - x1) * 0.42;
    const c2 = x1 + (x2 - x1) * 0.58;
    parts.push(
      `<path class="map-edge" d="M ${x1} ${(y1 + sectionHeight / 2).toFixed(1)} C ${c1.toFixed(1)} ${(y1 + sectionHeight / 2).toFixed(1)}, ${c2.toFixed(1)} ${(y2 + topicHeight / 2).toFixed(1)}, ${x2} ${(y2 + topicHeight / 2).toFixed(1)}" stroke="${topic?.color || "#9baca2"}" aria-hidden="true"></path>`
    );
  }
  for (const section of graph.sections) {
    const y = sectionY.get(section.id);
    parts.push(`
      <g class="map-section-node">
        <title>${esc(section.heading)}</title>
        <rect x="${left}" y="${y.toFixed(1)}" width="${sectionWidth}" height="${sectionHeight}" rx="4" fill="#052424"></rect>
        <rect x="${left}" y="${y.toFixed(1)}" width="4" height="${sectionHeight}" rx="2" fill="#abff02"></rect>
        <text class="map-section-title" x="${left + 18}" y="${(y + 23).toFixed(1)}">${esc(clip(section.heading, 42))}</text>
        <text class="map-section-meta" x="${left + 18}" y="${(y + 39).toFixed(1)}">Study brief · cited section</text>
      </g>
    `);
  }
  for (const topic of graph.topics) {
    const y = topicY.get(topic.id);
    parts.push(`
      <g class="map-topic-node">
        <title>${esc(topic.topic)} — ${esc(topic.bandLabel)} (${esc(String(topic.percentage))}%)</title>
        <rect x="${topicX}" y="${y.toFixed(1)}" width="${topicWidth}" height="${topicHeight}" rx="4" fill="#fbfcf7" stroke="${topic.color}" stroke-width="1.2"></rect>
        <rect x="${topicX}" y="${y.toFixed(1)}" width="5" height="${topicHeight}" rx="2" fill="${topic.color}"></rect>
        <text class="map-topic-title" x="${topicX + 20}" y="${(y + 23).toFixed(1)}">${esc(clip(topic.topic, 35))}</text>
        <text class="map-topic-meta" x="${topicX + 20}" y="${(y + 40).toFixed(1)}" fill="${topic.color}">${esc(String(topic.percentage))}% · ${esc(topic.bandLabel)}</text>
      </g>
    `);
  }
  const description = `Topic map: ${graph.topics.map((topic) => `${topic.topic} ${topic.percentage}%`).join("; ")}`;
  return `<svg class="learning-map-svg" viewBox="0 0 ${width} ${height.toFixed(0)}" role="img" aria-label="${esc(description)}">${parts.join("")}</svg>`;
}

function learningMapTemplate(data) {
  const graph = buildLearningMap({ brief: data.brief, topicStats: data.topicStats });
  if (graph.status !== "ready") return "";
  const legend = ["weak", "developing", "strong"]
    .map((key) => {
      const band = masteryBand(key === "weak" ? 0 : key === "developing" ? 60 : 90);
      return `<span><i style="--map-color:${band.color}"></i>${esc(band.label)}</span>`;
    })
    .join("");
  return `
    <section class="learning-map" aria-labelledby="learningMapHeading">
      <div class="learning-map-head">
        <div>
          <p class="kicker">Weak-topic map</p>
          <h3 id="learningMapHeading">Weak topics and linked brief sections.</h3>
          <p>Exam topics are coloured by score. Lines connect each topic to brief sections that cite the same source.</p>
        </div>
        <span class="visual-count">${graph.topics.length} topics · ${graph.sections.length} sections</span>
      </div>
      <div class="learning-map-legend">${legend}<span class="map-edge-key"><i></i>Shared evidence</span></div>
      <div class="learning-map-scroll">${learningMapSvg(graph)}</div>
      ${graph.edges.length ? "" : `<p class="inline-note">No shared source chunks were found between these topics and the brief sections yet.</p>`}
    </section>
  `;
}

function mistakeItemTemplate(item) {
  const resolved = Boolean(item.resolvedAt);
  const typeLabel = TYPE_LABEL[item.type] || item.type || "question";
  return `
    <li>
      <details class="mistake-item ${resolved ? "is-resolved" : ""}">
        <summary>
          <span class="mistake-score">${item.marksAwarded}/${item.marks}</span>
          <span class="mistake-summary-text">
            <span class="mistake-topic">${esc(item.topic)} · ${esc(typeLabel)}</span>
            <span>${esc(clip(item.prompt, 150))}</span>
          </span>
        </summary>
        <div class="mistake-body">
          <div class="mistake-question"><span class="kicker">Question</span>${richParagraphs(item.prompt)}</div>
          <div class="mistake-boxes">
            <div class="mistake-box mistake-yours"><span class="kicker">Your answer</span>${richParagraphs(item.yourAnswer)}</div>
            <div class="mistake-box mistake-right"><span class="kicker">Correct answer</span>${richParagraphs(item.correctAnswer)}</div>
          </div>
          ${item.feedback ? `<div class="mistake-note"><span class="kicker">Marker feedback</span>${richParagraphs(item.feedback)}</div>` : ""}
          ${item.explanation ? `<div class="mistake-note"><span class="kicker">Explanation</span>${richParagraphs(item.explanation)}</div>` : ""}
          <div class="mistake-foot">
            <span class="mistake-meta">${esc(item.examTitle || "Mock exam")}${item.explanation ? "" : ""}</span>
            <span class="citations">${citationChips(item.sourceIds)}</span>
          </div>
          <div class="mistake-actions">
            <button class="btn btn-outline btn-small" type="button" data-mistake-resolve="${resolved ? "reopen" : "fix"}" data-mistake-id="${esc(item.id)}">${resolved ? "Reopen" : "Mark fixed"}</button>
            <button class="text-button" type="button" data-mistake-delete="${esc(item.id)}">Delete</button>
          </div>
        </div>
      </details>
    </li>
  `;
}

function mistakesTabTemplate(data) {
  const mistakes = data.mistakes || [];
  const stats = data.mistakeStats || { open: 0, resolved: 0, total: mistakes.length };
  const open = mistakes.filter((item) => !item.resolvedAt);
  const fixed = mistakes.filter((item) => item.resolvedAt);
  return `
    <div class="tab-head">
      <div>
        <p class="kicker">Mistakes</p>
        <h2>Mistake notes</h2>
        <p class="lede">Questions you lost marks on are saved with your answer, the correct answer, feedback and sources. Try again, then mark the note fixed.</p>
      </div>
    </div>
    ${
      mistakes.length
        ? `<div class="mistake-summary">
            <div><span class="kicker">Open</span><strong>${stats.open}</strong></div>
            <div><span class="kicker">Fixed</span><strong>${stats.resolved}</strong></div>
            <button class="btn btn-outline btn-small" type="button" data-mistake-cards ${stats.open ? "" : "disabled"}>Make flashcards from mistakes</button>
          </div>`
        : ``
    }
    ${
      !mistakes.length
        ? `<div class="plan-empty">
            <p class="kicker">Mistake notes</p>
            <h3>No mistakes yet.</h3>
            <p>Questions you miss in a mock exam will appear here with the correct answer and feedback. Take a mock exam first.</p>
            <a class="btn btn-primary" href="#/notebook/${encodeURIComponent(data.notebook.id)}/exams">Take a mock exam <span aria-hidden="true">→</span></a>
          </div>`
        : `${
            open.length
              ? `<section class="mistake-group"><div class="subhead-row"><h3>Open mistakes</h3><span>${open.length} open</span></div><ul class="mistake-list">${open.map(mistakeItemTemplate).join("")}</ul></section>`
              : ""
          }${
            fixed.length
              ? `<section class="mistake-group"><div class="subhead-row"><h3>Fixed mistakes</h3><span>${fixed.length} marked fixed</span></div><ul class="mistake-list">${fixed.map(mistakeItemTemplate).join("")}</ul></section>`
              : ""
          }`
    }
  `;
}

function studyPlanTabTemplate(data) {
  const notebook = data.notebook;
  const plan = buildStudyPlan({
    today: localDateKey(),
    examDate: notebook.examDate,
    dailyMinutes: notebook.dailyMinutes,
    sections: (data.brief?.sections || []).map((section) => section.heading),
    topicStats: data.topicStats || [],
    flashcards: data.flashcards,
    examCount: (data.exams || []).length,
    openMistakes: data.mistakeStats?.open || 0
  });
  const hasPlan = plan.status === "ready";
  const learningMap = learningMapTemplate(data);
  return `
    <div class="tab-head">
      <div>
        <p class="kicker">Planning</p>
        <h2>Study plan</h2>
        <p class="lede">Your schedule uses the exam date, daily minutes, brief sections, marked topics, due cards and open mistakes. It updates when you change the inputs.</p>
      </div>
    </div>

    <form id="studyPlanForm" class="plan-setup">
      <div class="plan-setup-copy">
        <p class="kicker">Plan inputs</p>
        <p>Change the exam date or daily minutes to rebuild the plan. No AI call is used.</p>
      </div>
      <div class="plan-setup-fields">
        <label class="field">
          <span>Exam date</span>
          <input id="planExamDate" type="date" value="${esc(notebook.examDate || "")}" min="${esc(localDateKey())}" required />
        </label>
        <label class="field">
          <span>Minutes per day</span>
          <input id="planDailyMinutes" type="number" min="5" max="600" step="5" value="${esc(notebook.dailyMinutes || 30)}" required />
        </label>
        <button class="btn btn-primary" type="submit">${hasPlan ? "Update plan" : "Build plan"} <span aria-hidden="true">→</span></button>
      </div>
    </form>

    ${
      !hasPlan
        ? `<div class="plan-empty">
            <p class="kicker">Your calendar</p>
            <h3>${plan.status === "past-exam" ? "That date has passed." : "Set an exam date and a daily budget."}</h3>
            <p>${esc(plan.message || "Enter an exam date and daily study time to build a plan.")}</p>
          </div>`
        : `
          <div class="plan-summary" aria-label="Study plan summary">
            <div>
              <span class="kicker">Exam date</span>
              <strong>${esc(formatDate(notebook.examDate))}</strong>
              <small>${plan.examInDays === 0 ? "Today" : `${plan.examInDays} ${plural(plan.examInDays, "day")} from today`}</small>
            </div>
            <div>
              <span class="kicker">Daily time</span>
              <strong>${plan.dailyMinutes}<small> min</small></strong>
              <small>${plan.shownDays} ${plural(plan.shownDays, "day")} shown${plan.coversAllDays ? " · including exam day" : ""}</small>
            </div>
            <div>
              <span class="kicker">Next focus</span>
              <strong>${esc(plan.focus || "Build your first mock")}</strong>
              <small>${plan.targetType === "weak topic" ? "Lowest marked topic first" : plan.targetType === "brief section" ? "First brief section" : plan.targetType === "strong topic" ? "Mixed practice across marked topics" : "Take a short mock to check topics"}</small>
            </div>
          </div>
          ${learningMap}
          ${plan.coversAllDays ? "" : `<p class="inline-note">Showing the next ${plan.shownDays} days. The exam is ${plan.examInDays} days away.</p>`}
          <div class="plan-grid" aria-label="Day by day study plan">
            ${plan.days.map((day) => planDayTemplate(notebook.id, day)).join("")}
          </div>
          <p class="plan-footnote">Practice blocks use your marked topic scores and open mistakes. Flashcards have their own schedule. ${plan.openMistakes ? `${plan.openMistakes} still-open question${plan.openMistakes === 1 ? "" : "s"} in Mistakes. ` : ""}${plan.flashcardCount ? `${plan.flashcardCount} cards in this topic.` : "Generate a flashcard deck to add review sessions."}</p>
        `
    }
    ${hasPlan ? "" : learningMap}
  `;
}

function flashcardNextIntervalDays(card) {
  const previous = Math.max(0, Number(card?.intervalDays) || 0);
  return previous <= 0 ? 1 : previous === 1 ? 3 : Math.min(90, Math.max(previous + 1, Math.round(previous * 2.2)));
}

function flashcardFutureDue(card) {
  const due = Date.parse(card?.dueAt || "");
  return Number.isFinite(due) && due > Date.now();
}

function flashcardReviewTemplate(card) {
  const interval = flashcardNextIntervalDays(card);
  return `
    <article class="flash-review" data-card-id="${esc(card.id)}">
      <header class="flash-review-head">
        <span class="kicker">Due now</span>
        <div class="flash-review-tags">
          ${card.topic ? `<span class="tag">${esc(card.topic)}</span>` : ""}
          ${card.reps ? `<span class="flash-reps">Seen ${card.reps}×</span>` : ""}
        </div>
      </header>
      <p class="flash-question">${esc(card.front)}</p>
      ${card.hint ? `<p class="flash-hint">Hint · ${esc(card.hint)}</p>` : ""}
      <button class="btn btn-primary btn-large flash-show" type="button" data-flash-show aria-expanded="false">Show answer <span aria-hidden="true">↓</span></button>
      <div class="flash-answer" hidden>
        <span class="kicker">Answer</span>
        <p>${esc(card.back)}</p>
      </div>
      <div class="flash-actions" data-flash-actions hidden>
        <button class="btn btn-outline" type="button" data-flash-result="again">Again <span>· in 10 min</span></button>
        <button class="btn btn-primary" type="button" data-flash-result="got">Got it <span>· in ${interval} ${plural(interval, "day")}</span></button>
      </div>
      <p class="flash-review-note">Choose Again to see this card in 10 minutes, or Got it to move to the next interval.</p>
    </article>
  `;
}

function flashcardsTabTemplate(data) {
  const deck = data.flashcards;
  const cards = Array.isArray(deck?.cards) ? deck.cards : [];
  const offline = !aiEnabled();
  const stale = sourceArtifactStale(data.notebook, deck);
  const header = `
    <div class="tab-head">
      <div>
        <p class="kicker">Practice</p>
        <h2>Flashcards</h2>
        <p class="lede">Review short cards built from this topic's sources. Each answer shows where it came from, and your review schedule stays with this topic.</p>
      </div>
    </div>
    ${stale ? `<div class="notice notice-info">New files were appended after these cards were generated. Regenerate the deck to include them.</div>` : ""}
  `;
  if (!cards.length) {
    return `${header}
      <div class="generate-panel flash-generate-panel">
        <div class="generate-icon" aria-hidden="true">↻</div>
        <p class="kicker">Flashcards</p>
        <h2>Generate a flashcard deck.</h2>
        <p class="generate-copy">Marked will create 6–16 cards from this topic's sources. Cards can include a hint, a topic and a citation for every answer.</p>
        <button class="btn btn-primary btn-large" type="button" data-action="generate-flashcards" data-label="Generate flashcards" ${offline ? "disabled" : ""}>
          Generate flashcards <span aria-hidden="true">→</span>
        </button>
        ${offline ? `<p class="inline-note">${esc(aiOffMessage())}</p>` : `<p class="inline-note">Uses ${esc(aiModelLabel())} · usually a few seconds.</p>`}
      </div>
    `;
  }
  const now = Date.now();
  const due = cards
    .filter((card) => {
      const value = Date.parse(card.dueAt || "");
      return !Number.isFinite(value) || value <= now;
    })
    .toSorted((a, b) => Date.parse(a.dueAt || 0) - Date.parse(b.dueAt || 0));
  const nextDue = cards
    .filter(flashcardFutureDue)
    .toSorted((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt))[0];
  return `${header}
    <div class="flash-toolbar">
      <div class="flash-stats">
        <div><span class="kicker">Deck</span><strong>${cards.length}</strong><small>cards</small></div>
        <div><span class="kicker">Due now</span><strong>${due.length}</strong><small>${due.length ? "due now" : "nothing due"}</small></div>
        <div><span class="kicker">Next due</span><strong class="flash-next-due">${nextDue ? esc(formatDateTime(nextDue.dueAt)) : "—"}</strong><small>${due.length ? "after due cards" : "not yet due"}</small></div>
      </div>
      <button class="btn btn-outline btn-small" type="button" data-action="generate-flashcards" data-label="Generate flashcards" ${offline ? "disabled" : ""}>Generate new deck</button>
    </div>
    ${offline ? `<p class="inline-note">${esc(aiOffMessage())}</p>` : `<p class="inline-note">Uses ${esc(aiModelLabel())} when generating. Reviewing a saved deck works offline.</p>`}
    ${
      due.length
        ? flashcardReviewTemplate(due[0])
        : `<div class="flash-done">
        <p class="kicker">Due now</p>
        <h3>No cards are due.</h3>
            <p>${nextDue ? `The next card is due ${esc(formatDateTime(nextDue.dueAt))}.` : "Review your deck below, or generate a fresh one."}</p>
          </div>`
    }
    <details class="flash-deck-browser">
      <summary>Browse all ${cards.length} cards</summary>
      <ol class="flash-deck-list">
        ${cards
          .map(
            (card) => `
              <li>
                <details class="flash-deck-card">
                  <summary><span>${esc(card.front)}</span>${card.topic ? `<small>${esc(card.topic)}</small>` : ""}</summary>
                  <p>${esc(card.back)}</p>
                  <span class="citations">${citationChips(card.sourceIds)}</span>
                </details>
              </li>
            `
          )
          .join("")}
      </ol>
    </details>
    <p class="plan-footnote">Review state stays with this topic: Again returns a card in 10 minutes; Got it uses a 1-day, 3-day, then longer interval. Generating a new deck resets the schedule.</p>
  `;
}

function renderNotebook(data, tab) {
  cleanupVisual3d();
  const nb = data.notebook;
  document.title = `${nb.title} — Marked`;
  const base = `#/notebook/${encodeURIComponent(nb.id)}`;
  const cards = data.flashcards?.cards || [];
  const railGroups = [
    {
      label: "Study",
      items: [
        { key: "brief", label: "Study brief", icon: "brief", href: `${base}/brief`, ready: Boolean(data.brief) }
      ]
    },
    {
      label: "Practice",
      items: [
        { key: "cards", label: "Flashcards", icon: "cards", href: `${base}/flashcards`, count: cards.length || null },
        { key: "exams", label: "Mock exams", icon: "exams", href: `${base}/exams`, count: data.exams?.length || null },
        { key: "mistakes", label: "Mistakes", icon: "mistakes", href: `${base}/mistakes`, count: data.mistakeStats?.open || null }
      ]
    },
    { label: "Plan", items: [{ key: "plan", label: "Study plan", icon: "plan", href: `${base}/plan` }] },
    { label: "Material", items: [{ key: "sources", label: "Sources", icon: "sources", href: base, count: nb.sourceCount }] }
  ];
  const body =
    tab === "brief"
      ? briefTabTemplate(data)
      : tab === "exams"
        ? examsTabTemplate(data)
        : tab === "cards"
          ? flashcardsTabTemplate(data)
          : tab === "plan"
            ? studyPlanTabTemplate(data)
            : tab === "mistakes"
              ? mistakesTabTemplate(data)
              : sourcesTabTemplate(data);
  const metaParts = [
    `${nb.sourceCount} ${plural(nb.sourceCount, "source")}`,
    `${nb.unitCount} ${plural(nb.unitCount, "section")} extracted`,
    `added ${formatDate(nb.createdAt)}`
  ];
  const remaining = daysUntil(nb.examDate);
  if (remaining !== null && remaining >= 0) {
    metaParts.push(remaining === 0 ? "exam today" : `${remaining} ${plural(remaining, "day")} to exam`);
  }
  let contextAction = "";
  if (tab === "sources") {
    contextAction = `<button class="btn btn-primary btn-small" type="button" data-focus-add-files>Add files <span aria-hidden="true">＋</span></button>`;
  } else if (tab === "brief" && aiEnabled()) {
    const label = data.brief ? "Rebuild guided brief" : "Generate study brief";
    contextAction = `<button class="btn btn-primary btn-small" type="button" data-action="generate-brief" data-label="${label}">${label}</button>`;
  } else if (tab === "cards" && aiEnabled()) {
    const label = cards.length ? "Generate new deck" : "Generate flashcards";
    contextAction = `<button class="btn btn-primary btn-small" type="button" data-action="generate-flashcards" data-label="${label}">${label}</button>`;
  } else if (tab === "exams" && aiEnabled()) {
    contextAction = `<button class="btn btn-primary btn-small" type="button" data-focus-exam-setup>New mock exam</button>`;
  } else if (tab === "plan") {
    contextAction = `<button class="btn btn-outline btn-small" type="button" data-focus-plan-setup>Plan settings</button>`;
  }
  const crumbs = [{ label: "Library", href: "#/library" }];
  if (nb.subjectId) crumbs.push({ label: nb.subject || "Subject", href: `#/subject/${encodeURIComponent(nb.subjectId)}` });
  crumbs.push({ label: nb.title });

  appEl.innerHTML = `
    <section class="notebook-view shell">
      <div class="page-top">
        ${breadcrumbTemplate(crumbs)}
        <span class="page-top-meta">${nb.isDemo ? "Sample topic" : "Topic"}</span>
      </div>
      <header class="notebook-head">
        <div class="notebook-head-main">
          ${nb.isDemo ? `<div class="notebook-head-kicker"><span class="sample-pill">Sample · works offline</span></div>` : ""}
          <h1>${esc(nb.title)}</h1>
          <p class="notebook-meta">${metaParts.join(" · ")}</p>
        </div>
        <div class="notebook-head-actions">
          ${contextAction}
          ${nb.isDemo
            ? `<button class="btn btn-outline btn-small" type="button" data-action="reset-demo">Reset sample</button>`
            : `<button class="btn btn-small btn-danger-ghost" type="button" data-action="delete-notebook">Delete topic</button>`}
        </div>
      </header>
      <div class="workspace-layout">
        ${workspaceRailTemplate(railGroups, tab, "Topic sections")}
        <div class="workspace-main">
          ${nb.isDemo ? `<div class="notice notice-info">This is a small sample topic. Its brief, flashcards and exam are included so you can try the complete flow without an API key.</div>` : ""}
          <div class="notice notice-error" id="notebookError" role="alert" hidden></div>
          <div class="notebook-body">${body}</div>
        </div>
      </div>
    </section>
  `;
  renderMath(appEl);
  void mountVisuals(appEl);
  bindNotebook(data, tab);
}

function showNotebookError(message) {
  const box = appEl.querySelector("#notebookError");
  if (!box) return;
  box.textContent = message;
  box.hidden = false;
  box.scrollIntoView({ block: "nearest" });
}

function hideNotebookError() {
  const box = appEl.querySelector("#notebookError");
  if (box) box.hidden = true;
}

async function loadNotebookIntoView(id, tab) {
  const data = await api(`/api/notebooks/${encodeURIComponent(id)}`);
  state.currentNotebook = data;
  state.sourceLookup = Object.fromEntries(data.sources.map((source) => [source.id, source]));
  renderNotebook(data, tab);
}

function setButtonBusy(button, busyLabel) {
  if (!button) return;
  button.disabled = true;
  button.classList.add("is-busy");
  button.innerHTML = `<span class="btn-spinner" aria-hidden="true"></span>${esc(busyLabel)}`;
}

function resetButton(button, label) {
  if (!button) return;
  button.disabled = false;
  button.classList.remove("is-busy");
  button.textContent = label;
}

function bindBayesLab() {
  const lab = appEl.querySelector("[data-bayes-lab]");
  if (!lab) return;
  const sliders = Object.fromEntries(
    [...lab.querySelectorAll("[data-bayes-slider]")].map((input) => [input.dataset.bayesSlider, input])
  );
  const chartShell = lab.querySelector("[data-bayes-chart-shell]");
  if (!sliders.prevalence || !sliders.sensitivity || !sliders.specificity || !chartShell) return;
  function update() {
    const values = {
      prevalence: Number(sliders.prevalence.value),
      sensitivity: Number(sliders.sensitivity.value),
      specificity: Number(sliders.specificity.value)
    };
    const result = bayesLabResult(values);
    const curve = bayesPpvCurve({
      sensitivity: values.sensitivity,
      specificity: values.specificity
    });
    for (const key of ["prevalence", "sensitivity", "specificity"]) {
      const text = `${values[key]}%`;
      const output = lab.querySelector(`[data-bayes-output="${key}"]`);
      if (output) output.textContent = text;
      sliders[key].setAttribute("aria-valuetext", text);
    }
    const ppv = lab.querySelector("[data-bayes-ppv]");
    if (ppv) ppv.textContent = formatBayesPercent(result.positivePredictiveValue);
    const counts = {
      truePositives: Math.round(result.truePositives),
      falsePositives: Math.round(result.falsePositives),
      positiveTests: Math.round(result.positiveTests)
    };
    for (const [key, value] of Object.entries(counts)) {
      const node = lab.querySelector(`[data-bayes-count="${key}"]`);
      if (node) node.textContent = String(value);
    }
    chartShell.innerHTML = bayesChartSvg(result, curve);
  }
  for (const slider of Object.values(sliders)) slider.addEventListener("input", update);
  lab.querySelector("[data-bayes-reset]")?.addEventListener("click", () => {
    sliders.prevalence.value = "1";
    sliders.sensitivity.value = "90";
    sliders.specificity.value = "90";
    update();
  });
  update();
}

function bindNotebook(data, tab) {
  const id = data.notebook.id;
  const seq = state.seq;
  const focusControl = (selector, focusSelector = selector) => {
    const target = appEl.querySelector(selector);
    target?.scrollIntoView({ behavior: "smooth", block: "center" });
    appEl.querySelector(focusSelector)?.focus({ preventScroll: true });
  };
  appEl.querySelectorAll("[data-focus-add-files]").forEach((button) => {
    button.addEventListener("click", () => focusControl("#appendFilesForm", "#appendFilesInput"));
  });
  appEl.querySelectorAll("[data-focus-exam-setup]").forEach((button) => {
    button.addEventListener("click", () => focusControl("#createExamForm", "#createExamForm button[type='submit']"));
  });
  appEl.querySelectorAll("[data-focus-plan-setup]").forEach((button) => {
    button.addEventListener("click", () => focusControl("#studyPlanForm", "#planExamDate"));
  });
  appEl.querySelectorAll("[data-mistake-resolve]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (button.disabled) return;
      hideNotebookError();
      const resolved = button.dataset.mistakeResolve === "fix";
      button.disabled = true;
      try {
        await api(
          `/api/notebooks/${encodeURIComponent(id)}/mistakes/${encodeURIComponent(button.dataset.mistakeId)}/resolve`,
          {
            method: "POST",
            headers: JSON_HEADERS,
            body: JSON.stringify({ resolved })
          }
        );
        if (seq !== state.seq) return;
        await loadNotebookIntoView(id, "mistakes");
        showToast(resolved ? "Marked as fixed." : "Mistake reopened.");
      } catch (error) {
        if (seq !== state.seq) return;
        showNotebookError(error.message || "Could not update this mistake.");
        button.disabled = false;
      }
    });
  });

  appEl.querySelectorAll("[data-mistake-delete]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (button.disabled) return;
      if (!window.confirm("Delete this mistake note?")) return;
      hideNotebookError();
      button.disabled = true;
      try {
        await api(
          `/api/notebooks/${encodeURIComponent(id)}/mistakes/${encodeURIComponent(button.dataset.mistakeDelete)}`,
          { method: "DELETE" }
        );
        if (seq !== state.seq) return;
        await loadNotebookIntoView(id, "mistakes");
        showToast("Mistake deleted.");
      } catch (error) {
        if (seq !== state.seq) return;
        showNotebookError(error.message || "Could not delete this mistake.");
        button.disabled = false;
      }
    });
  });

  appEl.querySelector("[data-mistake-cards]")?.addEventListener("click", async (event) => {
    const button = event.currentTarget;
    if (button.disabled) return;
    hideNotebookError();
    const label = button.textContent.trim();
    setButtonBusy(button, "Adding cards…");
    try {
      const result = await api(`/api/notebooks/${encodeURIComponent(id)}/mistakes/flashcards`, {
        method: "POST",
        headers: JSON_HEADERS,
        body: "{}"
      });
      if (seq !== state.seq) return;
      await loadNotebookIntoView(id, "mistakes");
      showToast(`${result.added} flashcard${result.added === 1 ? "" : "s"} added from mistakes.`);
    } catch (error) {
      if (seq !== state.seq) return;
      resetButton(button, label);
      showNotebookError(error.message || "Could not add mistake flashcards.");
    }
  });
  appEl.querySelectorAll("[data-action='generate-brief']").forEach((button) => {
    button.addEventListener("click", async () => {
      if (button.disabled) return;
      hideNotebookError();
      const label = button.dataset.label || "Generate study brief";
      if (
        data.brief &&
        !window.confirm("Replace the current study brief with freshly planned and reviewed notes?")
      )
        return;
      setButtonBusy(button, "Planning and checking notes…");
      try {
        await api(`/api/notebooks/${encodeURIComponent(id)}/brief`, {
          method: "POST",
          headers: JSON_HEADERS,
          body: "{}"
        });
        if (seq !== state.seq) return;
        await loadNotebookIntoView(id, "brief");
        window.scrollTo({ top: 0, behavior: "instant" });
      } catch (error) {
        if (seq !== state.seq) return;
        showNotebookError(error.message || "The study brief could not be generated.");
        resetButton(button, label);
      }
    });
  });

  appEl.querySelectorAll("[data-brief-visual]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (button.disabled) return;
      hideNotebookError();
      const kind = button.dataset.briefVisual;
      const label = button.textContent.trim();
      const busyLabel =
        kind === "scene3d"
          ? "Building the 3D model…"
          : kind === "plot"
            ? "Building the plot…"
            : "Rebuilding the visual…";
      setButtonBusy(button, busyLabel);
      try {
        const result = await api(`/api/notebooks/${encodeURIComponent(id)}/brief/visual`, {
          method: "POST",
          headers: JSON_HEADERS,
          body: JSON.stringify({ kind })
        });
        if (seq !== state.seq) return;
        await loadNotebookIntoView(id, "brief");
        const built = result.brief?.diagram?.type || "visual";
        const names = { flow: "process flow", compare: "comparison", plot: "plot", scene3d: "interactive 3D model" };
        showToast(`Built a new ${names[built] || built} from your notes.`);
      } catch (error) {
        if (seq !== state.seq) return;
        resetButton(button, label);
        showNotebookError(error.message || "The visual note could not be rebuilt.");
      }
    });
  });

  appEl.querySelectorAll("[data-action='generate-flashcards']").forEach((button) => {
    button.addEventListener("click", async () => {
      if (button.disabled) return;
      hideNotebookError();
      const label = button.dataset.label || "Generate flashcards";
      if (
        data.flashcards?.cards?.length &&
        !window.confirm("Generate a new flashcard deck? This replaces the current deck and resets its review schedule.")
      )
        return;
      setButtonBusy(button, "Writing your deck…");
      try {
        await api(`/api/notebooks/${encodeURIComponent(id)}/flashcards`, {
          method: "POST",
          headers: JSON_HEADERS,
          body: "{}"
        });
        if (seq !== state.seq) return;
        await loadNotebookIntoView(id, "cards");
        window.scrollTo({ top: 0, behavior: "instant" });
      } catch (error) {
        if (seq !== state.seq) return;
        showNotebookError(error.message || "The flashcard deck could not be generated.");
        resetButton(button, label);
      }
    });
  });

  appEl.querySelector("[data-flash-show]")?.addEventListener("click", (event) => {
    const button = event.currentTarget;
    const review = button.closest(".flash-review");
    const answer = review?.querySelector(".flash-answer");
    const actions = review?.querySelector("[data-flash-actions]");
    if (!review || !answer || !actions) return;
    button.setAttribute("aria-expanded", "true");
    button.hidden = true;
    answer.hidden = false;
    actions.hidden = false;
    actions.querySelector("[data-flash-result='got']")?.focus();
  });

  appEl.querySelectorAll("[data-flash-result]").forEach((button) => {
    button.addEventListener("click", async () => {
      if (button.disabled) return;
      hideNotebookError();
      const review = button.closest(".flash-review");
      const cardId = review?.dataset.cardId;
      if (!cardId) return;
      const result = button.dataset.flashResult;
      const actionButtons = [...(review?.querySelectorAll("[data-flash-result]") || [])];
      const labels = actionButtons.map((item) => item.innerHTML);
      actionButtons.forEach((item) => (item.disabled = true));
      setButtonBusy(button, "Saving…");
      try {
        const response = await api(
          `/api/notebooks/${encodeURIComponent(id)}/flashcards/${encodeURIComponent(cardId)}/review`,
          {
            method: "POST",
            headers: JSON_HEADERS,
            body: JSON.stringify({ result })
          }
        );
        if (seq !== state.seq) return;
        showToast(
          result === "again"
            ? "We'll bring this card back in 10 minutes."
            : `Next review ${formatDateTime(response.card.dueAt)}.`
        );
        await loadNotebookIntoView(id, "cards");
      } catch (error) {
        if (seq !== state.seq) return;
        actionButtons.forEach((item, index) => {
          item.disabled = false;
          item.classList.remove("is-busy");
          item.innerHTML = labels[index];
        });
        showNotebookError(error.message || "This card could not be saved.");
      }
    });
  });

  const planForm = appEl.querySelector("#studyPlanForm");
  planForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    hideNotebookError();
    const button = planForm.querySelector("button[type='submit']");
    const label = button.innerHTML;
    const examDate = appEl.querySelector("#planExamDate")?.value || "";
    const dailyMinutes = Number(appEl.querySelector("#planDailyMinutes")?.value || 0);
    setButtonBusy(button, "Building your plan…");
    try {
      await api(`/api/notebooks/${encodeURIComponent(id)}/plan`, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ examDate, dailyMinutes })
      });
      if (seq !== state.seq) return;
      await loadNotebookIntoView(id, "plan");
      window.scrollTo({ top: 0, behavior: "instant" });
      showToast("Study plan updated.");
    } catch (error) {
      if (seq !== state.seq) return;
      button.disabled = false;
      button.classList.remove("is-busy");
      button.innerHTML = label;
      showNotebookError(error.message || "The study plan could not be updated.");
    }
  });

  const appendForm = appEl.querySelector("#appendFilesForm");
  appendForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (appendForm.dataset.busy === "true") return;
    hideNotebookError();
    const input = appEl.querySelector("#appendFilesInput");
    const files = Array.from(input?.files || []);
    if (!files.length) {
      showNotebookError("Choose one or more files to append.");
      return;
    }
    const button = appendForm.querySelector("button[type='submit']");
    const label = button.innerHTML;
    appendForm.dataset.busy = "true";
    setButtonBusy(button, "Reading new notes…");
    try {
      const body = new FormData();
      for (const file of files) body.append("files", file, file.name);
      const response = await fetch(`/api/notebooks/${encodeURIComponent(id)}/files`, {
        method: "POST",
        body
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || "The new files could not be read.");
      if (seq !== state.seq) return;
      await loadNotebookIntoView(id, "sources");
      const added = payload.added?.length || 0;
      const skipped = payload.skipped?.length || 0;
      showToast(
        added
          ? `${added} ${plural(added, "file")} appended. Old study material is now marked for refresh.${skipped ? ` ${skipped} duplicate${plural(skipped, "")} skipped.` : ""}`
          : skipped
            ? `${skipped} duplicate${plural(skipped, "")} skipped — nothing was added.`
            : "Nothing new was added."
      );
    } catch (error) {
      if (seq !== state.seq) return;
      appendForm.dataset.busy = "false";
      button.disabled = false;
      button.classList.remove("is-busy");
      button.innerHTML = label;
      showNotebookError(error.message || "The new files could not be appended.");
    }
  });

  const examForm = appEl.querySelector("#createExamForm");
  examForm?.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!aiEnabled()) return;
    hideNotebookError();
    const button = examForm.querySelector("button[type='submit']");
    const label = button.innerHTML;
    const questionCount = Number(appEl.querySelector("#questionCount").value);
    const durationMinutes = Number(appEl.querySelector("#durationMinutes").value);
    setButtonBusy(button, "Writing your exam…");
    try {
      const result = await api(`/api/notebooks/${encodeURIComponent(id)}/exams`, {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ questionCount, durationMinutes })
      });
      if (seq !== state.seq) return;
      navigate(`notebook/${encodeURIComponent(id)}/exam/${encodeURIComponent(result.examId)}`);
    } catch (error) {
      if (seq !== state.seq) return;
      button.disabled = false;
      button.classList.remove("is-busy");
      button.innerHTML = label;
      showNotebookError(error.message || "The mock exam could not be generated.");
    }
  });

  appEl.querySelector("[data-action='reset-demo']")?.addEventListener("click", async (event) => {
    if (!window.confirm("Reset the sample topic? This clears any sample exam attempt and restores its original brief, flashcards and exam.")) return;
    const button = event.currentTarget;
    setButtonBusy(button, "Resetting…");
    try {
      await api("/api/demo/reset", { method: "POST", headers: JSON_HEADERS, body: "{}" });
      if (seq !== state.seq) return;
      await loadNotebookIntoView(id, tab);
      showToast("Sample topic reset.");
    } catch (error) {
      if (seq !== state.seq) return;
      resetButton(button, "Reset sample");
      showNotebookError(error.message || "Could not reset the sample.");
    }
  });

  appEl.querySelector("[data-action='delete-notebook']")?.addEventListener("click", async (event) => {
    if (
      !window.confirm(
        "Delete this topic and its extracted sources, flashcards, study plan settings, exams and attempts from this device?"
      )
    )
      return;
    const button = event.currentTarget;
    setButtonBusy(button, "Deleting…");
    try {
      await api(`/api/notebooks/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (seq !== state.seq) return;
      navigate("/");
    } catch (error) {
      if (seq !== state.seq) return;
      resetButton(button, "Delete topic");
      showNotebookError(error.message || "Could not delete this notebook.");
    }
  });

  bindBayesLab();
}

/* ------------------------------------------------------------------ */
/* Exam player                                                         */
/* ------------------------------------------------------------------ */

function examDraftKey(examId) {
  return `marked.draft.${examId}`;
}

function newExamDraft(exam) {
  const now = Date.now();
  return {
    answers: {},
    flagged: [],
    current: 0,
    startedAt: now,
    endsAt: now + exam.durationMinutes * 60 * 1000
  };
}

function loadExamDraft(exam) {
  try {
    const raw = JSON.parse(window.localStorage.getItem(examDraftKey(exam.id)) || "null");
    if (!raw || typeof raw !== "object") return newExamDraft(exam);
    const answers = raw.answers && typeof raw.answers === "object" && !Array.isArray(raw.answers) ? raw.answers : {};
    const flagged = Array.isArray(raw.flagged) ? raw.flagged.filter((id) => typeof id === "string") : [];
    const current = Number.isInteger(raw.current)
      ? Math.max(0, Math.min(exam.questions.length - 1, raw.current))
      : 0;
    const startedAt = Number.isFinite(raw.startedAt) ? raw.startedAt : Date.now();
    const endsAt = Number.isFinite(raw.endsAt)
      ? raw.endsAt
      : startedAt + exam.durationMinutes * 60 * 1000;
    return { answers, flagged, current, startedAt, endsAt };
  } catch {
    return newExamDraft(exam);
  }
}

function saveExamDraft(ctx) {
  try {
    window.localStorage.setItem(
      examDraftKey(ctx.exam.id),
      JSON.stringify({
        answers: ctx.answers,
        flagged: [...ctx.flagged],
        current: ctx.current,
        startedAt: ctx.startedAt,
        endsAt: ctx.endsAt
      })
    );
  } catch {
    /* Private browsing should not stop an exam. */
  }
}

function hasAnswer(value) {
  return value !== undefined && value !== null && String(value).trim() !== "";
}

function currentExamQuestion(ctx) {
  return ctx.exam.questions[ctx.current];
}

function examQuestionTemplate(ctx) {
  const q = currentExamQuestion(ctx);
  const saved = ctx.answers[q.id];
  const blocked = ctx.submitting ? "disabled" : "";
  let answerBlock = "";
  if (q.type === "mcq") {
    answerBlock = `
      <div class="mcq-list" role="radiogroup" aria-label="Answer choices">
        ${q.options
          .map(
            (option, index) => `
              <label class="mcq-option">
                <input type="radio" name="examAnswer" value="${index}" ${Number(saved) === index ? "checked" : ""} ${blocked} />
                <span class="mcq-letter" aria-hidden="true">${String.fromCharCode(65 + index)}</span>
                <span class="mcq-text">${esc(option)}</span>
                <span class="mcq-mark" aria-hidden="true"></span>
              </label>
            `
          )
          .join("")}
      </div>
    `;
  } else if (q.type === "numeric") {
    answerBlock = `
      <div class="numeric-field">
        <label class="sr-only" for="examNumeric">Your answer</label>
        <input id="examNumeric" type="text" inputmode="decimal" autocomplete="off" placeholder="Type a number" value="${esc(saved ?? "")}" ${blocked} />
        ${q.unit ? `<span class="numeric-unit">${esc(q.unit)}</span>` : ""}
      </div>
      <p class="field-hint">Numbers only. A small rounding tolerance is accepted where the question asks for a rounded value.</p>
    `;
  } else {
    answerBlock = `
      <label class="sr-only" for="examShort">Your written answer</label>
      <textarea id="examShort" class="written-answer" rows="6" maxlength="1200" placeholder="Answer in two or three sentences…" ${blocked}>${esc(saved ?? "")}</textarea>
      <p class="field-hint">Write the reasoning in your own words. The marker will use the rubric and the source.</p>
    `;
  }

  return `
    <div class="question-top">
      <div class="question-tags">
        <span class="question-number">Question ${ctx.current + 1} of ${ctx.exam.questions.length}</span>
        <span class="tag">${esc(TYPE_LABEL[q.type] || q.type)}</span>
        <span class="tag">${esc(q.topic)}</span>
      </div>
      <span class="question-worth">${q.marks} ${plural(q.marks, "mark")}</span>
    </div>
    <h1 class="exam-question-prompt" id="examQuestionHeading" tabindex="-1">${esc(q.prompt)}</h1>
    ${answerBlock}
    <div class="exam-question-foot">
      <button class="flag-btn ${ctx.flagged.has(q.id) ? "is-flagged" : ""}" id="examFlagBtn" type="button" aria-pressed="${ctx.flagged.has(q.id)}" ${blocked}>
        <span aria-hidden="true">⚑</span> ${ctx.flagged.has(q.id) ? "Flagged for review" : "Flag for review"}
      </button>
    </div>
    <div class="exam-nav-row">
      <button class="btn btn-outline" id="examPrev" type="button" ${ctx.current === 0 || ctx.submitting ? "disabled" : ""}><span aria-hidden="true">←</span> Previous</button>
      <button class="btn btn-outline" id="examNext" type="button" ${ctx.current === ctx.exam.questions.length - 1 || ctx.submitting ? "disabled" : ""}>Next <span aria-hidden="true">→</span></button>
      <span class="nav-spacer"></span>
      <button class="btn btn-primary" id="examSubmit" type="button" ${ctx.submitting ? "disabled" : ""}>${ctx.submitting ? `<span class="btn-spinner" aria-hidden="true"></span>Marking…` : "Submit exam"}</button>
    </div>
  `;
}

function examSidebarTemplate(ctx) {
  const questions = ctx.exam.questions;
  const flagged = ctx.flagged;
  return questions
    .map((q, index) => {
      const answered = hasAnswer(ctx.answers[q.id]);
      const classes = [
        "exam-map-btn",
        index === ctx.current ? "is-current" : "",
        answered ? "is-answered" : "",
        flagged.has(q.id) ? "is-flagged" : ""
      ]
        .filter(Boolean)
        .join(" ");
      const stateText = `${answered ? "answered" : "not answered"}${flagged.has(q.id) ? ", flagged" : ""}`;
      return `<button type="button" class="${classes}" data-exam-index="${index}" aria-label="Question ${index + 1}, ${stateText}" ${index === ctx.current ? 'aria-current="true"' : ""}>${index + 1}</button>`;
    })
    .join("");
}

function updateExamChrome(ctx) {
  const answered = ctx.exam.questions.filter((question) => hasAnswer(ctx.answers[question.id])).length;
  const total = ctx.exam.questions.length;
  const map = appEl.querySelector(".exam-map");
  if (map) map.innerHTML = examSidebarTemplate(ctx);
  const label = appEl.querySelector("#examAnsweredLabel");
  if (label) label.textContent = `${answered} of ${total} answered`;
  const progressLabel = appEl.querySelector("#examProgressLabel");
  if (progressLabel) progressLabel.textContent = `${answered} of ${total} answered`;
  const bar = appEl.querySelector("#examProgressBar");
  if (bar) bar.style.width = `${Math.round((answered / total) * 100)}%`;
}

function paintExamQuestion({ focus = false } = {}) {
  if (!examCtx) return;
  const panel = appEl.querySelector("#examQuestionPanel");
  if (!panel) return;
  panel.innerHTML = examQuestionTemplate(examCtx);
  updateExamChrome(examCtx);
  if (focus) {
    appEl.querySelector("#examQuestionHeading")?.focus({ preventScroll: true });
  }
}

function openExamScreen(notebook, exam, options = {}) {
  const draft = loadExamDraft(exam);
  examCtx = {
    kind: options.kind || "topic",
    notebook,
    exam,
    answers: draft.answers,
    flagged: new Set(draft.flagged),
    current: draft.current,
    startedAt: draft.startedAt,
    endsAt: draft.endsAt,
    submitting: false,
    expired: false,
    error: null
  };
  saveExamDraft(examCtx);
  renderExamPage();
  startExamClock();
}

function renderExamPage() {
  const ctx = examCtx;
  const isSubjectExam = ctx.kind === "subject";
  const backHref = isSubjectExam
    ? `#/subject/${encodeURIComponent(ctx.notebook.id)}/exams`
    : `#/notebook/${encodeURIComponent(ctx.notebook.id)}/exams`;
  document.title = `${ctx.exam.title} — Marked`;
  appEl.innerHTML = `
    <section class="exam-view shell">
      <div class="page-top">
        <a class="back-link" href="${backHref}"><span aria-hidden="true">←</span> ${isSubjectExam ? "Subject exams" : esc(ctx.notebook.title)}</a>
        <span class="page-top-meta">${esc(ctx.exam.title)} · ${ctx.exam.totalMarks} marks</span>
      </div>
      <header class="exam-head">
        <div>
          <p class="kicker">${isSubjectExam ? "Subject mock exam" : "Mock exam"}</p>
          <h1>${esc(ctx.notebook.title)}</h1>
          <p class="exam-meta">${isSubjectExam && ctx.exam.topicTitles?.length ? `${esc(ctx.exam.topicTitles.join(" · "))} · ` : ""}${ctx.exam.questions.length} questions · ${ctx.exam.durationMinutes} minutes${ctx.exam.coverage?.truncated ? " · built from a partial source selection" : ""}</p>
        </div>
        <div class="exam-clock" id="examClock">
          <span class="kicker">Time remaining</span>
          <strong id="examTimer">${formatClock(Math.max(0, Math.ceil((ctx.endsAt - Date.now()) / 1000)))}</strong>
        </div>
      </header>
      <div class="exam-progress-row">
        <div class="exam-progress-track"><i id="examProgressBar" style="width:0%"></i></div>
        <span id="examProgressLabel">0 of ${ctx.exam.questions.length} answered</span>
      </div>
      <div class="notice notice-error" id="examError" role="alert" ${ctx.error ? "" : "hidden"}>${esc(ctx.error || "")}</div>
      <div class="exam-layout">
        <article class="exam-question-panel" id="examQuestionPanel" aria-live="polite"></article>
        <aside class="exam-sidebar" aria-label="Question map">
          <div class="exam-sidebar-head">
            <span class="kicker">Questions</span>
            <span id="examAnsweredLabel">0 of ${ctx.exam.questions.length} answered</span>
          </div>
          <div class="exam-map"></div>
          <div class="exam-legend"><span><i class="legend-dot is-answered"></i>Answered</span><span><i class="legend-dot is-flagged"></i>Flagged</span></div>
          <p class="exam-side-note">Answers save as you go. Leaving this page keeps your draft and the timer keeps running.</p>
        </aside>
      </div>
    </section>
  `;
  paintExamQuestion();
  updateExamTimerDisplay();
}

function updateExamTimerDisplay() {
  if (!examCtx) return;
  const remaining = Math.max(0, Math.ceil((examCtx.endsAt - Date.now()) / 1000));
  const timer = appEl.querySelector("#examTimer");
  const clock = appEl.querySelector("#examClock");
  if (timer) timer.textContent = formatClock(remaining);
  if (clock) clock.classList.toggle("is-low", remaining <= 300);
}

function tickExamClock() {
  if (!examCtx) return;
  updateExamTimerDisplay();
  if (Date.now() >= examCtx.endsAt && !examCtx.submitting && !examCtx.expired) {
    examCtx.expired = true;
    submitExam(true);
  }
}

function startExamClock() {
  clearExamClock();
  tickExamClock();
  examTimer = window.setInterval(tickExamClock, 250);
}

function goToExamQuestion(index, focus = true) {
  if (!examCtx) return;
  examCtx.current = Math.max(0, Math.min(examCtx.exam.questions.length - 1, index));
  saveExamDraft(examCtx);
  paintExamQuestion({ focus });
  window.scrollTo({ top: 0, behavior: "instant" });
}

function handleExamClick(event) {
  if (!examCtx) return;
  const mapButton = event.target.closest("[data-exam-index]");
  if (mapButton) {
    goToExamQuestion(Number(mapButton.dataset.examIndex));
    return;
  }
  const button = event.target.closest("button");
  if (!button) return;
  if (button.id === "examPrev") goToExamQuestion(examCtx.current - 1);
  else if (button.id === "examNext") goToExamQuestion(examCtx.current + 1);
  else if (button.id === "examFlagBtn") {
    const q = currentExamQuestion(examCtx);
    if (examCtx.flagged.has(q.id)) examCtx.flagged.delete(q.id);
    else examCtx.flagged.add(q.id);
    saveExamDraft(examCtx);
    paintExamQuestion({ focus: false });
  } else if (button.id === "examSubmit") {
    submitExam(false);
  }
}

function handleExamInput(event) {
  if (!examCtx || examCtx.submitting) return;
  const q = currentExamQuestion(examCtx);
  if (event.target.id === "examNumeric" || event.target.id === "examShort") {
    if (event.target.value.trim()) examCtx.answers[q.id] = event.target.value;
    else delete examCtx.answers[q.id];
    saveExamDraft(examCtx);
    updateExamChrome(examCtx);
  }
}

function handleExamChange(event) {
  if (!examCtx || examCtx.submitting) return;
  const q = currentExamQuestion(examCtx);
  if (event.target.name === "examAnswer") {
    examCtx.answers[q.id] = Number(event.target.value);
    saveExamDraft(examCtx);
    updateExamChrome(examCtx);
  }
}

async function submitExam(auto = false) {
  if (!examCtx || examCtx.submitting) return;
  const ctx = examCtx;
  const seq = state.seq;
  const unanswered = ctx.exam.questions.filter((question) => !hasAnswer(ctx.answers[question.id])).length;
  if (!auto && unanswered > 0) {
    const proceed = window.confirm(
      `You still have ${unanswered} unanswered ${plural(unanswered, "question")}. Submit the exam anyway?`
    );
    if (!proceed) return;
  }
  ctx.submitting = true;
  ctx.error = null;
  paintExamQuestion();
  updateExamTimerDisplay();

  const elapsed = Math.min(
    ctx.exam.durationMinutes * 60,
    Math.max(0, Math.round((Date.now() - ctx.startedAt) / 1000))
  );
  const isSubjectExam = ctx.kind === "subject";
  const gradeUrl = isSubjectExam
    ? `/api/subjects/${encodeURIComponent(ctx.notebook.id)}/exams/${encodeURIComponent(ctx.exam.id)}/grade`
    : `/api/notebooks/${encodeURIComponent(ctx.notebook.id)}/exams/${encodeURIComponent(ctx.exam.id)}/grade`;
  try {
    const response = await fetch(
      gradeUrl,
      {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify({ answers: ctx.answers, timeUsedSeconds: elapsed })
      }
    );
    const data = await response.json().catch(() => null);
    if (response.status === 409 && data?.attemptId) {
      window.localStorage.removeItem(examDraftKey(ctx.exam.id));
      if (seq === state.seq) {
        clearExamClock();
        navigate(
          isSubjectExam
            ? `subject/${encodeURIComponent(ctx.notebook.id)}/result/${encodeURIComponent(ctx.exam.id)}/${encodeURIComponent(data.attemptId)}`
            : `notebook/${encodeURIComponent(ctx.notebook.id)}/result/${encodeURIComponent(ctx.exam.id)}/${encodeURIComponent(data.attemptId)}`,
          { replace: true }
        );
      }
      return;
    }
    if (!response.ok) throw new Error(data?.error || "The exam could not be marked.");
    window.localStorage.removeItem(examDraftKey(ctx.exam.id));
    if (seq !== state.seq) return;
    clearExamClock();
    navigate(
      isSubjectExam
        ? `subject/${encodeURIComponent(ctx.notebook.id)}/result/${encodeURIComponent(ctx.exam.id)}/${encodeURIComponent(data.attemptId)}`
        : `notebook/${encodeURIComponent(ctx.notebook.id)}/result/${encodeURIComponent(ctx.exam.id)}/${encodeURIComponent(data.attemptId)}`,
      { replace: true }
    );
  } catch (error) {
    if (seq !== state.seq) return;
    ctx.submitting = false;
    ctx.error = `${ctx.expired ? "Time is up, but the exam could not be submitted. Your answers are saved. Press Submit exam to try again. " : ""}${error.message || "The exam could not be marked. Try again."}`;
    const box = appEl.querySelector("#examError");
    if (box) {
      box.textContent = ctx.error;
      box.hidden = false;
      box.scrollIntoView({ block: "nearest" });
    }
    paintExamQuestion();
  }
}

/* ------------------------------------------------------------------ */
/* Result                                                              */
/* ------------------------------------------------------------------ */

function answerDisplay(q, raw) {
  if (!hasAnswer(raw)) return "No answer";
  if (q.type === "mcq") {
    const index = Number(raw);
    return Number.isInteger(index) && q.options?.[index] !== undefined
      ? `${String.fromCharCode(65 + index)}. ${q.options[index]}`
      : `Choice ${esc(raw)}`;
  }
  if (q.type === "numeric") {
    return `${String(raw)}${q.unit ? ` ${q.unit}` : ""}`;
  }
  return String(raw);
}

function expectedDisplay(q) {
  if (q.type === "mcq") {
    return `${String.fromCharCode(65 + q.answerIndex)}. ${q.options[q.answerIndex]}`;
  }
  if (q.type === "numeric") {
    return `${q.answer}${q.unit ? ` ${q.unit}` : ""}`;
  }
  return q.modelAnswer || "";
}

function resultBandClass(percentage) {
  if (percentage >= 70) return "is-good";
  if (percentage >= 50) return "is-mid";
  return "is-low";
}

function misconceptionNoteTemplate(question) {
  let note = "";
  if (question.type === "mcq") {
    if (question.correct) return "";
    const selected = Number(question.response);
    if (
      Number.isInteger(selected) &&
      selected >= 0 &&
      selected < (question.options?.length || 0) &&
      selected !== question.answerIndex
    ) {
      note = question.optionNotes?.[selected] || "";
    }
  } else if (question.type === "numeric") {
    note = question.misconception || "";
  }
  if (!note) return "";
  return `
    <div class="misconception-note">
      <span class="kicker">Misconception check</span>
      <p>${esc(note)}</p>
    </div>
  `;
}

function resultQuestionTemplate(q, index) {
  const full = q.marksAwarded === q.maxMarks;
  const partial = q.marksAwarded > 0 && !full;
  const status = full ? "Full marks" : partial ? "Partly correct" : "No marks";
  const statusClass = full ? "is-good" : partial ? "is-mid" : "is-low";
  const sourceRefs = (q.sourceIds || [])
    .map((id) => state.sourceLookup[id])
    .filter(Boolean)
    .map(
      (source) => `
        <button class="source-ref" type="button" data-cite="${esc(source.id)}" aria-label="Open source: ${esc(source.fileName || "source")}, ${esc(source.locator)}">
          <span class="source-ref-kind">${esc(source.kind === "pdf" ? "PDF" : (source.kind || "file").toUpperCase())}</span>
          <span class="source-ref-text"><strong>${esc(source.fileName || "Source")}</strong><small>${esc(source.locator)}</small></span>
          <span class="source-ref-action">${source.pageImageAvailable ? "View page" : "View passage"} <span aria-hidden="true">↗</span></span>
        </button>
      `
    )
    .join("");
  const correctAnswer = q.type === "short" ? q.modelAnswer : expectedDisplay(q);
  return `
    <details class="result-question ${statusClass}" ${full ? "" : "open"}>
      <summary>
        <span class="result-q-number">${String(index + 1).padStart(2, "0")}</span>
        <span class="result-q-main">
          <span class="result-q-topic">${esc(q.topic)} · ${esc(TYPE_LABEL[q.type] || q.type)}</span>
          <span class="result-q-title">${esc(clip(q.prompt, 118))}</span>
        </span>
        <span class="result-q-mark ${statusClass}"><b>${q.marksAwarded}/${q.maxMarks}</b><small>${status}</small></span>
        <span class="result-q-chevron" aria-hidden="true">⌄</span>
      </summary>
      <div class="result-q-body">
        <p class="result-prompt">${esc(q.prompt)}</p>
        <div class="answer-pair">
          <div><span>Your answer</span><p>${esc(answerDisplay(q, q.response))}</p></div>
          <div><span>${q.type === "short" ? "Model answer" : "Correct answer"}</span><p>${esc(correctAnswer)}</p></div>
        </div>
        <div class="marker-note"><span>Marker feedback</span><p>${esc(q.feedback || (full ? "Full marks." : "Review the explanation and source below."))}</p></div>
        ${misconceptionNoteTemplate(q)}
        <div class="result-explanation"><span class="kicker">In short</span><p>${esc(q.explanation)}</p></div>
        ${sourceRefs ? `<div class="result-sources"><span class="kicker">Where this came from</span><div class="source-ref-list">${sourceRefs}</div></div>` : ""}
      </div>
    </details>
  `;
}

function renderResult(data) {
  document.title = `${data.exam.title} result — Marked`;
  const isSubjectResult = data.containerKind === "subject";
  const examHref = isSubjectResult
    ? `#/subject/${encodeURIComponent(data.notebook.id)}/exams`
    : `#/notebook/${encodeURIComponent(data.notebook.id)}/exams`;
  const attempt = data.attempt;
  const percentages = Number(attempt.percentage) || 0;
  const topics = new Map();
  for (const q of data.questions) {
    if (!topics.has(q.topic)) topics.set(q.topic, { marksAwarded: 0, maxMarks: 0, count: 0 });
    const row = topics.get(q.topic);
    row.marksAwarded += q.marksAwarded;
    row.maxMarks += q.maxMarks;
    row.count += 1;
  }
  const topicRows = [...topics.entries()].sort((a, b) => {
    const pA = a[1].maxMarks ? a[1].marksAwarded / a[1].maxMarks : 1;
    const pB = b[1].maxMarks ? b[1].marksAwarded / b[1].maxMarks : 1;
    return pA - pB;
  });
  const fullyCorrect = data.questions.filter((q) => q.marksAwarded === q.maxMarks).length;
  const bandClass = resultBandClass(percentages);
  const retake = aiEnabled()
    ? `<button class="btn btn-primary" id="retakeBtn" type="button">Retake with fresh questions <span aria-hidden="true">→</span></button>`
    : `<span class="inline-note">Fresh retakes need AI. You can reopen the sample from the library.</span>`;

  appEl.innerHTML = `
    <section class="result-view shell">
      <div class="page-top">
        <a class="back-link" href="${examHref}"><span aria-hidden="true">←</span> ${isSubjectResult ? "Subject exams" : "All exams"}</a>
        <span class="page-top-meta">${esc(data.notebook.title)} · ${esc(data.exam.title)}</span>
      </div>
      <header class="result-hero ${bandClass}">
        <div class="result-hero-copy">
          <p class="kicker">${isSubjectResult ? "Marked subject mock exam" : "Marked mock exam"} · ${esc(formatDateTime(attempt.submittedAt))}</p>
          <h1><span>${attempt.marksEarned}</span><small>/ ${attempt.totalMarks}</small> <em>marks</em></h1>
          <p class="result-sub"><strong>${percentText(attempt.percentage)}</strong> · ${fullyCorrect} of ${data.questions.length} ${plural(data.questions.length, "question")} fully correct · ${esc(markBand(percentages))}</p>
        </div>
        <div class="result-seal" aria-hidden="true"><strong>${percentText(attempt.percentage)}</strong><span>marked</span></div>
      </header>
      <div class="result-facts">
        <div><span>Marks lost</span><strong>${attempt.totalMarks - attempt.marksEarned}</strong></div>
        <div><span>Time used</span><strong>${formatTimeUsed(attempt.timeUsedSeconds)}</strong></div>
        <div><span>Question types</span><strong>${new Set(data.questions.map((q) => TYPE_LABEL[q.type] || q.type)).size}</strong></div>
        <div><span>Questions</span><strong>${data.questions.length}</strong></div>
      </div>
      <section class="result-topics" aria-labelledby="topicsHeading">
        <div class="subhead-row"><h2 id="topicsHeading">Topics</h2><span>lowest scores first</span></div>
        <div class="topic-grid">
          ${topicRows
            .map(([name, row]) => {
              const pct = row.maxMarks ? Math.round((row.marksAwarded / row.maxMarks) * 100) : 0;
              return `<div class="topic-row"><div class="topic-label"><span>${esc(name)}</span><b>${row.marksAwarded}/${row.maxMarks}</b></div><div class="topic-track"><i style="width:${pct}%"></i></div></div>`;
            })
            .join("")}
        </div>
      </section>
      <section class="result-questions" aria-labelledby="reviewHeading">
        <div class="subhead-row"><div><p class="kicker">Your answers</p><h2 id="reviewHeading">Question review</h2></div><span>Open a question to see feedback and sources.</span></div>
        <div class="result-question-list">${data.questions.map(resultQuestionTemplate).join("")}</div>
      </section>
      <footer class="result-actions">
        <div>${retake}</div>
        ${!isSubjectResult && data.questions.some((q) => Number(q.marksAwarded ?? 0) < Number(q.maxMarks ?? q.marks ?? 0))
          ? `<a class="btn btn-primary" href="#/notebook/${encodeURIComponent(data.notebook.id)}/mistakes">Review mistakes <span aria-hidden="true">→</span></a>`
          : ""}
        <a class="btn btn-outline" href="${examHref}">${isSubjectResult ? "Back to subject" : "Back to topic"}</a>
      </footer>
      <p class="result-footnote">Objective answers were scored automatically. Written answers were marked against the rubric${aiEnabled() ? ` with ${esc(aiModelLabel())}` : ""}. The source references are shown with each question so you can check the marking.${data.exam.coverage?.truncated ? " This exam was built from a partial selection of the topic because the source was long." : ""}</p>
    </section>
  `;
  bindResult(data);
}

function bindResult(data) {
  const isSubjectResult = data.containerKind === "subject";
  const button = appEl.querySelector("#retakeBtn");
  button?.addEventListener("click", async () => {
    if (button.disabled) return;
    const seq = state.seq;
    setButtonBusy(button, "Writing a fresh exam…");
    try {
      const result = await api(
        isSubjectResult
          ? `/api/subjects/${encodeURIComponent(data.notebook.id)}/exams`
          : `/api/notebooks/${encodeURIComponent(data.notebook.id)}/exams`,
        {
        method: "POST",
        headers: JSON_HEADERS,
        body: JSON.stringify(
          isSubjectResult
            ? {
                topicIds: data.exam.topicIds || [],
                questionCount: data.questions.length,
                durationMinutes: data.exam.durationMinutes,
                usePattern: Boolean(data.exam.usedPattern)
              }
            : {
                questionCount: data.questions.length,
                durationMinutes: data.exam.durationMinutes
              }
        )
      }
      );
      if (seq !== state.seq) return;
      navigate(
        isSubjectResult
          ? `subject/${encodeURIComponent(data.notebook.id)}/exam/${encodeURIComponent(result.examId)}`
          : `notebook/${encodeURIComponent(data.notebook.id)}/exam/${encodeURIComponent(result.examId)}`
      );
    } catch (error) {
      if (seq !== state.seq) return;
      resetButton(button, "Retake with fresh questions →");
      showToast(error.message || "The fresh exam could not be generated.");
    }
  });
}

/* ------------------------------------------------------------------ */
/* Global events and boot                                              */
/* ------------------------------------------------------------------ */

document.addEventListener("click", (event) => {
  const startLink = event.target.closest("[data-start-notebook]");
  if (startLink) {
    event.preventDefault();
    if (state.route.name === "home") {
      const card = document.querySelector(".upload-card");
      card?.scrollIntoView({ behavior: "smooth", block: "center" });
    } else {
      navigate("/");
    }
    return;
  }
  const cite = event.target.closest("[data-cite]");
  if (cite) {
    showSource(cite.dataset.cite);
    return;
  }
  if (event.target.closest("[data-dialog-close]")) {
    closeSourceDialog();
    return;
  }
  if (event.target === sourceDialog) closeSourceDialog();
});

sourceDialog?.addEventListener("click", (event) => {
  if (event.target === sourceDialog) closeSourceDialog();
});

appEl.addEventListener("click", handleExamClick);
appEl.addEventListener("input", handleExamInput);
appEl.addEventListener("change", handleExamChange);

window.addEventListener("hashchange", () => {
  handleRoute();
});

async function boot() {
  await refreshHealth();
  await handleRoute();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot, { once: true });
} else {
  boot();
}
