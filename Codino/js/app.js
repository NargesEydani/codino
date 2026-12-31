/* Codino Unified SPA — Seamless AI/Server + Built-in Questions, Admin Inspector/CRUD Everywhere (CSP-safe). */
(function () {
  "use strict";

  const {
    $, $$, esc, fa, levels, initTheme, api, toast,
    openModal, confirmDialog, copyText, debounce,
    formatDate, relativeTime, sleep, formatScalarList,
    store, adminOverrides,
  } = window.CodinoCommon;
  const { highlightCode, highlightData, attachDataHighlighter, mountEditor, runCode, runCpp, judgeLocal } = window.CodinoCode;
  const { NODE_SPECS, shapePreviewSvg, FlowchartCanvas, evaluateFlowchart, runScalarFlowchart, testScalarFlowchart, friendlyFlowError, bidiHtml, flowTextDir, stripBidiControls } = window.CodinoFlow;

  const view = $("#view");
  const snapshot = window.__CODINO_SNAPSHOT__ || {};
  const EDU_CHAPTERS = Array.isArray(snapshot.chapters) ? snapshot.chapters : [];
  const RAW_EDU_PROBLEMS = Array.isArray(snapshot.problems) ? snapshot.problems : [];
  const RAW_EDU_FLOWS = Array.isArray(snapshot.flows) ? snapshot.flows : [];
  const EDU_LEVELS = Array.isArray(snapshot.levels) ? snapshot.levels : [];
  const EDU_CH_MAP = new Map(EDU_CHAPTERS.map((c) => [c.id, c]));

  // =========================================================================
  // Chapter <-> Server Category Unified Mapping (1-to-1 with codino-ai/app/db.py)
  // =========================================================================
  const CAT_ID_TO_CH = {
    c0: "flowchart",
    c1: "data-types",
    c2: "io",
    c3: "conditionals",
    c4: "loops",
    c5: "arrays",
    c6: "functions",
    c7: "parameter-passing",
    c8: "recursion",
    c9: "pointers",
    c10: "structures",
  };
  const CH_TO_CAT_ID = Object.fromEntries(Object.entries(CAT_ID_TO_CH).map(([k, v]) => [v, k]));
  const DIFF_ORDER = ["easy", "medium", "hard", "advanced", "final"];
  const DIFF_RANK = { easy: 0, medium: 1, hard: 2, advanced: 3, final: 4 };

  function normPersian(s) {
    return String(s || "").toLowerCase()
      .replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\u200c/g, " ")
      .replace(/\s+/g, " ").trim();
  }

  function serverCatToChapterId(catId, catName = "") {
    if (CAT_ID_TO_CH[catId]) return CAT_ID_TO_CH[catId];
    const n = normPersian(catName);
    if (!n) return catId;
    if (n.includes("فلوچارت") || n.includes("flowchart")) return "flowchart";
    if (n.includes("انواع داده") || n.includes("متغیر")) return "data-types";
    if (n.includes("ورودی")) return "io";
    if (n.includes("شرط")) return "conditionals";
    if (n.includes("حلقه")) return "loops";
    if (n.includes("آرایه") || n.includes("ارایه")) return "arrays";
    if (n.includes("بازگشت")) return "recursion";
    if (n.includes("ارسال داده")) return "parameter-passing";
    if (n.includes("تابع") || n.includes("توابع")) return "functions";
    if (n.includes("اشاره")) return "pointers";
    if (n.includes("ساختار")) return "structures";
    const byTitle = EDU_CHAPTERS.find((c) => normPersian(c.title) === n);
    return byTitle ? byTitle.id : catId;
  }

  function chapterToServerCatId(chId) {
    const cats = adminUi.data?.cats || appState.cats || [];
    const direct = CH_TO_CAT_ID[chId];
    if (direct && cats.some((c) => c.id === direct)) return direct;
    const match = cats.find((c) => serverCatToChapterId(c.id, c.name) === chId);
    if (match) return match.id;
    return direct || cats[0]?.id || "c0";
  }

  // Active built-in questions applying admin overrides (deletes, hides, edits)
  function getEduProblems({ includeHidden = false } = {}) {
    const ovr = adminOverrides.get();
    const delSet = new Set(ovr.deleted);
    const hidSet = new Set(ovr.hidden);
    return RAW_EDU_PROBLEMS
      .filter((p) => !delSet.has(p.id) && (includeHidden || !hidSet.has(p.id)))
      .map((p) => {
        const ed = ovr.edited[p.id];
        return ed ? { ...p, ...ed, _hidden: hidSet.has(p.id) } : { ...p, _hidden: hidSet.has(p.id) };
      });
  }

  function getEduFlows({ includeHidden = false } = {}) {
    const ovr = adminOverrides.get();
    const delSet = new Set(ovr.deleted);
    const hidSet = new Set(ovr.hidden);
    return RAW_EDU_FLOWS
      .filter((f) => f.published !== false && f.active !== false && !delSet.has(f.id) && (includeHidden || !hidSet.has(f.id)))
      .map((f) => {
        const ed = ovr.edited[f.id];
        return ed ? { ...f, ...ed, _hidden: hidSet.has(f.id) } : { ...f, _hidden: hidSet.has(f.id) };
      });
  }

  function getEduProblemById(id) {
    if (adminOverrides.isDeleted(id)) return null;
    const base = RAW_EDU_PROBLEMS.find((p) => p.id === id);
    if (!base) return null;
    const ed = adminOverrides.getEdit(id);
    return ed ? { ...base, ...ed } : base;
  }

  function getEduFlowById(id) {
    if (adminOverrides.isDeleted(id)) return null;
    const base = RAW_EDU_FLOWS.find((f) => f.id === id);
    if (!base) return null;
    const ed = adminOverrides.getEdit(id);
    return ed ? { ...base, ...ed } : base;
  }

  // =========================================================================
  // Icons & Kodi Mascot SVG
  // =========================================================================
  const ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9 21v-6h6v6"/>',
    route: '<circle cx="6" cy="19" r="3"/><circle cx="18" cy="5" r="3"/><path d="M9 19h6a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h3"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
    dashboard: '<path d="M3 13h8V3H3zM13 21h8V11h-8zM3 21h8v-5H3zM13 8h8V3h-8z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    check: '<path d="m4.5 12.5 5 5 10-11"/>',
    checkCircle: '<circle cx="12" cy="12" r="9"/><path d="m8 12 2.7 2.7L16.5 9"/>',
    circle: '<circle cx="12" cy="12" r="9"/>',
    bookmark: '<path d="M6 3.5h12a1 1 0 0 1 1 1V21l-7-4.5L5 21V4.5a1 1 0 0 1 1-1Z"/>',
    code: '<path d="m8 7-5 5 5 5"/><path d="m16 7 5 5-5 5"/><path d="m13.5 4-3 16"/>',
    flow: '<rect x="8" y="2.5" width="8" height="5" rx="1.5"/><path d="M12 7.5v3"/><path d="m12 10.5 4 4-4 4-4-4z"/><path d="M12 18.5v3"/>',
    sparkles: '<path d="m12 3 1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="m19 15 .9 2.1 2.1.9-2.1.9L19 21l-.9-2.1-2.1-.9 2.1-.9z"/>',
    terminal: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="m7 9 3 3-3 3M12.5 15H17"/>',
    shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6z"/><path d="m8.8 12 2.2 2.2 4.4-4.4"/>',
    chart: '<path d="M4 20V4"/><path d="M4 20h16"/><path d="M8 16v-4M12.5 16V8M17 16v-6"/>',
    book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5A2.5 2.5 0 0 1 4 20.5Z"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    lock: '<rect x="4.5" y="10" width="15" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    key: '<circle cx="8" cy="15" r="4.5"/><path d="m11.5 11.5 8-8"/><path d="m16 7 2.5 2.5M19 4l2.5 2.5"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M16 4.8a3.5 3.5 0 0 1 0 6.4M18 14.4a6.5 6.5 0 0 1 3.5 5.6"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4.5 21a7.5 7.5 0 0 1 15 0"/>',
    logout: '<path d="M14 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8"/><path d="M17 8l4 4-4 4"/><path d="M21 12H9"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 12 9 5 9-5"/><path d="m3 16 9 5 9-5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    trash: '<path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M6 7l1 13.5h10L18 7"/><path d="M10 11v6M14 11v6"/>',
    save: '<path d="M5 3.5h11l4 4V20a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 20V5a1.5 1.5 0 0 1 1-1.5Z"/><path d="M8 3.5V9h7V3.5"/><path d="M8 21v-6h8v6"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M15 6V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h1"/>',
    send: '<path d="M21 3 10 14"/><path d="M21 3 14.5 21 10 14 3 9.5z"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 6.4"/><path d="M20 4v7h-7"/>',
    play: '<path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.2 2"/>',
    chevronLeft: '<path d="m14.5 5-7 7 7 7"/>',
    chevronRight: '<path d="m9.5 5 7 7-7 7"/>',
    chevronDown: '<path d="m5 9 7 7 7-7"/>',
    arrowLeft: '<path d="M20 12H4"/><path d="m10 6-6 6 6 6"/>',
    arrowRight: '<path d="M4 12h16"/><path d="m14 6 6 6-6 6"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    cpu: '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M10 2.5V5M14 2.5V5M10 19v2.5M14 19v2.5M2.5 10H5M2.5 14H5M19 10h2.5M19 14h2.5"/>',
    zap: '<path d="M13 2.5 4.5 13.5H11L10 21.5l8.5-11H12z"/>',
    warning: '<path d="M12 3 2.8 20h18.4z"/><path d="M12 9v5"/><path d="M12 17.2v.3"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 7.8v.3"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
    lightbulb: '<path d="M9 18h6"/><path d="M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2h5c0-.8.4-1.5 1-2A6 6 0 0 0 12 3Z"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
    eyeOff: '<path d="M4 4l16 16"/><path d="M9.9 5.9A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a15 15 0 0 1-3.3 4M6.5 7.6A15.6 15.6 0 0 0 2.5 12S6 18.5 12 18.5c1 0 1.9-.2 2.8-.5"/>',
    star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2-5.5-3-5.5 3 1-6.2L3 9.6l6.2-.9z"/>',
    flame: '<path d="M12 3c.5 3-2.5 4.5-2.5 7.5A2.5 2.5 0 0 0 12 13a2.5 2.5 0 0 0 2.5-2.5c2 1.5 3 3.5 3 5.5a5.5 5.5 0 0 1-11 0C6.5 11 9.5 9 12 3Z"/>',
    award: '<circle cx="12" cy="9" r="6"/><path d="m8.5 14-1.5 7 5-2.5 5 2.5-1.5-7"/>',
    history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1"/><path d="M3.5 4.5V9H8"/><path d="M12 7.5V12l3.2 2"/>',
    scale: '<path d="M12 3v18M7 21h10"/><path d="M4 7h16"/><path d="m6.5 7-3 6h6zM17.5 7l-3 6h6z"/>',
    braces: '<path d="M8 3.5H6.5A2 2 0 0 0 4.5 5.5v4a2.5 2.5 0 0 1-2.5 2.5 2.5 2.5 0 0 1 2.5 2.5v4a2 2 0 0 0 2 2H8"/><path d="M16 3.5h1.5a2 2 0 0 1 2 2v4a2.5 2.5 0 0 0 2.5 2.5 2.5 2.5 0 0 0-2.5 2.5v4a2 2 0 0 1-2 2H16"/>',
    shuffle: '<path d="M3 7h3.5c1.5 0 2.5.8 3.5 2.2l4 5.6c1 1.4 2 2.2 3.5 2.2H21"/><path d="M3 17h3.5c1.5 0 2.5-.8 3.5-2.2l1.2-1.7M14 9.8l1.5-2.1c1-1.4 2-2.2 3.5-2.2H21"/><path d="m18 4 3 3-3 3M18 14l3 3-3 3"/>',
    database: '<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/><path d="M4 11.5v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6"/>',
    hash: '<path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18"/>',
    connect: '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.5 6H14a4 4 0 0 1 0 8H9a4 4 0 0 0 0 8h.5"/>',
    undo: '<path d="m9 14-5-5 5-5"/><path d="M4 9h9a6 6 0 0 1 0 12h-1"/>',
    redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9h-9a6 6 0 0 0 0 12h1"/>',
    zoomIn: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5M11 8v6M8 11h6"/>',
    zoomOut: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5M8 11h6"/>',
    maximize: '<path d="M8 3H5a2 2 0 0 0-2 2v3M16 3h3a2 2 0 0 1 2 2v3M8 21H5a2 2 0 0 1-2-2v-3M16 21h3a2 2 0 0 0 2-2v-3"/>',
  };

  const CH_ICONS = {
    flowchart: "flow", "data-types": "hash", io: "terminal", conditionals: "scale",
    loops: "refresh", arrays: "grid", functions: "braces", "parameter-passing": "shuffle",
    recursion: "layers", pointers: "target", structures: "database",
  };

  function ico(name, cls = "") {
    return `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.circle}</svg>`;
  }

  function chIco(ch) {
    const id = typeof ch === "string" ? ch : ch?.id;
    return ico(CH_ICONS[id] || "book");
  }

  let mascotCounter = 0;
  function kodiSvg(cls = "") {
    const id = `mascot-${++mascotCounter}`;
    return `<svg class="mascot-svg ${cls}" viewBox="0 0 128 128" fill="none" aria-hidden="true" focusable="false">
      <defs><linearGradient id="${id}" x1="38" y1="80" x2="92" y2="113" gradientUnits="userSpaceOnUse"><stop stop-color="var(--mascot-body)"/><stop offset="1" stop-color="var(--mascot-body-2)"/></linearGradient></defs>
      <ellipse class="m-shadow" cx="64" cy="119" rx="29" ry="5"/>
      <g class="m-float">
        <ellipse class="m-foot" cx="49" cy="115" rx="9" ry="4.4"/><ellipse class="m-foot" cx="79" cy="115" rx="9" ry="4.4"/>
        <path class="m-arm" d="M41 88c-7 2-12 7-13 13"/><path class="m-arm" d="M87 88c7 2 12 7 13 13"/>
        <path class="m-body" d="M38 84c0-8.5 6.5-14 15-14h22c8.5 0 15 5.5 15 14v13c0 8-6.5 13-15 13H53c-8.5 0-15-5-15-13V84Z" fill="url(#${id})"/>
        <path class="m-scarf" d="M46 84h36v7.5c0 4.2-3.4 6.5-7.5 6.5h-21c-4.1 0-7.5-2.3-7.5-6.5V84Z"/>
        <path class="m-scarf-tail" d="M78 91l7 13 6-3-6-12Z"/>
        <rect class="m-head" x="28" y="27" width="72" height="62" rx="29"/>
        <path class="m-band" d="M31 57c0-21 14-33 33-33s33 12 33 33"/>
        <rect class="m-cup" x="19" y="52" width="13" height="23" rx="6.5"/><rect class="m-cup" x="96" y="52" width="13" height="23" rx="6.5"/>
        <path class="m-mic" d="M102 73c0 10-7 14-16 15"/><circle class="m-mic-dot" cx="84" cy="88" r="3.2"/>
        <ellipse class="m-eye" cx="51" cy="58" rx="4.1" ry="5.3"/><ellipse class="m-eye" cx="77" cy="58" rx="4.1" ry="5.3"/>
        <circle class="m-shine" cx="52.4" cy="56" r="1.3"/><circle class="m-shine" cx="78.4" cy="56" r="1.3"/>
        <circle class="m-blush" cx="39" cy="67" r="4.6"/><circle class="m-blush" cx="89" cy="67" r="4.6"/>
        <path class="m-smile" d="M57 68.5c4.2 4.6 9.8 4.6 14 0"/>
        <path class="m-book" d="M47 96c5.4-3.1 11.6-3.1 17 0 5.4-3.1 11.6-3.1 17 0v12c-5.4-3.1-11.6-3.1-17 0-5.4-3.1-11.6-3.1-17 0V96Z"/>
        <path class="m-book-spine" d="M64 96v12"/><path class="m-book-line" d="M53 100h6M69 100h6M53 103h5M70 103h5"/>
      </g>
    </svg>`;
  }

  function kodiNote({ title = "کودی می‌گوید", text = "", points = [], links = [], compact = false, className = "" } = {}) {
    const linksHtml = links.length ? `<div class="mascot-note-links">${links.map((l) => `
      <a class="btn btn-sm ${l.ghost ? "btn-ghost" : "btn-outline"}" href="${esc(l.href)}">${ico(l.icon || "arrowLeft")} ${esc(l.label)}</a>`).join("")}</div>` : "";
    return `<div class="mascot-note ${compact ? "mascot-note-compact" : ""} ${className}">
      <div class="mascot-note-art" aria-hidden="true">${kodiSvg("mascot-note-svg")}<span class="mascot-note-name">کودی</span></div>
      <div class="mascot-note-bubble">
        <b class="mascot-note-title">${esc(title)}</b>
        ${text ? `<p>${esc(text)}</p>` : ""}
        ${points.length ? `<ul>${points.map((pt) => `<li>${ico("check")}<span>${esc(pt)}</span></li>`).join("")}</ul>` : ""}
        ${linksHtml}
      </div>
    </div>`;
  }

  function kodiTip({ title = "کودی", text = "", className = "" } = {}) {
    return `<div class="kodi-tip ${className}">
      <span class="kodi-tip-art" aria-hidden="true">${kodiSvg("kodi-tip-svg")}</span>
      <div class="kodi-tip-bubble"><b>${esc(title)}</b><span>${esc(text)}</span></div>
    </div>`;
  }

  function diffBadge(level) {
    return `<span class="diff ${esc(level)}">${esc(levels[level] || level)}</span>`;
  }

  function setTitle(title) {
    document.title = title ? `${title} | Codino` : "Codino | تمرین فلوچارت و C++";
  }

  function computeLevel(points) {
    if (!EDU_LEVELS.length) return { name: "نوآموز", progress: 0, next: null, next_points: null };
    let idx = 0;
    EDU_LEVELS.forEach((lv, i) => { if (points >= lv.threshold) idx = i; });
    const cur = EDU_LEVELS[idx];
    const nxt = EDU_LEVELS[idx + 1] || null;
    const progress = nxt ? Math.max(0, Math.min(100, Math.round(((points - cur.threshold) * 1000) / (nxt.threshold - cur.threshold)) / 10)) : 100;
    return { name: cur.name, tagline: cur.tagline || "", progress, next: nxt?.name || null, next_points: nxt?.threshold ?? null };
  }

  function levelWidget(lv) {
    if (!lv) return "";
    return `<div class="lvl">
      <div class="lvl-head"><span>${esc(lv.name)}</span><b>${fa(lv.progress)}٪</b></div>
      <div class="progress"><span style="width:${lv.progress}%"></span></div>
      <small>${lv.next ? `تا سطح «${esc(lv.next)}»: ${fa(lv.next_points)} امتیاز` : "به بالاترین سطح رسیده‌اید"}</small>
    </div>`;
  }

  // =========================================================================
  // Live Server State + Seamless Unified Exercise Helpers
  // =========================================================================
  const appState = {
    user: null,
    items: [],
    solved: new Set(),
    cats: [],
    loaded: false,
    error: null,
  };

  const adminUi = {
    tab: "ai",
    data: null,
    settings: null,
    compiler: null,
    selectedIds: new Set(),
    qFilter: { q: "", chapter: "", diff: "", status: "all" },
  };

  const isAdmin = () => Boolean(appState.user && appState.user.admin);
  const isStudent = () => Boolean(appState.user && !appState.user.admin);

  async function refreshState() {
    try {
      await store.pending;
      const res = await api("/api/state");
      if(!res.catalog)throw new Error("نسخه سرور سازگار نیست.");
      Object.assign(snapshot,res.catalog);
      RAW_EDU_PROBLEMS.splice(0,RAW_EDU_PROBLEMS.length,...res.catalog.problems);
      RAW_EDU_FLOWS.splice(0,RAW_EDU_FLOWS.length,...res.catalog.flows);
      adminOverrides.data=res.overrides;
      store.connect(res.user,res.progress);
      appState.user = res.user || null;
      appState.items = Array.isArray(res.items) ? res.items : [];
      appState.solved = new Set(Array.isArray(res.solved) ? res.solved : []);
      appState.cats = Array.isArray(res.cats) ? res.cats : [];
      appState.loaded = true;
      appState.error = null;
      store.setScope(appState.user?.username || "");
      if (isAdmin()) {
        // Keep admin category/question cache warm so inline add/edit/delete works on every page
        try {
          const adm = await api("/api/admin");
          adminUi.data = adm;
        } catch { /* ignore */ }
      } else {
        Object.assign(adminUi,{data:null,settings:null,compiler:null});
        adminUi.selectedIds.clear();
      }
    } catch (err) {
      Object.assign(appState,{user:null,items:[],cats:[],solved:new Set(),loaded:false});
      Object.assign(adminUi,{data:null,settings:null,compiler:null});
      store.connect(null,{});
      RAW_EDU_PROBLEMS.length=RAW_EDU_FLOWS.length=0;
      toast("ارتباط با سرور",err.message,"error");
      appState.error = err.message;
      store.setScope("");
    }
    renderAuthSlot();
    return appState;
  }

  function getServerCatName(catId) {
    const allCats = adminUi.data?.cats || appState.cats || [];
    return allCats.find((c) => c.id === catId)?.name || "";
  }

  function serverItemChapterId(item) {
    return serverCatToChapterId(item.category, getServerCatName(item.category));
  }

  function serverItemBody(item) {
    const full = adminUi.data?.items?.find((x) => x.id === item.id);
    return full?.body || "";
  }

  // Unified exercises for a specific chapter (merged seamlessly: built-in + published server)
  function getChapterExercises(chId) {
    const local = store.getData();
    const srvList = appState.items
      .filter((it) => serverItemChapterId(it) === chId)
      .map((it) => ({
        id: it.id,
        kind: "server",
        mode: it.mode,
        chapter: chId,
        title: it.title,
        statement: serverItemBody(it),
        difficulty: it.level || "easy",
        points: it.level === "hard" ? 30 : it.level === "medium" ? 20 : 15,
        topics: [EDU_CH_MAP.get(chId)?.title || getServerCatName(it.category)].filter(Boolean),
        solved: appState.solved.has(it.id),
        attempts: 0,
        best_score: 0,
        max_score: it.level === "hard" ? 30 : it.level === "medium" ? 20 : 15,
        percent: 0,
      }));

    if (chId === "flowchart") {
      const eduList = getEduFlows().map((fl) => {
        const fp = local.flowProgress[fl.id] || {};
        return {
          id: fl.id,
          kind: "edu_flow",
          mode: "flow",
          chapter: "flowchart",
          title: fl.title,
          statement: fl.statement || "",
          difficulty: fl.difficulty || "easy",
          points: fl.points || 20,
          topics: ["فلوچارت"],
          solved: Boolean(fp.solved_at),
          attempts: fp.attempts || 0,
          best_score: fp.best_score || 0,
          max_score: fp.max_score || fl.points || 20,
          percent: Math.max(0, Math.min(100, Number(fp.percent) || 0)),
        };
      });
      return [...eduList, ...srvList].sort((a, b) => (DIFF_RANK[a.difficulty] ?? 9) - (DIFF_RANK[b.difficulty] ?? 9));
    }

    const eduList = getEduProblems()
      .filter((p) => p.chapter === chId)
      .map((p) => ({
        id: p.id,
        kind: "edu_code",
        mode: "code",
        chapter: chId,
        title: p.title,
        statement: p.statement || "",
        difficulty: p.difficulty || "easy",
        points: p.points || 10,
        topics: p.topics || [],
        languages: p.languages || ["py", "cpp"],
        solved: store.isEduSolved(p.id),
      }));

    return [...eduList, ...srvList].sort((a, b) => (DIFF_RANK[a.difficulty] ?? 9) - (DIFF_RANK[b.difficulty] ?? 9));
  }

  function unifiedChapterProgress(chId) {
    const list = getChapterExercises(chId);
    const solved = list.filter((x) => x.solved).length;
    return { solved, total: list.length, percent: list.length ? Math.round((solved * 1000) / list.length) / 10 : 0 };
  }

  // Open ANY server exercise:
  // - Admin -> opens full Admin Inspector & Testbench (#/inspect/{id}) directly!
  // - Student -> opens /studio/{id}
  // - Guest -> prompts student login and redirects to /studio/{id}
  function openServerExercise(id) {
    if (isAdmin()) {
      navigate(`#/inspect/${encodeURIComponent(id)}`);
      return;
    }
    if (isStudent()) {
      location.href = `/studio/${encodeURIComponent(id)}`;
      return;
    }
    openStudentAuthModal({
      mode: "login",
      reason: "برای حل این تمرین و ثبت پیشرفت در کارنامه، با حساب دانشجو وارد شوید یا ثبت‌نام کنید.",
      onSuccess: () => { location.href = `/studio/${encodeURIComponent(id)}`; },
    });
  }

  function openUnifiedExercise(item) {
    if (item.kind === "server") {
      openServerExercise(item.id);
    } else if (item.kind === "edu_flow") {
      navigate(`#/flowchart/${encodeURIComponent(item.id)}`);
    } else {
      navigate(`#/problem/${encodeURIComponent(item.id)}`);
    }
  }

  // Unified Delete for ANY exercise (server OR built-in)
  async function deleteAnyExercise(item, onDone = null) {
    const ok = await confirmDialog({
      title: "حذف سؤال",
      message: `سؤال «${item.title}» حذف شود؟`,
      confirmText: "حذف قطعی",
      danger: true,
    });
    if (!ok) return false;
    try {
      if (item.kind === "server") {
        await api("/api/admin/bulk", { method: "POST", body: { ids: [item.id], action: "delete", category: "" } });
        await refreshState();
      } else {
        await adminOverrides.deleteIds([item.id]);
      }
      toast("سؤال حذف شد", `«${item.title}» با موفقیت حذف شد.`, "success", 2600);
      if (onDone) onDone();
      else route();
      return true;
    } catch (err) {
      toast("حذف انجام نشد", err.message, "error", 4500);
      return false;
    }
  }

  // Unified Edit for built-in (data.js) exercises & flowcharts
  function openEduEditorModal(item, onSaved = null) {
    const isFlow = item.kind === "edu_flow";
    const fullProb = !isFlow ? snapshot.problemDetails?.[item.id]?.problem : null;
    const rawFlow = isFlow ? getEduFlowById(item.id) : null;
    const curTitle = item.title || "";
    const curDiff = item.difficulty || "easy";
    const curPts = item.points || 20;
    const curStmt = isFlow
      ? (rawFlow?.statement || "")
      : (adminOverrides.getEdit(item.id)?.statement ?? fullProb?.statement ?? "");

    const m = openModal(`
      <h2>${ico("edit")} ویرایش سؤال</h2>
      <p class="modal-sub">تغییرات بلافاصله در فصل و بانک تمرین‌ها اعمال می‌شود.</p>
      <form id="edu-edit-form" novalidate>
        <label class="admin-field"><span>عنوان سؤال</span>
          <input class="input" name="title" maxlength="140" required value="${esc(curTitle)}">
        </label>
        <div class="admin-form-grid">
          <label class="admin-field"><span>سطح دشواری</span>
            <select class="input" name="difficulty">
              <option value="easy" ${curDiff === "easy" ? "selected" : ""}>آسان</option>
              <option value="medium" ${curDiff === "medium" ? "selected" : ""}>متوسط</option>
              <option value="hard" ${curDiff === "hard" ? "selected" : ""}>سخت</option>
              ${!isFlow ? `<option value="advanced" ${curDiff === "advanced" ? "selected" : ""}>پیشرفته</option>
              <option value="final" ${curDiff === "final" ? "selected" : ""}>جامع</option>` : ""}
            </select>
          </label>
          <label class="admin-field"><span>امتیاز</span>
            <input class="input" type="number" name="points" min="5" max="200" value="${Number(curPts)}">
          </label>
        </div>
        <label class="admin-field"><span>صورت مسئله</span>
          <textarea class="input" name="statement" rows="6" required>${esc(curStmt)}</textarea>
        </label>
        <div class="row" style="justify-content:flex-end;margin-top:14px">
          <button class="btn btn-outline" type="button" id="ee-cancel">انصراف</button>
          <button class="btn btn-primary" type="submit">ذخیره‌ی تغییرات</button>
        </div>
      </form>`, { wide: true });

    $("#ee-cancel", m.el).addEventListener("click", m.close);
    $("#edu-edit-form", m.el).addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const fd = new FormData(ev.currentTarget);
      const title = String(fd.get("title") || "").trim();
      const difficulty = String(fd.get("difficulty") || "easy");
      const points = Math.max(5, Math.min(200, Number(fd.get("points")) || 20));
      const statement = String(fd.get("statement") || "").trim();
      if (title.length < 2) { toast("عنوان کوتاه است", "", "warn"); return; }
      try {await adminOverrides.saveEdit(item.id, { title, difficulty, points, statement });} catch(e){toast("خطا",e.message,"error");return;}
      m.close();
      toast("تغییرات ذخیره شد", "", "success", 2400);
      if (onSaved) onSaved();
      else route();
    });
  }

  function editAnyExercise(item, onSaved = null) {
    if (item.kind === "server") openQuestionEditor(item.id, null, onSaved);
    else openEduEditorModal(item, onSaved);
  }

  // =========================================================================
  // Student Auth Modal & Header Auth Slot
  // =========================================================================
  function openStudentAuthModal({ mode = "login", reason = "", onSuccess = null } = {}) {
    let current = mode === "register" ? "register" : "login";
    const m = openModal(`
      <h2 id="am-title"></h2>
      <p class="modal-sub" id="am-sub"></p>
      <div class="auth-tabs" role="tablist">
        <button type="button" data-am-tab="login">ورود دانشجو</button>
        <button type="button" data-am-tab="register">ثبت‌نام دانشجو</button>
      </div>
      <div class="form-error" id="am-err" hidden></div>
      <form id="am-form" novalidate>
        <div class="form-field">
          <label for="am-login" id="am-login-lbl">نام کاربری یا ایمیل</label>
          <input id="am-login" name="login" dir="ltr" autocomplete="username" maxlength="254" required>
          <small id="am-login-hint"></small>
        </div>
        <div class="form-field" id="am-email-wrap">
          <label for="am-email">ایمیل</label>
          <input id="am-email" name="email" type="email" dir="ltr" autocomplete="email" maxlength="254" placeholder="name@example.com">
        </div>
        <div class="form-field">
          <label for="am-pass">رمز عبور</label>
          <input id="am-pass" name="password" type="password" dir="ltr" maxlength="128" required placeholder="حداقل ۸ کاراکتر">
          <small id="am-pass-hint"></small>
        </div>
        <button class="btn btn-primary btn-block" type="submit" id="am-submit"></button>
      </form>
      <p class="form-note">مدیر هستید؟ <a href="/admin" id="am-go-admin">ورود به پنل مدیریت</a></p>
    `);

    const titleEl = $("#am-title", m.el);
    const subEl = $("#am-sub", m.el);
    const errEl = $("#am-err", m.el);
    const form = $("#am-form", m.el);
    const emailWrap = $("#am-email-wrap", m.el);
    const loginLbl = $("#am-login-lbl", m.el);
    const loginHint = $("#am-login-hint", m.el);
    const passHint = $("#am-pass-hint", m.el);
    const passInput = $("#am-pass", m.el);
    const submitBtn = $("#am-submit", m.el);

    function syncTab() {
      m.el.querySelectorAll("[data-am-tab]").forEach((b) => b.classList.toggle("active", b.dataset.amTab === current));
      const reg = current === "register";
      titleEl.textContent = reg ? "ساخت حساب دانشجو" : "ورود به حساب دانشجو";
      subEl.textContent = reason || (reg ? "با ساخت حساب، پیشرفت شما ذخیره می‌شود." : "برای حل تمرین‌ها و مشاهده‌ی کارنامه وارد شوید.");
      emailWrap.hidden = !reg;
      loginLbl.textContent = reg ? "نام کاربری (انگلیسی)" : "نام کاربری یا ایمیل";
      loginHint.textContent = reg ? "با حرف انگلیسی کوچک شروع شود (۳ تا ۳۰ کاراکتر، فقط a-z و 0-9 و _ و -)." : "";
      passHint.textContent = reg ? "حداقل ۸ کاراکتر غیرقابل حدس و متفاوت از نام کاربری و ایمیل." : "";
      passInput.autocomplete = reg ? "new-password" : "current-password";
      submitBtn.textContent = reg ? "ساخت حساب و ورود" : "ورود به حساب";
      errEl.hidden = true;
    }

    m.el.querySelectorAll("[data-am-tab]").forEach((b) => b.addEventListener("click", () => { current = b.dataset.amTab; syncTab(); }));
    $("#am-go-admin", m.el).addEventListener("click", (ev) => { ev.preventDefault(); m.close(); navigate("/admin"); });
    syncTab();

    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      errEl.hidden = true;
      const login = form.login.value.trim();
      const email = form.email.value.trim();
      const password = form.password.value;
      if (!login || !password || (current === "register" && !email)) {
        errEl.textContent = "لطفاً همه‌ی فیلدهای لازم را کامل کنید.";
        errEl.hidden = false;
        return;
      }
      submitBtn.classList.add("is-loading");
      submitBtn.disabled = true;
      try {
        await api(`/api/auth/${current}`, { method: "POST", body: { login, password, email: current === "register" ? email : "" } });
        await refreshState();
        store.logActivity(current === "register" ? "join" : "login", null, current === "register" ? "به Codino پیوستی" : "ورود به حساب");
        m.close();
        toast(current === "register" ? "حساب شما ساخته شد" : "خوش برگشتی!", `${appState.user?.username || ""}`, "success", 3000);
        if (onSuccess) onSuccess();
        else route();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
        submitBtn.classList.remove("is-loading");
        submitBtn.disabled = false;
      }
    });
  }

  function renderAuthSlot() {
    const slot = $("#auth-slot");
    if (!slot) return;
    $$("[data-admin-only]").forEach((el) => { el.hidden = !isAdmin(); });
    if (appState.user) {
      const uname = appState.user.username || "کاربر";
      slot.innerHTML = `
        <div class="user-menu">
          <button class="user-chip" id="user-chip" type="button" aria-haspopup="true" aria-expanded="false">
            <span class="avatar">${esc(uname.slice(0, 1).toUpperCase())}</span>
            <span class="user-name">${esc(uname)}</span>
            ${ico("chevronDown", "chip-chev")}
          </button>
          <div class="user-dropdown" id="user-dropdown" role="menu">
            ${isAdmin()
              ? `<a role="menuitem" href="/admin">${ico("settings")} پنل مدیریت</a>
                 <a role="menuitem" href="/#/problems">${ico("grid")} مدیریت در بانک تمرین‌ها</a>`
              : `<a role="menuitem" href="/#/dashboard">${ico("dashboard")} داشبورد من</a>
                 <a role="menuitem" href="/#/chapter/flowchart">${ico("flow")} فصل فلوچارت</a>
                 <a role="menuitem" href="/#/problems?status=solved">${ico("checkCircle")} حل‌شده‌ها</a>
                 <a role="menuitem" href="/#/problems?status=bookmarked">${ico("bookmark")} ذخیره‌شده‌ها</a>`}
            <button role="menuitem" id="logout-btn" type="button">${ico("logout")} خروج از حساب</button>
          </div>
        </div>`;
      const chip = $("#user-chip", slot);
      const dd = $("#user-dropdown", slot);
      chip.addEventListener("click", (e) => {
        e.stopPropagation();
        const open = dd.classList.toggle("open");
        chip.setAttribute("aria-expanded", String(open));
      });
      $("#logout-btn", slot).addEventListener("click", async () => {
        try { await store.pending; await api("/api/logout", { method: "POST", body: {} }); } catch(e) { toast("خروج ناموفق",e.message,"error");return; }
        await refreshState();
        toast("خارج شدید", "نشست کاربری بسته شد.", "info", 2600);
        route();
      });
      return;
    }

    slot.innerHTML = `
      <button class="btn btn-sm btn-outline guest-register" type="button" data-auth-btn="register">ثبت‌نام</button>
      <button class="btn btn-sm btn-primary" type="button" data-auth-btn="login">ورود</button>`;
    slot.querySelectorAll("[data-auth-btn]").forEach((btn) => {
      btn.addEventListener("click", () => openStudentAuthModal({ mode: btn.dataset.authBtn }));
    });
  }

  // =========================================================================
  // Page 1: Home (#/) — Clean Unified 11 Chapters (NO separate AI/server banner)
  // =========================================================================
  function renderHome() {
    setTitle(null);
    const chapterCards = EDU_CHAPTERS.map((ch) => {
      const pr = unifiedChapterProgress(ch.id);
      return `
        <a class="card card-hover ch-card" href="/#/chapter/${encodeURIComponent(ch.id)}">
          <span class="ch-num">${fa(ch.order)}</span>
          <div class="ch-card-top">
            <span class="ch-ico">${chIco(ch)}</span>
            <div><h3>${esc(ch.title)}</h3><p class="ch-sub">${esc(ch.subtitle || "")}</p></div>
          </div>
          <p class="ch-desc">${esc(ch.description || "")}</p>
          <div class="ch-meta">
            <span>${ico("book")} ${fa(pr.total)} تمرین</span>
            <span>${ico("clock")} ${fa(ch.minutes || 20)} دقیقه</span>
          </div>
          <div class="progress"><span style="width:${pr.percent}%"></span></div>
          <div class="ch-card-foot"><span>${pr.solved ? `${fa(pr.solved)} از ${fa(pr.total)} حل شده` : "شروع نشده"}</span><b>${fa(pr.percent)}٪</b></div>
        </a>`;
    }).join("");

    view.innerHTML = `
      <section class="welcome"><div class="shell launch">
        <div class="welcome-copy">
          <span class="welcome-label"><span aria-hidden="true">✦</span> کارگاه تعاملی برنامه‌نویسی</span>
          <h1>از اولین ایده<br>تا <em>اولین برنامه</em></h1>
          <p>با کودی همراه شو. مسیر حل مسئله را با فلوچارت بکش، با C++ یا Python کد بنویس و نتیجه و داوری واقعی را همان‌جا ببین.</p>
          <div class="welcome-actions">
            <a class="btn btn-primary btn-lg" href="/#/path">شروع یادگیری <span aria-hidden="true">←</span></a>
            <a class="btn btn-lg" href="/#/problems">بانک تمرین‌ها</a>
          </div>
        </div>
        <div class="welcome-friend">
          <div class="bubble" id="home-kodi-bubble" aria-live="polite">سلام، من کودی‌ام!</div>
          <button type="button" class="character" id="home-kodi-btn" title="یک نکته از کودی" aria-label="یک نکته از کودی">
            <span class="char-dash" aria-hidden="true"></span>
            ${kodiSvg("hero-kodi")}
          </button>
        </div>
        <div class="welcome-demo">
          <div class="lesson-window" dir="ltr">
            <div class="lesson-header">
              <span class="traffic" aria-hidden="true"><i></i><i></i><i></i></span>
              <strong>main.cpp</strong>
              <button type="button" id="replay" title="نمایش دوباره" aria-label="نمایش دوباره">↻</button>
            </div>
            <div class="lesson-code"><pre id="lineNos" aria-hidden="true"></pre><pre id="typing" aria-hidden="true"></pre><pre class="screen-code" id="forReader"></pre></div>
            <div class="lesson-console"><span class="demo-out" hidden>output <b aria-live="polite"></b></span></div>
          </div>
        </div>
      </div></section>

      <section class="section">
        <div class="shell">
          <div class="section-head">
            <div><span class="eyebrow">${ico("zap")} تجربه‌ی واقعی</span>
            <h2>چیزی شبیه یک کلاس برنامه‌نویسی، اما در مرورگر</h2>
            <p>همه‌ی اجزای لازم برای یادگیری مؤثر در یکجا: درس‌نامه، مثال، کارگاه فلوچارت، ویرایشگر شبیه VS Code و داوری خودکار.</p></div>
          </div>
          <div class="grid-4">
            <div class="card feature-card"><span class="feature-ico">${ico("terminal")}</span><h3>اجرای کد و کارگاه C++</h3><p>ویرایشگر پیشرفته با پیشنهاد کد (Ctrl+Space)، اجرای محلی JSCPP و پشتیبانی از کامپایلر Judge0.</p></div>
            <div class="card feature-card"><span class="feature-ico">${ico("flow")}</span><h3>کارگاه تعاملی فلوچارت</h3><p>طراحی گرافیکی الگوریتم، ارزیابی ساختار و اجرای گام‌به‌گام روی آزمون‌ها.</p></div>
            <div class="card feature-card"><span class="feature-ico">${ico("route")}</span><h3>مسیر ۱۱ فصلی</h3><p>از فلوچارت تا ساختمان داده، با درس‌نامه‌ی فارسی، مثال‌های Python/C++، راهنما و تمرین‌های سطح‌بندی‌شده.</p></div>
            <div class="card feature-card"><span class="feature-ico">${ico("sparkles")}</span><h3>بانک تمرین پویا</h3><p>تمرین‌های جدید ساخته‌شده با هوش مصنوعی به‌صورت یکپارچه به همان فصل‌ها اضافه می‌شوند.</p></div>
          </div>
        </div>
      </section>

      <section class="section section-alt">
        <div class="shell">
          <div class="section-head">
            <div><span class="eyebrow">${ico("book")} نقشه‌ی راه</span>
            <h2>مسیر کامل، از پایه تا ساختمان داده</h2>
            <p>ترتیب فصل‌ها طوری چیده شده که هر مفهوم روی مفهوم قبلی سوار شود.</p></div>
            <a class="btn btn-outline" href="/#/path">مشاهده‌ی مسیر کامل ${ico("arrowLeft")}</a>
          </div>
          <div class="chapter-grid">${chapterCards}</div>
        </div>
      </section>

      <section class="section">
        <div class="shell">
          <div class="section-head">
            <div><span class="eyebrow">${ico("compass")} چطور کار می‌کند؟</span><h2>یادگیری در چهار گام</h2>
            <p>لازم نیست از قبل چیزی بدانید؛ فقط شروع کنید.</p></div>
          </div>
          <div class="steps">
            <div class="card step"><h3>فصل را انتخاب کن</h3><p>در مسیر یادگیری، فصل مناسب سطح فعلی‌ات را باز کن و درس‌نامه را بخوان.</p></div>
            <div class="card step"><h3>مثال‌ها را ببین</h3><p>هر مفهوم با کد پایتون و C++ و خروجی واقعی نشان داده می‌شود.</p></div>
            <div class="card step"><h3>تمرین را حل کن</h3><p>در کارگاه فلوچارت یا ویرایشگر کد بنویس، اجرا کن و پاسخ را برای داوری بفرست.</p></div>
            <div class="card step"><h3>پیشرفتت را ببین</h3><p>امتیاز، سطح، روزهای پیوسته و وضعیت همه‌ی فصل‌ها را در داشبورد ببین.</p></div>
          </div>
        </div>
      </section>

      <section class="section-tight home-mascot">
        <div class="shell">
          ${kodiNote({
            title: "سلام، من کودی‌ام!",
            text: "راهنمای کوچک تو در Codino. قرار نیست از اول همه‌چیز را بدانی؛ فقط قدم اول را بردار و مسیر را قدم‌به‌قدم جلو برو.",
            points: [
              "از فصل‌ها به ترتیب شروع کن؛ هر درس روی درس قبلی سوار می‌شود.",
              "کد مثال‌ها را خودت اجرا کن و خروجی را حدس بزن.",
              "در هر فصل از تمرین‌های آسان شروع کن و به سمت سخت‌تر برو.",
            ],
            links: [
              { href: "/#/path", label: "شروع مسیر یادگیری", icon: "route" },
              { href: "/#/chapter/flowchart", label: "فصل فلوچارت", icon: "flow", ghost: true },
            ],
          })}
        </div>
      </section>

      <section class="section-tight">
        <div class="shell">
          <div class="cta-band">
            <div>
              <h2>امروز اولین تمرین را حل کن</h2>
              <p>برای ثبت ماندگار پیشرفت و دسترسی کامل به همه‌ی تمرین‌ها، یک حساب بساز.</p>
            </div>
            <a class="btn btn-lg" href="${appState.user ? "/#/dashboard" : "/#/path"}">${appState.user ? "رفتن به داشبورد" : "ورود به مسیر یادگیری"} ${ico("arrowLeft")}</a>
          </div>
        </div>
      </section>`;

    const lines = ["سلام، من کودی‌ام!", "از یه تمرین ساده شروع کن.", "با Ctrl+Space پیشنهادهای کد رو ببین!"];
    let li = 0;
    $("#home-kodi-btn", view)?.addEventListener("click", () => {
      li = (li + 1) % lines.length;
      const b = $("#home-kodi-bubble", view);
      if (b) b.textContent = lines[li];
    });

    const typing = $("#typing", view);
    const out = $(".demo-out", view);
    const reader = $("#forReader", view);
    const lineNos = $("#lineNos", view);
    let rafId = 0;
    function playDemo() {
      cancelAnimationFrame(rafId);
      if (!typing || !out || !reader) return;
      out.hidden = true;
      const tokens = [
        ["k", "#include "], ["s", "<iostream>\n"],
        ["k", "using namespace "], ["", "std;\n\n"],
        ["t", "int "], ["f", "main"], ["", "() {\n  "],
        ["f", "cout"], ["", " << "], ["s", '"Codino"'], ["", ";\n  "],
        ["k", "return "], ["n", "0"], ["", ";\n}"],
      ];
      reader.textContent = tokens.map((x) => x[1]).join("");
      lineNos.textContent = reader.textContent.split("\n").map((_, i) => i + 1).join("\n");
      typing.replaceChildren();
      typing.classList.add("writing");
      const spans = tokens.map(([cls]) => { const s = document.createElement("span"); s.className = cls; typing.append(s); return s; });
      const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
      let start;
      function step(ts) {
        if (!typing.isConnected) return;
        start ??= ts;
        let rem = reduce ? Infinity : Math.floor((ts - start) / 26);
        tokens.forEach(([, txt], i) => {
          const slice = txt.slice(0, Math.max(0, rem));
          if (spans[i].textContent !== slice) spans[i].textContent = slice;
          rem -= txt.length;
        });
        if (rem < 0) rafId = requestAnimationFrame(step);
        else {
          typing.classList.remove("writing");
          out.querySelector("b").textContent = "Codino";
          out.hidden = false;
        }
      }
      rafId = requestAnimationFrame(step);
    }
    $("#replay", view)?.addEventListener("click", playDemo);
    playDemo();
    return () => cancelAnimationFrame(rafId);
  }

  // =========================================================================
  // Page 2: Learning Path (#/path) — Unified 11 Chapters
  // =========================================================================
  function renderPath() {
    setTitle("مسیر یادگیری");
    const chapterStats = EDU_CHAPTERS.map((ch) => ({ ch, pr: unifiedChapterProgress(ch.id) }));
    const allSolved = chapterStats.reduce((s, x) => s + x.pr.solved, 0);
    const allTotal = chapterStats.reduce((s, x) => s + x.pr.total, 0);
    const overallPct = allTotal ? Math.round((allSolved * 1000) / allTotal) / 10 : 0;

    const last = store.getLastPosition();
    let resumeHref = EDU_CHAPTERS[0] ? `/#/chapter/${encodeURIComponent(EDU_CHAPTERS[0].id)}` : "/#/problems";
    let resumeLabel = "شروع مسیر یادگیری";
    let resumeDetail = EDU_CHAPTERS[0] ? `${EDU_CHAPTERS[0].title} — از فصل اول` : "";
    if (last?.problem_id) {
      resumeHref = last.problem_id.startsWith("flow-") ? `/#/flowchart/${encodeURIComponent(last.problem_id)}` : `/#/problem/${encodeURIComponent(last.problem_id)}`;
      resumeLabel = "ادامه از جایی که رها کردی";
      const cObj = EDU_CH_MAP.get(last.chapter_id);
      resumeDetail = last.title || (cObj ? `${cObj.title} — ${last.problem_id}` : last.problem_id);
    }
    const activeIdx = chapterStats.findIndex((x) => x.pr.percent < 100);

    view.innerHTML = `
      <div class="shell">
        <div class="page-head">
          <div class="crumbs"><a href="/#/">خانه</a>${ico("chevronLeft")}<span>مسیر یادگیری</span></div>
          <span class="eyebrow">${ico("route")} نقشه‌ی راه</span>
          <h1>مسیر یادگیری، از فلوچارت تا ساختمان داده</h1>
          <p>فصل‌ها را به ترتیب طی کن. هر فصل شامل درس‌نامه‌ی فارسی، مثال‌های اجراشده و همه‌ی تمرین‌های سطح‌بندی‌شده است.</p>
        </div>

        <div class="section-tight">
          <div class="resume-card">
            <span class="ring" style="--p:${overallPct};--size:58px;--ring:6px"><b>${fa(overallPct)}٪</b></span>
            <div class="resume-txt">
              <h3>${esc(resumeLabel)}</h3>
              <p>${esc(resumeDetail)}</p>
            </div>
            <a class="btn btn-primary" href="${resumeHref}">${ico("play")} ادامه‌ی یادگیری</a>
            <div class="resume-txt" style="flex:none;min-width:150px;text-align:center">
              <b style="font-size:1.25rem;font-variant-numeric:tabular-nums">${fa(allSolved)} / ${fa(allTotal)}</b>
              <p>تمرین حل‌شده</p>
            </div>
          </div>
          ${!appState.user ? `<div class="solution-warn" style="margin-bottom:22px">${ico("info")}<p>برای ذخیره ماندگار پیشرفت و دسترسی به همه‌ی تمرین‌ها، <a href="#" id="path-open-reg">ثبت‌نام دانشجو</a> انجام بده.</p></div>` : ""}
        </div>

        <div class="timeline">
          ${chapterStats.map(({ ch, pr }, idx) => {
            const done = pr.percent >= 100 && pr.total > 0;
            const active = idx === activeIdx;
            return `
              <div class="path-item ${done ? "done" : ""} ${active ? "active" : ""}">
                <span class="path-index">${done ? ico("check") : fa(ch.order)}</span>
                <a class="card card-hover path-card" href="/#/chapter/${encodeURIComponent(ch.id)}">
                  <span class="ch-ico">${chIco(ch)}</span>
                  <div>
                    <div class="row" style="gap:8px;margin-bottom:3px">
                      <h3>${esc(ch.title)}</h3>
                      ${done ? '<span class="badge badge-success">کامل شده</span>' : active ? '<span class="badge badge-brand">در حال یادگیری</span>' : ""}
                      ${ch.lang_note ? '<span class="badge">فقط C++</span>' : ""}
                    </div>
                    <p class="ch-sub">${esc(ch.subtitle || "")}</p>
                    <div class="ch-meta" style="margin:9px 0 0">
                      <span>${ico("book")} ${fa(pr.total)} تمرین</span>
                      <span>${ico("clock")} ${fa(ch.minutes || 20)} دقیقه</span>
                      <span>${ico("layers")} ${fa(ch.topics_count || 4)} سرفصل</span>
                    </div>
                  </div>
                  <div class="path-progress">
                    <div class="progress ${done ? "success" : ""}"><span style="width:${pr.percent}%"></span></div>
                    <small>${fa(pr.solved)} از ${fa(pr.total)} · ${fa(pr.percent)}٪</small>
                  </div>
                  <div class="path-actions">
                    <span class="btn btn-sm ${active ? "btn-primary" : "btn-outline"}">${done ? "مرور" : active ? "ادامه" : "شروع"} ${ico("chevronLeft")}</span>
                  </div>
                </a>
              </div>`;
          }).join("")}
        </div>
      </div>`;

    $("#path-open-reg", view)?.addEventListener("click", (ev) => {
      ev.preventDefault();
      openStudentAuthModal({ mode: "register" });
    });
  }

  // =========================================================================
  // Page 3: Unified Chapter Reader (#/chapter/:id)
  // Server/AI questions merge directly with built-in questions — ONLY distinguished by level!
  // =========================================================================
  const DIFF_HEADINGS = { easy: "تمرین‌های آسان", medium: "تمرین‌های متوسط", hard: "تمرین‌های سخت", advanced: "تمرین‌های پیشرفته", final: "تمرین جامع فصل" };
  const DIFF_SUBS = { easy: "برای گرم کردن و تثبیت مفهوم", medium: "ترکیب چند مفهوم از همین فصل", hard: "چالش بیشتر با همان ابزارها", advanced: "مسائل عمیق‌تر و ترکیبی", final: "جمع‌بندی کامل فصل در یک مسئله" };
  const LESSON_TIPS = [
    "هر تکه کدی که وسط درس دیدی، همان را در ویرایشگر امتحان کن؛ خواندنِ کد بدون اجرا کافی نیست.",
    "اگر جمله‌ای سنگین شد، برگرد و نمونه‌ی همان بخش را دوباره ببین؛ لازم نیست همه‌چیز را یک‌باره حفظ کنی.",
    "قبل از رفتن به بخش بعد، این بخش را با یک جمله‌ی خودت خلاصه کن.",
    "جدول‌های مقایسه و بخش «اشتباه‌های رایج» را رد نکن؛ بیشترین نکته همان‌جاست.",
  ];

  function wrapTables(html) {
    return String(html || "").replace(/<table/g, '<div class="table-scroll"><table').replace(/<\/table>/g, "</table></div>");
  }

  function renderAdminChapterBar(chId) {
    if (!isAdmin()) return "";
    const draftsInChapter = (adminUi.data?.items || []).filter((x) => !x.live && serverItemChapterId(x) === chId).length;
    return `
      <div class="adm-chapter-bar">
        <span>${ico("settings")} حالت مدیریت فعال است — می‌توانید هر سؤال را مشاهده، ویرایش، حذف یا سؤال جدید به این فصل اضافه کنید.</span>
        <div class="row" style="gap:8px">
          ${draftsInChapter ? `<a class="btn btn-sm btn-outline" href="/admin">${fa(draftsInChapter)} پیش‌نویس منتشرنشده</a>` : ""}
          <button class="btn btn-sm btn-primary" type="button" id="ch-adm-add">${ico("plus")} افزودن سؤال به این فصل</button>
        </div>
      </div>`;
  }

  function renderChapter(id) {
    const custom=appState.cats.find(c=>c.id===id);
    const detail = snapshot.chapterDetails?.[id] || (custom?{chapter:{id,title:custom.name,order:custom.position+1,description:""},sections:[],examples:[]}:null);
    if (!detail) {
      view.innerHTML = `<div class="shell"><div class="empty" style="margin-top:40px">${ico("warning")}<h3>فصل پیدا نشد</h3><p>این فصل در مسیر آموزشی موجود نیست.</p><div class="row" style="justify-content:center;margin-top:14px"><a class="btn btn-primary" href="/#/path">بازگشت به مسیر</a></div></div></div>`;
      return;
    }

    const ch = detail.chapter;
    const sections = detail.sections || [];
    const examples = detail.examples || [];
    const idx = EDU_CHAPTERS.findIndex((c) => c.id === ch.id);
    const prevCh = EDU_CHAPTERS[idx - 1];
    const nextCh = EDU_CHAPTERS[idx + 1];
    const exercises = getChapterExercises(ch.id);
    const exMapById = new Map(exercises.map((x) => [x.id, x]));
    const pr = unifiedChapterProgress(ch.id);
    const firstUnsolved = exercises.find((x) => !x.solved) || exercises[0];
    setTitle(ch.title);

    if (id === "flowchart") {
      const maxPts = exercises.reduce((s, f) => s + (f.points || 20), 0);

      view.innerHTML = `
        <div class="shell">
          <div class="page-head" style="padding-bottom:0">
            <div class="crumbs"><a href="/#/">خانه</a>${ico("chevronLeft")}<a href="/#/path">مسیر یادگیری</a>${ico("chevronLeft")}<span>${esc(ch.title)}</span></div>
          </div>

          <div class="chapter-hero">
            <span class="ch-ico">${chIco(ch)}</span>
            <div style="flex:1;min-width:240px">
              <div class="row" style="gap:9px;margin-bottom:6px">
                <span class="badge badge-brand">فصل ${fa(ch.order)}</span>
                <span class="badge">${ico("clock")} ${fa(ch.minutes)} دقیقه</span>
                <span class="badge">${ico("flow")} ${fa(exercises.length)} تمرین فلوچارت</span>
                <span class="badge">${esc(ch.level || "")}</span>
              </div>
              <h1>${esc(ch.title)}</h1>
              <p>${esc(ch.description || "")}</p>
            </div>
            <div class="hero-side">
              <span class="ring" style="--p:${pr.percent};--size:76px;--ring:8px"><b>${fa(pr.percent)}٪</b></span>
              <div>
                <div style="font-size:.78rem;color:var(--text-3);margin-bottom:6px">${fa(pr.solved)} از ${fa(pr.total)} تمرین</div>
                ${firstUnsolved ? `<button class="btn btn-primary btn-sm" type="button" data-open-ex="${esc(firstUnsolved.id)}">${ico("play")} ${pr.solved ? "ادامه‌ی کارگاه" : "شروع کارگاه"}</button>` : ""}
              </div>
            </div>
          </div>

          ${kodiNote({
            title: "کودی: درس‌نامه‌ی تصویری فلوچارت",
            text: "اول درس‌نامه را بخوان، بعد در کارگاه فلوچارت، الگوریتم هر تمرین را با بلوک‌ها بساز و ارزیابی کن.",
            points: ["هر شرط باید دو مسیر «بله» و «خیر» داشته باشد.", "هر مسیر باید به بلوک «پایان» برسد.", "تمرین‌ها بر اساس سطح (آسان، متوسط، سخت) مرتب شده‌اند."],
          })}

          <div class="chapter-layout">
            <div class="chapter-main">
              <div class="row" style="justify-content:space-between;margin-bottom:14px">
                <h2 style="margin:0;font-size:1.25rem">${ico("book")} درس‌نامه‌ی فصل</h2>
                <span class="badge">${fa(sections.length)} سرفصل</span>
              </div>
              ${sections.map((sec, i) => `
                <section class="card theory-section" id="theory-${i}">
                  <h2><span class="num">${fa(i + 1)}</span>${esc(sec.title)}</h2>
                  <div class="prose">${wrapTables(sec.html)}</div>
                </section>
                ${i === 0 && sections.length > 1 ? kodiTip({ title: "کودی", text: "هر بخش را که خواندی، الگوریتم همان بخش را در کارگاه پایین با بلوک‌ها بساز؛ دست‌ها یاد می‌گیرند، نه چشم‌ها." }) : ""}`).join("")}

              <div id="exercises" class="exercise-block">
                <h2>${ico("flow")} کارگاه فلوچارت <span class="count">${fa(exercises.length)} تمرین · ${fa(maxPts)} امتیاز</span></h2>
                <p class="muted" style="font-size:.85rem">همه‌ی تمرین‌های این فصل به ترتیب سطح دشواری (آسان، متوسط و سخت) چیده شده‌اند.</p>
                ${renderAdminChapterBar("flowchart")}
                ${exercises.length ? `<div class="flow-card-grid" style="margin-top:16px">
                  ${exercises.map((fl, i) => {
                    const shortStmt = String(fl.statement || "الگوریتم این مسئله را در کارگاه فلوچارت طراحی و ارزیابی کنید.").replace(/\s+/g, " ").trim();
                    const href = fl.kind === "server"
                      ? (isAdmin() ? `/#/inspect/${encodeURIComponent(fl.id)}` : `/studio/${encodeURIComponent(fl.id)}`)
                      : `/#/flowchart/${encodeURIComponent(fl.id)}`;
                    return `<div class="flow-ex-card-wrap">
                      ${isAdmin() ? `<div class="flow-card-adm">
                        <button class="adm-mini-btn" type="button" data-adm-edit="${esc(fl.id)}" title="ویرایش سؤال">${ico("edit")}</button>
                        <button class="adm-mini-btn danger" type="button" data-adm-del="${esc(fl.id)}" title="حذف سؤال">${ico("trash")}</button>
                      </div>` : ""}
                      <a class="flow-ex-card ${fl.solved ? "solved" : ""}" href="${href}" data-open-ex="${esc(fl.id)}">
                        <div class="fec-top">
                          <span class="fec-num">${fa(String(i + 1).padStart(2, "0"))}</span>
                          ${diffBadge(fl.difficulty)}
                          ${isAdmin() ? "" : `<span class="fec-state ${fl.solved ? "solved" : ""}">${ico(fl.solved ? "checkCircle" : "circle")} ${fl.solved ? "حل‌شده" : "حل نشده"}</span>`}
                        </div>
                        <h3>${esc(fl.title)}</h3>
                        <p>${esc(shortStmt.length > 145 ? `${shortStmt.slice(0, 145)}…` : shortStmt)}</p>
                        <div class="fec-tags">
                          <span class="tag">${ico("star")} ${fa(fl.points)} امتیاز</span>
                          ${fl.attempts ? `<span class="tag">${ico("history")} ${fa(fl.attempts)} تلاش</span>` : ""}
                        </div>
                        ${fl.attempts ? `<div class="fec-progress"><div class="progress ${fl.solved ? "success" : ""}"><span style="width:${fl.percent}%"></span></div><small>${fa(fl.percent)}٪</small></div>` : ""}
                        <div class="fec-foot"><span class="fec-go">${ico(isAdmin() ? "eye" : fl.solved ? "refresh" : "play")} ${isAdmin() ? "بررسی و تست سؤال" : fl.solved ? "ویرایش و تلاش دوباره" : "ورود به کارگاه طراحی"}</span>${ico("chevronLeft")}</div>
                      </a>
                    </div>`;
                  }).join("")}
                </div>` : `<div class="empty">${ico("flow")}<h3>تمرینی در این فصل وجود ندارد</h3></div>`}
              </div>

              <div class="row" style="justify-content:space-between;margin-top:34px;flex-wrap:wrap;gap:10px">
                <div>${prevCh ? `<a class="btn btn-outline" href="/#/chapter/${encodeURIComponent(prevCh.id)}">${ico("chevronRight")} ${esc(prevCh.title)}</a>` : ""}</div>
                <div>${nextCh ? `<a class="btn btn-primary" href="/#/chapter/${encodeURIComponent(nextCh.id)}">فصل بعد: ${esc(nextCh.title)} ${ico("chevronLeft")}</a>` : `<a class="btn btn-primary" href="/#/path">بازگشت به مسیر ${ico("arrowLeft")}</a>`}</div>
              </div>
            </div>

            <aside class="chapter-toc card">
              <h4>در این فصل</h4>
              <ol>
                ${sections.map((s, i) => `<li><a href="#theory-${i}" data-scroll="theory-${i}"><i>${fa(i + 1)}.</i> ${esc(s.title)}</a></li>`).join("")}
                <li><a href="#exercises" data-scroll="exercises">${ico("flow")} کارگاه فلوچارت</a></li>
              </ol>
              <div class="toc-outcomes">
                <h4>پس از این فصل می‌توانی</h4>
                <ul style="list-style:none;padding:0;margin:0">
                  ${(ch.outcomes || []).map((o) => `<li>${ico("check")}<span>${esc(o)}</span></li>`).join("")}
                </ul>
              </div>
              ${kodiTip({ title: "کودی کنارته", text: "هر وقت گیر کردی، دکمه‌ی راهنمای پایین صفحه را بزن؛ نکته‌ی همین صفحه را می‌گویم.", className: "kodi-tip--side" })}
            </aside>
          </div>
        </div>`;

      bindChapterExtras(ch.id, examples, exMapById);
      return;
    }

    // Standard chapters — merge server + built-in seamlessly into the same difficulty groups
    const grouped = DIFF_ORDER.map((k) => ({ key: k, items: exercises.filter((p) => p.difficulty === k) })).filter((g) => g.items.length);

    view.innerHTML = `
      <div class="shell">
        <div class="page-head" style="padding-bottom:0">
          <div class="crumbs"><a href="/#/">خانه</a>${ico("chevronLeft")}<a href="/#/path">مسیر یادگیری</a>${ico("chevronLeft")}<span>${esc(ch.title)}</span></div>
        </div>

        <div class="chapter-hero">
          <span class="ch-ico">${chIco(ch)}</span>
          <div style="flex:1;min-width:240px">
            <div class="row" style="gap:9px;margin-bottom:6px">
              <span class="badge badge-brand">فصل ${fa(ch.order)}</span>
              <span class="badge">${ico("clock")} ${fa(ch.minutes)} دقیقه</span>
              <span class="badge">${ico("book")} ${fa(exercises.length)} تمرین</span>
              <span class="badge">${esc(ch.level || "")}</span>
              ${ch.lang_note ? '<span class="badge badge-warn">فقط C++</span>' : ""}
            </div>
            <h1>${esc(ch.title)}</h1>
            <p>${esc(ch.description || "")}</p>
          </div>
          <div class="hero-side">
            <span class="ring" style="--p:${pr.percent};--size:76px;--ring:8px"><b>${fa(pr.percent)}٪</b></span>
            <div>
              <div style="font-size:.78rem;color:var(--text-3);margin-bottom:6px">${fa(pr.solved)} از ${fa(pr.total)} تمرین</div>
              ${firstUnsolved ? `<button class="btn btn-primary btn-sm" type="button" data-open-ex="${esc(firstUnsolved.id)}">${ico("play")} ${pr.solved ? "ادامه‌ی تمرین‌ها" : "شروع فصل"}</button>` : ""}
            </div>
          </div>
        </div>

        ${ch.lang_note ? `<div class="solution-warn" style="margin-bottom:22px">${ico("info")}<p>${esc(ch.lang_note)}</p></div>` : ""}

        ${kodiNote({
          title: `کودی: قبل از شروع «${ch.title}»`,
          text: `این فصل ${fa(sections.length)} سرفصل دارد. اول درس‌نامه را کامل بخوان، بعد مثال‌های حل‌شده را با کد پایتون و C++ مقایسه کن و در آخر سراغ تمرین‌ها برو.`,
          points: ["جدول‌های مقایسه و بخش «اشتباه‌های رایج» را رد نکن.", "خروجی مثال‌ها را قبل از دیدن جواب حدس بزن.", "تمرین‌ها بر اساس سطح دشواری دسته‌بندی شده‌اند."],
          links: firstUnsolved && firstUnsolved.kind !== "server" ? [{ href: `/#/problem/${encodeURIComponent(firstUnsolved.id)}`, label: "شروع اولین تمرین", icon: "play" }] : [],
        })}

        <div class="chapter-layout">
          <div class="chapter-main">
            <div class="row" style="justify-content:space-between;margin-bottom:14px">
              <h2 style="margin:0;font-size:1.25rem">${ico("book")} درس‌نامه‌ی فصل</h2>
              <span class="badge">${fa(sections.length)} سرفصل</span>
            </div>
            ${sections.map((sec, i) => `
              <section class="card theory-section" id="theory-${i}">
                <h2><span class="num">${fa(i + 1)}</span>${esc(sec.title)}</h2>
                <div class="prose">${wrapTables(sec.html)}</div>
              </section>
              ${i === (sections.length > 2 ? 1 : 0) ? kodiTip({ title: "کودی", text: LESSON_TIPS[i % LESSON_TIPS.length] }) : ""}`).join("")}

            ${examples.length ? `
              <div class="row" style="justify-content:space-between;margin:28px 0 14px">
                <h2 style="margin:0;font-size:1.25rem">${ico("code")} مثال‌های حل‌شده</h2>
                <span class="badge">${fa(examples.length)} مثال</span>
              </div>
              ${kodiTip({ title: "قبل از دیدن جواب", text: "خروجی هر مثال را اول خودت حدس بزن، بعد تب Python و C++ را با هم مقایسه کن." })}
              <div class="stack">${examples.map((ex, i) => {
                const runnable = ex.input !== undefined || ex.expected !== undefined;
                const sampleInput = ex.input !== undefined ? ex.input : "";
                const sampleExpected = ex.expected !== undefined ? ex.expected : (ex.output || "");
                return `
                <div class="card example-card" data-example="${i}">
                  <div class="example-head"><h3>${ico("code")} ${esc(ex.title)}${runnable ? `<button class="btn btn-sm btn-outline ex-run-btn" type="button" data-run-ex="${i}" title="اجرای همین کد با ورودی نمونه در مرورگر">${ico("play")} اجرای مثال</button>` : ""}</h3><p>${esc(ex.body || "")}</p></div>
                  <div class="code-tabs">
                    <button class="code-tab active" type="button" data-ex="${i}" data-lang="cpp">C++</button>
                    <button class="code-tab" type="button" data-ex="${i}" data-lang="py">Python</button>
                  </div>
                  <div class="code-body">
                    <button class="copy-fab" type="button" data-copy-ex="${i}" data-lang="cpp">${ico("copy")} کپی</button>
                    <pre class="example-code code-hl code-hl--dark" data-code="${i}" data-lang="cpp">${highlightCode(ex.cpp || "", "cpp")}</pre>
                    <pre class="example-code code-hl code-hl--dark" data-code="${i}" data-lang="py" hidden>${highlightCode(ex.py || "", "py")}</pre>
                  </div>
                  ${runnable ? `<div class="example-out example-out-dual">
                    <div><b>ورودی نمونه</b><pre class="code-hl">${highlightData(sampleInput === "" ? "(بدون ورودی)" : sampleInput)}</pre></div>
                    <div><b>خروجی نمونه</b><pre class="code-hl">${highlightData(sampleExpected)}</pre></div>
                  </div>
                  <div class="example-run" data-run-result="${i}" hidden></div>` : (ex.output ? `<div class="example-out"><b>خروجی نمونه</b><pre class="code-hl">${highlightData(ex.output)}</pre></div>` : "")}
                </div>`;
              }).join("")}</div>` : ""}

            <div id="exercises" class="exercise-block">
              <h2>${ico("target")} تمرین‌های فصل <span class="count">${fa(exercises.length)} تمرین · ${fa(exercises.reduce((s, p) => s + (p.points || 0), 0))} امتیاز</span></h2>
              ${kodiTip({ title: "نوبت تمرین", text: "از آسان‌ها شروع کن؛ همه‌ی تمرین‌ها به ترتیب سطح دشواری اینجا قرار گرفته‌اند." })}
              ${renderAdminChapterBar(ch.id)}
              ${grouped.map((g) => `
                <div style="margin-top:22px">
                  <div class="row" style="justify-content:space-between;margin-bottom:9px">
                    <h3 style="margin:0;font-size:.95rem;display:flex;align-items:center;gap:8px">${diffBadge(g.key)} ${DIFF_HEADINGS[g.key]}</h3>
                    <span class="badge">${fa(g.items.length)} تمرین</span>
                  </div>
                  <p class="dim" style="font-size:.76rem;margin:0 0 10px">${DIFF_SUBS[g.key]}</p>
                  <div class="exercise-list">${g.items.map((prb) => {
                    const href = prb.kind === "server"
                      ? (isAdmin() ? `/#/inspect/${encodeURIComponent(prb.id)}` : `/studio/${encodeURIComponent(prb.id)}`)
                      : `/#/problem/${encodeURIComponent(prb.id)}`;
                    return `<div class="exercise-row">
                      <a href="${href}" data-open-ex="${esc(prb.id)}" style="display:flex;align-items:center;gap:14px;flex:1;min-width:0;color:inherit">
                        <span class="ex-status ${prb.solved ? "done" : ""}">${prb.solved ? ico("check") : ico("circle")}</span>
                        <span class="ex-main"><b>${esc(prb.title)}</b><small>${(prb.topics || []).slice(0, 3).map(esc).join(" · ")}</small></span>
                      </a>
                      <span class="ex-side">
                        ${prb.languages && prb.languages.length === 1 ? `<span class="tag">${prb.languages[0] === "cpp" ? "C++" : "Python"}</span>` : ""}
                        ${diffBadge(prb.difficulty)}
                        <span class="tag" style="min-width:44px;text-align:center">${fa(prb.points)} امتیاز</span>
                        ${isAdmin() ? `<span class="adm-inline-actions">
                          <button class="adm-mini-btn" type="button" data-adm-edit="${esc(prb.id)}" title="ویرایش">${ico("edit")}</button>
                          <button class="adm-mini-btn danger" type="button" data-adm-del="${esc(prb.id)}" title="حذف">${ico("trash")}</button>
                        </span>` : ""}
                      </span>
                    </div>`;
                  }).join("")}</div>
                </div>`).join("")}
            </div>

            <div class="row" style="justify-content:space-between;margin-top:34px;flex-wrap:wrap;gap:10px">
              <div>${prevCh ? `<a class="btn btn-outline" href="/#/chapter/${encodeURIComponent(prevCh.id)}">${ico("chevronRight")} ${esc(prevCh.title)}</a>` : ""}</div>
              <div>${nextCh ? `<a class="btn btn-primary" href="/#/chapter/${encodeURIComponent(nextCh.id)}">فصل بعد: ${esc(nextCh.title)} ${ico("chevronLeft")}</a>` : `<a class="btn btn-primary" href="/#/path">بازگشت به مسیر ${ico("arrowLeft")}</a>`}</div>
            </div>
          </div>

          <aside class="chapter-toc card">
            <h4>در این فصل</h4>
            <ol>
              ${sections.map((s, i) => `<li><a href="#theory-${i}" data-scroll="theory-${i}"><i>${fa(i + 1)}.</i> ${esc(s.title)}</a></li>`).join("")}
              <li><a href="#exercises" data-scroll="exercises">${ico("target")} تمرین‌های فصل</a></li>
            </ol>
            <div class="toc-outcomes">
              <h4>پس از این فصل می‌توانی</h4>
              <ul style="list-style:none;padding:0;margin:0">
                ${(ch.outcomes || []).map((o) => `<li>${ico("check")}<span>${esc(o)}</span></li>`).join("")}
              </ul>
            </div>
            ${kodiTip({ title: "کودی کنارته", text: "هر وقت گیر کردی، دکمه‌ی راهنمای پایین صفحه را بزن؛ نکته‌ی همین صفحه را می‌گویم.", className: "kodi-tip--side" })}
          </aside>
        </div>
      </div>`;

    bindChapterExtras(ch.id, examples, exMapById);
  }

  function bindChapterExtras(chId, examples, exMapById) {
    const exMap = new Map(examples.map((ex, i) => [i, ex]));
    view.querySelectorAll("[data-ex]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.dataset.ex);
        const lang = btn.dataset.lang;
        const card = view.querySelector(`[data-example="${idx}"]`);
        card.querySelectorAll(".code-tab").forEach((t) => t.classList.toggle("active", t === btn));
        card.querySelectorAll(".example-code").forEach((pre) => { pre.hidden = pre.dataset.lang !== lang; });
        const cp = card.querySelector("[data-copy-ex]");
        if (cp) cp.dataset.lang = lang;
        const runBox = card.querySelector("[data-run-result]");
        if (runBox) runBox.hidden = true;
      });
    });
    view.querySelectorAll("[data-copy-ex]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ex = exMap.get(Number(btn.dataset.copyEx));
        if (!ex) return;
        copyText(btn.dataset.lang === "py" ? (ex.py || "") : (ex.cpp || ""), "کد مثال کپی شد");
      });
    });
    view.querySelectorAll("[data-run-ex]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const idx = Number(btn.dataset.runEx);
        const ex = exMap.get(idx);
        const card = view.querySelector(`[data-example="${idx}"]`);
        const host = card?.querySelector("[data-run-result]");
        if (!ex || !host || btn.disabled) return;
        const lang = card.querySelector(".code-tab.active")?.dataset.lang === "py" ? "py" : "cpp";
        const code = lang === "py" ? (ex.py || "") : (ex.cpp || "");
        const expected = String(ex.expected !== undefined ? ex.expected : (ex.output || "")).replace(/\r\n/g, "\n").trim();
        const oldHtml = btn.innerHTML;
        btn.disabled = true;
        btn.textContent = "در حال اجرا…";
        host.hidden = false;
        host.innerHTML = `<div class="sync-verdict info"><span>در حال اجرای کد ${lang === "py" ? "Python" : "C++"} در مرورگر…</span></div>`;
        try {
          const r = await runCode(lang, code, ex.input ?? "");
          if (r.compile_error || r.timed_out || !r.ok) {
            const msg = r.stderr || (r.timed_out ? "زمان اجرای برنامه به پایان رسید." : "اجرای برنامه ناموفق بود.");
            host.innerHTML = `<div class="sync-verdict err"><span>${esc(msg)}</span></div>`;
            return;
          }
          const actual = String(r.stdout || "").replace(/\r\n/g, "\n").trim();
          const ok = actual === expected;
          host.innerHTML = `<div class="sync-verdict ${ok ? "ok" : "err"}">
              <span>${ok ? "خروجی اجرا با خروجی نمونه یکسان است." : "خروجی اجرا با خروجی نمونه یکسان نیست."}</span>
              <small style="margin-inline-start:auto">${lang === "py" ? "Python" : "C++"} · ${fa(r.time_ms || 0)}ms</small>
            </div>
            <div class="example-run-grid">
              <div><b>خروجی اجرا</b><pre class="code-hl">${highlightData(actual || "(خروجی خالی)")}</pre></div>
              <div><b>خروجی نمونه</b><pre class="code-hl">${highlightData(expected || "(خالی)")}</pre></div>
            </div>`;
        } catch (err) {
          host.innerHTML = `<div class="sync-verdict err"><span>${esc(err.message || String(err))}</span></div>`;
        } finally {
          btn.disabled = false;
          btn.innerHTML = oldHtml;
        }
      });
    });
    view.querySelectorAll("[data-scroll]").forEach((a) => {
      a.addEventListener("click", (ev) => {
        ev.preventDefault();
        document.getElementById(a.dataset.scroll)?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    });
    view.querySelectorAll("[data-open-ex]").forEach((el) => {
      el.addEventListener("click", (ev) => {
        const item = exMapById.get(el.dataset.openEx);
        if (!item) return;
        ev.preventDefault();
        openUnifiedExercise(item);
      });
    });
    $("#ch-adm-add", view)?.addEventListener("click", () => {
      openQuestionEditor("new", chapterToServerCatId(chId), () => renderChapter(chId));
    });
    view.querySelectorAll("[data-adm-edit]").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const item = exMapById.get(btn.dataset.admEdit);
        if (item) editAnyExercise(item, () => renderChapter(chId));
      });
    });
    view.querySelectorAll("[data-adm-del]").forEach((btn) => {
      btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const item = exMapById.get(btn.dataset.admDel);
        if (item) deleteAnyExercise(item, () => renderChapter(chId));
      });
    });
  }

  // =========================================================================
  // Page 4: Admin Exercise Inspector & Interactive Testbench (#/inspect/:id)
  // Lets admin view, test-run (Flowchart or C++), check ALL test cases, edit, publish/hide, or delete any server question!
  // =========================================================================
  const DEFAULT_CPP = `#include <iostream>\nusing namespace std;\n\nint main() {\n    // کد تست را اینجا بنویسید\n    return 0;\n}\n`;

  async function renderAdminInspect(id) {
    setTitle("بررسی سؤال");
    if (!isAdmin()) {
      navigate("/admin");
      return () => {};
    }
    view.innerHTML = `<div class="shell" style="padding-top:30px"><div class="skeleton" style="height:100px;border-radius:18px;margin-bottom:16px"></div><div class="skeleton" style="height:460px;border-radius:18px"></div></div>`;

    let q;
    try {
      if (!adminUi.data) adminUi.data = await api("/api/admin");
      q = await api(`/api/admin/question/${encodeURIComponent(id)}`);
    } catch (err) {
      view.innerHTML = `<div class="shell"><div class="empty" style="margin-top:50px">${ico("warning")}<h3>سؤال بارگذاری نشد</h3><p>${esc(err.message)}</p><div class="row" style="justify-content:center;margin-top:14px"><a class="btn btn-primary" href="/admin">بازگشت به پنل مدیریت</a></div></div></div>`;
      return () => {};
    }

    const cats = adminUi.data?.cats || [];
    const cat = cats.find((c) => c.id === q.category);
    const chId = serverCatToChapterId(q.category, cat?.name || "");
    const chTitle = EDU_CH_MAP.get(chId)?.title || cat?.name || q.category;
    const isFlow = cat?.mode === "flow";
    const cases = Array.isArray(q.cases) ? q.cases : [];
    const sampleInputs = formatScalarList(cases[0]?.inputs || []);
    const sampleOutputs = formatScalarList(cases[0]?.outputs || []);

    setTitle(`${q.title} | بررسی مدیر`);

    const casesHtml = (results = null) => cases.map((c, idx) => {
      const r = results?.[idx];
      const cls = r ? (r.ok ? "ok" : "fail") : "";
      return `<div class="inspect-case-chip ${cls}">
        <span class="tnum"><b>${fa(idx + 1)}</b></span>
        <div><small class="dim">ورودی:</small> <code dir="ltr">${esc(formatScalarList(c.inputs))}</code></div>
        <div><small class="dim">انتظار:</small> <code dir="ltr">${esc(formatScalarList(c.outputs))}</code>${r && !r.ok ? `<div><small style="color:var(--danger)">خروجی: ${bidiHtml(r.error || formatScalarList(r.actual) || "(خالی)")}</small></div>` : ""}</div>
        <span>${r ? (r.ok ? '<span class="badge badge-success">✓ قبول</span>' : '<span class="badge badge-danger">✗ خطا</span>') : (idx === 0 ? '<span class="badge badge-brand">نمونه</span>' : '<span class="tag">پنهان</span>')}</span>
      </div>`;
    }).join("");

    const topbarHtml = `
      <div class="ws-topbar flow-topbar">
        <a class="btn btn-sm btn-ghost" href="/#/chapter/${encodeURIComponent(chId)}">${ico("arrowRight")} بازگشت به فصل ${esc(chTitle)}</a>
        <div class="ws-title">
          <h1>${esc(q.title)}</h1>
          <div class="ws-meta">
            <span class="badge ${q.live ? "badge-success" : "badge-warn"}">${q.live ? "منتشرشده" : "پیش‌نویس"}</span>
            ${diffBadge(q.level)}
            <span class="tag">${esc(chTitle)}</span>
            <span class="tag">${fa(cases.length)} آزمون</span>
            <span class="badge badge-brand">حالت بررسی و تست مدیر</span>
          </div>
        </div>
        <div class="ws-tools">
          <button class="btn btn-sm btn-outline" id="ins-edit" type="button">${ico("edit")} ویرایش سؤال</button>
          <button class="btn btn-sm ${q.live ? "btn-outline" : "btn-primary"}" id="ins-toggle" type="button">${q.live ? `${ico("eyeOff")} مخفی` : `${ico("check")} انتشار`}</button>
          <button class="btn btn-sm btn-ghost flow-danger" id="ins-del" type="button">${ico("trash")} حذف</button>
        </div>
      </div>`;

    let disposeInner = () => {};

    if (isFlow) {
      const draftKey = `codino:adm_inspect_flow:${q.id}`;
      let initGraph = null;
      try {
        const s = JSON.parse(localStorage.getItem(draftKey) || "null");
        if (s?.nodes?.length) initGraph = s;
      } catch { /* ignore */ }
      if (!initGraph) {
        initGraph = {
          nodes: [
            { id: "n_start", type: "start", x: 150, y: 30, text: "شروع" },
            { id: "n_end", type: "end", x: 150, y: 240, text: "پایان" },
          ],
          edges: [],
        };
      }

      view.innerHTML = `
        <div class="shell flow-page">
          ${topbarHtml}
          <div class="flow-brief card">
            <div class="flow-brief-main">
              <span class="eyebrow">${ico("book")} صورت مسئله</span>
              <p style="white-space:pre-wrap">${esc(q.body)}</p>
              <div class="sync-syntax-box">
                <b>تست مستقیم فلوچارت توسط مدیر (هم‌ارز موتور سرور):</b>
                ورودی: <code>input x</code> · خروجی: <code>print x</code> · پردازش: <code>s = s + x</code> · شرط: <code>x &gt; 0</code> (با فلش‌های <code>بله</code> و <code>خیر</code>)
              </div>
              <div class="inspect-cases-wrap">
                <h4>آزمون‌های ثبت‌شده برای این سؤال (${fa(cases.length)} آزمون)</h4>
                <div id="ins-cases">${casesHtml()}</div>
              </div>
            </div>
          </div>

          <div id="ins-verdict" hidden></div>

          <div class="flow-layout">
            <aside class="flow-tool card">
              <div class="flow-tool-group">
                <h4>افزودن بلوک</h4>
                <div class="flow-tool-grid">
                  ${["start", "end", "io", "process", "decision"].map((k) => `<button class="flow-tool-btn" type="button" data-add="${k}">${shapePreviewSvg(k)}<span>${NODE_SPECS[k].label}</span></button>`).join("")}
                </div>
              </div>
              <div class="flow-tool-group">
                <h4>آزمایش فلوچارت</h4>
                <div class="flow-tool-list">
                  <button class="flow-tool-action" type="button" id="ins-flow-run">${ico("play")} اجرای آزمایشی</button>
                  <button class="flow-tool-action" type="button" id="ins-flow-testall">${ico("checkCircle")} تست روی همه‌ی آزمون‌ها</button>
                  <button class="flow-tool-action" type="button" id="ins-undo" disabled>${ico("undo")} واگرد</button>
                  <button class="flow-tool-action" type="button" id="ins-redo" disabled>${ico("redo")} ازنو</button>
                  <button class="flow-tool-action flow-danger" type="button" id="ins-del-sel">${ico("trash")} حذف انتخاب</button>
                </div>
              </div>
              <div class="flow-tool-group">
                <h4>نمایش</h4>
                <div class="flow-zoom-row">
                  <button class="flow-tool-action" type="button" id="ins-zout">−</button>
                  <span id="ins-zlabel">۱۰۰٪</span>
                  <button class="flow-tool-action" type="button" id="ins-zin">+</button>
                </div>
                <button class="flow-tool-action" type="button" id="ins-fit">${ico("maximize")} نمایش کامل</button>
              </div>
            </aside>

            <section class="flow-canvas-panel card">
              <div class="flow-canvas-head">
                <span>برای اتصال، از نقطه‌های بلوک مبدأ به مقصد بکشید.</span>
                <span id="ins-counts"></span>
              </div>
              <div class="flow-canvas" id="ins-canvas"></div>
            </section>

            <aside class="flow-props card" id="ins-props"></aside>
          </div>

          <div class="studio-io" style="margin-top:14px">
            <div class="card">
              <div class="studio-io-head">
                <label for="ins-stdin">ورودی آزمایشی (عددها با فاصله)</label>
                <button class="btn btn-sm btn-outline" id="ins-use-sample" type="button">درج نمونه</button>
              </div>
              <textarea id="ins-stdin" dir="ltr" spellcheck="false" style="width:100%;min-height:90px;padding:10px;border-radius:10px;border:1px solid var(--border);background:var(--surface-2);font-family:var(--mono)">${esc(sampleInputs)}</textarea>
            </div>
            <div class="card">
              <div class="studio-io-head"><b>خروجی و گام‌ها</b><span id="ins-run-st" class="dim">آماده</span></div>
              <pre class="studio-out code-hl" id="ins-out" dir="ltr"></pre>
              <div class="sync-trace-box" id="ins-trace-box" hidden>
                <h4>گام‌های اجرا</h4>
                <ul class="sync-trace-list" id="ins-trace-list"></ul>
              </div>
            </div>
          </div>
        </div>`;

      const propsEl = $("#ins-props", view);
      const countsEl = $("#ins-counts", view);
      const zLbl = $("#ins-zlabel", view);
      const undoBtn = $("#ins-undo", view);
      const redoBtn = $("#ins-redo", view);
      const stdinEl = $("#ins-stdin", view);
      const outEl = $("#ins-out", view);
      const traceBox = $("#ins-trace-box", view);
      const traceList = $("#ins-trace-list", view);
      const runSt = $("#ins-run-st", view);
      const verdictEl = $("#ins-verdict", view);
      const casesBox = $("#ins-cases", view);

      const showInsOutHtml = (html) => {
        outEl.classList.remove("flow-io-rtl", "flow-io-error");
        outEl.setAttribute("dir", "ltr");
        outEl.innerHTML = html;
      };
      const showInsOutMessage = (text, isError = false) => {
        outEl.classList.add("flow-io-rtl");
        outEl.classList.toggle("flow-io-error", Boolean(isError));
        outEl.setAttribute("dir", "rtl");
        outEl.innerHTML = bidiHtml(text);
      };

      const canvas = new FlowchartCanvas($("#ins-canvas", view), {
        data: initGraph,
        strictServer: true,
        onZoom: (z) => { zLbl.textContent = `${fa(Math.round(z * 100))}٪`; },
        onChange: (g, meta) => {
          undoBtn.disabled = !meta.canUndo;
          redoBtn.disabled = !meta.canRedo;
          countsEl.textContent = `${fa(meta.nodes)} بلوک · ${fa(meta.edges)} اتصال`;
          try { localStorage.setItem(draftKey, JSON.stringify(g)); } catch { /* ignore */ }
        },
        onSelect: (sel) => paintInspectProps(sel),
      });

      function paintInspectProps(sel) {
        if (!sel) {
          propsEl.innerHTML = `<div class="flow-props-empty">${ico("flow")}<h3>تنظیمات بلوک</h3><p>روی هر بلوک یا فلش کلیک کنید تا دستور یا برچسب آن را بنویسید.</p></div>`;
          return;
        }
        if (sel.kind === "node") {
          const n = sel.node;
          propsEl.innerHTML = `
            <div class="flow-prop-head"><span class="flow-type-badge type-${n.type}">${esc(NODE_SPECS[n.type].label)}</span></div>
            <label class="form-label" for="ifp-text">دستور بلوک</label>
            <textarea id="ifp-text" class="input flow-textarea" dir="auto" rows="3" maxlength="200">${esc(n.text)}</textarea>
            <div class="flow-prop-actions">
              <button class="btn btn-sm btn-primary" type="button" data-iprop="connect">اتصال</button>
              <button class="btn btn-sm btn-ghost flow-danger" type="button" data-iprop="delete">حذف</button>
            </div>`;
          const ta = $("#ifp-text", propsEl);
          ta.addEventListener("focus", () => canvas.beginTextEdit());
          ta.addEventListener("input", () => canvas.setNodeText(n.id, ta.value));
          ta.addEventListener("blur", () => canvas.endTextEdit());
          propsEl.querySelectorAll("[data-iprop]").forEach((b) => b.addEventListener("click", () => {
            if (b.dataset.iprop === "connect") canvas.beginLink(n.id);
            else canvas.deleteSelection();
          }));
          return;
        }
        const e = sel.edge;
        propsEl.innerHTML = `
          <div class="flow-prop-head"><span class="flow-type-badge">اتصال</span></div>
          <label class="form-label" for="ifp-lbl">برچسب مسیر</label>
          <input id="ifp-lbl" class="input" maxlength="24" value="${esc(e.label)}" placeholder="بله / خیر">
          <div class="flow-quick-labels">
            <button class="btn btn-sm btn-outline" type="button" data-ilbl="بله">بله</button>
            <button class="btn btn-sm btn-outline" type="button" data-ilbl="خیر">خیر</button>
            <button class="btn btn-sm btn-ghost" type="button" data-ilbl="">خالی</button>
          </div>
          <div class="flow-prop-actions">
            <button class="btn btn-sm btn-ghost flow-danger" type="button" data-iprop="delete">حذف اتصال</button>
          </div>`;
        const inp = $("#ifp-lbl", propsEl);
        inp.addEventListener("focus", () => canvas.beginTextEdit());
        inp.addEventListener("input", () => canvas.setEdgeLabel(e.id, inp.value));
        inp.addEventListener("blur", () => canvas.endTextEdit());
        propsEl.querySelectorAll("[data-ilbl]").forEach((b) => b.addEventListener("click", () => {
          canvas.beginTextEdit(); canvas.setEdgeLabel(e.id, b.dataset.ilbl); canvas.endTextEdit(); inp.value = b.dataset.ilbl;
        }));
        $('[data-iprop="delete"]', propsEl).addEventListener("click", () => canvas.deleteSelection());
      }

      paintInspectProps(null);
      countsEl.textContent = `${fa(canvas.data.nodes.length)} بلوک · ${fa(canvas.data.edges.length)} اتصال`;
      $$("[data-add]", view).forEach((b) => b.addEventListener("click", () => canvas.addNode(b.dataset.add)));
      undoBtn.addEventListener("click", () => canvas.undo());
      redoBtn.addEventListener("click", () => canvas.redo());
      $("#ins-del-sel", view).addEventListener("click", () => canvas.deleteSelection());
      $("#ins-fit", view).addEventListener("click", () => canvas.fit());
      $("#ins-zin", view).addEventListener("click", () => canvas.zoomBy(1.15));
      $("#ins-zout", view).addEventListener("click", () => canvas.zoomBy(0.85));
      $("#ins-use-sample", view).addEventListener("click", () => { stdinEl.value = sampleInputs; stdinEl.focus(); });

      $("#ins-flow-run", view).addEventListener("click", () => {
        verdictEl.hidden = true;
        try {
          const raw = stdinEl.value.replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776)).trim();
          const inps = raw ? raw.split(/[\s,،]+/).filter(Boolean).map((t) => {
            const num = Number(t);
            if (!Number.isFinite(num)) throw new Error(`ورودی «${t}» عدد معتبر نیست.`);
            return num;
          }) : [];
          const res = runScalarFlowchart(canvas.getData(), inps);
          if (res.outputs.length) showInsOutHtml(highlightData(res.outputs.map(String).join("\n")));
          else showInsOutMessage("(خروجی چاپ نشد)");
          canvas.setTracedNodes(res.steps.map((s) => s[0]));
          traceBox.hidden = !res.steps.length;
          traceList.innerHTML = res.steps.map(([nid, note], i) => {
            const label = canvas.data.nodes.find((u) => u.id === nid)?.text || nid;
            const noteDir = flowTextDir(note);
            return `<li><span class="sync-trace-step-n">${fa(i + 1)}</span><span class="sync-trace-label">${bidiHtml(label)}</span><span class="sync-trace-note" dir="${noteDir}" style="margin-inline-start:auto">${bidiHtml(note)}</span></li>`;
          }).join("");
          runSt.textContent = "اجرا شد";
          verdictEl.hidden = false;
          verdictEl.className = "sync-verdict info";
          verdictEl.innerHTML = `<span class="sync-verdict-text">${bidiHtml(`اجرای آزمایشی در ${fa(res.steps.length)} گام انجام شد.`)}</span>`;
        } catch (err) {
          runSt.textContent = "خطا";
          const msg = friendlyFlowError(err.message, canvas.getData());
          showInsOutMessage(msg, true);
          verdictEl.hidden = false;
          verdictEl.className = "sync-verdict err";
          verdictEl.innerHTML = `<span class="sync-verdict-text">${bidiHtml(msg)}</span>`;
        }
      });

      $("#ins-flow-testall", view).addEventListener("click", () => {
        const res = testScalarFlowchart(canvas.getData(), cases);
        casesBox.innerHTML = casesHtml(res.results);
        verdictEl.hidden = false;
        verdictEl.className = `sync-verdict ${res.allPassed ? "ok" : "err"}`;
        verdictEl.innerHTML = `<span class="sync-verdict-text">${bidiHtml(res.allPassed
          ? `✓ فلوچارت در همه‌ی ${fa(res.total)} آزمون قبول شد.`
          : `${fa(res.passed)} از ${fa(res.total)} آزمون پاس شد؛ جزئیات در لیست آزمون‌های بالا مشخص است.`)}</span>`;
      });

      disposeInner = () => canvas.destroy();
    } else {
      // C++ Server Question Inspector + Local JSCPP Testbench
      view.innerHTML = `
        <div class="shell workspace">
          ${topbarHtml}
          <div id="ins-verdict" hidden></div>
          <div class="studio-workspace" style="margin-top:12px">
            <article class="card studio-brief">
              <span class="eyebrow">${ico("book")} صورت مسئله</span>
              <div class="studio-statement" style="margin-top:10px">${esc(q.body)}</div>
              <div class="inspect-cases-wrap">
                <h4>آزمون‌های ثبت‌شده (${fa(cases.length)} آزمون)</h4>
                <div id="ins-cases">${casesHtml()}</div>
              </div>
            </article>

            <section class="studio-pane">
              <div class="card studio-editor-card">
                <div class="studio-editor" id="ins-cpp-editor"></div>
                <div class="studio-actions">
                  <button class="btn btn-outline" id="ins-cpp-run" type="button">${ico("play")} اجرای کد</button>
                  <button class="btn btn-primary" id="ins-cpp-testall" type="button">${ico("checkCircle")} تست روی همه‌ی آزمون‌ها</button>
                </div>
              </div>
              <div class="studio-io">
                <div class="card">
                  <div class="studio-io-head">
                    <label for="ins-cpp-stdin">ورودی آزمایشی</label>
                    <button class="btn btn-sm btn-outline" id="ins-cpp-sample" type="button">درج نمونه</button>
                  </div>
                  <textarea id="ins-cpp-stdin" dir="ltr" spellcheck="false" style="width:100%;min-height:90px;padding:10px;border-radius:10px;border:1px solid var(--border);background:var(--surface-2);font-family:var(--mono)">${esc(sampleInputs)}</textarea>
                </div>
                <div class="card">
                  <div class="studio-io-head"><b>خروجی</b><span id="ins-cpp-st" class="dim">آماده</span></div>
                  <pre class="studio-out code-hl" id="ins-cpp-out" dir="ltr"></pre>
                </div>
              </div>
            </section>
          </div>
        </div>`;

      const stdinEl = $("#ins-cpp-stdin", view);
      const outEl = $("#ins-cpp-out", view);
      const stEl = $("#ins-cpp-st", view);
      const verdictEl = $("#ins-verdict", view);
      const casesBox = $("#ins-cases", view);

      const editor = mountEditor($("#ins-cpp-editor", view), {
        value: DEFAULT_CPP,
        language: "cpp",
        fontSize: store.fontSize,
        runtimeLabel: "JSCPP (تست مدیر)",
        onRun: () => $("#ins-cpp-run", view).click(),
      });

      $("#ins-cpp-sample", view).addEventListener("click", () => { stdinEl.value = sampleInputs; stdinEl.focus(); });
      $("#ins-cpp-run", view).addEventListener("click", async () => {
        stEl.textContent = "در حال اجرا…";
        verdictEl.hidden = true;
        const r = await runCpp(editor.getValue(), stdinEl.value);
        stEl.textContent = r.ok ? "اجرا شد" : "خطا";
        outEl.innerHTML = r.ok ? highlightData(r.stdout || "(خالی)") : esc(r.stderr || r.error);
      });
      $("#ins-cpp-testall", view).addEventListener("click", async () => {
        stEl.textContent = "در حال تست…";
        verdictEl.hidden = true;
        const results = [];
        let passed = 0;
        for (let i = 0; i < cases.length; i += 1) {
          const c = cases[i];
          const r = await runCpp(editor.getValue(), formatScalarList(c.inputs) + "\n");
          const expToks = (c.outputs || []).flatMap((v) => String(v).trim().split(/\s+/).filter(Boolean));
          const actToks = String(r.stdout || "").trim().split(/\s+/).filter(Boolean);
          let ok = r.ok && expToks.length === actToks.length;
          if (ok) {
            for (let j = 0; j < expToks.length; j += 1) {
              if (expToks[j] === actToks[j]) continue;
              const na = Number(actToks[j]), nb = Number(expToks[j]);
              if (!Number.isFinite(na) || !Number.isFinite(nb) || Math.abs(na - nb) > 1e-6 * Math.max(1, Math.abs(nb))) { ok = false; break; }
            }
          }
          if (ok) passed += 1;
          results.push({ index: i, ok, inputs: c.inputs, expected: c.outputs, actual: [String(r.stdout || "").trim()], error: r.ok ? "" : (r.stderr || r.error) });
        }
        casesBox.innerHTML = casesHtml(results);
        stEl.textContent = `${fa(passed)}/${fa(cases.length)}`;
        verdictEl.hidden = false;
        verdictEl.className = `sync-verdict ${passed === cases.length ? "ok" : "err"}`;
        verdictEl.textContent = passed === cases.length
          ? `✓ کد روی همه‌ی ${fa(cases.length)} آزمون قبول شد.`
          : `${fa(passed)} از ${fa(cases.length)} آزمون پاس شد.`;
      });

      disposeInner = () => editor.dispose();
    }

    // Topbar admin actions
    $("#ins-edit", view).addEventListener("click", () => openQuestionEditor(q.id, null, () => renderAdminInspect(q.id)));
    $("#ins-toggle", view).addEventListener("click", async (ev) => {
      ev.currentTarget.disabled = true;
      try {
        await api("/api/admin/bulk", { method: "POST", body: { ids: [q.id], action: q.live ? "hide" : "publish", category: q.category } });
        await refreshState();
        toast(q.live ? "تبدیل به پیش‌نویس شد" : "سؤال منتشر شد", "", "success", 2400);
        await renderAdminInspect(q.id);
      } catch (err) { ev.currentTarget.disabled = false; toast("خطا", err.message, "error"); }
    });
    $("#ins-del", view).addEventListener("click", async () => {
      const ok = await deleteAnyExercise({ id: q.id, title: q.title, kind: "server" }, () => navigate(`#/chapter/${encodeURIComponent(chId)}`));
      if (ok) disposeInner();
    });

    return () => disposeInner();
  }

  // =========================================================================
  // Page 5: Built-in Code Problem Workspace (#/problem/:id) + Admin Controls
  // =========================================================================
  const VERDICT_META = {
    accepted: { label: "پاسخ درست", cls: "ok" },
    wrong_answer: { label: "پاسخ نادرست", cls: "fail" },
    runtime_error: { label: "خطای زمان اجرا", cls: "fail" },
    time_limit: { label: "محدودیت زمان", cls: "fail" },
    compile_error: { label: "خطای کامپایل", cls: "fail" },
    memory_limit:{label:"محدودیت حافظه",cls:"fail"},
    internal_error:{label:"خطای سرویس",cls:"fail"},
    skipped: { label: "اجرا نشد", cls: "" },
  };

  function renderEduProblem(id) {
    const baseDetail = snapshot.problemDetails?.[id];
    const overrideProb = getEduProblemById(id);
    if (!baseDetail?.problem || !overrideProb) {
      view.innerHTML = `<div class="shell"><div class="empty" style="margin-top:40px">${ico("warning")}<h3>تمرین پیدا نشد</h3><p>این تمرین حذف شده یا وجود ندارد.</p><div class="row" style="justify-content:center;margin-top:14px"><a class="btn btn-primary" href="/#/problems">بازگشت به بانک تمرین‌ها</a></div></div></div>`;
      return () => {};
    }
    const prob = { ...baseDetail.problem, ...overrideProb };

    const langs = prob.languages && prob.languages.length ? prob.languages : ["cpp", "py"];
    let lang = langs.includes(store.language) ? store.language : langs[0];
    let solved = store.isEduSolved(prob.id);
    let bookmarked = store.isBookmarked(prob.id);
    let hintsOpen = Math.min(Number(sessionStorage.getItem(`ca_hints_${prob.id}`) || 0) || 0, prob.hints?.length || 0);
    let solution = null;
    let ptab = "desc";
    let ctab = "output";
    let lastResult = null;
    let busy = false;
    const drafts = new Map();
    const starterFor = (l) => (l === "cpp" ? (prob.starter_cpp || "") : (prob.starter_py || ""));
    langs.forEach((l) => drafts.set(l, store.getDraft(prob.id, l) || starterFor(l)));

    setTitle(prob.title);
    store.setLastPosition(prob.id, prob.chapter, prob.title);

    view.innerHTML = `
      <div class="shell workspace" id="problem-ws">
        <div class="ws-topbar">
          <div class="ws-title">
            <div class="crumbs">
              <a href="/#/">خانه</a>${ico("chevronLeft")}
              <a href="/#/path">مسیر یادگیری</a>${ico("chevronLeft")}
              <a href="/#/chapter/${encodeURIComponent(prob.chapter)}">${esc(prob.chapter_title)}</a>${ico("chevronLeft")}
              <span>${esc(prob.id)}</span>
            </div>
            <h1>
              <span id="title-text">${esc(prob.title)}</span>
              <span id="solved-badge">${solved ? `<span class="badge badge-success">${ico("check")} حل شده</span>` : ""}</span>
            </h1>
            <div class="ws-meta">
              <span>${ico("book")} <a href="/#/chapter/${encodeURIComponent(prob.chapter)}">${esc(prob.chapter_title)}</a></span>
              ${diffBadge(prob.difficulty)}
              <span>${ico("star")} ${fa(prob.points)} امتیاز</span>
              <span>${ico("clock")} ${fa(prob.time_limit || 2)} ثانیه</span>
              <span>${ico("shield")} ${fa(prob.test_count || (snapshot.counts?.[prob.id] || 0))} تست</span>
            </div>
          </div>
          <div class="ws-tools">
            ${isAdmin() ? `
              <button class="btn btn-sm btn-outline" id="edu-adm-edit" type="button">${ico("edit")} ویرایش</button>
              <button class="btn btn-sm btn-ghost flow-danger" id="edu-adm-del" type="button">${ico("trash")} حذف</button>` : ""}
            ${prob.prev ? `<a class="btn btn-sm btn-outline" href="/#/problem/${encodeURIComponent(prob.prev.id)}" title="${esc(prob.prev.title)}">${ico("chevronRight")} قبلی</a>` : ""}
            ${prob.next ? `<a class="btn btn-sm btn-outline" href="/#/problem/${encodeURIComponent(prob.next.id)}" title="${esc(prob.next.title)}">بعدی ${ico("chevronLeft")}</a>` : ""}
            <button class="btn btn-sm ${bookmarked ? "btn-primary" : "btn-outline"}" id="bookmark-btn" type="button">${ico("bookmark")} <span>${bookmarked ? "ذخیره شده" : "ذخیره"}</span></button>
          </div>
        </div>

        <div class="ws-grid" id="ws-grid" style="--split:${Math.round(store.splitRatio * 100)}%">
          <section class="ws-pane problem-pane" aria-label="صورت مسئله">
            <div class="pane-tabs" role="tablist">
              <button class="pane-tab active" type="button" data-ptab="desc">توضیحات</button>
              <button class="pane-tab" type="button" data-ptab="hints">راهنما ${prob.hints?.length ? `<span class="badge" style="padding:0 6px;margin-inline-start:4px">${fa(prob.hints.length)}</span>` : ""}</button>
              <button class="pane-tab" type="button" data-ptab="solution">راه‌حل</button>
            </div>
            <div class="pane-body" id="pane-body"></div>
          </section>

          <div class="splitter" id="splitter" role="separator" aria-orientation="vertical" aria-label="تغییر اندازه‌ی پنل‌ها" title="برای تغییر اندازه بکشید"></div>

          <section class="ws-pane editor-pane" aria-label="ویرایشگر کد">
            <div class="editor-top">
              <div class="lang-switch" id="lang-switch" role="group" aria-label="زبان برنامه‌نویسی">
                <button type="button" data-lang="cpp" class="${lang === "cpp" ? "active" : ""}" ${langs.includes("cpp") ? "" : "disabled"}>C++</button>
                <button type="button" data-lang="py" class="${lang === "py" ? "active" : ""}" ${langs.includes("py") ? "" : "disabled"}>Python</button>
              </div>
              <span class="dim" id="draft-state" style="font-size:.72rem">ذخیره در مرورگر</span>
              <div class="editor-tools">
                <button class="tool-btn" id="font-down" type="button" title="کوچک‌تر کردن فونت">A−</button>
                <button class="tool-btn" id="font-up" type="button" title="بزرگ‌تر کردن فونت">A+</button>
                <button class="tool-btn" id="copy-code" type="button" title="کپی کد">${ico("copy")}</button>
                <button class="tool-btn" id="clear-code" type="button" title="پاک کردن">${ico("trash")}</button>
                <button class="tool-btn" id="reset-code" type="button" title="بازگشت به کد اولیه">${ico("refresh")}</button>
                <button class="tool-btn" id="save-code" type="button" title="ذخیره‌ی کد">${ico("save")}</button>
              </div>
            </div>
            <div class="editor-host" id="editor-host"></div>
            <div class="editor-actions">
              <button class="btn btn-outline" id="run-btn" type="button">${ico("play")} اجرای کد</button>
              <button class="btn btn-primary" id="submit-btn" type="button">${ico("send")} ارسال و داوری</button>
              <span class="dim" id="action-state" style="font-size:.72rem;margin-inline-start:auto">Ctrl+Enter اجرا · Ctrl+Space پیشنهاد کد</span>
            </div>
            <div class="stdin-box" id="stdin-box">
              <div class="stdin-head" id="stdin-head" role="button" tabindex="0" aria-expanded="false">
                ${ico("terminal")} ورودی سفارشی (stdin)
                <span class="chev">${ico("chevronDown")}</span>
              </div>
              <div class="stdin-body">
                <textarea id="stdin" spellcheck="false" placeholder="ورودی برنامه را اینجا بنویسید…">${esc(prob.samples?.[0]?.input || "")}</textarea>
                <p class="stdin-hint">این متن هنگام «اجرای کد» به‌عنوان ورودی برنامه استفاده می‌شود.</p>
              </div>
            </div>
            <div class="console">
              <div class="console-head">
                <button class="console-tab active" type="button" data-ctab="output">خروجی</button>
                <button class="console-tab" type="button" data-ctab="tests">تست‌ها</button>
                <button class="console-tab" type="button" data-ctab="stderr">خطاها</button>
                <span class="console-status"><span class="dot" id="status-dot"></span><span id="console-status-text">آماده</span></span>
              </div>
              <div class="console-body" id="console-body"><span class="console-empty">برای دیدن خروجی، کد را اجرا کن یا پاسخ را ارسال کن.</span></div>
              <div class="verdict-bar info" id="verdict-bar" hidden></div>
            </div>
          </section>
        </div>
      </div>`;

    $("#edu-adm-edit", view)?.addEventListener("click", () => openEduEditorModal({ id: prob.id, kind: "edu_code", title: prob.title, difficulty: prob.difficulty, points: prob.points }, () => renderEduProblem(id)));
    $("#edu-adm-del", view)?.addEventListener("click", () => deleteAnyExercise({ id: prob.id, kind: "edu_code", title: prob.title }, () => navigate(`#/chapter/${encodeURIComponent(prob.chapter)}`)));

    const paneBody = $("#pane-body", view);
    const consoleBody = $("#console-body", view);
    const verdictBar = $("#verdict-bar", view);
    const statusDot = $("#status-dot", view);
    const statusTxt = $("#console-status-text", view);
    const actionState = $("#action-state", view);
    const stdinBox = $("#stdin-box", view);
    const stdinEl = $("#stdin", view);
    const stdinHl = attachDataHighlighter(stdinEl);
    const draftState = $("#draft-state", view);
    const runBtn = $("#run-btn", view);
    const submitBtn = $("#submit-btn", view);

    const editor = mountEditor($("#editor-host", view), {
      value: drafts.get(lang) || "",
      language: lang,
      fontSize: store.fontSize,
      onChange: (val) => { drafts.set(lang, val); store.setDraft(prob.id, lang, val); },
      onRun: () => doRun(),
      onSave: () => saveDraft(false),
    });

    function saveDraft(silent = false) {
      const val = editor.getValue();
      drafts.set(lang, val);
      store.setDraft(prob.id, lang, val);
      draftState.textContent = "ذخیره شد";
      if (!silent) toast("پیش‌نویس ذخیره شد", "", "success", 2000);
    }

    function renderDesc() {
      const samples = prob.samples || [];
      paneBody.innerHTML = `
        ${solved ? `<div class="solved-banner">${ico("checkCircle")} این تمرین را قبلاً حل کرده‌ای. می‌توانی دوباره امتحان کنی یا راه‌حل را ببینی.</div>` : ""}
        ${solved ? "" : kodiNote({ compact: true, title: "کودی: قبل از کدنویسی", text: "صورت مسئله و نمونه‌ها را بخوان، ورودی دلخواه را در جعبه‌ی stdin بگذار و اول «اجرای کد» را بزن.", className: "problem-mascot-note" })}
        ${prob.scenario ? `<div class="problem-scenario"><div class="ps-head">${ico("book")} سناریو</div><p>${prob.scenario}</p></div>` : ""}
        <div class="prose statement-block">${prob.statement || ""}</div>
        <div class="io-grid">
          <div class="io-box"><b>ورودی</b>${prob.input_format || ""}</div>
          <div class="io-box"><b>خروجی</b>${prob.output_format || ""}</div>
        </div>
        <div class="constraints-box"><b>${ico("info")} محدودیت‌ها</b>${prob.constraints || ""}</div>
        ${samples.length ? `<div class="samples">
          <h3 style="font-size:.92rem;margin:18px 0 10px">نمونه‌های ورودی و خروجی</h3>
          ${samples.map((sm, idx) => `
            <div class="sample">
              <div class="sample-head">
                <span>نمونه ${fa(idx + 1)}</span>
                <button class="btn btn-sm btn-ghost" type="button" data-load-sample="${idx}">${ico("play")} بارگذاری در ورودی</button>
              </div>
              <div class="sample-cols">
                <div class="sample-col"><b>ورودی</b><pre class="code-hl">${highlightData(sm.input)}</pre></div>
                <div class="sample-col"><b>خروجی</b><pre class="code-hl">${highlightData(sm.output)}</pre></div>
              </div>
            </div>`).join("")}
        </div>` : ""}`;
      paneBody.querySelectorAll("[data-load-sample]").forEach((btn) => btn.addEventListener("click", () => {
        const sm = samples[Number(btn.dataset.loadSample)];
        if (!sm) return;
        stdinEl.value = sm.input;
        stdinHl?.refresh();
        stdinBox.classList.add("open");
        $("#stdin-head", view).setAttribute("aria-expanded", "true");
        toast("ورودی نمونه بارگذاری شد", "", "info", 2000);
      }));
    }

    function renderHints() {
      const hints = prob.hints || [];
      const pct = hints.length ? Math.round((hintsOpen / hints.length) * 100) : 0;
      paneBody.innerHTML = `
        <div class="statement-block"><h3 style="font-size:.95rem">راهنماهای مرحله‌به‌مرحله</h3><p class="muted" style="font-size:.85rem">هر راهنما یک قدم به حل مسئله نزدیک‌ترت می‌کند.</p></div>
        ${hints.length ? `
          <div class="row" style="justify-content:space-between;margin-bottom:10px">
            <span class="badge badge-brand">${fa(hintsOpen)} از ${fa(hints.length)} راهنما</span>
            <div class="progress" style="width:120px"><span style="width:${pct}%"></span></div>
          </div>
          <div class="hint-list">${hints.slice(0, hintsOpen).map((ht, i) => `<div class="hint-item"><span class="hint-n">${fa(i + 1)}</span><div>${ht}</div></div>`).join("")}</div>
          ${hintsOpen < hints.length
            ? `<div class="hint-locked"><p>${hintsOpen === 0 ? "تا حالا راهنمایی باز نکرده‌ای." : "راهنمای بعدی جزئیات بیشتری دارد."}</p><button class="btn btn-primary" type="button" id="reveal-hint">${ico("lightbulb")} نمایش راهنمای ${fa(hintsOpen + 1)}</button></div>`
            : `<div class="solution-warn" style="margin-top:14px">${ico("checkCircle")}<p>همه‌ی راهنماها را دیده‌ای.</p></div>`}`
          : `<div class="empty">${ico("info")}<h3>راهنمایی ثبت نشده</h3></div>`}`;
      $("#reveal-hint", paneBody)?.addEventListener("click", () => {
        hintsOpen = Math.min(hints.length, hintsOpen + 1);
        try { sessionStorage.setItem(`ca_hints_${prob.id}`, String(hintsOpen)); } catch { /* ignore */ }
        renderHints();
      });
    }

    function renderSolution() {
      if (!solution) {
        paneBody.innerHTML = `
          <div class="solution-warn">${ico("warning")}<p>راه‌حل را قبل از تلاش جدی باز نکن. اول خودت کد بزن و بعد راه‌حل مرجع را ببین.</p></div>
          <div class="hint-locked"><p>راه‌حل شامل توضیح الگوریتم و کد مرجع است.</p><button class="btn btn-outline" type="button" id="load-solution">${ico("eye")} نمایش راه‌حل</button></div>`;
        $("#load-solution", paneBody)?.addEventListener("click", () => {
          solution = snapshot.solutions?.[prob.id] || { explanation: "راه‌حلی برای این تمرین ثبت نشده است.", solution_cpp: "", solution_py: "", hints: [] };
          renderSolution();
        });
        return;
      }
      const solLang = (lang === "py" && solution.solution_py) ? "py" : (solution.solution_cpp ? "cpp" : "py");
      paneBody.innerHTML = `
        <div class="statement-block"><h3 style="font-size:.95rem;display:flex;gap:7px;align-items:center">${ico("lightbulb")} توضیح راه‌حل</h3><div class="prose">${solution.explanation || ""}</div></div>
        <div class="card" style="overflow:hidden">
          <div class="code-tabs">
            ${solution.solution_cpp ? `<button class="code-tab ${solLang === "cpp" ? "active" : ""}" type="button" data-sol-lang="cpp">C++</button>` : ""}
            ${solution.solution_py ? `<button class="code-tab ${solLang === "py" ? "active" : ""}" type="button" data-sol-lang="py">Python</button>` : ""}
          </div>
          <div class="code-body">
            <button class="copy-fab" type="button" id="copy-sol-btn">${ico("copy")} کپی</button>
            ${solution.solution_cpp ? `<pre class="example-code code-hl code-hl--dark" data-sol-code="cpp" ${solLang === "cpp" ? "" : "hidden"}>${highlightCode(solution.solution_cpp, "cpp")}</pre>` : ""}
            ${solution.solution_py ? `<pre class="example-code code-hl code-hl--dark" data-sol-code="py" ${solLang === "py" ? "" : "hidden"}>${highlightCode(solution.solution_py, "py")}</pre>` : ""}
          </div>
        </div>
        <button class="btn btn-outline btn-sm" type="button" id="use-solution" style="margin-top:12px">${ico("copy")} قرار دادن در ویرایشگر</button>`;
      paneBody.querySelectorAll("[data-sol-lang]").forEach((b) => b.addEventListener("click", () => {
        const sl = b.dataset.solLang;
        paneBody.querySelectorAll("[data-sol-lang]").forEach((x) => x.classList.toggle("active", x === b));
        paneBody.querySelectorAll("[data-sol-code]").forEach((x) => { x.hidden = x.dataset.solCode !== sl; });
      }));
      $("#copy-sol-btn", paneBody)?.addEventListener("click", () => {
        const vis = [...paneBody.querySelectorAll("[data-sol-code]")].find((x) => !x.hidden);
        copyText(vis?.textContent || "", "راه‌حل کپی شد");
      });
      $("#use-solution", paneBody)?.addEventListener("click", () => {
        const code = lang === "cpp" ? (solution.solution_cpp || solution.solution_py) : (solution.solution_py || solution.solution_cpp);
        if (code) { editor.setValue(code); drafts.set(lang, code); store.setDraft(prob.id, lang, code); toast("راه‌حل در ویرایشگر قرار گرفت", "", "info", 2400); switchPtab("desc"); }
      });
    }

    function switchPtab(next) {
      ptab = next;
      $$("[data-ptab]", view).forEach((b) => b.classList.toggle("active", b.dataset.ptab === next));
      if (next === "desc") renderDesc();
      else if (next === "hints") renderHints();
      else renderSolution();
    }

    function paintConsole() {
      if (!lastResult) return;
      if (lastResult.type === "run") {
        if (ctab === "tests") { consoleBody.className = "console-body"; consoleBody.innerHTML = '<div class="console-empty">برای داوری همه‌ی تست‌ها، دکمه‌ی «ارسال و داوری» را بزن.</div>'; return; }
        if (ctab === "stderr") { consoleBody.className = "console-body stderr"; consoleBody.textContent = lastResult.stderr || "خطایی ثبت نشد."; return; }
        consoleBody.className = "console-body";
        if (lastResult.compile_error) { consoleBody.innerHTML = `<span class="console-err">${esc(lastResult.stderr || "خطای کامپایل")}</span>`; return; }
        let html = lastResult.stdout ? highlightData(lastResult.stdout) : esc("برنامه خروجی‌ای تولید نکرد.");
        if (lastResult.timed_out && !lastResult.stderr) html += esc("\n⏱ زمان اجرا به پایان رسید.");
        if (lastResult.stderr) html += `<span class="console-err">${esc(lastResult.stderr)}</span>`;
        consoleBody.innerHTML = html;
        return;
      }
      if (ctab === "output") {
        consoleBody.className = lastResult.verdict === "compile_error" ? "console-body stderr" : "console-body";
        consoleBody.textContent = lastResult.verdict === "compile_error" ? (lastResult.compile_message || lastResult.message)
          : lastResult.verdict === "accepted" ? `همه‌ی ${fa(lastResult.total)} تست با موفقیت پاس شد.\nزمان کل: ${fa(lastResult.time_ms)} میلی‌ثانیه`
          : `${fa(lastResult.passed)} از ${fa(lastResult.total)} تست پاس شد. تب «تست‌ها» را ببین.`;
        return;
      }
      if (ctab === "stderr") {
        const errs = (lastResult.results || []).filter((r) => r.stderr);
        consoleBody.className = "console-body stderr";
        consoleBody.textContent = lastResult.verdict === "compile_error" ? (lastResult.compile_message || "خطای کامپایل")
          : errs.length ? errs.map((r) => `— تست ${r.index + 1}\n${r.stderr}`).join("\n\n") : "خطای زمان اجرا ثبت نشده است.";
        return;
      }
      consoleBody.className = "console-body tests";
      const rows = lastResult.results || [];
      if (!rows.length) { consoleBody.innerHTML = '<div class="console-empty">نتیجه‌ی تستی موجود نیست.</div>'; return; }
      consoleBody.innerHTML = `<div class="test-list">
        <div class="row" style="justify-content:space-between;margin-bottom:4px;font-size:.76rem;color:var(--text-3)">
          <span>${fa(lastResult.passed)} از ${fa(lastResult.total)} تست پاس شد</span>
          <span>${fa(lastResult.time_ms)}ms</span>
        </div>
        ${rows.map((r) => {
          const m = VERDICT_META[r.status] || { label: r.status, cls: "" };
          const hasDet = r.input !== undefined || r.expected !== undefined || r.actual !== undefined || r.stderr;
          return `<div class="test-block">
            <div class="test-row ${m.cls}" data-toggle-test="${r.index}" style="${hasDet ? "cursor:pointer" : ""}">
              <span class="t-n">${r.status === "accepted" ? ico("check") : fa(r.index + 1)}</span>
              <span>${r.sample ? "تست نمونه" : "تست پنهان"} ${fa(r.index + 1)}</span>
              ${r.time_ms ? `<span class="t-time">${fa(r.time_ms)}ms</span>` : ""}
              <span class="t-status">${m.label}</span>
            </div>
            ${hasDet ? `<div class="test-detail" hidden>
              ${r.input !== undefined ? `<div><b>ورودی</b><pre class="code-hl">${highlightData(r.input)}</pre></div>` : ""}
              ${r.expected !== undefined ? `<div><b>انتظار</b><pre class="code-hl">${highlightData(r.expected)}</pre></div>` : ""}
              ${r.actual !== undefined ? `<div><b>خروجی شما</b><pre class="code-hl">${highlightData(r.actual || "(خالی)")}</pre></div>` : ""}
              ${r.stderr ? `<div><b>خطا</b><pre class="code-hl code-hl--dark">${esc(r.stderr)}</pre></div>` : ""}
            </div>` : ""}
          </div>`;
        }).join("")}
      </div>`;
      consoleBody.querySelectorAll("[data-toggle-test]").forEach((row) => row.addEventListener("click", () => {
        const det = row.parentElement.querySelector(".test-detail");
        if (det) det.hidden = !det.hidden;
      }));
    }

    function switchCtab(next) {
      ctab = next;
      $$("[data-ctab]", view).forEach((b) => b.classList.toggle("active", b.dataset.ctab === next));
      paintConsole();
    }

    function setBusy(on, label = "") {
      busy = on;
      runBtn.disabled = on;
      submitBtn.disabled = on;
      if (on) { statusDot.className = "dot busy"; statusTxt.textContent = label; actionState.textContent = label; }
      else actionState.textContent = "Ctrl+Enter اجرا · Ctrl+Space پیشنهاد کد";
    }

    async function doRun() {
      if (busy) return;
      setBusy(true, "در حال اجرا…");
      verdictBar.hidden = true;
      switchCtab("output");
      consoleBody.innerHTML = '<div class="console-empty">در حال اجرا…</div>';
      try {
        const res = await runCode(lang, editor.getValue(), stdinEl.value);
        lastResult = { type: "run", ...res };
        const hasErr = res.compile_error || res.timed_out || (!res.ok && res.stderr);
        statusDot.className = `dot ${hasErr ? "err" : "ok"}`;
        statusTxt.textContent = res.compile_error ? "خطای کامپایل" : hasErr ? "پایان با خطا" : "اجرا شد";
        verdictBar.hidden = false;
        verdictBar.className = `verdict-bar ${hasErr ? "failed" : "info"}`;
        verdictBar.innerHTML = `${ico(hasErr ? "warning" : "terminal")} <span>${res.compile_error ? "کد کامپایل نشد" : hasErr ? "برنامه با خطا تمام شد" : "اجرا با موفقیت انجام شد"}</span><small style="margin-inline-start:auto">${fa(res.time_ms)}ms</small>`;
        switchCtab(res.compile_error ? "stderr" : "output");
      } catch (err) {
        statusDot.className = "dot err"; statusTxt.textContent = "خطا"; consoleBody.className = "console-body stderr"; consoleBody.textContent = err.message;
      } finally { setBusy(false); }
    }

    async function doSubmit() {
      if (busy) return;
      if(!isStudent()){toast("ورود لازم است","برای ثبت نمره با حساب دانشجو وارد شوید.","warn");return;}
      setBusy(true, "در حال داوری…");
      verdictBar.hidden = true;
      switchCtab("output");
      consoleBody.innerHTML = '<div class="console-empty">در حال ارزیابی روی همه‌ی تست‌ها…</div>';
      try {
        let res = null;
        let localJudge = false;
        try {
          const {job}=await api("/api/learning/"+encodeURIComponent(prob.id)+"/submit",{method:"POST",body:{code:editor.getValue(),lang,revision:prob.version}});
          for(let i=0;i<300;i++){
            await sleep(850);
            res=await api("/api/cpp-result/"+encodeURIComponent(job));
            if(!res.pending)break;
          }
          if(!res?.verdict)throw new Error(res?.error||"زمان انتظار پایان یافت.");
        } catch (err) {
          const judgeOffline = err && err.status === 409 && /Judge0|ثبت نمره/i.test(err.message || "");
          const sampleTests = (prob.samples || []).map((s) => ({ input: s.input ?? "", output: s.output ?? "", sample: true }));
          if (!judgeOffline || !sampleTests.length) throw err;
          consoleBody.innerHTML = '<div class="console-empty">کامپایلر آنلاین غیرفعال است؛ کد در مرورگر روی نمونه‌ها ارزیابی می‌شود…</div>';
          res = await judgeLocal(prob, lang, editor.getValue(), sampleTests);
          localJudge = true;
          const note = "ارزیابی محلی در مرورگر روی نمونه‌ها (کامپایلر آنلاین Judge0 فعال نیست)";
          res.message = res.verdict === "accepted"
            ? `همه‌ی ${fa(res.passed)} نمونه درست بود؛ ${note}.`
            : `${res.message} ${note}.`;
        }
        lastResult = { type: "submit", ...res, localJudge };
        store.recordSubmission({ problem_id: prob.id, title: prob.title, language: lang, verdict: res.verdict, passed: res.passed, total: res.total, time_ms: res.time_ms });
        if (res.verdict === "accepted") {
          statusDot.className = "dot ok"; statusTxt.textContent = localJudge ? "پذیرفته شد (محلی)" : "پذیرفته شد";
          const first = store.markEduSolved(prob.id, prob.title);
          if (!solved) { solved = true; $("#solved-badge", view).innerHTML = `<span class="badge badge-success">${ico("check")} حل شده</span>`; if (ptab === "desc") renderDesc(); }
          verdictBar.hidden = false; verdictBar.className = "verdict-bar accepted";
          verdictBar.innerHTML = `${ico("checkCircle")} <span>${esc(res.message)}</span>${prob.next ? `<a class="btn btn-sm btn-success" style="margin-inline-start:auto" href="/#/problem/${encodeURIComponent(prob.next.id)}">تمرین بعدی ${ico("chevronLeft")}</a>` : ""}`;
          toast("آفرین! پاسخ درست بود", first ? `+${fa(prob.points)} امتیاز` : "قبلاً حل شده بود", "success", 4500);
          switchCtab("tests");
        } else {
          statusDot.className = "dot err"; statusTxt.textContent = VERDICT_META[res.verdict]?.label || "نادرست";
          verdictBar.hidden = false; verdictBar.className = "verdict-bar failed";
          verdictBar.innerHTML = `${ico("warning")} <span>${esc(res.message)}</span><small style="margin-inline-start:auto">${fa(res.passed)} از ${fa(res.total)} تست</small>`;
          switchCtab(res.verdict === "compile_error" ? "stderr" : "tests");
        }
        saveDraft(true);
      } catch (err) {
        statusDot.className = "dot err"; statusTxt.textContent = "خطا"; consoleBody.className = "console-body stderr"; consoleBody.textContent = err.message;
      } finally { setBusy(false); }
    }

    const grid = $("#ws-grid", view);
    const splitter = $("#splitter", view);
    let dragging = false;
    const onDown = (ev) => { if (window.innerWidth <= 1080) return; dragging = true; splitter.classList.add("dragging"); document.body.classList.add("resizing"); splitter.setPointerCapture?.(ev.pointerId); ev.preventDefault(); };
    const onMove = (ev) => { if (!dragging) return; const rect = grid.getBoundingClientRect(); const ratio = Math.min(0.6, Math.max(0.26, (rect.right - ev.clientX) / rect.width)); grid.style.setProperty("--split", `${Math.round(ratio * 100)}%`); store.splitRatio = ratio; };
    const onUp = () => { if (!dragging) return; dragging = false; splitter.classList.remove("dragging"); document.body.classList.remove("resizing"); };
    splitter.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);

    $$("[data-ptab]", view).forEach((b) => b.addEventListener("click", () => switchPtab(b.dataset.ptab)));
    $$("[data-ctab]", view).forEach((b) => b.addEventListener("click", () => switchCtab(b.dataset.ctab)));
    $$("[data-lang]", view).forEach((b) => b.addEventListener("click", () => {
      if (b.disabled || b.dataset.lang === lang) return;
      drafts.set(lang, editor.getValue()); store.setDraft(prob.id, lang, editor.getValue());
      lang = b.dataset.lang; store.language = lang;
      editor.setLanguage(lang, ""); editor.setValue(drafts.get(lang) ?? starterFor(lang));
      $$("[data-lang]", view).forEach((x) => x.classList.toggle("active", x.dataset.lang === lang));
      editor.focus();
    }));

    runBtn.addEventListener("click", doRun);
    submitBtn.addEventListener("click", doSubmit);
    const toggleStdin = () => { const open = stdinBox.classList.toggle("open"); $("#stdin-head", view).setAttribute("aria-expanded", String(open)); };
    $("#stdin-head", view).addEventListener("click", toggleStdin);
    $("#stdin-head", view).addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); toggleStdin(); } });
    $("#bookmark-btn", view).addEventListener("click", (ev) => {
      bookmarked = store.toggleBookmark(prob.id, prob.title);
      const b = ev.currentTarget;
      b.classList.toggle("btn-primary", bookmarked); b.classList.toggle("btn-outline", !bookmarked);
      b.querySelector("span").textContent = bookmarked ? "ذخیره شده" : "ذخیره";
      toast(bookmarked ? "ذخیره شد" : "از ذخیره‌ها حذف شد", "", "success", 2000);
    });
    $("#font-up", view).addEventListener("click", () => { const s = Math.min(22, editor.getFontSize() + 1); store.fontSize = s; editor.setFontSize(s); });
    $("#font-down", view).addEventListener("click", () => { const s = Math.max(11, editor.getFontSize() - 1); store.fontSize = s; editor.setFontSize(s); });
    $("#copy-code", view).addEventListener("click", () => copyText(editor.getValue(), "کد کپی شد"));
    $("#save-code", view).addEventListener("click", () => saveDraft(false));
    $("#clear-code", view).addEventListener("click", async () => {
      if (await confirmDialog({ title: "پاک کردن کد؟", message: "کل کد فعلی پاک می‌شود.", confirmText: "پاک کن", danger: true })) {
        editor.setValue(""); drafts.set(lang, ""); store.setDraft(prob.id, lang, ""); editor.focus();
      }
    });
    $("#reset-code", view).addEventListener("click", async () => {
      if (await confirmDialog({ title: "بازگشت به کد اولیه؟", message: "کد فعلی با قالب اولیه جایگزین می‌شود.", confirmText: "بازنشانی" })) {
        const st = starterFor(lang); editor.setValue(st); drafts.set(lang, st); store.setDraft(prob.id, lang, st);
      }
    });

    switchPtab("desc");
    return () => {
      saveDraft(true);
      splitter.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.body.classList.remove("resizing");
      editor.dispose();
    };
  }

  // =========================================================================
  // Page 6: Built-in Flowchart Workshop (#/flowchart/:id) + Admin Edit/Delete
  // =========================================================================
  function renderEduFlowchart(id) {
    const ex = getEduFlowById(id);
    if (!ex) {
      view.innerHTML = `<div class="shell"><div class="empty" style="margin-top:50px">${ico("flow")}<h3>تمرین فلوچارت پیدا نشد</h3><div class="row" style="justify-content:center;margin-top:14px"><a class="btn btn-primary" href="/#/chapter/flowchart">بازگشت به فصل فلوچارت</a></div></div></div>`;
      return () => {};
    }
    setTitle(ex.title);
    store.setLastPosition(ex.id, "flowchart", ex.title);

    const local = store.getData();
    const prog = local.flowProgress[ex.id] || {};
    const attempts = (local.flowAttempts[ex.id] || []).slice();
    const savedDraft = store.getFlowDraft(ex.id);
    const initGraph = savedDraft?.nodes?.length ? savedDraft : {
      nodes: [
        { id: "seed-start", type: "start", x: 150, y: 40, text: "شروع" },
        { id: "seed-end", type: "end", x: 150, y: 260, text: "پایان" },
      ],
      edges: [],
    };
    const criteria = ex.spec?.criteria || [];
    const solved = Boolean(prog.solved_at);

    view.innerHTML = `
      <div class="shell flow-page">
        <div class="ws-topbar flow-topbar">
          <a class="btn btn-sm btn-ghost" href="/#/chapter/flowchart">${ico("arrowRight")} بازگشت به فصل فلوچارت</a>
          <div class="ws-title">
            <h1>${esc(ex.title)}</h1>
            <div class="ws-meta">
              ${diffBadge(ex.difficulty)}
              <span>${ico("star")} ${fa(ex.points)} امتیاز</span>
              <span class="flow-solved-chip ${solved ? "solved" : ""}" id="flow-solved-chip">${ico(solved ? "checkCircle" : "circle")} ${solved ? "حل‌شده" : "در حال یادگیری"}</span>
            </div>
          </div>
          <div class="ws-tools">
            ${isAdmin() ? `
              <button class="btn btn-sm btn-outline" id="fl-adm-edit" type="button">${ico("edit")} ویرایش</button>
              <button class="btn btn-sm btn-ghost flow-danger" id="fl-adm-del" type="button">${ico("trash")} حذف</button>` : ""}
            <span class="flow-save-state ok" id="flow-save-state">${ico("save")}<span>ذخیره در مرورگر</span></span>
            <button class="btn btn-sm btn-outline" id="flow-history" type="button">${ico("history")} تاریخچه</button>
            <button class="btn btn-sm btn-outline" id="flow-save" type="button">${ico("save")} ذخیره</button>
            <button class="btn btn-sm btn-primary" id="flow-submit" type="button">${ico("send")} ارزیابی و ثبت</button>
          </div>
        </div>

        <div class="flow-brief card">
          <div class="flow-brief-main">
            <span class="eyebrow">${ico("book")} صورت مسئله</span>
            <p>${esc(ex.statement)}</p>
            ${kodiNote({ compact: true, title: "کودی: مسیر ساخت فلوچارت", text: "با بلوک «شروع» آغاز کن، عملیات را به ترتیب وصل کن و با «پایان» تمام کن. هر شرط باید دو مسیر «بله» و «خیر» داشته باشد.", className: "flow-mascot-note" })}
            ${criteria.length ? `<div class="flow-criteria-chips">${criteria.map((c) => `<span class="flow-criterion-chip" title="وزن ${fa(c.weight)}">${ico("checkCircle")} ${esc(c.label)} <b>${fa(c.weight)}</b></span>`).join("")}</div>` : ""}
          </div>
          <div class="flow-brief-side">
            <div><b>${fa(ex.points)}</b><span>امتیاز کامل</span></div>
            <div><b>${fa(ex.spec?.pass_score ?? 70)}٪</b><span>حد قبولی</span></div>
            <div><b id="flow-att-cnt">${fa(attempts.length)}</b><span>تلاش</span></div>
          </div>
        </div>

        <div class="flow-layout">
          <aside class="flow-tool card">
            <div class="flow-tool-group">
              <h4>افزودن بلوک</h4>
              <div class="flow-tool-grid">
                ${["start", "end", "process", "io", "decision"].map((k) => `<button class="flow-tool-btn" type="button" data-add="${k}">${shapePreviewSvg(k)}<span>${NODE_SPECS[k].label}</span></button>`).join("")}
              </div>
            </div>
            <div class="flow-tool-group">
              <h4>ویرایش</h4>
              <div class="flow-tool-list">
                <button class="flow-tool-action" type="button" id="flow-undo" disabled>${ico("undo")} واگرد</button>
                <button class="flow-tool-action" type="button" id="flow-redo" disabled>${ico("redo")} ازنو</button>
                <button class="flow-tool-action" type="button" id="flow-duplicate">${ico("copy")} کپی بلوک</button>
                <button class="flow-tool-action flow-danger" type="button" id="flow-delete">${ico("trash")} حذف</button>
                <button class="flow-tool-action" type="button" id="flow-clear">${ico("x")} پاک کردن بوم</button>
              </div>
            </div>
            <div class="flow-tool-group">
              <h4>نمایش</h4>
              <div class="flow-zoom-row">
                <button class="flow-tool-action" type="button" id="flow-zoom-out">${ico("zoomOut")}</button>
                <span id="flow-zoom-label">۱۰۰٪</span>
                <button class="flow-tool-action" type="button" id="flow-zoom-in">${ico("zoomIn")}</button>
              </div>
              <button class="flow-tool-action" type="button" id="flow-fit">${ico("maximize")} نمایش کامل</button>
            </div>
            <div class="flow-tool-stats" id="flow-stats"></div>
          </aside>

          <section class="flow-canvas-panel card">
            <div class="flow-canvas-head">
              <span class="flow-canvas-hint">${ico("connect")} اتصال: از نقطه‌های بلوک مبدأ به مقصد بکشید.</span>
              <span class="flow-counts" id="flow-counts"></span>
            </div>
            <div class="flow-canvas" id="flow-canvas"></div>
            <div class="flow-canvas-foot">
              <span>${ico("info")} فقط از بلوک‌های استاندارد استفاده کنید.</span>
              <button class="btn btn-sm btn-ghost" id="flow-help" type="button">${ico("lightbulb")} راهنمای سریع</button>
            </div>
          </section>

          <aside class="flow-props card" id="flow-props"></aside>
        </div>
      </div>`;

    $("#fl-adm-edit", view)?.addEventListener("click", () => openEduEditorModal({ id: ex.id, kind: "edu_flow", title: ex.title, difficulty: ex.difficulty, points: ex.points }, () => renderEduFlowchart(id)));
    $("#fl-adm-del", view)?.addEventListener("click", () => deleteAnyExercise({ id: ex.id, kind: "edu_flow", title: ex.title }, () => navigate("#/chapter/flowchart")));

    const propsEl = $("#flow-props", view);
    const saveEl = $("#flow-save-state", view);
    const statsEl = $("#flow-stats", view);
    const countsEl = $("#flow-counts", view);
    const zoomLbl = $("#flow-zoom-label", view);
    const undoBtn = $("#flow-undo", view);
    const redoBtn = $("#flow-redo", view);

    const saveDraftNow = (notify = false) => {
      store.setFlowDraft(ex.id, canvas.getData());
      saveEl.innerHTML = `${ico("save")}<span>ذخیره شد</span>`;
      if (notify) toast("پیش‌نویس ذخیره شد", "", "success", 2000);
    };
    const saveDraftDebounced = debounce(() => saveDraftNow(false), 700);

    const canvas = new FlowchartCanvas($("#flow-canvas", view), {
      data: initGraph,
      strictServer: false,
      onZoom: (z) => { zoomLbl.textContent = `${fa(Math.round(z * 100))}٪`; },
      onChange: (g, meta) => {
        undoBtn.disabled = !meta.canUndo; redoBtn.disabled = !meta.canRedo;
        countsEl.innerHTML = `${ico("layers")} ${fa(meta.nodes)} بلوک · ${ico("connect")} ${fa(meta.edges)} اتصال`;
        statsEl.innerHTML = `<div class="flow-stat-line"><span>بلوک‌ها</span><b>${fa(meta.nodes)}</b></div><div class="flow-stat-line"><span>اتصال‌ها</span><b>${fa(meta.edges)}</b></div>`;
        saveEl.innerHTML = `${ico("save")}<span>در حال ذخیره…</span>`;
        saveDraftDebounced();
      },
      onSelect: (sel) => renderProps(sel),
    });

    function renderProps(sel) {
      if (!sel) {
        propsEl.innerHTML = `<div class="flow-props-empty">${ico("flow")}<h3>یک بلوک را انتخاب کنید</h3><p>با کلیک روی هر بلوک، متن و نوع آن را ویرایش کنید.</p></div>`;
        return;
      }
      if (sel.kind === "node") {
        const n = sel.node;
        propsEl.innerHTML = `
          <div class="flow-prop-head"><span class="flow-type-badge type-${n.type}">${esc(NODE_SPECS[n.type].label)}</span><span class="dim">${fa(sel.incoming)} ورودی · ${fa(sel.outgoing)} خروجی</span></div>
          <label class="form-label" for="fp-type">نوع بلوک</label>
          <select id="fp-type" class="input">${Object.entries(NODE_SPECS).map(([k, v]) => `<option value="${k}" ${n.type === k ? "selected" : ""}>${esc(v.label)}</option>`).join("")}</select>
          <label class="form-label" for="fp-text">متن بلوک</label>
          <textarea id="fp-text" class="input flow-textarea" dir="auto" maxlength="220" rows="4" placeholder="توضیح کوتاه این مرحله…">${esc(n.text)}</textarea>
          <div class="flow-prop-actions">
            <button class="btn btn-sm btn-primary" type="button" data-prop="connect">${ico("connect")} اتصال</button>
            <button class="btn btn-sm btn-outline" type="button" data-prop="duplicate">${ico("copy")} کپی</button>
            <button class="btn btn-sm btn-ghost flow-danger" type="button" data-prop="delete">${ico("trash")} حذف</button>
          </div>`;
        const ta = $("#fp-text", propsEl);
        ta.addEventListener("focus", () => canvas.beginTextEdit());
        ta.addEventListener("input", () => canvas.setNodeText(n.id, ta.value));
        ta.addEventListener("blur", () => canvas.endTextEdit());
        $("#fp-type", propsEl).addEventListener("change", (ev) => canvas.setNodeType(n.id, ev.target.value));
        propsEl.querySelectorAll("[data-prop]").forEach((b) => b.addEventListener("click", () => {
          const a = b.dataset.prop;
          if (a === "connect") canvas.beginLink(n.id);
          else if (a === "duplicate") canvas.duplicateSelected();
          else if (a === "delete") canvas.deleteSelection();
        }));
        return;
      }
      const e = sel.edge;
      propsEl.innerHTML = `
        <div class="flow-prop-head"><span class="flow-type-badge">${ico("connect")} اتصال</span></div>
        <div class="flow-edge-route"><span>${bidiHtml(sel.from?.text || NODE_SPECS[sel.from?.type]?.label || "بلوک")}</span><b>←</b><span>${bidiHtml(sel.to?.text || NODE_SPECS[sel.to?.type]?.label || "بلوک")}</span></div>
        <label class="form-label" for="fp-label">برچسب مسیر</label>
        <input id="fp-label" class="input" maxlength="30" value="${esc(e.label)}" placeholder="مثلاً بله / خیر">
        ${sel.from?.type === "decision" ? `<div class="flow-quick-labels"><button class="btn btn-sm btn-outline" type="button" data-lbl="بله">بله</button><button class="btn btn-sm btn-outline" type="button" data-lbl="خیر">خیر</button><button class="btn btn-sm btn-ghost" type="button" data-lbl="">خالی</button></div>` : ""}
        <div class="flow-prop-actions">
          <button class="btn btn-sm btn-outline" type="button" data-prop="reverse">${ico("refresh")} معکوس</button>
          <button class="btn btn-sm btn-ghost flow-danger" type="button" data-prop="delete">${ico("trash")} حذف</button>
        </div>`;
      const inp = $("#fp-label", propsEl);
      inp.addEventListener("focus", () => canvas.beginTextEdit());
      inp.addEventListener("input", () => canvas.setEdgeLabel(e.id, inp.value));
      inp.addEventListener("blur", () => canvas.endTextEdit());
      propsEl.querySelectorAll("[data-lbl]").forEach((b) => b.addEventListener("click", () => {
        canvas.beginTextEdit(); canvas.setEdgeLabel(e.id, b.dataset.lbl); canvas.endTextEdit(); inp.value = b.dataset.lbl;
      }));
      propsEl.querySelectorAll("[data-prop]").forEach((b) => b.addEventListener("click", () => {
        if (b.dataset.prop === "reverse") canvas.reverseEdge(e.id);
        else if (b.dataset.prop === "delete") canvas.deleteSelection();
      }));
    }

    renderProps(null);
    countsEl.innerHTML = `${ico("layers")} ${fa(canvas.data.nodes.length)} بلوک · ${ico("connect")} ${fa(canvas.data.edges.length)} اتصال`;
    statsEl.innerHTML = `<div class="flow-stat-line"><span>بلوک‌ها</span><b>${fa(canvas.data.nodes.length)}</b></div><div class="flow-stat-line"><span>اتصال‌ها</span><b>${fa(canvas.data.edges.length)}</b></div>`;

    $$("[data-add]", view).forEach((b) => b.addEventListener("click", () => canvas.addNode(b.dataset.add)));
    undoBtn.addEventListener("click", () => canvas.undo());
    redoBtn.addEventListener("click", () => canvas.redo());
    $("#flow-duplicate", view).addEventListener("click", () => canvas.duplicateSelected());
    $("#flow-delete", view).addEventListener("click", () => canvas.deleteSelection());
    $("#flow-clear", view).addEventListener("click", async () => {
      if (canvas.data.nodes.length && await confirmDialog({ title: "پاک کردن بوم", message: "همه‌ی بلوک‌ها و اتصال‌ها پاک شوند؟", confirmText: "پاک کن", danger: true })) canvas.clear();
    });
    $("#flow-fit", view).addEventListener("click", () => canvas.fit());
    $("#flow-zoom-in", view).addEventListener("click", () => canvas.zoomBy(1.18));
    $("#flow-zoom-out", view).addEventListener("click", () => canvas.zoomBy(0.85));
    $("#flow-save", view).addEventListener("click", () => saveDraftNow(true));

    $("#flow-submit", view).addEventListener("click", async (event) => {
      const g = canvas.getData();
      if (g.nodes.length < 2) { toast("فلوچارت ناقص است", "دست‌کم یک شروع و یک پایان لازم است.", "warn"); return; }
      saveDraftNow(false);
      let res;
      const button=event.currentTarget;
      button.disabled=true;
      try{
        res=isStudent()?await api("/api/learning/"+encodeURIComponent(ex.id)+"/flow",{method:"POST",body:{
          revision:ex.version,
          nodes:g.nodes.map(({id,type,text})=>({id,type,text:stripBidiControls(text)})),
          edges:g.edges.map(({from,to,label})=>({from,to,label:stripBidiControls(label).replace(/\s+/g," ").trim()}))
        }}):evaluateFlowchart(g, ex.spec, ex.points || 20);
      }catch(e){toast("خطا",e.message,"error");return;}finally{button.disabled=false;}
      const rec = store.recordFlowAttempt(ex.id, ex.title, g, res);
      attempts.unshift(rec.attempt);
      $("#flow-att-cnt", view).textContent = fa(attempts.length);
      if (res.passed) { const chip = $("#flow-solved-chip", view); chip.classList.add("solved"); chip.innerHTML = `${ico("checkCircle")} حل‌شده`; }
      const m = openModal(`
        <div class="flow-result-head ${res.passed ? "pass" : "fail"}">
          <span class="flow-result-ico">${ico(res.passed ? "checkCircle" : "warning")}</span>
          <div><h2>${res.passed ? "تمرین با موفقیت ارزیابی شد" : "هنوز به معیارهای قبولی نرسیده‌اید"}</h2><p>${res.passed ? "فلوچارت شما منطق اصلی مسئله را پوشش می‌دهد." : "موارد زیر را اصلاح کنید."}</p></div>
          <div class="flow-result-score"><b>${fa(res.score)}</b><span>از ${fa(res.max_score)}</span><small>${fa(res.percent)}٪</small></div>
        </div>
        <div class="flow-criteria-results">
          ${res.criteria.map((c) => `<div class="flow-criterion-result ${c.passed ? "pass" : "fail"}"><span class="fcr-ico">${ico(c.passed ? "check" : "x")}</span><div class="fcr-main"><b>${esc(c.label)}</b><small>${bidiHtml(c.message || (c.passed ? "برآورده شد." : "برآورده نشد."))}</small></div><span class="fcr-weight">${fa(c.passed ? c.weight : 0)} / ${fa(c.weight)}</span></div>`).join("")}
        </div>
        <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn btn-primary" type="button" data-close>بازگشت</button></div>`, { wide: true });
      $("[data-close]", m.el).addEventListener("click", m.close);
    });

    $("#flow-history", view).addEventListener("click", () => {
      const m = openModal(`
        <h2>${ico("history")} تاریخچه تلاش‌ها</h2>
        <p class="modal-sub">${attempts.length ? `${fa(attempts.length)} تلاش ثبت‌شده` : "هنوز تلاشی ثبت نشده است."}</p>
        ${attempts.length ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>#</th><th>امتیاز</th><th>درصد</th><th>نتیجه</th><th>زمان</th></tr></thead><tbody>${attempts.map((a, i) => `<tr><td class="tnum">${fa(attempts.length - i)}</td><td class="tnum">${fa(a.score)} / ${fa(a.max_score)}</td><td class="tnum">${fa(a.percent)}٪</td><td>${a.passed ? '<span class="badge badge-success">قبول</span>' : '<span class="badge badge-danger">اصلاح</span>'}</td><td class="dim">${relativeTime(a.created_at)}</td></tr>`).join("")}</tbody></table></div>` : ""}
        <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn btn-outline" type="button" data-close>بستن</button></div>`, { wide: true });
      $("[data-close]", m.el).addEventListener("click", m.close);
    });

    $("#flow-help", view).addEventListener("click", () => {
      const m = openModal(`
        <h2>${ico("lightbulb")} راهنمای سریع ویرایشگر</h2>
        <div class="flow-help-grid">
          <div><b>۱. بلوک اضافه کنید</b><p>شروع، پایان، پردازش، ورودی/خروجی یا شرط را اضافه کنید.</p></div>
          <div><b>۲. متن بنویسید</b><p>روی بلوک کلیک کنید و در پنل کنار متن آن را بنویسید.</p></div>
          <div><b>۳. وصل کنید</b><p>از نقطه‌ی کناری بلوک مبدأ بکشید و روی مقصد رها کنید.</p></div>
          <div><b>۴. شاخه‌های شرط</b><p>روی فلش خروجی شرط کلیک کنید و «بله» یا «خیر» بگذارید.</p></div>
        </div>
        <div class="row" style="justify-content:flex-end;margin-top:16px"><button class="btn btn-primary" type="button" data-close>فهمیدم</button></div>`);
      $("[data-close]", m.el).addEventListener("click", m.close);
    });

    return () => { saveDraftDebounced.cancel(); saveDraftNow(false); canvas.destroy(); };
  }

  // =========================================================================
  // Page 7: Unified Exercise Bank (#/problems) — Single Merged List, Distinguished ONLY by Level
  // =========================================================================
  function getAllUnifiedExercises() {
    const all = [];
    const seen = new Set();
    EDU_CHAPTERS.forEach((ch) => {
      getChapterExercises(ch.id).forEach((item) => {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          all.push({ ...item, chapterTitle: ch.title });
        }
      });
    });
    // Include any server items in custom categories not mapped to the 11 chapters
    appState.items.forEach((it) => {
      if (seen.has(it.id)) return;
      seen.add(it.id);
      const chId = serverItemChapterId(it);
      all.push({
        id: it.id,
        kind: "server",
        mode: it.mode,
        chapter: chId,
        chapterTitle: getServerCatName(it.category) || "سایر",
        title: it.title,
        difficulty: it.level || "easy",
        points: it.level === "hard" ? 30 : it.level === "medium" ? 20 : 15,
        topics: [getServerCatName(it.category)].filter(Boolean),
        solved: appState.solved.has(it.id),
      });
    });
    return all.sort((a, b) => (DIFF_RANK[a.difficulty] ?? 9) - (DIFF_RANK[b.difficulty] ?? 9));
  }

  function renderProblems(query) {
    setTitle("بانک تمرین‌ها");
    const filter = {
      q: query.get("q") || "",
      chapter: query.get("chapter") || query.get("category") || "",
      difficulty: query.get("difficulty") || query.get("level") || "",
      status: query.get("status") || "all",
    };
    const combined = getAllUnifiedExercises();
    const itemMap = new Map(combined.map((x) => [x.id, x]));

    // Custom categories not in the 11 standard chapters
    const extraCats = (adminUi.data?.cats || appState.cats || []).filter((c) => !EDU_CH_MAP.has(serverCatToChapterId(c.id, c.name)));

    view.innerHTML = `
      <div class="shell">
        <div class="page-head">
          <div class="crumbs"><a href="/#/">خانه</a>${ico("chevronLeft")}<span>بانک تمرین‌ها</span></div>
          <span class="eyebrow">${ico("grid")} ${fa(combined.length)} تمرین</span>
          <h1>بانک تمرین‌های Codino</h1>
          <p>همه‌ی تمرین‌ها به‌صورت یکپارچه بر اساس فصل و سطح دشواری دسته‌بندی شده‌اند.</p>
        </div>

        <div class="section-tight">
          ${isAdmin() ? `
            <div class="adm-chapter-bar">
              <span>${ico("settings")} دسترسی مدیریت: می‌توانید هر سؤال را مشاهده، ویرایش، حذف یا سؤال جدید اضافه کنید.</span>
              <button class="btn btn-sm btn-primary" type="button" id="pb-adm-add">${ico("plus")} افزودن سؤال جدید</button>
            </div>` : ""}

          <div class="filter-bar">
            <div class="search-box">
              ${ico("search")}
              <input id="p-search" type="search" placeholder="جست‌وجو در عنوان، موضوع یا شناسه…" value="${esc(filter.q)}" autocomplete="off">
            </div>
            <select class="select" id="p-cat" aria-label="فصل">
              <option value="">همه‌ی فصل‌ها</option>
              ${EDU_CHAPTERS.map((c) => `<option value="${esc(c.id)}" ${filter.chapter === c.id ? "selected" : ""}>${fa(c.order)}. ${esc(c.title)}</option>`).join("")}
              ${extraCats.map((c) => `<option value="${esc(c.id)}" ${filter.chapter === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}
            </select>
            <select class="select" id="p-diff" aria-label="سطح دشواری">
              <option value="">همه‌ی سطوح</option>
              <option value="easy" ${filter.difficulty === "easy" ? "selected" : ""}>آسان</option>
              <option value="medium" ${filter.difficulty === "medium" ? "selected" : ""}>متوسط</option>
              <option value="hard" ${filter.difficulty === "hard" ? "selected" : ""}>سخت</option>
              <option value="advanced" ${filter.difficulty === "advanced" ? "selected" : ""}>پیشرفته</option>
              <option value="final" ${filter.difficulty === "final" ? "selected" : ""}>جامع</option>
            </select>
            <div class="segmented" role="group" aria-label="وضعیت">
              <button type="button" data-pstatus="all" class="${filter.status === "all" ? "active" : ""}">همه</button>
              <button type="button" data-pstatus="solved" class="${filter.status === "solved" ? "active" : ""}">حل‌شده</button>
              <button type="button" data-pstatus="unsolved" class="${filter.status === "unsolved" ? "active" : ""}">حل‌نشده</button>
              <button type="button" data-pstatus="bookmarked" class="${filter.status === "bookmarked" ? "active" : ""}">ذخیره‌ها</button>
            </div>
          </div>
          <div class="row" style="justify-content:space-between;margin-bottom:14px">
            <div id="p-summary" class="muted" style="font-size:.85rem"></div>
            <div class="row" style="gap:8px">
              <a class="btn btn-sm btn-outline" href="/#/path">${ico("route")} مسیر یادگیری</a>
              <button class="btn btn-sm btn-outline" id="p-refresh" type="button">${ico("refresh")} تازه‌سازی</button>
            </div>
          </div>
          <div id="p-list"></div>
        </div>
      </div>`;

    $("#pb-adm-add", view)?.addEventListener("click", () => {
      openQuestionEditor("new", filter.chapter ? chapterToServerCatId(filter.chapter) : null, () => renderProblems(query));
    });

    const listEl = $("#p-list", view);
    const sumEl = $("#p-summary", view);

    function paint() {
      const q = filter.q.trim().toLowerCase();
      const rows = combined.filter((it) => {
        if (filter.chapter && it.chapter !== filter.chapter) return false;
        if (filter.difficulty && it.difficulty !== filter.difficulty) return false;
        if (q && !`${it.title} ${it.chapterTitle} ${(it.topics || []).join(" ")} ${it.id}`.toLowerCase().includes(q)) return false;
        const bm = store.isBookmarked(it.id);
        if (filter.status === "solved" && !it.solved) return false;
        if (filter.status === "unsolved" && it.solved) return false;
        if (filter.status === "bookmarked" && !bm) return false;
        return true;
      });
      const doneCount = rows.filter((r) => r.solved).length;
      sumEl.innerHTML = `<b>${fa(rows.length)}</b> تمرین · <span class="badge badge-success">${fa(doneCount)} حل‌شده</span>`;
      if (!rows.length) {
        listEl.innerHTML = `<div class="empty">${ico("search")}<h3>تمرینی پیدا نشد</h3><p>عبارت جست‌وجو یا فیلترها را تغییر بده.</p></div>`;
        return;
      }

      listEl.innerHTML = `<div class="problem-list">${rows.map((it) => {
        const bm = store.isBookmarked(it.id);
        const href = it.kind === "server"
          ? (isAdmin() ? `/#/inspect/${encodeURIComponent(it.id)}` : `/studio/${encodeURIComponent(it.id)}`)
          : it.kind === "edu_flow"
          ? `/#/flowchart/${encodeURIComponent(it.id)}`
          : `/#/problem/${encodeURIComponent(it.id)}`;
        return `
          <div class="problem-item">
            <a class="pi-check ${it.solved ? "solved" : ""}" href="${href}" data-open-id="${esc(it.id)}">${ico(it.solved ? "check" : "circle")}</a>
            <a class="pi-main" href="${href}" data-open-id="${esc(it.id)}">
              <b>${esc(it.title)}</b>
              <span class="pi-topics">
                ${(it.topics || []).slice(0, 3).map((t) => `<span class="tag">${esc(t)}</span>`).join("")}
              </span>
            </a>
            <div class="pi-side">
              ${EDU_CH_MAP.has(it.chapter) ? `<a class="ch-label" href="/#/chapter/${encodeURIComponent(it.chapter)}">${esc(it.chapterTitle)}</a>` : `<span class="ch-label">${esc(it.chapterTitle)}</span>`}
              ${diffBadge(it.difficulty)}
              <span class="tag tnum nowrap">${fa(it.points)} امتیاز</span>
              <button class="bm-btn ${bm ? "on" : ""}" type="button" data-bm="${esc(it.id)}" data-bm-title="${esc(it.title)}" title="${bm ? "حذف از ذخیره‌ها" : "ذخیره"}">${ico("bookmark")}</button>
              ${isAdmin() ? `<span class="adm-inline-actions">
                <button class="adm-mini-btn" type="button" data-adm-edit="${esc(it.id)}" title="ویرایش">${ico("edit")}</button>
                <button class="adm-mini-btn danger" type="button" data-adm-del="${esc(it.id)}" title="حذف">${ico("trash")}</button>
              </span>` : ""}
            </div>
          </div>`;
      }).join("")}</div>`;

      listEl.querySelectorAll("[data-open-id]").forEach((a) => a.addEventListener("click", (ev) => {
        const it = itemMap.get(a.dataset.openId);
        if (!it) return;
        ev.preventDefault();
        openUnifiedExercise(it);
      }));
      listEl.querySelectorAll("[data-bm]").forEach((btn) => btn.addEventListener("click", (ev) => {
        ev.preventDefault();
        const on = store.toggleBookmark(btn.dataset.bm, btn.dataset.bmTitle);
        btn.classList.toggle("on", on);
        toast(on ? "ذخیره شد" : "از ذخیره‌ها حذف شد", "", "success", 1800);
        if (filter.status === "bookmarked" && !on) paint();
      }));
      listEl.querySelectorAll("[data-adm-edit]").forEach((btn) => btn.addEventListener("click", () => {
        const it = itemMap.get(btn.dataset.admEdit);
        if (it) editAnyExercise(it, () => renderProblems(query));
      }));
      listEl.querySelectorAll("[data-adm-del]").forEach((btn) => btn.addEventListener("click", () => {
        const it = itemMap.get(btn.dataset.admDel);
        if (it) deleteAnyExercise(it, () => renderProblems(query));
      }));
    }

    $("#p-search", view).addEventListener("input", debounce((e) => { filter.q = e.target.value; paint(); }, 150));
    $("#p-cat", view).addEventListener("change", (e) => { filter.chapter = e.target.value; paint(); });
    $("#p-diff", view).addEventListener("change", (e) => { filter.difficulty = e.target.value; paint(); });
    $$("[data-pstatus]", view).forEach((b) => b.addEventListener("click", () => {
      filter.status = b.dataset.pstatus;
      $$("[data-pstatus]", view).forEach((x) => x.classList.toggle("active", x === b));
      paint();
    }));
    $("#p-refresh", view).addEventListener("click", async () => { await refreshState(); renderProblems(query); toast("به‌روزرسانی شد", "", "success", 1800); });
    paint();
  }

  // =========================================================================
  // Page 8: Unified Gamified Dashboard (#/dashboard)
  // =========================================================================
  function renderDashboard() {
    setTitle("داشبورد من");
    if (isAdmin()) {
      view.innerHTML = `<div class="shell"><div class="card auth-required"><span class="feature-ico">${ico("settings")}</span><h2>حساب مدیر فعال است</h2><p>کاربر فعلی: <b dir="ltr">@${esc(appState.user.username)}</b>. می‌توانید از پنل مدیریت همه‌ی سؤالات را مدیریت کنید یا مستقیم از فصل‌ها و بانک تمرین‌ها هر سؤال را بررسی، ویرایش و حذف کنید.</p><div class="row"><a class="btn btn-primary" href="/admin">${ico("settings")} پنل مدیریت</a><a class="btn btn-outline" href="/#/problems">${ico("grid")} بانک تمرین‌ها</a></div></div></div>`;
      return;
    }

    const local = store.getData();
    const allEx = getAllUnifiedExercises();
    const solvedList = allEx.filter((x) => x.solved);
    const totalPts = solvedList.reduce((s, x) => s + (x.points || 15), 0);
    const lv = computeLevel(totalPts);
    const overallPct = allEx.length ? Math.round((solvedList.length * 1000) / allEx.length) / 10 : 0;
    const streak = store.computeStreak();

    const subs = local.submissions || [];
    const accSubs = subs.filter((s) => s.verdict === "accepted").length;
    const accRate = subs.length ? Math.round((accSubs / subs.length) * 100) : 0;

    const allMap = new Map(allEx.map((x) => [x.id, x]));
    const bmItems = (local.bookmarks || []).map((id) => allMap.get(id)).filter(Boolean);
    const recos = allEx.filter((x) => !x.solved).slice(0, 4);
    const flowEx = getChapterExercises("flowchart");
    const flowSolved = flowEx.filter((x) => x.solved).length;
    const flowPct = flowEx.length ? Math.round((flowSolved * 1000) / flowEx.length) / 10 : 0;
    const uname = appState.user?.username || "";

    view.innerHTML = `
      <div class="shell">
        <div class="page-head" style="padding-bottom:4px">
          <div class="crumbs"><a href="/#/">خانه</a>${ico("chevronLeft")}<span>داشبورد</span></div>
          <span class="eyebrow">${ico("dashboard")} پیشرفت من</span>
          <h1>داشبورد یادگیری</h1>
        </div>

        <div class="dash-hero" style="margin-top:18px">
          <span class="avatar" ${uname ? "" : 'style="background:linear-gradient(135deg,#64748b,#94a3b8)"'}>${esc(uname ? uname.slice(0, 1).toUpperCase() : "م")}</span>
          <div>
            <h1>سلام، ${esc(uname || "مهمان")}</h1>
            <p>${uname ? `@${esc(uname)} · سطح فعلی: <b>${esc(lv.name)}</b> · ${fa(solvedList.length)} از ${fa(allEx.length)} تمرین حل‌شده` : "الان در حالت مهمان هستی؛ برای ماندگاری پیشرفت روی حساب، ثبت‌نام کن."}</p>
            ${!uname ? `<div class="row" style="margin-top:10px"><button class="btn btn-primary btn-sm" type="button" id="dash-reg">${ico("user")} ساخت حساب دانشجو</button><button class="btn btn-outline btn-sm" type="button" id="dash-login">ورود</button></div>` : ""}
          </div>
          ${levelWidget(lv)}
        </div>

        <div class="stat-cards">
          <div class="card stat-card"><div class="s-top"><span class="s-ico">${ico("checkCircle")}</span><span class="s-label">حل‌شده</span></div><b>${fa(solvedList.length)} <small>از ${fa(allEx.length)}</small></b></div>
          <div class="card stat-card"><div class="s-top"><span class="s-ico">${ico("target")}</span><span class="s-label">درصد پیشرفت</span></div><b>${fa(overallPct)} <small>٪</small></b></div>
          <div class="card stat-card"><div class="s-top"><span class="s-ico">${ico("star")}</span><span class="s-label">امتیاز کل</span></div><b>${fa(totalPts)}</b></div>
          <div class="card stat-card"><div class="s-top"><span class="s-ico">${ico("flame")}</span><span class="s-label">روزهای پیوسته</span></div><b>${fa(streak)} <small>روز</small></b></div>
        </div>

        <div class="dash-grid">
          <div>
            <div class="card dash-card">
              <h3>${ico("chart")} پیشرفت فصل‌ها <span class="spacer"></span><a href="/#/path" style="font-size:.76rem;font-weight:600">مسیر کامل ${ico("chevronLeft")}</a></h3>
              ${EDU_CHAPTERS.map((ch) => {
                const pr = unifiedChapterProgress(ch.id);
                return `<div class="chapter-progress-row">
                  <span class="cpr-name"><a href="/#/chapter/${encodeURIComponent(ch.id)}">${esc(ch.title)}</a></span>
                  <div class="progress ${pr.percent >= 100 && pr.total ? "success" : ""}"><span style="width:${pr.percent}%"></span></div>
                  <small>${fa(pr.solved)}/${fa(pr.total)}</small>
                </div>`;
              }).join("")}
            </div>

            <div class="card dash-card">
              <h3>${ico("flow")} کارگاه فلوچارت <span class="spacer"></span><a href="/#/chapter/flowchart" style="font-size:.76rem;font-weight:600">همه‌ی تمرین‌ها ${ico("chevronLeft")}</a></h3>
              <div class="flow-dash-head">
                <div class="progress ${flowPct >= 100 ? "success" : ""}"><span style="width:${flowPct}%"></span></div>
                <small>${fa(flowSolved)} از ${fa(flowEx.length)} · ${fa(flowPct)}٪</small>
              </div>
              <div class="flow-mini-list">
                ${flowEx.slice(0, 5).map((fl) => `
                  <a class="flow-mini ${fl.solved ? "solved" : ""}" href="#" data-dash-open="${esc(fl.id)}">
                    <span class="fm-state">${ico(fl.solved ? "checkCircle" : "circle")}</span>
                    <span class="fm-main"><b>${esc(fl.title)}</b><small>${fa(fl.points)} امتیاز</small></span>
                    <span class="fm-score">${diffBadge(fl.difficulty)}</span>
                  </a>`).join("")}
              </div>
            </div>

            <div class="card dash-card">
              <h3>${ico("sparkles")} پیشنهاد بعدی</h3>
              ${recos.length ? `<div class="reco-grid">${recos.map((r) => `<a class="reco-card" href="#" data-dash-open="${esc(r.id)}"><b>${esc(r.title)}</b><small>${esc(r.chapterTitle)} · ${fa(r.points)} امتیاز</small></a>`).join("")}</div>` : '<p class="dim" style="margin:0">همه‌ی تمرین‌ها حل شده‌اند!</p>'}
            </div>
          </div>

          <div>
            <div class="card dash-card">
              <h3>${ico("award")} کارنامه</h3>
              <div class="chapter-progress-row" style="grid-template-columns:1fr auto"><span class="cpr-name">تمرین‌های حل‌شده</span><b class="tnum">${fa(solvedList.length)} / ${fa(allEx.length)}</b></div>
              <div class="chapter-progress-row" style="grid-template-columns:1fr auto"><span class="cpr-name">نرخ موفقیت ارسال‌ها</span><b class="tnum" style="color:var(--success)">${fa(accRate)}٪</b></div>
              <div class="chapter-progress-row" style="grid-template-columns:1fr auto"><span class="cpr-name">تمرین‌های ذخیره‌شده</span><b class="tnum">${fa(bmItems.length)}</b></div>
              <div class="progress" style="margin-top:10px"><span style="width:${overallPct}%"></span></div>
            </div>

            <div class="card dash-card">
              <h3>${ico("bookmark")} ذخیره‌شده‌ها</h3>
              ${bmItems.length ? bmItems.slice(0, 10).map((b) => `<div class="bookmark-mini">${ico("bookmark")}<a href="#" data-dash-open="${esc(b.id)}">${esc(b.title)}</a>${diffBadge(b.difficulty)}</div>`).join("") : '<p class="dim" style="font-size:.82rem;margin:0">هنوز تمرینی ذخیره نکرده‌ای.</p>'}
            </div>

            <div class="card dash-card">
              <h3>${ico("history")} فعالیت اخیر</h3>
              ${(local.activity || []).length ? `<div class="timeline-list">${local.activity.slice(0, 10).map((a) => `
                <div class="tl-item">
                  <span class="tl-ico ${a.kind === "solved" || a.kind === "review" ? "solved" : a.kind === "attempt" ? "attempt" : ""}">${ico(a.kind === "solved" ? "check" : a.kind === "bookmark" ? "bookmark" : "info")}</span>
                  <div class="tl-main"><b>${esc(a.detail || a.kind)}</b></div>
                  <span class="tl-time">${relativeTime(a.created_at)}</span>
                </div>`).join("")}</div>` : '<p class="dim" style="font-size:.82rem;margin:0">فعالیتی ثبت نشده است.</p>'}
            </div>
          </div>
        </div>
      </div>`;

    $("#dash-login", view)?.addEventListener("click", () => openStudentAuthModal({ mode: "login" }));
    $("#dash-reg", view)?.addEventListener("click", () => openStudentAuthModal({ mode: "register" }));
    view.querySelectorAll("[data-dash-open]").forEach((a) => a.addEventListener("click", (ev) => {
      ev.preventDefault();
      const it = allMap.get(a.dataset.dashOpen);
      if (it) openUnifiedExercise(it);
    }));
  }

  // =========================================================================
  // Page 9: About Page (#/about)
  // =========================================================================
  const FAQ_ITEMS = [
    { q: "آیا برای اجرای کد باید چیزی نصب کنم؟", a: "نه. کد C++ در مرورگر با JSCPP (و در صورت تنظیم مدیر، با کامپایلر آنلاین Judge0) اجرا می‌شود. برای اجرای Python نیز کافی است پوشه‌ی Codino/vendor/skulpt داخل Codino/js/skulpt قرار گیرد." },
    { q: "سؤال‌های جدید چطور به فصل‌ها اضافه می‌شوند؟", a: "مدیر در پنل مدیریت با کمک هوش مصنوعی یا به صورت دستی سؤال می‌سازد و پس از بررسی و انتشار، آن سؤال دقیقاً داخل فصل مربوطه و در کنار سایر تمرین‌ها بر اساس سطح دشواری نمایش داده می‌شود." },
    { q: "داوری فلوچارت چطور کار می‌کند؟", a: "فلوچارت شما هم از نظر ساختار استاندارد و هم روی آزمون‌های ورودی/خروجی به‌صورت خودکار بررسی و داوری می‌شود." },
    { q: "چطور پیشرفتم ذخیره می‌شود؟", a: "با ساخت حساب دانشجو، تمرین‌های حل‌شده در کارنامه‌ی شما ثبت می‌شوند و از بخش داشبورد می‌توانید روند یادگیری خود را دنبال کنید." },
  ];

  function renderAbout() {
    setTitle("درباره ما");
    view.innerHTML = `
      <div class="shell">
        <div class="page-head">
          <div class="crumbs"><a href="/#/">خانه</a>${ico("chevronLeft")}<span>درباره ما</span></div>
          <span class="eyebrow">${ico("compass")} درباره‌ی ما</span>
          <h1>یک سایت جامع برنامه‌نویسی، متناسب با نیاز دانشجو</h1>
          <p>Codino ترکیبی یکپارچه از مسیر یادگیری ۱۱ فصلی (درس‌نامه‌ی فارسی، مثال‌های Python/C++، کارگاه فلوچارت و ویرایشگر پیشرفته) همراه با تولید سؤال هوشمند و داوری خودکار است.</p>
        </div>

        <div class="card dash-card about-flow-card">
          <div class="about-flow-head">
            <div><h3>${ico("route")} روند کار Codino</h3><p>مدیر در پنل مدیریت سؤال‌های جدید می‌سازد و منتشر می‌کند تا مستقیم در کنار تمرین‌های همان فصل قرار گیرند؛ دانشجو درس‌نامه می‌خواند و در کارگاه فلوچارت و C++ تمرین حل می‌کند.</p></div>
            <span class="about-flow-badge">${ico("sparkles")} یکپارچه با هوش مصنوعی</span>
          </div>
          <div class="steps about-flow-steps">
            <div class="card step"><h3>تنظیم سرویس AI</h3><p>مدیر پروفایل مدل هوش مصنوعی و در صورت نیاز پراکسی را در پنل مدیریت ثبت می‌کند.</p></div>
            <div class="card step"><h3>تولید سؤال با آزمون</h3><p>سؤال‌ها همراه با آزمون‌های ورودی/خروجی ساخته شده و آماده بازبینی می‌شوند.</p></div>
            <div class="card step"><h3>بررسی و انتشار</h3><p>مدیر می‌تواند هر سؤال را تست، ویرایش، منتشر یا حذف کند.</p></div>
            <div class="card step"><h3>ادغام در فصل‌ها</h3><p>سؤال منتشرشده بدون جداسازی در کنار سایر تمرین‌های همان فصل بر اساس سطح نمایش داده می‌شود.</p></div>
            <div class="card step"><h3>حل و داوری خودکار</h3><p>دانشجو در کارگاه فلوچارت یا ویرایشگر کد پاسخ می‌دهد و بازخورد دقیق می‌گیرد.</p></div>
          </div>
        </div>

        <div class="dash-grid" style="margin-top:22px">
          <div>
            <div class="card dash-card">
              <h3>${ico("route")} فصل‌های آموزشی</h3>
              <div class="stack" style="gap:8px">
                ${EDU_CHAPTERS.map((ch) => `<a class="bookmark-mini" href="/#/chapter/${encodeURIComponent(ch.id)}" style="padding:10px 12px">
                  <span class="ch-ico" style="width:32px;height:32px;border-radius:9px">${chIco(ch)}</span>
                  <span style="flex:1"><b style="display:block;font-size:.88rem">${fa(ch.order)}. ${esc(ch.title)}</b><small style="color:var(--text-3);font-size:.74rem">${esc(ch.subtitle || "")}</small></span>
                </a>`).join("")}
              </div>
            </div>
          </div>
          <div>
            <div class="card dash-card">
              <h3>${ico("info")} پرسش‌های متداول</h3>
              ${FAQ_ITEMS.map((item, i) => `<details class="faq-item" ${i === 0 ? "open" : ""}><summary>${esc(item.q)}</summary><p>${esc(item.a)}</p></details>`).join("")}
            </div>
            <div class="cta-band" style="display:block">
              <h2 style="font-size:1.1rem">آماده‌ی شروع هستی؟</h2>
              <p style="margin-bottom:14px">از فصل اول شروع کن یا مستقیم سراغ بانک تمرین‌ها برو.</p>
              <div class="row"><a class="btn" href="/#/path">${ico("route")} مسیر یادگیری</a><a class="btn" href="/#/problems">${ico("grid")} بانک تمرین‌ها</a></div>
            </div>
          </div>
        </div>
      </div>`;
  }

  // =========================================================================
  // Page 10: Unified 5-Tab Admin Panel (/admin) — Manages ALL Questions (Server + Built-in)
  // =========================================================================
  function parseScalarToken(tok) {
    const trimmed = tok.trim();
    if (!trimmed) return null;
    if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
      if(trimmed.startsWith('"'))return JSON.parse(trimmed);
      return trimmed.slice(1, -1);
    }
    const normalized = trimmed
      .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
      .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632));
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(normalized)) {
      const n = Number(normalized);
      if (Number.isFinite(n)) return n;
    }
    return trimmed;
  }

  function parseScalarListInput(raw) {
    const text = String(raw || "").trim();
    if (!text) return [];
    if (text.startsWith("[")) {
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed)) throw new Error("قالب JSON باید آرایه باشد.");
      return parsed;
    }
    const matches = text.match(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,،]+/g) || [];
    return matches.map(parseScalarToken).filter((v) => v !== null);
  }

  function formatScalarListForEdit(arr) {
    if (!Array.isArray(arr)) return "";
    return arr.map(x=>typeof x==="string"&&(!x||/[\s,،"'\\[\]]/.test(x)||/^[+\-.0-9۰-۹٠-٩]/.test(x))?JSON.stringify(x):String(x)).join(" ");
  }

  function renderAdminLogin() {
    setTitle("ورود مدیر");
    view.innerHTML = `
      <div class="shell admin-gate-wrap">
        <div class="card admin-gate">
          <div class="admin-gate-icon">${ico("lock")}</div>
          <span class="eyebrow">${ico("shield")} احراز هویت سرور</span>
          <h1>ورود به پنل مدیریت Codino</h1>
          <p>برای مدیریت همه‌ی تمرین‌ها، تولید سؤال با هوش مصنوعی، کامپایلر C++ و کاربران، با حساب مدیر وارد شوید.</p>
          <form id="admin-login-form" novalidate>
            <label class="admin-field"><span>نام کاربری مدیر</span>
              <input class="input" name="login" dir="ltr" autocomplete="username" placeholder="narges-aliasghar" required autofocus>
            </label>
            <label class="admin-field"><span>رمز عبور مدیر</span>
              <input class="input" type="password" name="password" dir="ltr" autocomplete="current-password" placeholder="رمز عبور مدیر" required>
            </label>
            <p class="admin-gate-error" id="admin-login-err" hidden></p>
            <button class="btn btn-primary btn-block" type="submit" id="admin-login-btn">${ico("key")} ورود به پنل مدیریت</button>
          </form>
          <a class="admin-gate-back" href="/#/">بازگشت به صفحه‌ی اصلی</a>
        </div>
      </div>`;

    const form = $("#admin-login-form", view);
    const errEl = $("#admin-login-err", view);
    const btn = $("#admin-login-btn", view);
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      errEl.hidden = true;
      const login = form.login.value.trim();
      const password = form.password.value;
      if (!login || !password) { errEl.textContent = "نام کاربری و رمز عبور را وارد کنید."; errEl.hidden = false; return; }
      btn.classList.add("is-loading"); btn.disabled = true;
      try {
        await api("/api/auth/admin", { method: "POST", body: { login, password, email: "" } });
        await refreshState();
        toast("ورود موفق", "به پنل مدیریت خوش آمدید.", "success", 2600);
        await renderAdmin();
      } catch (err) {
        errEl.textContent = err.message; errEl.hidden = false;
        btn.classList.remove("is-loading"); btn.disabled = false;
      }
    });
  }

  async function loadAdminData() {
    const [data, settings] = await Promise.all([
      api("/api/admin"),
      api("/api/admin/settings"),
    ]);
    adminUi.data = data;
    adminUi.settings = settings;
    if (data.owner) {
      adminUi.compiler = await api("/api/admin/compiler").catch(() => ({ base: "", auth: "none", language: 54, has_token: false }));
    } else {
      adminUi.compiler = null;
    }
  }

  function getAllAdminManagedQuestions() {
    const cats = adminUi.data?.cats || [];
    const catMap = new Map(cats.map((c) => [c.id, c]));
    const serverRows = (adminUi.data?.items || []).map((it) => {
      const cat = catMap.get(it.category);
      const chId = serverCatToChapterId(it.category, cat?.name || "");
      return {
        id: it.id,
        kind: "server",
        title: it.title,
        chapter: chId,
        chapterTitle: EDU_CH_MAP.get(chId)?.title || cat?.name || it.category,
        category: it.category,
        difficulty: it.level || "easy",
        live: Boolean(it.live),
        casesCount: Array.isArray(it.cases) ? it.cases.length : 0,
        created: it.created || 0,
        raw: it,
      };
    });

    const eduFlowRows = getEduFlows({ includeHidden: true }).map((fl) => ({
      id: fl.id,
      kind: "edu_flow",
      title: fl.title,
      chapter: "flowchart",
      chapterTitle: EDU_CH_MAP.get("flowchart")?.title || "فلوچارت",
      category: chapterToServerCatId("flowchart"),
      difficulty: fl.difficulty || "easy",
      live: !fl._hidden,
      casesCount: fl.spec?.criteria?.length || 0,
      created: 0,
      points: fl.points || 20,
      raw: fl,
    }));

    const eduCodeRows = getEduProblems({ includeHidden: true }).map((pr) => ({
      id: pr.id,
      kind: "edu_code",
      title: pr.title,
      chapter: pr.chapter,
      chapterTitle: EDU_CH_MAP.get(pr.chapter)?.title || pr.chapter,
      category: chapterToServerCatId(pr.chapter),
      difficulty: pr.difficulty || "easy",
      live: !pr._hidden,
      casesCount: snapshot.counts?.[pr.id] || 0,
      created: 0,
      points: pr.points || 10,
      raw: pr,
    }));

    return [...serverRows, ...eduFlowRows, ...eduCodeRows];
  }

  async function renderAdmin() {
    setTitle("پنل مدیریت");
    if (!isAdmin()) { renderAdminLogin(); return; }
    view.innerHTML = `<div class="shell" style="padding-top:34px"><div class="skeleton" style="height:110px;border-radius:18px;margin-bottom:16px"></div><div class="skeleton" style="height:360px;border-radius:18px"></div></div>`;
    try {
      await loadAdminData();
    } catch (err) {
      if (err.status === 401 || err.status === 403) { await refreshState().catch(() => {}); renderAdminLogin(); return; }
      view.innerHTML = `<div class="shell"><div class="empty" style="margin-top:40px">${ico("warning")}<h3>پنل مدیریت بارگذاری نشد</h3><p>${esc(err.message)}</p><div class="row" style="justify-content:center;margin-top:14px"><button class="btn btn-primary" type="button" id="adm-retry">تلاش دوباره</button></div></div></div>`;
      $("#adm-retry", view)?.addEventListener("click", renderAdmin);
      return;
    }
    paintAdminShell();
  }

  function paintAdminShell() {
    const d = adminUi.data;
    const isOwner = Boolean(d.owner);
    if (!isOwner && adminUi.tab === "settings") adminUi.tab = "ai";

    const allQ = getAllAdminManagedQuestions();
    const totalQ = allQ.length;
    const liveQ = allQ.filter((x) => x.live).length;
    const draftQ = totalQ - liveQ;
    const studentsN = d.users.length;

    view.innerHTML = `
      <div class="shell admin-page">
        <div class="page-head" style="padding-bottom:4px">
          <div class="crumbs"><a href="/#/">خانه</a>${ico("chevronLeft")}<span>پنل مدیریت</span></div>
          <div class="admin-head-row">
            <div>
              <span class="eyebrow">${ico("settings")} ${isOwner ? "مدیر اصلی" : "مدیر همکار"} · <span dir="ltr">@${esc(appState.user?.username || "")}</span></span>
              <h1>پنل مدیریت Codino</h1>
              <p class="page-sub">تولید سؤال با هوش مصنوعی، بررسی و تست، افزودن یا حذف همه‌ی سؤالات فصل‌ها، مدیریت کاربران و تنظیمات.</p>
            </div>
            <div class="row">
              <button class="btn btn-sm btn-outline" id="adm-refresh" type="button">${ico("refresh")} تازه‌سازی</button>
              <button class="btn btn-sm btn-outline" id="adm-logout" type="button">${ico("logout")} خروج</button>
            </div>
          </div>
        </div>

        <div class="admin-stats">
          <div class="card admin-stat">${ico("layers")}<b>${fa(totalQ)}</b><span>کل سؤالات</span></div>
          <div class="card admin-stat">${ico("eye")}<b>${fa(liveQ)}</b><span>منتشرشده</span></div>
          <div class="card admin-stat">${ico("edit")}<b>${fa(draftQ)}</b><span>پیش‌نویس / مخفی</span></div>
          <div class="card admin-stat">${ico("users")}<b>${fa(studentsN)}</b><span>دانشجو</span></div>
        </div>

        <div class="admin-tabs" role="tablist">
          <button type="button" data-atab="ai" class="${adminUi.tab === "ai" ? "active" : ""}">${ico("sparkles")} تولید با هوش مصنوعی</button>
          <button type="button" data-atab="questions" class="${adminUi.tab === "questions" ? "active" : ""}">${ico("layers")} همه‌ی سؤالات (${fa(totalQ)})</button>
          <button type="button" data-atab="categories" class="${adminUi.tab === "categories" ? "active" : ""}">${ico("book")} دسته‌بندی‌ها (${fa(d.cats.length)})</button>
          <button type="button" data-atab="users" class="${adminUi.tab === "users" ? "active" : ""}">${ico("users")} کاربران و رمز</button>
          ${isOwner ? `<button type="button" data-atab="settings" class="${adminUi.tab === "settings" ? "active" : ""}">${ico("cpu")} تنظیمات AI و کامپایلر</button>` : ""}
        </div>

        <div id="adm-tab-body"></div>
      </div>`;

    $$("[data-atab]", view).forEach((btn) => btn.addEventListener("click", () => { adminUi.tab = btn.dataset.atab; paintAdminShell(); }));
    $("#adm-refresh", view).addEventListener("click", async () => { await refreshState(); await renderAdmin(); toast("به‌روزرسانی شد", "", "success", 1800); });
    $("#adm-logout", view).addEventListener("click", async () => {
      try { await store.pending; await api("/api/logout", { method: "POST", body: {} }); } catch(e) { toast("خروج ناموفق",e.message,"error");return; }
      await refreshState().catch(() => {});
      renderAdminLogin();
    });

    const body = $("#adm-tab-body", view);
    if (adminUi.tab === "ai") paintAdminAiTab(body);
    else if (adminUi.tab === "questions") paintAdminQuestionsTab(body, allQ);
    else if (adminUi.tab === "categories") paintAdminCategoriesTab(body);
    else if (adminUi.tab === "users") paintAdminUsersTab(body);
    else if (adminUi.tab === "settings" && isOwner) paintAdminSettingsTab(body);
  }

  function paintAdminAiTab(host) {
    const profiles = adminUi.settings?.profiles || [];
    const cats = adminUi.data.cats || [];
    const isOwner = Boolean(adminUi.data.owner);

    host.innerHTML = `
      <div class="ai-gen-layout">
        <form class="card ai-gen-form" id="adm-ai-form" novalidate>
          <div class="ai-gen-title">
            <span class="eyebrow">${ico("sparkles")} موتور تولید سؤال هوشمند</span>
            <h2>سؤال تازه بساز و مستقیم به فصل اضافه کن</h2>
            <p>سؤال‌های ساخته‌شده پس از تأیید و انتشار بدون هیچ جداسازی، مستقیم در کنار سایر تمرین‌های همان فصل و بر اساس سطح دشواری قرار می‌گیرند.</p>
          </div>

          ${!profiles.length ? `
            <div class="solution-warn">
              ${ico("warning")}
              <div>
                <b>هیچ پروفایل هوش مصنوعی ثبت نشده است.</b>
                <p>${isOwner ? "ابتدا در تب «تنظیمات AI و کامپایلر» یک سرویس OpenAI-compatible ذخیره کنید." : "از مدیر اصلی بخواهید یک پروفایل هوش مصنوعی ثبت کند."}</p>
                ${isOwner ? '<button class="btn btn-sm btn-primary" type="button" id="go-ai-settings" style="margin-top:8px">رفتن به تنظیمات AI</button>' : ""}
              </div>
            </div>` : ""}

          <div class="admin-form-grid">
            <label class="admin-field"><span>سرویس هوش مصنوعی (پروفایل)</span>
              <select class="input" name="profile" ${profiles.length ? "" : "disabled"}>
                ${profiles.map((pr) => `<option value="${esc(pr.id)}">${esc(pr.name)}${pr.model ? ` (${esc(pr.model)})` : ""}</option>`).join("")}
              </select>
            </label>
            <label class="admin-field"><span>فصل / دسته‌بندی مقصد</span>
              <select class="input" name="category">
                ${cats.map((c) => `<option value="${esc(c.id)}">${esc(c.name)} — ${c.mode === "flow" ? "فلوچارت" : "C++"}</option>`).join("")}
              </select>
            </label>
          </div>

          <label class="admin-field"><span>شرح موضوع و جزئیات سؤال‌ها</span>
            <textarea class="input" name="query" rows="5" minlength="3" maxlength="1600" required placeholder="مثلاً: ۲ سؤال آسان از مبحث فلوچارت بساز"></textarea>
          </label>

          <div class="admin-form-grid">
            <label class="admin-field"><span>تعداد سؤال (۱ تا ۸)</span>
              <input class="input" type="number" name="count" min="1" max="8" value="2">
            </label>
            <div style="display:flex;align-items:flex-end">
              <label class="sync-scenario-label" style="width:100%;margin:0 0 8px">
                <input type="checkbox" name="scenario">
                <div><b>حالت سناریومحور (داستانی)</b><small>برای هر تمرین یک داستان کوتاه واقعی اضافه می‌کند.</small></div>
              </label>
            </div>
          </div>

          <label class="sync-scenario-label">
            <input type="checkbox" name="auto_publish" checked>
            <div><b>انتشار خودکار در فصل پس از ساخت</b><small>اگر فعال باشد، سؤال‌های جدید بلافاصله در کنار سایر سؤال‌های همان فصل نمایش داده می‌شوند.</small></div>
          </label>

          <div class="ai-gen-actions">
            <button class="btn btn-primary" type="submit" id="adm-ai-submit" ${profiles.length ? "" : "disabled"}>${ico("sparkles")} شروع تولید سؤال</button>
            <span class="ai-gen-status" id="adm-ai-status"></span>
          </div>
          <div class="ai-gen-progress" id="adm-ai-progress" hidden><span class="spinner"></span><span id="adm-ai-progress-txt"></span></div>
          <div id="adm-ai-done" hidden style="margin-top:12px"></div>
        </form>

        <aside class="card ai-gen-aside">
          <h3>${ico("route")} روند یکپارچه‌ی افزودن سؤال</h3>
          <ol class="ai-steps">
            <li><div><b>تولید با آزمون</b><span>مدل هوش مصنوعی سؤال‌ها را همراه با ۵ تا ۱۲ آزمون ورودی/خروجی می‌سازد.</span></div></li>
            <li><div><b>ادغام در فصل</b><span>با انتشار، سؤال‌ها دقیقاً به لیست تمرین‌های همان فصل و با تمایز سطح دشواری اضافه می‌شوند.</span></div></li>
            <li><div><b>بررسی و ویرایش</b><span>در هر زمان می‌توانید روی سؤال کلیک کنید، تستش کنید، ویرایش یا حذف کنید.</span></div></li>
          </ol>
        </aside>
      </div>`;

    $("#go-ai-settings", host)?.addEventListener("click", () => { adminUi.tab = "settings"; paintAdminShell(); });

    const form = $("#adm-ai-form", host);
    const submitBtn = $("#adm-ai-submit", host);
    const statusEl = $("#adm-ai-status", host);
    const progWrap = $("#adm-ai-progress", host);
    const progTxt = $("#adm-ai-progress-txt", host);
    const doneWrap = $("#adm-ai-done", host);

    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      if (!profiles.length) return;
      const fd = new FormData(form);
      const profile = String(fd.get("profile") || "");
      const category = String(fd.get("category") || "");
      const query = String(fd.get("query") || "").trim();
      const count = Math.max(1, Math.min(8, Number(fd.get("count")) || 1));
      const scenario = Boolean(fd.get("scenario"));
      const autoPublish = Boolean(fd.get("auto_publish"));

      if (query.length < 3) { toast("توضیح کوتاه است", "حداقل ۳ کاراکتر وارد کنید.", "warn"); return; }

      
      submitBtn.classList.add("is-loading"); submitBtn.disabled = true;
      statusEl.textContent = ""; doneWrap.hidden = true; progWrap.hidden = false;
      progTxt.textContent = "در حال ثبت درخواست در صف سرور…";

      let elapsed = 0;
      const ticker = setInterval(() => {
        elapsed += 1;
        progTxt.textContent = `مدل هوش مصنوعی در حال تولید ${fa(count)} سؤال و آزمون‌هاست… (${fa(elapsed)} ثانیه)`;
      }, 1000);

      try {
        const { job, cached } = await api("/api/admin/ai/generate", {
          method: "POST",
          body: { profile, category, query, count, scenario },
        });
        let finalJob = null;
        for (let i = 0; i < 300; i += 1) {
          await sleep(1500);
          const st = await api(`/api/admin/jobs/${encodeURIComponent(job)}`);
          if (st.status !== "pending") { finalJob = st; break; }
        }
        clearInterval(ticker);
        if (!finalJob) throw new Error("زمان انتظار برای پاسخ سرور به پایان رسید.");
        if (finalJob.status === "failed") throw new Error(finalJob.detail || "تولید سؤال ناموفق بود.");

        await loadAdminData();
        const createdIds=finalJob.question_ids;
        if(!createdIds?.length)throw new Error("شناسه سؤال دریافت نشد.");
        if(createdIds.length<count)toast("تولید ناقص",fa(createdIds.length)+" سؤال معتبر ذخیره شد.","warn");
        let publishedNow = false;
        if (autoPublish && createdIds.length && !cached) {
          progTxt.textContent = "در حال انتشار سؤال‌های جدید در فصل…";
          await api("/api/admin/bulk", { method: "POST", body: { ids: createdIds, action: "publish", category } });
          await loadAdminData();
          await refreshState();
          publishedNow = true;
        }
        progWrap.hidden = true;

        if(cached){
          statusEl.textContent="درخواست تکراری بود. نتیجهٔ قبلی در فهرست سؤال‌هاست.";
          return;
        }
        const targetCh = serverCatToChapterId(category, getServerCatName(category));
        statusEl.className = "ai-gen-status ok";
        statusEl.textContent = publishedNow
          ? `${fa(createdIds.length || count)} سؤال ساخته و در فصل منتشر شد.`
          : `${fa(createdIds.length || count)} سؤال جدید به‌صورت پیش‌نویس ساخته شد.`;

        doneWrap.hidden = false;
        doneWrap.innerHTML = `<div class="sync-verdict ok">
          <span>${publishedNow ? "سؤال‌های جدید به فصل اضافه شدند!" : `${fa(createdIds.length || count)} پیش‌نویس جدید آماده بازبینی است.`}</span>
          ${!publishedNow && createdIds.length ? '<button class="btn btn-sm btn-primary" type="button" id="ai-pub-now">انتشار فوری همه در فصل</button>' : ""}
          <a class="btn btn-sm btn-outline" href="/#/chapter/${encodeURIComponent(targetCh)}">مشاهده در فصل</a>
          <button class="btn btn-sm btn-ghost" type="button" id="ai-go-list">مدیریت در فهرست سؤالات</button>
        </div>`;

        $("#ai-pub-now", doneWrap)?.addEventListener("click", async (e) => {
          e.currentTarget.disabled = true;
          try {
            await api("/api/admin/bulk", { method: "POST", body: { ids: createdIds, action: "publish", category } });
            await loadAdminData();
            await refreshState();
            toast("منتشر شد!", "سؤال‌ها به فصل اضافه شدند.", "success", 3200);
            paintAdminShell();
          } catch (err) { e.currentTarget.disabled = false; toast("خطا", err.message, "error"); }
        });
        $("#ai-go-list", doneWrap).addEventListener("click", () => {
          adminUi.qFilter = { q: "", chapter: targetCh, diff: "", status: "all" };
          adminUi.tab = "questions";
          paintAdminShell();
        });
        toast("تولید موفق!", publishedNow ? "سؤال‌ها به فصل اضافه شدند." : "پیش‌نویس‌ها ذخیره شدند.", "success", 4500);
        form.query.value = "";
      } catch (err) {
        clearInterval(ticker);
        progWrap.hidden = true;
        statusEl.className = "ai-gen-status err";
        statusEl.textContent = err.message;
        toast("تولید ناموفق بود", err.message, "error", 6000);
      } finally {
        submitBtn.classList.remove("is-loading");
        submitBtn.disabled = false;
      }
    });
  }

  function paintAdminQuestionsTab(host, allQuestions) {
    const cats = adminUi.data.cats || [];
    const f = adminUi.qFilter;
    const deletedDefaultCount = adminOverrides.deletedCount();
    const extraCats = cats.filter((c) => !EDU_CH_MAP.has(serverCatToChapterId(c.id, c.name)));
    const qMap = new Map(allQuestions.map((x) => [x.id, x]));

    host.innerHTML = `
      <div class="sync-bar">
        <div class="search-box" style="min-width:200px">
          ${ico("search")}
          <input id="aq-search" type="search" placeholder="جست‌وجو در عنوان همه‌ی سؤالات…" value="${esc(f.q)}">
        </div>
        <select class="select" id="aq-cat">
          <option value="">همه‌ی فصل‌ها</option>
          ${EDU_CHAPTERS.map((c) => `<option value="${esc(c.id)}" ${f.chapter === c.id ? "selected" : ""}>${fa(c.order)}. ${esc(c.title)}</option>`).join("")}
          ${extraCats.map((c) => `<option value="${esc(c.id)}" ${f.chapter === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}
        </select>
        <select class="select" id="aq-diff">
          <option value="">همه‌ی سطوح</option>
          <option value="easy" ${f.diff === "easy" ? "selected" : ""}>آسان</option>
          <option value="medium" ${f.diff === "medium" ? "selected" : ""}>متوسط</option>
          <option value="hard" ${f.diff === "hard" ? "selected" : ""}>سخت</option>
          <option value="advanced" ${f.diff === "advanced" ? "selected" : ""}>پیشرفته</option>
          <option value="final" ${f.diff === "final" ? "selected" : ""}>جامع</option>
        </select>
        <select class="select" id="aq-status">
          <option value="all" ${f.status === "all" ? "selected" : ""}>همه‌ی وضعیت‌ها</option>
          <option value="live" ${f.status === "live" ? "selected" : ""}>منتشرشده</option>
          <option value="draft" ${f.status === "draft" ? "selected" : ""}>پیش‌نویس / مخفی</option>
        </select>
        <button class="btn btn-primary btn-sm" type="button" id="aq-new" style="margin-inline-start:auto">${ico("plus")} افزودن سؤال جدید</button>
      </div>

      ${deletedDefaultCount ? `
        <div class="row" style="justify-content:flex-end;margin-bottom:10px">
          <button class="btn btn-sm btn-outline" type="button" id="aq-restore-defaults">${ico("refresh")} بازیابی ${fa(deletedDefaultCount)} سؤال پیش‌فرض حذف‌شده</button>
        </div>` : ""}

      <div class="sync-bulk-bar" id="aq-bulk-bar" hidden>
        <b id="aq-sel-count"></b>
        <select class="select" id="aq-bulk-cat" style="padding:6px 28px 6px 10px;font-size:.8rem">
          ${cats.map((c) => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join("")}
        </select>
        <button class="btn btn-sm btn-primary" type="button" data-bulk="publish">انتشار</button>
        <button class="btn btn-sm btn-outline" type="button" data-bulk="hide">مخفی‌سازی</button>
        <button class="btn btn-sm btn-danger" type="button" data-bulk="delete">حذف گروهی</button>
        <button class="btn btn-sm btn-ghost" type="button" id="aq-clear-sel">لغو انتخاب</button>
      </div>

      <div class="row" style="justify-content:space-between;margin-bottom:10px">
        <label class="row" style="gap:7px;font-size:.82rem;cursor:pointer">
          <input type="checkbox" id="aq-select-all" class="sync-q-check"> انتخاب همه‌ی موارد نمایش‌داده‌شده
        </label>
        <span class="dim" id="aq-count" style="font-size:.8rem"></span>
      </div>

      <div class="stack" id="aq-list"></div>`;

    $("#aq-restore-defaults", host)?.addEventListener("click", async () => {
      if (!await confirmDialog({ title: "بازیابی سؤالات پیش‌فرض", message: "همه‌ی سؤالات پیش‌فرض حذف‌شده دوباره برگردانده شوند؟", confirmText: "بازیابی" })) return;
      try {await adminOverrides.restoreDeleted();await refreshState();} catch(e){toast("خطا",e.message,"error");return;}
      paintAdminShell();
      toast("بازیابی شد", "", "success", 2400);
    });

    const listEl = $("#aq-list", host);
    const bulkBar = $("#aq-bulk-bar", host);
    const selCount = $("#aq-sel-count", host);
    const countEl = $("#aq-count", host);
    const selectAllCb = $("#aq-select-all", host);
    const bulkCatSel = $("#aq-bulk-cat", host);
    let filtered = [];

    function updateBulkBar() {
      const n = adminUi.selectedIds.size;
      bulkBar.hidden = n === 0;
      selCount.textContent = `${fa(n)} مورد انتخاب شده`;
      selectAllCb.checked = filtered.length > 0 && filtered.every((x) => adminUi.selectedIds.has(x.id));
    }

    function paintRows() {
      const q = f.q.trim().toLowerCase();
      filtered = allQuestions.filter((it) => {
        if (q && !`${it.title} ${it.chapterTitle} ${it.id}`.toLowerCase().includes(q)) return false;
        if (f.chapter && it.chapter !== f.chapter) return false;
        if (f.diff && it.difficulty !== f.diff) return false;
        if (f.status === "live" && !it.live) return false;
        if (f.status === "draft" && it.live) return false;
        return true;
      }).sort((a, b) => (DIFF_RANK[a.difficulty] ?? 9) - (DIFF_RANK[b.difficulty] ?? 9));

      countEl.textContent = `${fa(filtered.length)} سؤال`;
      if (!filtered.length) {
        listEl.innerHTML = `<div class="empty">${ico("layers")}<h3>سؤالی با این فیلتر پیدا نشد</h3></div>`;
        updateBulkBar();
        return;
      }

      listEl.innerHTML = filtered.map((it) => {
        const checked = adminUi.selectedIds.has(it.id);
        return `
          <div class="sync-q-row ${it.live ? "" : "draft"} ${checked ? "selected" : ""}">
            <input type="checkbox" class="sync-q-check" data-qcb="${esc(it.id)}" ${checked ? "checked" : ""}>
            <div class="sync-q-main">
              <div class="sync-q-title">${esc(it.title)}</div>
              <div class="sync-q-meta">
                <span class="badge ${it.live ? "badge-success" : "badge-warn"}">${it.live ? "منتشرشده" : "پیش‌نویس / مخفی"}</span>
                ${diffBadge(it.difficulty)}
                <span class="tag">${esc(it.chapterTitle)}</span>
                ${it.casesCount ? `<span class="tag">${fa(it.casesCount)} ${it.kind === "edu_flow" ? "معیار" : "آزمون"}</span>` : ""}
                ${it.created ? `<span class="dim" style="font-size:.72rem">${formatDate(it.created, true)}</span>` : ""}
              </div>
            </div>
            <div class="sync-q-actions">
              <button class="btn btn-sm btn-outline" type="button" data-qopen="${esc(it.id)}">${ico("eye")} بررسی و تست</button>
              <button class="btn btn-sm btn-outline" type="button" data-qedit="${esc(it.id)}">${ico("edit")} ویرایش</button>
              <button class="btn btn-sm ${it.live ? "btn-outline" : "btn-primary"}" type="button" data-qtoggle="${esc(it.id)}">
                ${it.live ? `${ico("eyeOff")} مخفی` : `${ico("check")} انتشار`}
              </button>
              <button class="btn btn-sm btn-ghost flow-danger" type="button" data-qdel="${esc(it.id)}" title="حذف">${ico("trash")}</button>
            </div>
          </div>`;
      }).join("");

      listEl.querySelectorAll("[data-qcb]").forEach((cb) => cb.addEventListener("change", () => {
        if (cb.checked) adminUi.selectedIds.add(cb.dataset.qcb);
        else adminUi.selectedIds.delete(cb.dataset.qcb);
        cb.closest(".sync-q-row").classList.toggle("selected", cb.checked);
        updateBulkBar();
      }));

      listEl.querySelectorAll("[data-qopen]").forEach((btn) => btn.addEventListener("click", () => {
        const it = qMap.get(btn.dataset.qopen);
        if (it) openUnifiedExercise(it);
      }));

      listEl.querySelectorAll("[data-qedit]").forEach((btn) => btn.addEventListener("click", () => {
        const it = qMap.get(btn.dataset.qedit);
        if (it) editAnyExercise(it, () => renderAdmin());
      }));

      listEl.querySelectorAll("[data-qtoggle]").forEach((btn) => btn.addEventListener("click", async () => {
        const it = qMap.get(btn.dataset.qtoggle);
        if (!it) return;
        btn.disabled = true;
        try {
          if (it.kind === "server") {
            await api("/api/admin/bulk", { method: "POST", body: { ids: [it.id], action: it.live ? "hide" : "publish", category: it.category } });
            await loadAdminData();
            await refreshState().catch(() => {});
          } else {
            await adminOverrides.setHidden([it.id], it.live);
          }
          paintAdminShell();
          toast(it.live ? "سؤال مخفی شد" : "سؤال منتشر شد", "", "success", 2200);
        } catch (err) { btn.disabled = false; toast("عملیات انجام نشد", err.message, "error"); }
      }));

      listEl.querySelectorAll("[data-qdel]").forEach((btn) => btn.addEventListener("click", () => {
        const it = qMap.get(btn.dataset.qdel);
        if (it) deleteAnyExercise(it, () => renderAdmin());
      }));

      updateBulkBar();
    }

    $("#aq-search", host).addEventListener("input", (e) => { f.q = e.target.value; paintRows(); });
    $("#aq-cat", host).addEventListener("change", (e) => { f.chapter = e.target.value; paintRows(); });
    $("#aq-diff", host).addEventListener("change", (e) => { f.diff = e.target.value; paintRows(); });
    $("#aq-status", host).addEventListener("change", (e) => { f.status = e.target.value; paintRows(); });
    $("#aq-new", host).addEventListener("click", () => openQuestionEditor("new", f.chapter ? chapterToServerCatId(f.chapter) : null, () => renderAdmin()));
    $("#aq-clear-sel", host).addEventListener("click", () => { adminUi.selectedIds.clear(); paintRows(); });
    selectAllCb.addEventListener("change", () => {
      if (selectAllCb.checked) filtered.forEach((x) => adminUi.selectedIds.add(x.id));
      else filtered.forEach((x) => adminUi.selectedIds.delete(x.id));
      paintRows();
    });

    host.querySelectorAll("[data-bulk]").forEach((btn) => btn.addEventListener("click", async () => {
      const action = btn.dataset.bulk;
      const ids = [...adminUi.selectedIds];
      if (!ids.length) return;
      if (action === "delete" && !await confirmDialog({ title: "حذف گروهی سؤالات", message: `${fa(ids.length)} سؤال انتخاب‌شده حذف شوند؟`, confirmText: "حذف قطعی", danger: true })) return;
      const srvIds = ids.filter((id) => qMap.get(id)?.kind === "server");
      const eduIds = ids.filter((id) => qMap.get(id)?.kind !== "server");
      try {
        if (srvIds.length) {
          await api("/api/admin/bulk", { method: "POST", body: { ids: srvIds, action, category: bulkCatSel.value || "" } });
          await loadAdminData();
          await refreshState().catch(() => {});
        }
        if (eduIds.length) {
          if (action === "delete") await adminOverrides.deleteIds(eduIds);
          else if (action === "hide") await adminOverrides.setHidden(eduIds, true);
          else if (action === "publish") await adminOverrides.setHidden(eduIds, false);
        }
        adminUi.selectedIds.clear();
        paintAdminShell();
        toast("عملیات گروهی انجام شد", "", "success", 2600);
      } catch (err) { toast("خطا", err.message, "error", 5000); }
    }));

    paintRows();
  }

  async function openQuestionEditor(id, defaultCatId = null, onSaved = null) {
    const isNew = id === "new";
    if (!adminUi.data) {
      try { adminUi.data = await api("/api/admin"); } catch (err) { toast("خطا", err.message, "error"); return; }
    }
    const cats = adminUi.data.cats || [];
    let item = {
      title: "", body: "", level: "easy", category: defaultCatId || cats[0]?.id || "c0",
      cases: [{ inputs: [2, 3], outputs: [5] }, { inputs: [0, 0], outputs: [0] }, { inputs: [-4, 10], outputs: [6] }],
    };
    if (!isNew) {
      try { item = await api(`/api/admin/question/${encodeURIComponent(id)}`); }
      catch (err) { toast("بارگذاری سؤال ممکن نشد", err.message, "error"); return; }
    }

    const m = openModal(`
      <h2>${ico("edit")} ${isNew ? "افزودن سؤال جدید" : "ویرایش سؤال"}</h2>
      <p class="modal-sub">سؤال جدید در پایگاه‌داده ذخیره و در صورت انتخاب، بلافاصله در فصل مربوطه منتشر می‌شود.</p>
      <div class="form-error" id="qe-err" hidden></div>
      <form id="qe-form" novalidate>
        <label class="admin-field"><span>عنوان سؤال</span><input class="input" name="title" maxlength="140" required value="${esc(item.title)}"></label>
        <div class="admin-form-grid">
          <label class="admin-field"><span>فصل / دسته‌بندی</span>
            <select class="input" name="category">${cats.map((c) => `<option value="${esc(c.id)}" ${item.category === c.id ? "selected" : ""}>${esc(c.name)} (${c.mode === "flow" ? "فلوچارت" : "C++"})</option>`).join("")}</select>
          </label>
          <label class="admin-field"><span>سطح دشواری</span>
            <select class="input" name="level">
              <option value="easy" ${item.level === "easy" ? "selected" : ""}>آسان</option>
              <option value="medium" ${item.level === "medium" ? "selected" : ""}>متوسط</option>
              <option value="hard" ${item.level === "hard" ? "selected" : ""}>سخت</option>
            </select>
          </label>
        </div>
        <label class="admin-field"><span>صورت مسئله</span><textarea class="input" name="body" rows="6" maxlength="6000" required>${esc(item.body)}</textarea></label>
        <div class="admin-section-head">
          <div><h3>آزمون‌ها (حداقل ۳ آزمون با ورودی متمایز)</h3><p>مقادیر را با فاصله جدا کنید (برای فلوچارت ورودی‌ها عدد باشند).</p></div>
          <button class="btn btn-sm btn-outline" type="button" id="qe-add-case">${ico("plus")} افزودن آزمون</button>
        </div>
        <div class="stack" id="qe-cases" style="max-height:240px;overflow:auto;padding:2px"></div>
        <label class="sync-scenario-label" style="margin-top:12px">
          <input type="checkbox" name="publish_now" ${isNew || item.live ? "checked" : ""}>
          <div><b>انتشار فوری در فصل پس از ذخیره</b><small>سؤال بلافاصله در کنار سایر تمرین‌های فصل نمایش داده شود.</small></div>
        </label>
        <div class="row" style="justify-content:flex-end;margin-top:14px">
          <button class="btn btn-outline" type="button" id="qe-cancel">انصراف</button>
          <button class="btn btn-primary" type="submit" id="qe-save">${isNew ? "افزودن سؤال" : "ذخیره تغییرات"}</button>
        </div>
      </form>`, { wide: true });

    const casesHost = $("#qe-cases", m.el);
    const errEl = $("#qe-err", m.el);
    const form = $("#qe-form", m.el);
    const saveBtn = $("#qe-save", m.el);

    function renumberCases() {
      Array.from(casesHost.children).forEach((el, idx) => { const b = $(".sync-case-idx", el); if (b) b.textContent = fa(idx + 1); });
    }
    function addCaseRow(inp = "", out = "") {
      const row = document.createElement("div");
      row.className = "sync-case-row";
      row.innerHTML = `<span class="sync-case-idx"></span>
        <label>ورودی‌ها (inputs)<input class="input" data-ci value="${esc(inp)}" placeholder="2 3"></label>
        <label>خروجی‌ها (outputs)<input class="input" data-co value="${esc(out)}" placeholder="5"></label>
        <button class="icon-btn crit-remove" type="button" title="حذف آزمون" style="margin-top:20px">${ico("trash")}</button>`;
      $(".crit-remove", row).addEventListener("click", () => {
        if (casesHost.children.length <= 3) { toast("توجه", "حداقل ۳ آزمون لازم است.", "warn", 2400); return; }
        row.remove(); renumberCases();
      });
      casesHost.appendChild(row);
      renumberCases();
    }
    (item.cases || []).forEach((c) => addCaseRow(formatScalarListForEdit(c.inputs), formatScalarListForEdit(c.outputs)));
    while (casesHost.children.length < 3) addCaseRow("", "");

    $("#qe-add-case", m.el).addEventListener("click", () => {
      if (casesHost.children.length >= 20) { toast("حداکثر ۲۰ آزمون مجاز است", "", "warn"); return; }
      addCaseRow("", "");
    });
    $("#qe-cancel", m.el).addEventListener("click", m.close);

    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      errEl.hidden = true;
      const fd = new FormData(form);
      const category = String(fd.get("category") || "");
      const publishNow = Boolean(fd.get("publish_now"));
      let cases;
      try {
        cases = Array.from(casesHost.children).map((row, idx) => {
          const inputs = parseScalarListInput($("[data-ci]", row).value);
          const outputs = parseScalarListInput($("[data-co]", row).value);
          if (!outputs.length) throw new Error(`آزمون ${fa(idx + 1)} حداقل یک خروجی نیاز دارد.`);
          return { inputs, outputs };
        });
      } catch (err) { errEl.textContent = err.message; errEl.hidden = false; return; }

      
      saveBtn.classList.add("is-loading"); saveBtn.disabled = true;
      try {
        const saved=await api(`/api/admin/question/${encodeURIComponent(id)}`, {
          headers:isNew?{}:{"If-Match":String(item.version)},
          method: "POST",
          body: { title: String(fd.get("title") || "").trim(), body: String(fd.get("body") || "").trim(), level: String(fd.get("level") || "easy"), category, cases },
        });
        await loadAdminData();
        if (publishNow) {
          const targetId=saved.id;
          if (targetId) {
            await api("/api/admin/bulk", { method: "POST", body: { ids: [targetId], action: "publish", category } });
            await loadAdminData();
          }
        } else if(item.live){
          await api("/api/admin/bulk",{method:"POST",body:{ids:[saved.id],action:"hide"}});
          await loadAdminData();
        }
        await refreshState();
        m.close();
        toast("ذخیره شد", publishNow ? "سؤال در فصل منتشر شد." : "تغییرات ذخیره شد.", "success", 2800);
        if (onSaved) onSaved();
        else paintAdminShell();
      } catch (err) {
        errEl.textContent = err.message; errEl.hidden = false;
        saveBtn.classList.remove("is-loading"); saveBtn.disabled = false;
      }
    });
  }

  function paintAdminCategoriesTab(host) {
    const cats = adminUi.data.cats || [];
    const counts = new Map();
    (adminUi.data.items || []).forEach((it) => counts.set(it.category, (counts.get(it.category) || 0) + 1));

    host.innerHTML = `
      <div class="sync-grid-2">
        <div class="card card-pad">
          <h3>${ico("plus")} ایجاد دسته‌بندی جدید</h3>
          <p class="dim" style="font-size:.8rem">اگر نام دسته شامل «فلوچارت» یا «flowchart» باشد نوع آن فلوچارت و در غیر این صورت C++ خواهد بود.</p>
          <form id="ac-new-form" class="row" style="margin-top:10px">
            <input class="input" name="name" maxlength="64" required placeholder="نام دسته‌بندی جدید…" style="flex:1">
            <button class="btn btn-primary" type="submit">افزودن</button>
          </form>
        </div>
        <div class="card card-pad">
          <h3>${ico("book")} فهرست دسته‌بندی‌ها</h3>
          <div class="stack" style="margin-top:10px">
            ${cats.map((c) => `
              <div class="sync-q-row" style="grid-template-columns:1fr auto">
                <div><b>${esc(c.name)}</b>
                  <div class="sync-q-meta" style="margin-top:4px">
                    <span class="badge ${c.mode === "flow" ? "badge-brand" : ""}">${c.mode === "flow" ? "فلوچارت" : "C++"}</span>
                    <span class="tag">${fa(counts.get(c.id) || 0)} سؤال</span>
                    <code style="font-size:.7rem">${esc(c.id)}</code>
                  </div>
                </div>
                <div class="sync-q-actions">
                  <button class="btn btn-sm btn-outline" type="button" data-cat-rename="${esc(c.id)}">تغییر نام</button>
                  <button class="btn btn-sm btn-ghost flow-danger" type="button" data-cat-del="${esc(c.id)}">حذف</button>
                </div>
              </div>`).join("")}
          </div>
        </div>
      </div>`;

    $("#ac-new-form", host).addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const name = ev.currentTarget.name.value.trim();
      if (!name) return;
      try { await api("/api/admin/category/new", { method: "POST", body: { name } }); await loadAdminData(); paintAdminShell(); toast("دسته اضافه شد", "", "success", 2400); }
      catch (err) { toast("خطا", err.message, "error"); }
    });
    host.querySelectorAll("[data-cat-rename]").forEach((btn) => btn.addEventListener("click", async () => {
      const cat = cats.find((x) => x.id === btn.dataset.catRename);
      if (!cat) return;
      const nextName = prompt("نام جدید دسته‌بندی:", cat.name);
      if (!nextName || nextName.trim() === cat.name) return;
      try { await api(`/api/admin/category/${encodeURIComponent(cat.id)}`, { method: "POST", body: { name: nextName.trim() } }); await loadAdminData(); await refreshState().catch(() => {}); paintAdminShell(); toast("تغییر نام انجام شد", "", "success", 2400); }
      catch (err) { toast("تغییر نام انجام نشد", err.message, "error"); }
    }));
    host.querySelectorAll("[data-cat-del]").forEach((btn) => btn.addEventListener("click", async () => {
      const cat = cats.find((x) => x.id === btn.dataset.catDel);
      if (!cat || !await confirmDialog({ title: "حذف دسته‌بندی", message: `دسته‌ی «${cat.name}» حذف شود؟`, confirmText: "حذف", danger: true })) return;
      try { await api(`/api/admin/category/${encodeURIComponent(cat.id)}`, { method: "DELETE" }); await loadAdminData(); paintAdminShell(); toast("دسته حذف شد", "", "success", 2400); }
      catch (err) { toast("حذف نشد", err.message, "error", 4800); }
    }));
  }

  function paintAdminUsersTab(host) {
    const users = adminUi.data.users || [];
    const managers = adminUi.data.managers || [];
    const isOwner = Boolean(adminUi.data.owner);

    host.innerHTML = `
      <div class="stack">
        <div class="card card-pad">
          <h3>${ico("users")} دانشجویان ثبت‌نام‌شده (${fa(users.length)})</h3>
          ${users.length ? `<div class="table-wrap"><table class="data-table">
            <thead><tr><th>نام کاربری</th><th>ایمیل</th><th>وضعیت</th><th>حل‌شده</th><th>عملیات</th></tr></thead>
            <tbody>${users.map((u) => `<tr>
              <td dir="ltr"><b>${esc(u.username)}</b></td>
              <td dir="ltr" class="dim">${esc(u.email || "—")}</td>
              <td><span class="badge ${u.active ? "badge-success" : "badge-danger"}">${u.active ? "فعال" : "غیرفعال"}</span></td>
              <td class="tnum">${fa(u.done)}</td>
              <td><div class="row" style="gap:6px">
                <button class="btn btn-sm btn-outline" type="button" data-uact="toggle" data-uid="${esc(u.id)}">${u.active ? "غیرفعال" : "فعال"}</button>
                <button class="btn btn-sm btn-outline" type="button" data-uact="reset" data-uid="${esc(u.id)}">ریست پیشرفت</button>
                <button class="btn btn-sm btn-ghost flow-danger" type="button" data-uact="delete" data-uid="${esc(u.id)}">حذف</button>
              </div></td>
            </tr>`).join("")}</tbody>
          </table></div>` : '<p class="dim" style="margin:8px 0 0">هنوز دانشجویی ثبت‌نام نکرده است.</p>'}
        </div>

        <div class="sync-grid-2">
          ${isOwner ? `<div class="card card-pad">
            <h3>${ico("shield")} مدیران همکار</h3>
            <form id="am-add-mgr" class="stack" style="margin:10px 0 14px">
              <input class="input" name="login" dir="ltr" placeholder="نام کاربری انگلیسی (۳ تا ۳۰ کاراکتر)" required>
              <input class="input" name="password" type="password" dir="ltr" placeholder="رمز قوی حداقل ۱۲ کاراکتر" required>
              <button class="btn btn-primary btn-sm" type="submit">${ico("plus")} افزودن مدیر همکار</button>
            </form>
            <div class="stack">
              ${managers.length ? managers.map((m) => `<div class="sync-q-row" style="grid-template-columns:1fr auto">
                <div><b dir="ltr">${esc(m.username)}</b><span class="badge ${m.active ? "badge-success" : "badge-danger"}" style="margin-inline-start:8px">${m.active ? "فعال" : "غیرفعال"}</span></div>
                <div class="row" style="gap:6px">
                  <button class="btn btn-sm btn-outline" type="button" data-mact="toggle" data-mid="${esc(m.id)}">${m.active ? "غیرفعال" : "فعال"}</button>
                  <button class="btn btn-sm btn-ghost flow-danger" type="button" data-mact="delete" data-mid="${esc(m.id)}">حذف</button>
                </div>
              </div>`).join("") : '<p class="dim" style="margin:0;font-size:.82rem">مدیر همکاری تعریف نشده است.</p>'}
            </div>
          </div>` : ""}

          <div class="card card-pad">
            <h3>${ico("key")} تغییر رمز عبور مدیر فعلی</h3>
            <p class="dim" style="font-size:.8rem">رمز جدید باید حداقل ۱۲ کاراکتر و قوی باشد. پس از تغییر، نشست فعلی بسته می‌شود.</p>
            <form id="am-pwd-form" class="stack" style="margin-top:10px">
              <input class="input" type="password" name="current" dir="ltr" placeholder="رمز عبور فعلی" required>
              <input class="input" type="password" name="next" dir="ltr" placeholder="رمز عبور جدید (حداقل ۱۲ کاراکتر)" minlength="12" required>
              <button class="btn btn-primary btn-sm" type="submit">تغییر رمز عبور</button>
            </form>
          </div>
        </div>
      </div>`;

    host.querySelectorAll("[data-uact]").forEach((btn) => btn.addEventListener("click", async () => {
      const uid = btn.dataset.uid, act = btn.dataset.uact;
      if ((act === "delete" || act === "reset") && !await confirmDialog({ title: act === "delete" ? "حذف دانشجو" : "ریست پیشرفت", message: act === "delete" ? "حساب دانشجو حذف شود؟" : "پیشرفت دانشجو پاک شود؟", confirmText: "تأیید", danger: act === "delete" })) return;
      try { await api(`/api/admin/user/${encodeURIComponent(uid)}/${act}`, { method: "POST", body: {} }); await loadAdminData(); paintAdminShell(); toast("انجام شد", "", "success", 2200); }
      catch (err) { toast("خطا", err.message, "error"); }
    }));
    $("#am-add-mgr", host)?.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      try { await api("/api/admin/managers", { method: "POST", body: { login: f.login.value.trim(), password: f.password.value, email: "" } }); await loadAdminData(); paintAdminShell(); toast("مدیر همکار اضافه شد", "", "success", 2600); }
      catch (err) { toast("خطا", err.message, "error", 4800); }
    });
    host.querySelectorAll("[data-mact]").forEach((btn) => btn.addEventListener("click", async () => {
      const mid = btn.dataset.mid, act = btn.dataset.mact;
      if (act === "delete" && !await confirmDialog({ title: "حذف مدیر همکار", message: "این حساب مدیر حذف شود؟", confirmText: "حذف", danger: true })) return;
      try { await api(`/api/admin/managers/${encodeURIComponent(mid)}/${act}`, { method: "POST", body: {} }); await loadAdminData(); paintAdminShell(); toast("انجام شد", "", "success", 2200); }
      catch (err) { toast("خطا", err.message, "error"); }
    }));
    $("#am-pwd-form", host).addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const f = ev.currentTarget;
      try { await api("/api/admin/password", { method: "POST", body: { current: f.current.value, new: f.next.value } }); toast("رمز عبور تغییر یافت", "با رمز جدید وارد شوید.", "success", 4000); await refreshState().catch(() => {}); renderAdminLogin(); }
      catch (err) { toast("تغییر رمز انجام نشد", err.message, "error", 4800); }
    });
  }

  function paintAdminSettingsTab(host) {
    const profiles = (adminUi.settings?.profiles || []).map((p) => ({ ...p, key: "" }));
    const hasProxy = Boolean(adminUi.settings?.has_proxy);
    const comp = adminUi.compiler || { base: "", auth: "none", language: 54, has_token: false };
    const firstCat = adminUi.data.cats?.[0]?.id || "c0";

    host.innerHTML = `
      <div class="stack">
        <div class="card card-pad">
          <div class="admin-section-head" style="margin-top:0">
            <div><h3>${ico("sparkles")} پروفایل‌های هوش مصنوعی (OpenAI-Compatible)</h3><p>نشانی پایه باید HTTPS عمومی باشد (مثل <code dir="ltr">https://openrouter.ai/api/v1</code> یا <code dir="ltr">https://api.openai.com/v1</code>).</p></div>
            <button class="btn btn-sm btn-outline" type="button" id="as-add-prof">${ico("plus")} افزودن سرویس</button>
          </div>
          <div class="stack" id="as-profiles"></div>
          <div class="admin-form-grid" style="margin-top:14px">
            <label class="admin-field"><span>پراکسی اختیاری (PROXY_URL)</span><input class="input" id="as-proxy" dir="ltr" placeholder="${hasProxy ? "پراکسی ذخیره شده (برای تغییر مقدار جدید بنویسید)" : "http://127.0.0.1:10808"}"></label>
            <div style="display:flex;align-items:center;padding-top:14px"><label class="admin-switch"><input type="checkbox" id="as-clear-proxy"><span></span> حذف پراکسی ذخیره‌شده</label></div>
          </div>
          <div class="row" style="margin-top:12px">
            <button class="btn btn-primary" type="button" id="as-save-ai">ذخیره‌ی تنظیمات هوش مصنوعی</button>
            <span class="dim" style="font-size:.78rem">${hasProxy ? "پراکسی فعال است" : "بدون پراکسی"}</span>
          </div>
        </div>

        <div class="card card-pad">
          <div class="admin-section-head" style="margin-top:0">
            <div><h3>${ico("terminal")} کامپایلر آنلاین C++ (Judge0 CE)</h3><p>در صورت تنظیم، کدهای C++ دانشجویان روی سرور Judge0 داوری می‌شوند.</p></div>
            <span class="sync-status-pill ${comp.base ? "ok" : "warn"}">${comp.base ? "تنظیم شده" : "تنظیم نشده (اجرای محلی)"}</span>
          </div>
          <form id="as-comp-form" class="stack" novalidate>
            <div class="admin-form-grid">
              <label class="admin-field"><span>نشانی پایه‌ی HTTPS کامپایلر</span><input class="input" name="base" dir="ltr" value="${esc(comp.base || "")}" placeholder="https://judge0-ce.p.rapidapi.com"></label>
              <label class="admin-field"><span>شناسه زبان C++ (language_id)</span><input class="input" type="number" name="language" min="1" max="100000" value="${Number(comp.language) || 54}"></label>
            </div>
            <div class="admin-form-grid">
              <label class="admin-field"><span>روش احراز هویت</span>
                <select class="input" name="auth">
                  <option value="none" ${comp.auth === "none" ? "selected" : ""}>بدون کلید (none)</option>
                  <option value="token" ${comp.auth === "token" ? "selected" : ""}>هدر X-Auth-Token</option>
                  <option value="rapid" ${comp.auth === "rapid" ? "selected" : ""}>RapidAPI Key</option>
                </select>
              </label>
              <label class="admin-field"><span>کلید دسترسی</span><input class="input" type="password" name="token" dir="ltr" autocomplete="off" placeholder="${comp.has_token ? "کلید ذخیره شده (برای حفظ آن خالی بگذارید)" : "کلید سرویس"}"></label>
            </div>
            <div class="row">
              <button class="btn btn-primary" type="submit" id="as-comp-save">ذخیره‌ی تنظیمات کامپایلر</button>
              <button class="btn btn-outline" type="button" id="as-comp-test" ${comp.base ? "" : "disabled"}>${ico("zap")} تست کامپایلر</button>
              <button class="btn btn-ghost flow-danger" type="button" id="as-comp-clear" ${comp.base ? "" : "disabled"}>پاک کردن تنظیمات کامپایلر</button>
            </div>
          </form>
        </div>
      </div>`;

    const profHost = $("#as-profiles", host);
    function drawProfiles() {
      if (!profiles.length) { profHost.innerHTML = '<p class="dim" style="font-size:.84rem;margin:6px 0">هنوز سرویسی اضافه نشده است.</p>'; return; }
      profHost.innerHTML = profiles.map((pr, idx) => `
        <div class="sync-profile-card" data-pidx="${idx}">
          <div class="row" style="justify-content:space-between">
            <b>سرویس ${fa(idx + 1)}${pr.id ? ' <span class="badge badge-success">ذخیره‌شده</span>' : ' <span class="badge badge-warn">جدید</span>'}</b>
            <div class="row" style="gap:6px">
              ${pr.id ? `<button class="btn btn-sm btn-outline" type="button" data-ptest="${esc(pr.id)}">${ico("zap")} تست اتصال</button>` : ""}
              <button class="btn btn-sm btn-ghost flow-danger" type="button" data-pdel="${idx}">${ico("trash")} حذف</button>
            </div>
          </div>
          <div class="sync-profile-grid">
            <label class="admin-field" style="margin:0"><span>نام نمایشی</span><input class="input" data-pf="name" value="${esc(pr.name)}" placeholder="مثلاً OpenRouter"></label>
            <label class="admin-field" style="margin:0"><span>نام مدل</span><input class="input" data-pf="model" dir="ltr" value="${esc(pr.model)}" placeholder="gpt-4o-mini"></label>
            <label class="admin-field" style="margin:0"><span>نشانی پایه‌ی HTTPS</span><input class="input" data-pf="base" dir="ltr" value="${esc(pr.base)}" placeholder="https://api.openai.com/v1"></label>
            <label class="admin-field" style="margin:0"><span>کلید API</span><input class="input" type="password" data-pf="key" dir="ltr" autocomplete="off" value="${esc(pr.key || "")}" placeholder="${pr.id ? "برای حفظ کلید قبلی خالی بگذارید" : "sk-..."}"></label>
          </div>
        </div>`).join("");

      profHost.querySelectorAll("[data-pidx]").forEach((card) => {
        const idx = Number(card.dataset.pidx);
        card.querySelectorAll("[data-pf]").forEach((inp) => inp.addEventListener("input", () => { profiles[idx][inp.dataset.pf] = inp.value; }));
      });
      profHost.querySelectorAll("[data-pdel]").forEach((btn) => btn.addEventListener("click", () => { profiles.splice(Number(btn.dataset.pdel), 1); drawProfiles(); }));
      profHost.querySelectorAll("[data-ptest]").forEach((btn) => btn.addEventListener("click", async () => {
        btn.classList.add("is-loading"); btn.disabled = true;
        try {
          await api("/api/admin/ai/test", { method: "POST", body: { profile: btn.dataset.ptest, query: "test connection", category: firstCat, count: 1, scenario: false } });
          toast("اتصال برقرار است", "سرویس هوش مصنوعی با موفقیت پاسخ داد.", "success", 3600);
        } catch (err) { toast("تست اتصال ناموفق بود", err.message, "error", 5500); }
        finally { btn.classList.remove("is-loading"); btn.disabled = false; }
      }));
    }
    drawProfiles();

    $("#as-add-prof", host).addEventListener("click", () => { profiles.push({ id: "", name: "", base: "https://api.openai.com/v1", model: "", key: "" }); drawProfiles(); });
    $("#as-save-ai", host).addEventListener("click", async (ev) => {
      const btn = ev.currentTarget;
      btn.classList.add("is-loading"); btn.disabled = true;
      try {
        adminUi.settings = await api("/api/admin/settings", {
          method: "POST",
          body: {
            profiles: profiles.map((p) => ({ id: p.id || "", name: String(p.name || "").trim(), base: String(p.base || "").trim(), model: String(p.model || "").trim(), key: String(p.key || "").trim() })),
            proxy: $("#as-proxy", host).value.trim(),
            clear_proxy: $("#as-clear-proxy", host).checked,
          },
        });
        paintAdminShell();
        toast("تنظیمات AI ذخیره شد", "", "success", 2800);
      } catch (err) { toast("ذخیره نشد", err.message, "error", 5500); btn.classList.remove("is-loading"); btn.disabled = false; }
    });

    const compForm = $("#as-comp-form", host);
    compForm.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      const fd = new FormData(compForm);
      const btn = $("#as-comp-save", host);
      btn.classList.add("is-loading"); btn.disabled = true;
      try {
        adminUi.compiler = await api("/api/admin/compiler", {
          method: "POST",
          body: { base: String(fd.get("base") || "").trim(), auth: String(fd.get("auth") || "none"), token: String(fd.get("token") || "").trim(), language: Number(fd.get("language")) || 54, clear: false },
        });
        paintAdminShell();
        toast("تنظیمات کامپایلر ذخیره شد", "", "success", 2800);
      } catch (err) { toast("ذخیره نشد", err.message, "error", 5500); btn.classList.remove("is-loading"); btn.disabled = false; }
    });
    $("#as-comp-test", host).addEventListener("click", async (ev) => {
      const btn = ev.currentTarget; btn.classList.add("is-loading"); btn.disabled = true;
      try { await api("/api/admin/compiler/test", { method: "POST", body: {} }); toast("کامپایلر آماده است", "", "success", 3600); }
      catch (err) { toast("تست کامپایلر ناموفق بود", err.message, "error", 5500); }
      finally { btn.classList.remove("is-loading"); btn.disabled = false; }
    });
    $("#as-comp-clear", host).addEventListener("click", async () => {
      if (!await confirmDialog({ title: "پاک کردن کامپایلر آنلاین", message: "تنظیمات Judge0 حذف شود؟", confirmText: "حذف", danger: true })) return;
      try { adminUi.compiler = await api("/api/admin/compiler", { method: "POST", body: { base: "", token: "", language: 54, auth: "none", clear: true } }); paintAdminShell(); toast("پاک شد", "", "info", 2400); }
      catch (err) { toast("خطا", err.message, "error"); }
    });
  }

  // =========================================================================
  // Floating Kodi Guide
  // =========================================================================
  const GUIDE_DATA = {
    home: { title: "سلام! من کودی‌ام", intro: "راهنمای کوچک تو در Codino. قرار نیست از اول همه‌چیز را بدانی؛ فقط قدم اول را بردار.", tips: ["از «مسیر یادگیری» شروع کن؛ ۱۱ فصل به ترتیب روی هم ساخته شده‌اند.", "همه‌ی تمرین‌ها بر اساس سطح (آسان، متوسط و سخت) داخل فصل‌ها چیده شده‌اند."], links: [{ href: "/#/path", label: "شروع مسیر یادگیری", icon: "route" }, { href: "/#/chapter/flowchart", label: "فصل فلوچارت", icon: "flow", ghost: true }] },
    path: { title: "مسیر را قدم‌به‌قدم برو", intro: "هر فصل روی فصل قبلی سوار می‌شود.", tips: ["روی فصل‌های ناتمام تمرکز کن.", "از تمرین‌های آسان شروع کن تا مفهوم جا بیفتد."], links: [{ href: "/#/problems", label: "بانک تمرین‌ها", icon: "grid" }] },
    chapter: { title: "قبل از حل تمرین", intro: "درس‌نامه را کامل بخوان، مثال‌های Python و C++ را مقایسه کن و بعد سراغ تمرین‌ها برو.", tips: ["جدول‌های مقایسه را رد نکن.", "اگر با حساب مدیر وارد شده‌ای، می‌توانی هر سؤال را بررسی، ویرایش، حذف یا سؤال جدید اضافه کنی."] },
    problems: { title: "تمرین مناسب را پیدا کن", intro: "می‌توانی بر اساس فصل، سطح دشواری یا ذخیره‌ها فیلتر کنی.", tips: ["کلید / روی صفحه‌کلید مستقیم روی جست‌وجو می‌رود.", "با دکمه‌ی ذخیره، تمرین‌های مهم را نگه دار."] },
    dashboard: { title: "پیشرفتت را ببین", intro: "اینجا امتیاز و پیشرفت همه‌ی فصل‌ها یک‌جا حساب می‌شوند.", tips: ["نوار پیشرفت هر فصل نشان می‌دهد کجا عقب‌تری.", "روزهای پیوسته (Streak) با فعالیت روزانه بالا می‌رود."] },
    admin: { title: "پنل مدیریت Codino", intro: "از اینجا سؤال بساز، بررسی و منتشر کن یا همه‌ی سؤالات را مدیریت کن.", tips: ["سؤال‌های منتشرشده خودکار و بدون جداسازی در فصل مربوطه قرار می‌گیرند.", "روی هر سؤال در فصل‌ها یا پنل مدیریت کلیک کنی، مستقیم قابل بررسی و تست است."] },
    about: { title: "درباره‌ی Codino", intro: "طراحی و توسعه توسط نرگس عیدانی.", tips: ["سؤالات متداول را در همین صفحه ببین."] },
  };

  let guideOpen = false;
  let guideOffset = 0;

  function refreshGuidePanel() {
    const body = $("#guide-body");
    if (!body) return;
    const page = document.body.dataset.page || "home";
    const cfg = GUIDE_DATA[page] || GUIDE_DATA.home;
    const tips = cfg.tips || [];
    const rotated = tips.length > 1 ? tips.map((_, i) => tips[(i + guideOffset) % tips.length]) : tips;
    body.innerHTML = `
      <span class="guide-kicker">${ico("sparkles")} راهنمای صفحه</span>
      <h3>${esc(cfg.title)}</h3>
      <p class="guide-intro">${esc(cfg.intro)}</p>
      <ul class="guide-tips">${rotated.map((t) => `<li>${ico("checkCircle")}<span>${esc(t)}</span></li>`).join("")}</ul>
      ${(cfg.links || []).length ? `<div class="guide-links">${cfg.links.map((l) => `<a class="btn btn-sm ${l.ghost ? "btn-ghost" : "btn-outline"}" href="${esc(l.href)}">${ico(l.icon || "arrowLeft")} ${esc(l.label)}</a>`).join("")}</div>` : ""}
      <div class="guide-foot">
        <span>${ico("lightbulb")} هر وقت گیر کردی، همین‌جام.</span>
        ${tips.length > 1 ? `<button class="btn btn-sm btn-ghost" type="button" id="guide-next">${ico("refresh")} نکته‌ی بعدی</button>` : ""}
      </div>`;
    $("#guide-next", body)?.addEventListener("click", () => { guideOffset = (guideOffset + 1) % tips.length; refreshGuidePanel(); });
    body.querySelectorAll("a").forEach((a) => a.addEventListener("click", closeGuide));
  }

  function closeGuide() {
    guideOpen = false;
    const panel = $("#guide-panel");
    const fab = $("#guide-fab");
    if (panel) panel.hidden = true;
    if (fab) { fab.classList.remove("active"); fab.setAttribute("aria-expanded", "false"); }
  }

  function mountGuide() {
    const root = $("#guide-root");
    if (!root) return;
    root.innerHTML = `
      <button class="guide-fab kodi-fab" id="guide-fab" type="button" aria-expanded="false" aria-controls="guide-panel" aria-label="راهنمای کودی">
        <span class="guide-fab-text"><b>راهنما</b></span>
        <span class="guide-fab-art" aria-hidden="true">${kodiSvg("guide-fab-svg")}</span>
      </button>
      <section class="guide-panel" id="guide-panel" hidden aria-label="راهنمای کودی">
        <div class="guide-panel-head">
          <span class="guide-panel-avatar" aria-hidden="true">${kodiSvg("guide-panel-svg")}</span>
          <div class="guide-panel-id"><b>کودی</b><small>راهنمای Codino</small></div>
          <button class="guide-close" id="guide-close" type="button" aria-label="بستن">${ico("x")}</button>
        </div>
        <div class="guide-panel-body" id="guide-body"></div>
      </section>`;
    const fab = $("#guide-fab", root);
    const panel = $("#guide-panel", root);
    fab.addEventListener("click", () => {
      if (guideOpen) closeGuide();
      else { guideOpen = true; guideOffset = 0; refreshGuidePanel(); panel.hidden = false; fab.classList.add("active"); fab.setAttribute("aria-expanded", "true"); }
    });
    $("#guide-close", root).addEventListener("click", closeGuide);
    document.addEventListener("click", (e) => { if (guideOpen && !panel.contains(e.target) && !fab.contains(e.target)) closeGuide(); });
  }

  // =========================================================================
  // Router (supports /admin pathname, #/inspect/:id, and all #/... routes)
  // =========================================================================
  let cleanup = null;

  function parseRoute() {
    if (location.pathname === "/admin" || location.pathname === "/admin/") {
      return { path: "/admin", query: new URLSearchParams(location.search) };
    }
    const raw = (location.hash || "#/").replace(/^#/, "") || "/";
    const [p, qs = ""] = raw.split("?");
    return { path: decodeURI(p) || "/", query: new URLSearchParams(qs) };
  }

  function navigate(target) {
    if (target === "/admin") {
      history.pushState(null, "", "/admin");
      route();
      return;
    }
    const hash = target.startsWith("#") ? target : `#${target.replace(/^\/#/, "")}`;
    if (location.pathname !== "/") {
      history.pushState(null, "", `/${hash}`);
      route();
    } else {
      location.hash = hash;
    }
  }

  function setActiveNav(name) {
    $$(".main-nav a[data-nav]").forEach((a) => {
      const active = a.dataset.nav === name;
      a.classList.toggle("active", active);
      if (active) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
  }

  function closeMobileNav() {
    const nav = $("#main-nav");
    const btn = $("#mobile-toggle");
    if (nav) nav.classList.remove("open");
    if (btn) btn.setAttribute("aria-expanded", "false");
  }

  async function route() {
    if (typeof cleanup === "function") {
      try { cleanup(); } catch { /* ignore */ }
      cleanup = null;
    }
    closeGuide();
    closeMobileNav();
    const { path, query } = parseRoute();

    const chMatch = /^\/chapter\/([^/]+)\/?$/.exec(path);
    const probMatch = /^\/problem\/([^/]+)\/?$/.exec(path);
    const flowMatch = /^\/flowchart\/([^/]+)\/?$/.exec(path);
    const insMatch = /^\/inspect\/([^/]+)\/?$/.exec(path);

    if (path === "/admin" || path === "/admin/") {
      document.body.dataset.page = "admin";
      document.body.classList.remove("at-home", "workspace-mode");
      setActiveNav("admin");
      await renderAdmin();
    } else if (insMatch) {
      document.body.dataset.page = "inspect";
      document.body.classList.remove("at-home");
      document.body.classList.add("workspace-mode");
      setActiveNav("admin");
      cleanup = await renderAdminInspect(decodeURIComponent(insMatch[1]));
    } else if (path === "/" || path === "") {
      document.body.dataset.page = "home";
      document.body.classList.add("at-home");
      document.body.classList.remove("workspace-mode");
      setActiveNav("home");
      cleanup = renderHome();
    } else if (path === "/path" || path === "/path/") {
      document.body.dataset.page = "path";
      document.body.classList.remove("at-home", "workspace-mode");
      setActiveNav("path");
      renderPath();
    } else if (chMatch) {
      document.body.dataset.page = "chapter";
      document.body.classList.remove("at-home", "workspace-mode");
      setActiveNav("path");
      renderChapter(decodeURIComponent(chMatch[1]));
    } else if (path === "/problems" || path === "/problems/") {
      document.body.dataset.page = "problems";
      document.body.classList.remove("at-home", "workspace-mode");
      setActiveNav("problems");
      renderProblems(query);
    } else if (probMatch) {
      document.body.dataset.page = "problem";
      document.body.classList.remove("at-home");
      document.body.classList.add("workspace-mode");
      setActiveNav("problems");
      cleanup = renderEduProblem(decodeURIComponent(probMatch[1]));
    } else if (path === "/flowcharts" || path === "/flowcharts/") {
      navigate("#/chapter/flowchart");
      return;
    } else if (flowMatch) {
      document.body.dataset.page = "flowchart";
      document.body.classList.remove("at-home");
      document.body.classList.add("workspace-mode");
      setActiveNav("path");
      cleanup = renderEduFlowchart(decodeURIComponent(flowMatch[1]));
    } else if (path === "/dashboard" || path === "/dashboard/") {
      document.body.dataset.page = "dashboard";
      document.body.classList.remove("at-home", "workspace-mode");
      setActiveNav("dashboard");
      renderDashboard();
    } else if (path === "/about" || path === "/about/") {
      document.body.dataset.page = "about";
      document.body.classList.remove("at-home", "workspace-mode");
      setActiveNav(null);
      renderAbout();
    } else {
      document.body.dataset.page = "notfound";
      document.body.classList.remove("at-home", "workspace-mode");
      setActiveNav(null);
      setTitle("صفحه پیدا نشد");
      view.innerHTML = `<div class="shell"><div class="empty" style="margin-top:60px">${ico("compass")}<h3>این صفحه پیدا نشد</h3><p>مسیر <code dir="ltr">${esc(path)}</code> وجود ندارد.</p><div class="row" style="justify-content:center;margin-top:14px"><a class="btn btn-primary" href="/#/">صفحه اصلی</a><a class="btn btn-outline" href="/#/problems">بانک تمرین‌ها</a></div></div></div>`;
    }
    window.scrollTo(0, 0);
  }

  function bindShellEvents() {
    initTheme($("#theme-toggle"));
    const mobBtn = $("#mobile-toggle");
    const nav = $("#main-nav");
    mobBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = nav.classList.toggle("open");
      mobBtn.setAttribute("aria-expanded", String(open));
    });
    document.addEventListener("click", (e) => {
      if (nav?.classList.contains("open") && !nav.contains(e.target) && !mobBtn?.contains(e.target)) closeMobileNav();
      const chip = $("#user-chip");
      const dd = $("#user-dropdown");
      if (dd?.classList.contains("open") && !dd.contains(e.target) && !chip?.contains(e.target)) {
        dd.classList.remove("open");
        chip?.setAttribute("aria-expanded", "false");
      }
    });
    document.addEventListener("click", (e) => {
      const link = e.target.closest?.("a[href]");
      if (!link || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const href = link.getAttribute("href");
      if (href === "/admin") { e.preventDefault(); navigate("/admin"); }
      else if (href && href.startsWith("/#/")) { e.preventDefault(); navigate(href.slice(1)); }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        if (e.target instanceof HTMLElement && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
        const srch = $("#p-search") || $("#aq-search");
        if (srch) { e.preventDefault(); srch.focus(); }
      }
    });
    window.addEventListener("pageshow",e=>{if(e.persisted)location.reload();});
    document.addEventListener("visibilitychange",async()=>{
      if(document.hidden)return;
      try{
        const r=await api("/api/state?session_only=true");
        if((r.user?.id||null)!==(appState.user?.id||null))location.reload();
      }catch{}
    });
    window.addEventListener("hashchange", route);
    window.addEventListener("popstate", route);
  }

  window.CodinoAdminOpen = () => navigate("/admin");

  async function boot() {
    if (!view) return;
    bindShellEvents();
    mountGuide();
    await refreshState();
    await route();
  }

  boot();
})();
