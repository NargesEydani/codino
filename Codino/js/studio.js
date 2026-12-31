/* Live Codino Studio (/studio/{id}) — synced with FastAPI engine.py & Judge0, with full VS Code editor. */
(function () {
  "use strict";

  function sameOutput(text,expected){
    const a=String(text).trim().split(/\s+/);
    const b=expected.flatMap(x=>typeof x==="string"?x.trim().split(/\s+/):[x]);
    return a.length===b.length&&b.every((x,i)=>typeof x==="string"?x===a[i]:Number.isFinite(Number(a[i]))&&Math.abs(Number(a[i])-x)<=Math.max(1e-6,1e-9*Math.max(Math.abs(x),Math.abs(Number(a[i])))));
  }
  const { $, esc, fa, initTheme, api, toast, copyText, sleep, formatScalarList, store } = window.CodinoCommon;
  const {
    NODE_SPECS, shapePreviewSvg, FlowchartCanvas,
    prepareFlowchartGraph, validateFlowchartGraph, friendlyFlowError, bidiHtml, flowTextDir,
  } = window.CodinoFlow;
  const view = $("#studio-view");
  const subTitle = $("#studio-sub-title");

  const DEFAULT_CPP = `#include <iostream>
using namespace std;

int main() {
    // کد خود را اینجا بنویسید
    return 0;
}
`;

  function normalizeDigits(str) {
    return String(str ?? "")
      .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 1776))
      .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 1632));
  }

  function resolveExerciseId() {
    const fromPath = /^\/studio\/([^/]+)\/?$/.exec(location.pathname || "");
    if (fromPath) return decodeURIComponent(fromPath[1]).trim();
    const params = new URLSearchParams(location.search);
    const fromQuery = params.get("id") || params.get("problem");
    if (fromQuery) return fromQuery.trim();
    const hash = decodeURIComponent(location.hash || "").replace(/^#\/?/, "");
    return hash.trim();
  }

  function renderAuthRequired(exerciseId, message) {
    document.title = "ورود دانشجو | Codino";
    view.innerHTML = `
      <div class="card auth-required" style="margin-top:36px">
        <span class="eyebrow">کارگاه تمرین Codino</span>
        <h2>ورود با حساب دانشجو لازم است</h2>
        <p>${esc(message || "برای ورود به کارگاه، اجرا و ثبت پاسخ باید با حساب دانشجو وارد شوید.")}</p>
        <div class="form-error" id="studio-login-err" hidden></div>
        <form id="studio-login-form" style="text-align:start;margin-top:16px" novalidate>
          <div class="form-field">
            <label for="sl-login">نام کاربری یا ایمیل</label>
            <input id="sl-login" name="login" dir="ltr" autocomplete="username" required placeholder="student">
          </div>
          <div class="form-field">
            <label for="sl-pass">رمز عبور</label>
            <input id="sl-pass" name="password" type="password" dir="ltr" autocomplete="current-password" required>
          </div>
          <button class="btn btn-primary btn-block" type="submit" id="sl-submit">ورود و باز کردن تمرین</button>
        </form>
        <div class="row" style="justify-content:center;margin-top:14px">
          <a class="btn btn-outline btn-sm" href="/">بازگشت به صفحه‌ی اصلی</a>
          <a class="btn btn-ghost btn-sm" href="/#/problems">بانک تمرین‌ها</a>
        </div>
      </div>`;

    const form = $("#studio-login-form");
    const errBox = $("#studio-login-err");
    const submitBtn = $("#sl-submit");
    form.addEventListener("submit", async (ev) => {
      ev.preventDefault();
      errBox.hidden = true;
      const login = form.login.value.trim();
      const password = form.password.value;
      if (!login || !password) {
        errBox.textContent = "نام کاربری و رمز عبور را وارد کنید.";
        errBox.hidden = false;
        return;
      }
      submitBtn.classList.add("is-loading");
      submitBtn.disabled = true;
      try {
        await api("/api/auth/login", { method: "POST", body: { login, password, email: "" } });
        toast("خوش برگشتی!", "در حال باز کردن کارگاه…", "success", 2200);
        await loadExercise(exerciseId);
      } catch (err) {
        errBox.textContent = err.message;
        errBox.hidden = false;
        submitBtn.classList.remove("is-loading");
        submitBtn.disabled = false;
      }
    });
  }

  function renderError(title, msg) {
    document.title = "خطا | Codino";
    view.innerHTML = `
      <div class="studio-empty" style="margin-top:40px">
        <h2>${esc(title)}</h2>
        <p>${esc(msg)}</p>
        <div class="row" style="justify-content:center;margin-top:16px">
          <a class="btn btn-primary" href="/#/problems">بازگشت به بانک تمرین‌ها</a>
          <a class="btn btn-outline" href="/">صفحه‌ی اصلی</a>
        </div>
      </div>`;
  }

  // =========================================================================
  // Server Flowchart Workspace (codino-ai/app/engine.py)
  // =========================================================================
  function renderFlowWorkspace(exerciseId, ex) {
    document.title = `${ex.title} | کارگاه فلوچارت Codino`;
    if (subTitle) subTitle.textContent = "کارگاه فلوچارت";
    const storageKey = `codino:flow:${ex.owner}:${exerciseId}`;
    const sampleInputs = formatScalarList(ex.sample?.inputs || []);
    const sampleOutputs = formatScalarList(ex.sample?.outputs || []);

    let initialGraph = null;
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
      if (saved && Array.isArray(saved.nodes) && saved.nodes.length) initialGraph = saved;
    } catch { /* ignore */ }
    if (!initialGraph) {
      initialGraph = {
        nodes: [
          { id: "n_start", type: "start", x: 160, y: 30, text: "شروع" },
          { id: "n_end", type: "end", x: 160, y: 260, text: "پایان" },
        ],
        edges: [],
      };
    }

    view.innerHTML = `
      <div class="flow-page">
        <div class="ws-topbar flow-topbar">
          <a class="btn btn-sm btn-ghost" href="/#/problems">→ بانک تمرین‌ها</a>
          <div class="ws-title">
            <h1>${esc(ex.title)}</h1>
            <div class="ws-meta">
              <span class="badge badge-brand">${esc(ex.category)}</span>
              <span class="badge">فلوچارت اجرایی (سرور)</span>
              <span class="dim">نسخه ${fa(ex.revision)}</span>
            </div>
          </div>
          <div class="ws-tools">
            <span class="flow-save-state ok" id="flow-save-state">ذخیره محلی فعال</span>
            <button class="btn btn-sm btn-outline" id="flow-run-btn" type="button">▶ اجرای آزمایشی</button>
            <button class="btn btn-sm btn-primary" id="flow-submit-btn" type="button">ارسال و داوری نهایی</button>
          </div>
        </div>

        <div class="flow-brief card">
          <div class="flow-brief-main">
            <span class="eyebrow">صورت مسئله</span>
            <p style="white-space:pre-wrap">${esc(ex.body)}</p>
            <div class="sync-sample-pair">
              <div><span>ورودی نمونه</span><pre class="code-hl">${window.CodinoCode.highlightData(sampleInputs || "(بدون ورودی)")}</pre></div>
              <div><span>خروجی نمونه</span><pre class="code-hl">${window.CodinoCode.highlightData(sampleOutputs)}</pre></div>
            </div>
            <div class="sync-syntax-box">
              <b>قالب دستورات قابل اجرا در موتور فلوچارت Codino:</b>
              خواندن ورودی (ورودی/خروجی): <code>input x</code> ·
              چاپ خروجی (ورودی/خروجی): <code>print x + 1</code> ·
              محاسبه (پردازش): <code>s = s + x</code> یا <code>s += x</code> ·
              شرط (شرط): <code>x &gt; 0</code>، <code>x &gt;= 10</code> یا <code>n % 2 == 0</code> (عملگرهای <code>== != &gt;= &lt;= &gt; &lt;</code>؛ با دو فلش دقیقاً با برچسب <code>بله</code> و <code>خیر</code>)
            </div>
          </div>
        </div>

        <div id="flow-verdict" hidden></div>

        <div class="flow-layout">
          <aside class="flow-tool card">
            <div class="flow-tool-group">
              <h4>افزودن بلوک</h4>
              <div class="flow-tool-grid">
                ${["start", "end", "io", "process", "decision"].map((k) => `
                  <button class="flow-tool-btn" type="button" data-add="${k}">
                    ${shapePreviewSvg(k)}<span>${NODE_SPECS[k].label}</span>
                  </button>`).join("")}
              </div>
            </div>
            <div class="flow-tool-group">
              <h4>ویرایش</h4>
              <div class="flow-tool-list">
                <button class="flow-tool-action" type="button" id="flow-undo" disabled>واگرد (Ctrl+Z)</button>
                <button class="flow-tool-action" type="button" id="flow-redo" disabled>ازنو (Ctrl+Y)</button>
                <button class="flow-tool-action" type="button" id="flow-dup">کپی بلوک</button>
                <button class="flow-tool-action flow-danger" type="button" id="flow-del">حذف انتخاب</button>
                <button class="flow-tool-action" type="button" id="flow-clear">پاک کردن بوم</button>
              </div>
            </div>
            <div class="flow-tool-group">
              <h4>نمایش</h4>
              <div class="flow-zoom-row">
                <button class="flow-tool-action" type="button" id="flow-zout">−</button>
                <span id="flow-zlabel">۱۰۰٪</span>
                <button class="flow-tool-action" type="button" id="flow-zin">+</button>
              </div>
              <button class="flow-tool-action" type="button" id="flow-fit">نمایش کامل</button>
            </div>
            <div class="flow-tool-stats" id="flow-stats"></div>
          </aside>

          <section class="flow-canvas-panel card">
            <div class="flow-canvas-head">
              <span>برای اتصال، از نقطه‌های کناری بلوک مبدأ به بلوک مقصد بکشید.</span>
              <span id="flow-counts"></span>
            </div>
            <div class="flow-canvas" id="flow-canvas"></div>
            <div class="flow-canvas-foot">
              <span>برای ویرایش متن هر بلوک یا برچسب فلش، روی آن کلیک کنید.</span>
              <span>کلید Delete برای حذف</span>
            </div>
          </section>

          <aside class="flow-props card" id="flow-props"></aside>
        </div>

        <div class="studio-io" style="margin-top:14px">
          <div class="card">
            <div class="studio-io-head">
              <label for="studio-stdin">ورودی‌های عددی آزمایشی (با فاصله یا خط جدید)</label>
              <button class="btn btn-sm btn-outline" id="flow-use-sample" type="button">درج نمونه</button>
            </div>
            <textarea id="studio-stdin" dir="ltr" spellcheck="false" placeholder="مثلاً: 2 3">${esc(sampleInputs)}</textarea>
            <p class="studio-hint">فلوچارت فقط ورودی‌های عددی می‌پذیرد. برای ارسال نهایی، داور خودکار روی همه‌ی آزمون‌های پنهان اجرا می‌شود.</p>
          </div>
          <div class="card">
            <div class="studio-io-head"><b>خروجی و ردیابی گام‌به‌گام</b><span id="flow-run-badge" class="dim">آماده</span></div>
            <pre class="studio-out code-hl" id="flow-output" dir="ltr"></pre>
            <div class="sync-trace-box" id="flow-trace-box" hidden>
              <h4>گام‌های اجرا (روی هر گام کلیک کنید تا بلوک آن انتخاب شود)</h4>
              <ul class="sync-trace-list" id="flow-trace-list"></ul>
            </div>
          </div>
        </div>
      </div>`;

    const propsEl = $("#flow-props");
    const saveStateEl = $("#flow-save-state");
    const statsEl = $("#flow-stats");
    const countsEl = $("#flow-counts");
    const zLabel = $("#flow-zlabel");
    const undoBtn = $("#flow-undo");
    const redoBtn = $("#flow-redo");
    const stdinEl = $("#studio-stdin");
    const stdinHl = window.CodinoCode.attachDataHighlighter(stdinEl);
    const outEl = $("#flow-output");
    const traceBox = $("#flow-trace-box");
    const traceList = $("#flow-trace-list");
    const runBadge = $("#flow-run-badge");
    const verdictEl = $("#flow-verdict");
    const runBtn = $("#flow-run-btn");
    const submitBtn = $("#flow-submit-btn");

    let saveTimer = 0;
    const persistDraft = (graph) => {
      clearTimeout(saveTimer);
      saveStateEl.textContent = "در حال ذخیره…";
      saveTimer = setTimeout(() => {
        try {
          localStorage.setItem(storageKey, JSON.stringify(graph));
          saveStateEl.textContent = "ذخیره شد";
        } catch {
          saveStateEl.textContent = "ذخیره در مرورگر ممکن نشد";
        }
      }, 300);
    };

    const canvas = new FlowchartCanvas($("#flow-canvas"), {
      data: initialGraph,
      strictServer: true,
      onZoom: (z) => { zLabel.textContent = `${fa(Math.round(z * 100))}٪`; },
      onChange: (graph, meta) => {
        undoBtn.disabled = !meta.canUndo;
        redoBtn.disabled = !meta.canRedo;
        countsEl.textContent = `${fa(meta.nodes)} بلوک · ${fa(meta.edges)} اتصال`;
        statsEl.innerHTML = `<div class="flow-stat-line"><span>بلوک‌ها</span><b>${fa(meta.nodes)}</b></div>
          <div class="flow-stat-line"><span>اتصال‌ها</span><b>${fa(meta.edges)}</b></div>`;
        persistDraft(graph);
      },
      onSelect: (sel) => renderProps(sel),
    });

    function renderProps(sel) {
      if (!sel) {
        propsEl.innerHTML = `
          <div class="flow-props-empty">
            <h3>ویژگی‌های بلوک / فلش</h3>
            <p>روی هر بلوک کلیک کنید تا دستور آن را بنویسید، یا روی یک فلش کلیک کنید تا برچسب «بله» / «خیر» بگذارید.</p>
          </div>`;
        return;
      }
      if (sel.kind === "node") {
        const n = sel.node;
        const placeholderMap = { start: "شروع", end: "پایان", io: "input x  یا  print x", process: "x = x + 1", decision: "x > 0" };
        propsEl.innerHTML = `
          <div class="flow-prop-head">
            <span class="flow-type-badge type-${n.type}">${esc(NODE_SPECS[n.type].label)}</span>
            <span class="dim">${fa(sel.incoming)} ورودی · ${fa(sel.outgoing)} خروجی</span>
          </div>
          <label class="form-label" for="fp-type">نوع بلوک</label>
          <select id="fp-type" class="input">
            ${Object.entries(NODE_SPECS).map(([k, v]) => `<option value="${k}" ${n.type === k ? "selected" : ""}>${esc(v.label)}</option>`).join("")}
          </select>
          <label class="form-label" for="fp-text">دستور / متن بلوک</label>
          <textarea id="fp-text" class="input flow-textarea" maxlength="200" rows="3" dir="auto" placeholder="${esc(placeholderMap[n.type] || "")}">${esc(n.text)}</textarea>
          ${n.type === "decision" ? '<div class="flow-prop-note"><p>شرط باید دقیقاً دو فلش خروجی با برچسب‌های <b>بله</b> و <b>خیر</b> داشته باشد.</p></div>' : ""}
          <div class="flow-prop-actions">
            <button class="btn btn-sm btn-primary" type="button" data-prop="connect">اتصال به بلوک دیگر</button>
            <button class="btn btn-sm btn-outline" type="button" data-prop="duplicate">کپی</button>
            <button class="btn btn-sm btn-ghost flow-danger" type="button" data-prop="delete">حذف</button>
          </div>`;
        const ta = $("#fp-text", propsEl);
        ta.addEventListener("focus", () => canvas.beginTextEdit());
        ta.addEventListener("input", () => canvas.setNodeText(n.id, ta.value));
        ta.addEventListener("blur", () => canvas.endTextEdit());
        $("#fp-type", propsEl).addEventListener("change", (ev) => canvas.setNodeType(n.id, ev.target.value));
        propsEl.querySelectorAll("[data-prop]").forEach((btn) => {
          btn.addEventListener("click", () => {
            const act = btn.dataset.prop;
            if (act === "connect") canvas.beginLink(n.id);
            else if (act === "duplicate") canvas.duplicateSelected();
            else if (act === "delete") canvas.deleteSelection();
          });
        });
        return;
      }

      const e = sel.edge;
      const fromText = sel.from?.text || NODE_SPECS[sel.from?.type]?.label || "مبدأ";
      const toText = sel.to?.text || NODE_SPECS[sel.to?.type]?.label || "مقصد";
      propsEl.innerHTML = `
        <div class="flow-prop-head"><span class="flow-type-badge">اتصال جهت‌دار</span></div>
        <div class="flow-edge-route"><span>${bidiHtml(fromText)}</span><b>←</b><span>${bidiHtml(toText)}</span></div>
        <label class="form-label" for="fp-label">برچسب مسیر</label>
        <input id="fp-label" class="input" maxlength="24" value="${esc(e.label)}" placeholder="بله / خیر">
        ${sel.from?.type === "decision" ? `
          <div class="flow-quick-labels">
            <button class="btn btn-sm btn-outline" type="button" data-lbl="بله">بله</button>
            <button class="btn btn-sm btn-outline" type="button" data-lbl="خیر">خیر</button>
            <button class="btn btn-sm btn-ghost" type="button" data-lbl="">خالی</button>
          </div>` : ""}
        <div class="flow-prop-actions">
          <button class="btn btn-sm btn-outline" type="button" data-prop="reverse">معکوس کردن جهت</button>
          <button class="btn btn-sm btn-ghost flow-danger" type="button" data-prop="delete">حذف اتصال</button>
        </div>`;
      const inp = $("#fp-label", propsEl);
      inp.addEventListener("focus", () => canvas.beginTextEdit());
      inp.addEventListener("input", () => canvas.setEdgeLabel(e.id, inp.value));
      inp.addEventListener("blur", () => canvas.endTextEdit());
      propsEl.querySelectorAll("[data-lbl]").forEach((btn) => {
        btn.addEventListener("click", () => {
          canvas.beginTextEdit();
          canvas.setEdgeLabel(e.id, btn.dataset.lbl);
          canvas.endTextEdit();
          inp.value = btn.dataset.lbl;
        });
      });
      propsEl.querySelectorAll("[data-prop]").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (btn.dataset.prop === "reverse") canvas.reverseEdge(e.id);
          else if (btn.dataset.prop === "delete") canvas.deleteSelection();
        });
      });
    }

    renderProps(null);
    countsEl.textContent = `${fa(canvas.data.nodes.length)} بلوک · ${fa(canvas.data.edges.length)} اتصال`;
    statsEl.innerHTML = `<div class="flow-stat-line"><span>بلوک‌ها</span><b>${fa(canvas.data.nodes.length)}</b></div>
      <div class="flow-stat-line"><span>اتصال‌ها</span><b>${fa(canvas.data.edges.length)}</b></div>`;

    view.querySelectorAll("[data-add]").forEach((btn) => {
      btn.addEventListener("click", () => canvas.addNode(btn.dataset.add));
    });
    undoBtn.addEventListener("click", () => canvas.undo());
    redoBtn.addEventListener("click", () => canvas.redo());
    $("#flow-dup").addEventListener("click", () => canvas.duplicateSelected());
    $("#flow-del").addEventListener("click", () => canvas.deleteSelection());
    $("#flow-clear").addEventListener("click", () => {
      if (canvas.data.nodes.length && confirm("تمام بلوک‌ها و اتصال‌ها پاک شوند؟")) canvas.clear();
    });
    $("#flow-fit").addEventListener("click", () => canvas.fit());
    $("#flow-zin").addEventListener("click", () => canvas.zoomBy(1.15));
    $("#flow-zout").addEventListener("click", () => canvas.zoomBy(0.85));
    $("#flow-use-sample").addEventListener("click", () => {
      stdinEl.value = sampleInputs;
      stdinHl?.refresh();
      stdinEl.focus();
    });

    function buildPayload(parseInputs) {
      const g = prepareFlowchartGraph(canvas.getData());
      let inputs = [];
      if (parseInputs) {
        const raw = normalizeDigits(stdinEl.value).replace(/٫/g, ".").trim();
        if (raw) {
          const tokens = raw.split(/[\s,،]+/).filter(Boolean);
          if (tokens.length > 100) throw new Error("حداکثر ۱۰۰ ورودی عددی برای هر اجرا مجاز است.");
          for (const t of tokens) {
            const num = Number(t);
            if (!Number.isFinite(num)) throw new Error(`ورودی «${t}» عدد معتبر نیست. برای فلوچارت فقط عدد وارد کنید.`);
            inputs.push(num);
          }
        }
      }
      return {
        nodes: g.nodes.map((n) => ({ id: n.id, type: n.type, text: n.text })),
        edges: g.edges.map((e) => ({ from: e.from, to: e.to, label: e.label })),
        inputs,
        revision: ex.revision,
      };
    }

    function showVerdict(kind, text, showReload = false) {
      verdictEl.hidden = false;
      verdictEl.className = `sync-verdict ${kind}`;
      verdictEl.innerHTML = `<span class="sync-verdict-text">${bidiHtml(text)}</span>${showReload ? '<button class="btn btn-sm btn-outline" type="button" id="flow-reload-btn">بارگذاری مجدد تمرین</button>' : ""}`;
      $("#flow-reload-btn", verdictEl)?.addEventListener("click", () => location.reload());
    }

    function showOutHtml(html) {
      outEl.classList.remove("flow-io-rtl", "flow-io-error");
      outEl.setAttribute("dir", "ltr");
      outEl.innerHTML = html;
    }

    function showOutMessage(text, isError = false) {
      outEl.classList.add("flow-io-rtl");
      outEl.classList.toggle("flow-io-error", Boolean(isError));
      outEl.setAttribute("dir", "rtl");
      outEl.innerHTML = bidiHtml(text);
    }

    let busy = false;
    async function executeFlow(mode) {
      if (busy) return;
      let payload;
      try {
        payload = buildPayload(mode === "run");
        validateFlowchartGraph(payload);
      } catch (err) {
        runBadge.textContent = "خطا";
        const msg = friendlyFlowError(err.message, canvas.getData());
        showVerdict("err", msg);
        showOutMessage(msg, true);
        return;
      }
      busy = true;
      runBtn.disabled = true;
      submitBtn.disabled = true;
      runBadge.textContent = mode === "run" ? "در حال اجرا…" : "در حال داوری…";
      verdictEl.hidden = true;
      try {
        const res = await api(`/api/exercise/${encodeURIComponent(exerciseId)}/${mode}`, { method: "POST", body: payload });
        if (mode === "run") {
          const outs = Array.isArray(res.outputs) ? res.outputs : [];
          if (outs.length) showOutHtml(window.CodinoCode.highlightData(outs.map(String).join("\n")));
          else showOutMessage("(خروجی چاپ نشد)");
          const steps = Array.isArray(res.steps) ? res.steps : [];
          canvas.setTracedNodes(steps.map((s) => s[0]));
          if (steps.length) {
            traceBox.hidden = false;
            traceList.innerHTML = steps.map(([nid, note], idx) => {
              const node = canvas.data.nodes.find((u) => u.id === nid);
              const label = node ? (node.text || NODE_SPECS[node.type]?.label || nid) : nid;
              const noteDir = note ? flowTextDir(note) : "ltr";
              return `<li data-trace-node="${esc(nid)}">
                <span class="sync-trace-step-n">${fa(idx + 1)}</span>
                <span class="sync-trace-label">${bidiHtml(label)}</span>
                ${note ? `<span class="sync-trace-note" dir="${noteDir}" style="margin-inline-start:auto">${bidiHtml(note)}</span>` : ""}
              </li>`;
            }).join("");
            traceList.querySelectorAll("[data-trace-node]").forEach((li) => {
              li.addEventListener("click", () => canvas.select({ kind: "node", id: li.dataset.traceNode }));
            });
          } else {
            traceBox.hidden = true;
          }
          const sameInput = normalizeDigits(stdinEl.value).trim() === normalizeDigits(sampleInputs).trim();
          const expectedStr = (ex.sample?.outputs || []).map(String).join("\n").trim();
          const actualStr = outs.map(String).join("\n").trim();
          if (sameInput && expectedStr && sameOutput(actualStr,ex.sample.outputs)) {
            runBadge.textContent = "✓ منطبق با نمونه";
            showVerdict("ok", "اجرای آزمایشی موفق بود و خروجی با نمونه مطابقت دارد. حالا می‌توانید «ارسال و داوری نهایی» را بزنید.");
          } else {
            runBadge.textContent = "اجرا شد";
            showVerdict("info", `اجرای آزمایشی در ${fa(steps.length)} گام انجام شد.`);
          }
        } else {
          if (res.passed) {
            runBadge.textContent = "✓ پذیرفته شد";
            showVerdict("ok", "آفرین! فلوچارت شما در همه‌ی آزمون‌های پنهان و نمونه قبول شد و در پیشرفت شما ثبت شد.");
            toast("پاسخ درست!", "تمرین با موفقیت حل و ثبت شد.", "success", 4500);
          } else {
            runBadge.textContent = "✗ نادرست";
            showVerdict("err", "فلوچارت روی همه‌ی آزمون‌ها خروجی درست نداد. حالت‌های مرزی و شرط‌ها را با «اجرای آزمایشی» بررسی کنید.");
          }
        }
      } catch (err) {
        runBadge.textContent = "خطا";
        const msg = friendlyFlowError(err.message, payload);
        showOutMessage(msg, true);
        showVerdict("err", msg, err.status === 409);
      } finally {
        busy = false;
        runBtn.disabled = false;
        submitBtn.disabled = false;
      }
    }

    runBtn.addEventListener("click", () => executeFlow("run"));
    submitBtn.addEventListener("click", () => executeFlow("submit"));
  }

  // =========================================================================
  // Server C++ Studio (Judge0 via /api/cpp/* + JSCPP local fallback + full VS Code editor)
  // =========================================================================
  function renderCppWorkspace(exerciseId, ex) {
    document.title = `${ex.title} | کارگاه C++ Codino`;
    if (subTitle) subTitle.textContent = "کارگاه کد C++";
    const storageKey = `codino:cpp:${ex.owner}:${exerciseId}`;
    const sampleInput = formatScalarList(ex.sample?.inputs || []);
    const sampleOutput = formatScalarList(ex.sample?.outputs || []);

    let initialCode = DEFAULT_CPP;
    let initialStdin = sampleInput;
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || "null");
      if (saved && typeof saved.code === "string" && saved.code.trim()) initialCode = saved.code;
      if (saved && typeof saved.stdin === "string") initialStdin = saved.stdin;
    } catch { /* ignore */ }

    view.innerHTML = `
      <div class="studio-head-row">
        <div class="studio-head">
          <a class="studio-kicker" href="/#/problems" style="text-decoration:none">→ همه‌ی تمرین‌ها</a>
          <h1>${esc(ex.title)}</h1>
          <div class="row" style="margin-top:6px">
            <span class="studio-badge">${esc(ex.category)}</span>
            <span class="sync-status-pill ${ex.remote ? "ok" : "warn"}">${ex.remote ? "کامپایلر آنلاین (Judge0) فعال" : "ارزیابی محلی در مرورگر (JSCPP)"}</span>
            <span class="dim" style="font-size:.78rem">نسخه ${fa(ex.revision)}</span>
          </div>
        </div>
      </div>

      <div id="cpp-verdict-banner" hidden></div>

      <div class="studio-workspace" style="margin-top:12px">
        <article class="card studio-brief">
          <div class="studio-badges">
            <span class="studio-badge">${esc(ex.category)}</span>
            <span class="studio-badge gray">C++</span>
          </div>
          <div class="studio-statement" style="margin-top:12px">${esc(ex.body)}</div>
          <h3>ورودی نمونه</h3>
          <pre class="code-hl" dir="ltr">${window.CodinoCode.highlightData(sampleInput || "(بدون ورودی)")}</pre>
          <h3>خروجی نمونه</h3>
          <pre class="code-hl" dir="ltr">${window.CodinoCode.highlightData(sampleOutput)}</pre>
          ${ex.remote ? "" : `<details open><summary>ارزیابی محلی در مرورگر</summary>
            <p>کامپایلر آنلاین Judge0 در پنل مدیریت تنظیم نشده است؛ به همین دلیل «اجرای کد» و «ارسال و داوری» به‌صورت محلی با JSCPP در مرورگر و روی نمونه‌ی تمرین انجام می‌شود (امکانات پایه‌ی C++). اگر مدیر Judge0 را فعال کند، داوری همه‌ی آزمون‌های پنهان روی سرور انجام خواهد شد.</p>
          </details>`}
          <details><summary>میان‌برهای ویرایشگر</summary>
            <p><b>Ctrl + Space</b>: نمایش پیشنهادهای کد · <b>Ctrl + Enter</b>: اجرای کد · <b>Ctrl + S</b>: ذخیره پیش‌نویس · <b>Tab / Shift + Tab</b>: تودرتویی هوشمند.</p>
          </details>
          <div class="studio-brief-links">
            <a href="/#/problems">بازگشت به بانک تمرین‌ها</a>
            <a href="/#/dashboard">داشبورد پیشرفت</a>
          </div>
        </article>

        <section class="studio-pane" aria-label="ویرایشگر و اجرای کد">
          <div class="card studio-editor-card">
            <div class="studio-toolbar-mini">
              <span class="dim" style="font-size:.74rem;padding-inline:4px">ویرایشگر C++ (پیشنهاد کد: Ctrl+Space)</span>
              <div class="editor-tools">
                <button class="tool-btn" id="st-font-down" type="button" title="کوچک‌تر کردن فونت">A−</button>
                <button class="tool-btn" id="st-font-up" type="button" title="بزرگ‌تر کردن فونت">A+</button>
                <button class="tool-btn" id="st-copy" type="button" title="کپی کد">⎘</button>
                <button class="tool-btn" id="st-clear" type="button" title="پاک کردن کد">✕</button>
              </div>
            </div>
            <div class="studio-editor" id="studio-editor"></div>
            <div class="studio-actions">
              <button class="btn btn-outline" id="studio-run" type="button">▶ اجرای کد</button>
              <button class="btn btn-primary" id="studio-submit" type="button">ارسال و داوری نهایی</button>
              <button class="btn btn-ghost btn-sm" id="studio-reset" type="button">بازنشانی کد</button>
              <span class="studio-save" id="studio-save" role="status"></span>
            </div>
          </div>
          <div class="studio-io">
            <div class="card">
              <div class="studio-io-head">
                <label for="studio-stdin">ورودی (stdin)</label>
                <button class="btn btn-sm btn-outline" id="studio-use-sample" type="button">درج نمونه</button>
              </div>
              <textarea id="studio-stdin" dir="ltr" spellcheck="false" autocomplete="off">${esc(initialStdin)}</textarea>
              <p class="studio-hint">داده‌ها را با فاصله یا خط جدید وارد کنید (کلید میان‌بر اجرا: Ctrl+Enter).</p>
            </div>
            <div class="card">
              <div class="studio-io-head"><b>خروجی</b><span id="studio-verdict" role="status"></span></div>
              <pre class="studio-out code-hl" id="studio-output" dir="ltr"></pre>
              <p class="studio-hint">${ex.remote ? "اجرا و داوری کامل روی سرور کامپایلر انجام می‌شود." : "اجرا و ارزیابی محلی روی نمونه در مرورگر انجام می‌شود."}</p>
            </div>
          </div>
        </section>
      </div>`;

    const runBtn = $("#studio-run");
    const submitBtn = $("#studio-submit");
    const resetBtn = $("#studio-reset");
    const sampleBtn = $("#studio-use-sample");
    const saveState = $("#studio-save");
    const stdinEl = $("#studio-stdin");
    const stdinHl = window.CodinoCode.attachDataHighlighter(stdinEl);
    const outEl = $("#studio-output");
    const verdictMini = $("#studio-verdict");
    const banner = $("#cpp-verdict-banner");

    saveState.textContent = "ذخیره محلی فعال";
    let timer = 0;
    const persist = (immediate = false) => {
      clearTimeout(timer);
      const doSave = () => {
        try {
          localStorage.setItem(storageKey, JSON.stringify({ code: editor.getValue(), stdin: stdinEl.value }));
          saveState.textContent = "ذخیره شد";
        } catch {
          saveState.textContent = "ذخیره نشد";
        }
      };
      if (immediate) doSave();
      else timer = setTimeout(doSave, 300);
    };

    const editor = window.CodinoCode.mountEditor($("#studio-editor"), {
      value: initialCode,
      language: "cpp",
      fontSize: store.fontSize,
      runtimeLabel: ex.remote ? "Judge0" : "JSCPP",
      onChange: () => { persist(); verdictMini.textContent = ""; },
      onRun: () => runOrSubmit("run"),
      onSave: () => { persist(true); toast("پیش‌نویس ذخیره شد", "", "success", 1800); },
    });
    stdinEl.addEventListener("input", () => { verdictMini.textContent = ""; persist(); });

    $("#st-font-up").addEventListener("click", () => {
      const next = Math.min(22, editor.getFontSize() + 1);
      store.fontSize = next;
      editor.setFontSize(next);
    });
    $("#st-font-down").addEventListener("click", () => {
      const next = Math.max(11, editor.getFontSize() - 1);
      store.fontSize = next;
      editor.setFontSize(next);
    });
    $("#st-copy").addEventListener("click", () => copyText(editor.getValue(), "کد کپی شد"));
    $("#st-clear").addEventListener("click", () => {
      if (confirm("کل کد پاک شود؟")) { editor.setValue(""); editor.focus(); persist(true); }
    });

    function showBanner(kind, text, reload = false) {
      banner.hidden = false;
      banner.className = `sync-verdict ${kind}`;
      banner.innerHTML = `<span>${esc(text)}</span>${reload ? '<button class="btn btn-sm btn-outline" type="button" id="cpp-reload">تازه‌سازی صفحه</button>' : ""}`;
      $("#cpp-reload", banner)?.addEventListener("click", () => location.reload());
    }

    async function pollCppJob(jobId) {
      for (let i = 0; i < 300; i += 1) {
        await sleep(750);
        const res = await api(`/api/cpp-result/${encodeURIComponent(jobId)}`);
        if (!res.pending) return res;
      }
      throw new Error("زمان انتظار برای دریافت نتیجه از کامپایلر به پایان رسید.");
    }

    let busy = false;
    async function runOrSubmit(mode) {
      if (busy) return;
      const code = editor.getValue();
      if (!code.trim()) { showBanner("warn", "ابتدا کد C++ را بنویسید."); return; }

      busy = true;
      runBtn.disabled = true;
      submitBtn.disabled = true;
      resetBtn.disabled = true;
      banner.hidden = true;
      verdictMini.textContent = mode === "run" ? "در حال اجرا…" : "در حال داوری…";
      outEl.textContent = "";

      try {
        if (ex.remote) {
          const { job } = await api(`/api/cpp/${encodeURIComponent(exerciseId)}/${mode}`, {
            method: "POST",
            body: { revision: ex.revision, code, stdin: mode === "run" ? stdinEl.value : "" },
          });
          const res = await pollCppJob(job);
          if (mode === "run") {
            if (res.ok) {
              const out = res.stdout || "";
              const diag = res.diagnostic ? `\n--- stderr ---\n${res.diagnostic}` : "";
              outEl.innerHTML = window.CodinoCode.highlightData((out || "(برنامه چیزی چاپ نکرد)") + diag);
              const matchSample = stdinEl.value.trim() === sampleInput.trim() && sampleOutput && sameOutput(out,ex.sample.outputs);
              verdictMini.textContent = matchSample ? "✓ منطبق با نمونه" : "اجرا شد";
              showBanner(matchSample ? "ok" : "info", matchSample ? "خروجی با نمونه مطابقت دارد." : "اجرا روی سرور با موفقیت انجام شد.");
            } else {
              outEl.textContent = [res.error, res.diagnostic].filter(Boolean).join("\n\n");
              verdictMini.textContent = "خطا";
              showBanner("err", res.error || "اجرا ناموفق بود.");
            }
          } else if (res.passed) {
            verdictMini.textContent = "✓ پذیرفته شد";
            outEl.textContent = "همه‌ی آزمون‌ها با موفقیت پاس شدند.";
            showBanner("ok", "آفرین! پاسخ شما در تمام آزمون‌ها پذیرفته شد و در کارنامه ثبت گردید.");
            toast("پاسخ درست!", "تمرین با موفقیت حل شد.", "success", 4500);
          } else {
            verdictMini.textContent = "✗ ناموفق";
            outEl.textContent = [res.error, res.diagnostic].filter(Boolean).join("\n\n");
            showBanner("err", res.error || "پاسخ در همه آزمون‌ها درست نبود.");
          }
        } else {
          const locallySubmitted = mode === "submit";
          const localInput = locallySubmitted ? sampleInput : stdinEl.value;
          const result = await window.CodinoCode.runCpp(code, localInput);
          if (!result.ok) {
            outEl.textContent = [result.error, result.diagnostic].filter(Boolean).join("\n\n") || result.stderr || "اجرای محلی ناموفق بود.";
            verdictMini.textContent = result.compile_error ? "خطای کامپایل" : "خطا";
            showBanner("err", result.error || result.stderr || "اجرای محلی ناموفق بود.");
          } else if (locallySubmitted) {
            const actual = String(result.stdout || "").replace(/\r\n/g, "\n").trim();
            const sampleOut = ex.sample?.outputs || [];
            const matched = Boolean(sampleOutput) && sameOutput(actual, sampleOut);
            outEl.innerHTML = `<div class="cpp-local-result">
              <div class="sync-verdict ${matched ? "ok" : "err"}"><span>${matched ? "خروجی با نمونه‌ی تمرین یکسان است." : "خروجی با نمونه‌ی تمرین یکسان نیست."}</span></div>
              <div class="sync-sample-pair">
                <div><span>خروجی کد شما</span><pre>${window.CodinoCode.highlightData(actual || "(خروجی خالی)")}</pre></div>
                <div><span>خروجی نمونه</span><pre>${window.CodinoCode.highlightData(sampleOutput || "(خالی)")}</pre></div>
              </div>
            </div>`;
            if (matched) {
              verdictMini.textContent = "✓ پذیرفته شد (محلی)";
              showBanner("ok", "آفرین! خروجی کد روی نمونه‌ی تمرین درست است. این نتیجه به‌صورت محلی در مرورگر و روی نمونه ثبت شد؛ برای داوری همه‌ی آزمون‌های پنهان، کامپایلر آنلاین Judge0 لازم است.");
              toast("پاسخ درست!", "خروجی با نمونه‌ی تمرین مطابقت دارد.", "success", 4200);
            } else {
              verdictMini.textContent = "✗ ناموفق";
              showBanner("err", "خروجی کد با نمونه‌ی تمرین مطابقت ندارد؛ ورودی و قالب چاپ را بررسی کن و دوباره تلاش کن.");
            }
          } else {
            const actual = String(result.stdout || "").replace(/\r\n/g, "\n").trim();
            outEl.innerHTML = result.stdout ? window.CodinoCode.highlightData(result.stdout) : esc("(برنامه چیزی چاپ نکرد)");
            const sameInput = stdinEl.value.trim() === sampleInput.trim();
            const matched = sameInput && sampleOutput && sameOutput(actual,ex.sample.outputs);
            verdictMini.textContent = matched ? "✓ منطبق با نمونه" : "اجرا شد";
            showBanner(matched ? "ok" : "info", matched ? "خروجی محلی با نمونه مطابقت دارد." : "کد به صورت محلی اجرا شد.");
          }
        }
      } catch (err) {
        outEl.textContent = err.message;
        verdictMini.textContent = "خطا";
        showBanner("err", err.message, err.status === 409);
      } finally {
        busy = false;
        runBtn.disabled = false;
        submitBtn.disabled = false;
        resetBtn.disabled = false;
      }
    }

    runBtn.addEventListener("click", () => runOrSubmit("run"));
    submitBtn.addEventListener("click", () => runOrSubmit("submit"));
    resetBtn.addEventListener("click", () => {
      if (confirm("کد فعلی با قالب اولیه جایگزین شود؟")) {
        editor.setValue(DEFAULT_CPP);
        persist(true);
      }
    });
    sampleBtn.addEventListener("click", () => {
      stdinEl.value = sampleInput;
      stdinHl?.refresh();
      persist();
      stdinEl.focus();
    });
  }

  async function loadExercise(exerciseId) {
    if (!exerciseId) {
      renderError("تمرین انتخاب نشده است", "از بانک تمرین‌ها یک تمرین را انتخاب کنید تا کارگاه باز شود.");
      return;
    }
    view.innerHTML = '<div class="studio-loading">در حال دریافت اطلاعات تمرین از سرور…</div>';
    try {
      const ex = await api(`/api/exercise/${encodeURIComponent(exerciseId)}`);
      if (ex.mode === "flow") renderFlowWorkspace(exerciseId, ex);
      else renderCppWorkspace(exerciseId, ex);
    } catch (err) {
      if (err.status === 401 || err.status === 403) renderAuthRequired(exerciseId, err.message);
      else renderError("تمرین بارگذاری نشد", err.message);
    }
  }

  function boot() {
    initTheme($("#theme-toggle"));
    if (!view) return;
    loadExercise(resolveExerciseId());
  }

  boot();
})();
