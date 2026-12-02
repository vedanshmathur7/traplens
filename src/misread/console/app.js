/* TrapLens Console — vanilla JS, no build step. */
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pct = (x) => (x == null || isNaN(x) ? "–" : `${Math.round(100 * x)}%`);
const nice = (s) => String(s).replaceAll("_", " ");
const GATE_NAMES = {
  G1_schema: "Well-formed task",
  G2_data_first: "Ground truth fixed before drawing",
  G3_two_solvers: "Two independent solvers agree",
  G4_render_matches: "Pixels & OCR match the data",
  G5_perceptual: "Human-solvable (robust to ±5px misreading)",
  G6_grounding: "Question is grounded & doesn't leak the answer",
  G7_determinism: "Byte-identical re-render",
  G8_checker_selftest: "Grader self-test (wrong answers fail)",
};
let TAX = null;

async function api(path, opts) {
  const r = await fetch(path, opts);
  if (!r.ok) throw new Error((await r.text()) || r.statusText);
  return r.json();
}

/* ---------------- theme & tabs ---------------- */
let savedTheme = null; try { savedTheme = localStorage.getItem("traplens-theme"); } catch (e) {}
document.documentElement.dataset.theme = savedTheme || "dark";
$("#themeBtn").onclick = () => {
  const t = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem("traplens-theme", t); } catch (e) {}
};
const loaded = {};
document.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => showTab(b.dataset.tab)));
function showTab(name) {
  document.querySelectorAll(".tabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === name));
  document.querySelectorAll(".tab").forEach((s) => s.classList.toggle("active", s.id === `tab-${name}`));
  if (!loaded[name]) { loaded[name] = true; ({ findings: loadFindings, explore: loadExplore, human: humanNext }[name] || (() => {}))(); }
  history.replaceState(null, "", `#${name}`);
}

/* ---------------- tooltip ---------------- */
const tip = $("#tip");
document.addEventListener("mousemove", (e) => {
  const t = e.target.closest("[data-tip]");
  if (!t) { tip.hidden = true; return; }
  tip.innerHTML = t.dataset.tip;
  tip.hidden = false;
  tip.style.left = Math.min(e.clientX + 14, innerWidth - 300) + "px";
  tip.style.top = e.clientY + 14 + "px";
});

/* ---------------- highlight overlay ---------------- */
function relevantMarks(marks, q, answer, data) {
  const p = q.params, r = q.reasoning, s = p.series;
  const at = (si, xi) => marks.filter((m) => m.series === si && m.x === xi);
  const xi = (lab) => data.x.indexOf(lab);
  const V = data.series.map((x) => x.values);
  switch (r) {
    case "value_read": return at(s, p.x);
    case "extremum": return at(s, xi(answer.value));
    case "compare_pair": case "delta": return [...at(s, p.x[0]), ...at(s, p.x[1])];
    case "ratio": return p.mode === "series" ? [...at(p.a, p.x), ...at(p.b, p.x)] : [...at(s, p.a), ...at(s, p.b)];
    case "threshold_count": {
      const ref = data.reference;
      return marks.filter((m) => m.series === s && (p.rule === "outside_band" ? (m.value < ref.lo || m.value > ref.hi) : m.value < ref.value));
    }
    case "cross_count": return marks.filter((m) => m.series === p.a && V[p.a][m.x] > V[p.b][m.x]);
    case "largest_jump": { const j = xi(answer.value); return [...at(s, j - 1), ...at(s, j)]; }
  }
  return [];
}
function figure(src, variant, label, marks, q, answer, data, show) {
  const ms = show ? relevantMarks(marks, q, answer, data) : [];
  const circles = ms.map((m) => `<circle class="hl" cx="${m.px}" cy="${m.py}" r="13"/>`).join("");
  return `<div class="figure"><div class="cap"><span class="dot ${variant}"></span>${esc(label)}</div>
    <div class="imgwrap"><img src="${src}" alt="${esc(label)} chart"><svg viewBox="0 0 900 540">${circles}</svg></div></div>`;
}
function fmtAnswer(a, q) {
  if (a.kind === "number") {
    const v = Math.abs(a.value) >= 1000 ? a.value.toLocaleString(undefined, { maximumFractionDigits: 1 }) : +(+a.value).toPrecision(4);
    const tol = a.tolerance != null ? ` <span class="muted">± ${+(+a.tolerance).toPrecision(3)}</span>` : "";
    return `<span class="v">${v}</span>${tol} <span class="muted">${q && q.reasoning === "ratio" ? "× larger" : esc(a.unit || "")}</span>`;
  }
  return `<span class="v">${esc(a.value)}</span>`;
}
function gatesList(gates) {
  return `<ul class="gates">${Object.entries(GATE_NAMES).map(([g, name]) => {
    const r = gates[g] || { pass: false, detail: "not run" };
    const det = [r.detail, r.ocr].filter(Boolean).join(" · ");
    return `<li class="${r.pass ? "ok" : "no"}"><span class="ico">${r.pass ? "✓" : "✗"}</span><span>${esc(name)}<span class="d">${esc(det)}</span></span></li>`;
  }).join("")}</ul>`;
}

/* ---------------- FACTORY ---------------- */
async function initFactory() {
  TAX = await api("/api/taxonomy");
  const opt = (v, t) => `<option value="${esc(v)}">${esc(t)}</option>`;
  $("#fSkin").innerHTML = TAX.skins.map((s) => opt(s.id, s.display)).join("");
  $("#fTrap").innerHTML = Object.keys(TAX.traps).map((t) => opt(t, nice(t))).join("");
  $("#fDiff").innerHTML = TAX.difficulty.map((d) => opt(d, d)).join("");
  $("#fDiff").value = "medium";
  for (const sel of ["#xTrap"]) $(sel).innerHTML += Object.keys(TAX.traps).map((t) => opt(t, nice(t))).join("");
  $("#xReason").innerHTML += Object.keys(TAX.reasoning).map((t) => opt(t, nice(t))).join("");
  $("#xSkin").innerHTML += TAX.skins.map((s) => opt(s.id, s.display.split(" — ")[0])).join("");
  const syncCells = () => {
    const cells = TAX.cells[$("#fTrap").value];
    const charts = [...new Set(cells.map((c) => c[0]))];
    const cur = $("#fChart").value;
    $("#fChart").innerHTML = charts.map((c) => opt(c, nice(c))).join("");
    if (charts.includes(cur)) $("#fChart").value = cur;
    const rs = cells.filter((c) => c[0] === $("#fChart").value).map((c) => c[1]);
    const curR = $("#fReason").value;
    $("#fReason").innerHTML = rs.map((r) => opt(r, nice(r))).join("");
    if (rs.includes(curR)) $("#fReason").value = curR;
    $("#trapHint").innerHTML = `<b>${esc(nice($("#fTrap").value))}:</b> ${esc(TAX.traps[$("#fTrap").value])} &nbsp;·&nbsp; <b>${esc(nice($("#fReason").value))}:</b> ${esc(TAX.reasoning[$("#fReason").value])}`;
  };
  $("#fTrap").onchange = syncCells; $("#fChart").onchange = syncCells; $("#fReason").onchange = syncCells;
  syncCells();
  $("#genBtn").onclick = generate;
}

let lastGen = null;
async function generate() {
  const btn = $("#genBtn");
  btn.disabled = true; btn.innerHTML = `<span class="spinner"></span>Validating…`;
  const steps = Object.values(GATE_NAMES);
  $("#genOut").innerHTML = `<div class="progress"><div class="muted">Writing ground-truth data, rendering both charts, then running every gate…</div>
    <div class="bar"><i id="pBar"></i></div><ol>${steps.map((n, i) => `<li id="pg${i}"><span class="s"></span>${esc(n)}</li>`).join("")}</ol></div>`;
  let k = 0;
  const tick = () => { if (k > 0) $(`#pg${k - 1}`)?.classList.replace("run", "done"); if (k < steps.length) { $(`#pg${k}`)?.classList.add("run"); const b = $("#pBar"); if (b) b.style.width = `${Math.min(92, (k + 1) * 11)}%`; k++; } };
  tick(); const timer = setInterval(tick, 1400);
  const body = { skin: $("#fSkin").value, chart: $("#fChart").value, trap: $("#fTrap").value, reasoning: $("#fReason").value, difficulty: $("#fDiff").value };
  try {
    lastGen = await api("/api/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    renderGen(true);
  } catch (e) {
    $("#genOut").innerHTML = `<div class="empty-state">Something went wrong: ${esc(e.message)}</div>`;
  } finally { clearInterval(timer); btn.disabled = false; btn.textContent = "Generate pair"; }
}
function renderGen(show) {
  const g = lastGen, out = $("#genOut");
  out.classList.remove("empty");
  const attempts = g.attempts.length
    ? `<details class="attempts"><summary>${g.attempts.length} candidate${g.attempts.length > 1 ? "s" : ""} rejected before this one (click to see why)</summary><ul>${g.attempts.map((a) => `<li>seed ${a.seed}: ${esc(a.reasons.join("; ") || a.stage)}</li>`).join("")}</ul></details>`
    : `<div class="attempts">First candidate passed every gate.</div>`;
  if (!g.accepted) { out.innerHTML = `<div class="empty-state">No valid task found in 25 candidates for this combination.</div>${attempts}`; return; }
  const src = (v) => `data:image/png;base64,${g.images[v]}`;
  out.innerHTML = `
    <div class="pair">${figure(src("clean"), "clean", "Clean reference", g.marks.clean, g.question, g.answer, g.data, show)}
      ${figure(src("trap"), "trap", `Trap: ${nice(g.spec.trap)}`, g.marks.trap, g.question, g.answer, g.data, show)}</div>
    <div class="qa">
      <div class="card"><div style="display:flex;align-items:center"><span class="muted">Question · ${esc(nice(g.question.reasoning))} · ${esc(g.spec.difficulty)}</span>
        <label class="toggle"><input type="checkbox" id="showTruth" ${show ? "checked" : ""}> Highlight the evidence</label></div>
        <div class="q">${esc(g.question.text)}</div>
        <div class="ans"><span class="muted">Verified answer</span>${fmtAnswer(g.answer, g.question)}</div>
        <p class="muted" style="margin-top:10px">Task <code>${esc(g.task_id)}</code>. The answer was computed from the data by two independent solvers. Numeric tolerance is derived from what a ±5px misreading would change, not guessed.</p>
        ${attempts}</div>
      <div class="card"><h2>8 validation gates</h2>${gatesList(g.gates)}</div>
    </div>`;
  $("#showTruth").onchange = (e) => renderGen(e.target.checked);
}

/* ---------------- FINDINGS ---------------- */
async function loadFindings() {
  const ov = await api("/api/overview");
  const s = ov.summary, f = ov.factory;
  const models = s ? s.models : [];
  const tiles = [
    ["Validated tasks", ov.n_tasks, `${2 * ov.n_tasks} images (clean + trap)`],
    ["Models evaluated", models.length, models.length ? models.map((m) => m.model).join(", ") : "run misread eval"],
    ["Factory acceptance", f ? pct(f.acceptance_rate) : "–", f ? `${f.accepted} kept of ${f.attempts} candidates` : ""],
    ["Human baseline", s && s.human ? pct((s.human.trap?.acc ?? s.human.clean?.acc)) : "–", s && s.human ? Object.entries(s.human).map(([v, x]) => `${v}: ${pct(x.acc)} (n=${x.n})`).join(" · ") : "play Beat the AI"],
  ];
  $("#tiles").innerHTML = tiles.map(([k, v, sub]) => `<div class="tile"><div class="k">${k}</div><div class="v">${esc(v)}</div><div class="s">${esc(sub)}</div></div>`).join("");
  $("#findings").innerHTML = s && s.findings.length ? s.findings.map((x) => `<li>${esc(x).replace(/\*(.+?)\*/g, "<em>$1</em>")}</li>`).join("") : `<li class="muted">No model results yet. Run <code>misread eval</code> then <code>misread analyze</code>.</li>`;
  $("#dumbbell").innerHTML = models.length ? dumbbell(models) : `<div class="empty-state">No results yet.</div>`;
  $("#heatmap").innerHTML = s && s.by.trap ? heatmap(s.by.trap, models.map((m) => m.model)) : `<div class="empty-state">No results yet.</div>`;
  if (s) $("#coverage").innerHTML = Object.entries(s.coverage).filter(([d]) => ["trap", "reasoning", "skin", "difficulty"].includes(d)).map(([dim, c]) => {
    const mx = Math.max(...Object.values(c));
    return `<div class="covcol"><h3>${esc(dim)}</h3>${Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, n]) => `<div class="covrow"><span>${esc(nice(k))}</span><div class="covbar" style="width:${(100 * n) / mx}%" data-tip="${esc(nice(k))}: ${n} tasks"></div><span class="muted">${n}</span></div>`).join("")}</div>`;
  }).join("");
  if (f) {
    const rej = Object.entries(f.rejections_by_gate);
    const mx = Math.max(1, ...rej.map((r) => r[1]));
    $("#health").innerHTML = rej.length ? rej.map(([g, n]) => `<div class="health-row"><span>${esc(GATE_NAMES[g] || nice(g))}</span><div class="health-bar" style="width:${(100 * n) / mx}%" data-tip="${n} candidates rejected by ${esc(g)}"></div><span class="muted">${n}</span></div>`).join("") + `<p class="muted">${f.attempts} candidates tried, ${f.accepted} kept (${pct(f.acceptance_rate)}) in ${f.seconds}s. Unfilled cells: ${f.unfilled_slots.length}.</p>` : "No rejections recorded.";
  }
}
function dumbbell(models) {
  const ms = [...models].sort((a, b) => b.acc_trap - a.acc_trap);
  const W = 560, rowH = 34, L = 150, R = 24, T = 26, H = T + ms.length * rowH + 26;
  const x = (v) => L + v * (W - L - R);
  let g = `<div class="legend"><span><span class="dot clean"></span>Clean chart</span><span><span class="dot trap"></span>Trap chart</span></div>`;
  g += `<svg viewBox="0 0 ${W} ${H}" width="100%">`;
  for (const t of [0, 0.25, 0.5, 0.75, 1]) g += `<line class="axis" x1="${x(t)}" x2="${x(t)}" y1="${T - 8}" y2="${H - 20}"/><text class="lbl2" x="${x(t)}" y="${H - 4}" text-anchor="middle">${t * 100}%</text>`;
  ms.forEach((m, i) => {
    const y = T + i * rowH + rowH / 2;
    const tipTxt = `<b>${esc(m.model)}</b><br>clean ${pct(m.acc_clean)} → trap ${pct(m.acc_trap)}<br>Δ ${Math.round(100 * m.delta)} pts (95% CI ${Math.round(100 * m.delta_ci[0])}–${Math.round(100 * m.delta_ci[1])})<br>${m.n_tasks} pairs`;
    g += `<text x="${L - 10}" y="${y + 4}" text-anchor="end">${esc(m.model)}</text>`;
    g += `<line x1="${x(m.acc_trap)}" x2="${x(m.acc_clean)}" y1="${y}" y2="${y}" stroke="var(--text-2)" stroke-width="2"/>`;
    g += `<circle cx="${x(m.acc_clean)}" cy="${y}" r="7" fill="var(--clean)" stroke="var(--surface)" stroke-width="2"/>`;
    g += `<circle cx="${x(m.acc_trap)}" cy="${y}" r="7" fill="var(--trap)" stroke="var(--surface)" stroke-width="2"/>`;
    g += `<rect x="${L}" y="${y - rowH / 2}" width="${W - L - R}" height="${rowH}" fill="transparent" data-tip="${esc(tipTxt)}"/>`;
  });
  return g + `</svg>`;
}
function heatmap(rows, models) {
  const traps = [...new Set(rows.map((r) => r.group))].sort();
  const cell = {}; rows.forEach((r) => (cell[`${r.model}|${r.group}`] = r));
  const W = 560, L = 150, T = 70, cw = (W - L - 10) / traps.length, ch = 34, H = T + models.length * ch + 8, PAD = 56;
  const step = (d) => { const v = Math.max(0, Math.min(0.6, d)) / 0.6; return `var(--seq-${Math.round(v * 7)})`; };
  let g = `<svg viewBox="0 0 ${W + PAD} ${H}" width="100%">`;
  traps.forEach((t, j) => (g += `<text x="${L + j * cw + cw / 2}" y="${T - 10}" text-anchor="start" transform="rotate(-30 ${L + j * cw + cw / 2} ${T - 10})">${esc(nice(t))}</text>`));
  models.forEach((m, i) => {
    g += `<text x="${L - 10}" y="${T + i * ch + ch / 2 + 4}" text-anchor="end">${esc(m)}</text>`;
    traps.forEach((t, j) => {
      const r = cell[`${m}|${t}`];
      if (!r) return;
      const sig = r.delta_ci[0] > 0;
      const tipTxt = `<b>${esc(m)}</b> · ${esc(nice(t))}<br>clean ${pct(r.acc_clean)} → trap ${pct(r.acc_trap)}<br>Δ ${Math.round(100 * r.delta)} pts, 95% CI ${Math.round(100 * r.delta_ci[0])}–${Math.round(100 * r.delta_ci[1])}${sig ? " (significant)" : ""}<br>n=${r.n} pairs`;
      const strong = r.delta > 0.3;
      g += `<rect x="${L + j * cw + 1}" y="${T + i * ch + 1}" width="${cw - 2}" height="${ch - 2}" rx="4" fill="${step(r.delta)}" data-tip="${esc(tipTxt)}"/>`;
      g += `<text x="${L + j * cw + cw / 2}" y="${T + i * ch + ch / 2 + 4}" text-anchor="middle" style="fill:${strong ? "var(--hm-ink-strong)" : "var(--text)"};pointer-events:none">${Math.round(100 * r.delta) === 0 ? "0" : (r.delta > 0 ? "−" : "+") + Math.abs(Math.round(100 * r.delta))}${sig ? "*" : ""}</text>`;
    });
  });
  return g + `</svg><p class="muted">Numbers are percentage points lost on the trap chart; * = 95% CI excludes zero.</p>`;
}

/* ---------------- EXPLORE ---------------- */
let TASKS = [];
async function loadExplore() {
  TASKS = await api("/api/tasks");
  ["#xTrap", "#xReason", "#xSkin", "#xFlips"].forEach((s) => ($(s).onchange = renderCards));
  renderCards();
}
function renderCards() {
  const ft = $("#xTrap").value, fr = $("#xReason").value, fs = $("#xSkin").value, flips = $("#xFlips").checked;
  const list = TASKS.filter((t) => (!ft || t.trap === ft) && (!fr || t.reasoning === fr) && (!fs || t.skin === fs) &&
    (!flips || Object.values(t.results).some((r) => r.clean >= 0.5 && r.trap < 0.5)));
  $("#xCount").textContent = `${list.length} of ${TASKS.length} tasks`;
  $("#cards").innerHTML = list.slice(0, 120).map((t) => {
    const res = Object.entries(t.results).map(([m, r]) => `<span class="pill" data-tip="${esc(m)}: clean ${pct(r.clean)}, trap ${pct(r.trap)}">${esc(m)} <span class="${r.clean >= 0.5 ? "ok-ink" : "no-ink"}">${r.clean >= 0.5 ? "✓" : "✗"}</span>→<span class="${r.trap >= 0.5 ? "ok-ink" : "no-ink"}">${r.trap >= 0.5 ? "✓" : "✗"}</span></span>`).join("");
    return `<div class="tcard" data-id="${esc(t.task_id)}"><img loading="lazy" src="/api/img/${encodeURIComponent(t.task_id)}/trap.png" alt="trap chart">
      <div class="body"><div class="meta"><span class="chip trapc">${esc(nice(t.trap))}</span><span class="chip">${esc(nice(t.reasoning))}</span><span class="chip">${esc(t.skin)}</span><span class="chip">${esc(t.difficulty)}</span></div>
      <div class="qq">${esc(t.question)}</div><div class="res">${res}</div></div></div>`;
  }).join("") + (list.length > 120 ? `<p class="muted">Showing first 120 — narrow the filters to see more.</p>` : "");
  document.querySelectorAll(".tcard").forEach((c) => (c.onclick = () => openTask(c.dataset.id)));
}
async function openTask(id) {
  const t = await api(`/api/task/${encodeURIComponent(id)}`);
  const src = (v) => `/api/img/${encodeURIComponent(id)}/${v}.png`;
  const rows = t.responses.sort((a, b) => (a.model + a.variant + a.repeat).localeCompare(b.model + b.variant + b.repeat))
    .map((r) => `<tr><td>${esc(r.model)}</td><td><span class="dot ${r.variant}"></span> ${esc(r.variant)}${r.repeat ? ` #${r.repeat + 1}` : ""}</td><td>${esc(r.final)}</td><td class="${r.correct ? "ok-ink" : "no-ink"}">${r.correct ? "✓ correct" : "✗ wrong"}</td></tr>`).join("");
  $("#modalBody").innerHTML = `<div class="pair">${figure(src("clean"), "clean", "Clean reference", t.marks.clean, t.question, t.answer, t.data, true)}
    ${figure(src("trap"), "trap", `Trap: ${nice(t.data.spec.trap)}`, t.marks.trap, t.question, t.answer, t.data, true)}</div>
    <div class="qa"><div class="card"><div class="muted">${esc(t.data.domain)} · ${esc(nice(t.question.reasoning))} · ${esc(t.data.spec.difficulty)}</div>
      <div class="q">${esc(t.question.text)}</div><div class="ans"><span class="muted">Verified answer</span>${fmtAnswer(t.answer, t.question)}</div>
      ${rows ? `<table class="m"><tr><th>Model</th><th>Chart</th><th>Its answer</th><th></th></tr>${rows}</table>` : `<p class="muted">No model responses for this task yet.</p>`}</div>
      <div class="card"><h2>Validation gates</h2>${gatesList(t.gates)}</div></div>`;
  $("#modal").hidden = false;
}
$("#modalClose").onclick = () => ($("#modal").hidden = true);
$("#modal").onclick = (e) => { if (e.target.id === "modal") $("#modal").hidden = true; };
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("#modal").hidden = true; });

/* ---------------- BEAT THE AI ---------------- */
let H = null, score = [0, 0];
async function humanNext() {
  H = await api("/api/human/next");
  $("#hImg").innerHTML = `<img src="/api/img/${encodeURIComponent(H.task_id)}/${H.variant}.png" alt="chart"><svg viewBox="0 0 900 540" id="hSvg"></svg>`;
  $("#hQ").textContent = H.question;
  $("#hInput").innerHTML = H.kind === "label"
    ? `<select id="hAns">${H.options.map((o) => `<option>${esc(o)}</option>`).join("")}</select>`
    : `<input id="hAns" type="text" inputmode="decimal" placeholder="${H.kind === "integer" ? "a whole number" : `a number${H.unit ? ` in ${esc(H.unit)}` : ""}`}" autocomplete="off">`;
  $("#hResult").innerHTML = "";
  $("#hSubmit").disabled = false;
  $("#hAns").focus();
}
$("#hNext").onclick = humanNext;
$("#hSubmit").onclick = async () => {
  const v = $("#hAns").value.trim();
  if (!v) return;
  $("#hSubmit").disabled = true;
  const r = await api("/api/human", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ task_id: H.task_id, variant: H.variant, answer: v }) });
  score[0] += r.correct ? 1 : 0; score[1] += 1;
  $("#hScore").textContent = `Your score · ${score[0]} / ${score[1]}`;
  const t = await api(`/api/task/${encodeURIComponent(H.task_id)}`);
  const ms = relevantMarks(r.marks, t.question, t.answer, t.data);
  $("#hSvg").innerHTML = ms.map((m) => `<circle class="hl" cx="${m.px}" cy="${m.py}" r="13"/>`).join("");
  const models = r.models.map((m) => `<tr><td>${esc(m.model)}</td><td>${esc(m.final)}</td><td class="${m.correct ? "ok-ink" : "no-ink"}">${m.correct ? "✓" : "✗"}</td></tr>`).join("");
  $("#hResult").innerHTML = `<div class="verdict"><span class="${r.correct ? "ok-ink" : "no-ink"}">${r.correct ? "✓ Correct" : "✗ Not quite"}</span> — verified answer: <b>${esc(typeof r.truth === "number" ? +r.truth.toPrecision(4) : r.truth)}</b>${r.tolerance ? ` (± ${+r.tolerance.toPrecision(3)})` : ""}.
    <div class="muted">This was the <b>${H.variant}</b> version${H.variant === "trap" ? ` (${esc(nice(t.data.spec.trap))})` : ""}.</div></div>
    ${models ? `<table class="m"><tr><th>Model</th><th>Its answer here</th><th></th></tr>${models}</table>` : ""}`;
};
document.addEventListener("keydown", (e) => { if (e.key === "Enter" && $("#tab-human").classList.contains("active") && !$("#hSubmit").disabled) $("#hSubmit").click(); });

/* ---------------- hero demo ---------------- */
async function loadDemo() {
  const id = "cli-line-reversed_time-delta-e-88000";
  try {
    const t = await api(`/api/task/${encodeURIComponent(id)}`);
    $("#demoClean").src = `/api/img/${encodeURIComponent(id)}/clean.png`;
    $("#demoTrap").src = `/api/img/${encodeURIComponent(id)}/trap.png`;
    $("#demoQ").innerHTML = `<b style="color:var(--text)">Q.</b> ${esc(t.question.text)} <span class="muted">· verified answer ${fmtAnswer(t.answer, t.question).replace('class="v"', 'style="font-family:var(--mono);color:var(--text);font-weight:700"')}</span>`;
    const by = {}; t.responses.forEach((r) => { (by[r.model] ||= {})[r.variant] = r; });
    const pick = Object.entries(by).find(([m, v]) => v.clean && v.trap && v.clean.correct && !v.trap.correct);
    if (pick) {
      const [m, v] = pick;
      $("#demoAns").innerHTML = `<div class="verdict-chip right"><span>On the clean chart</span><span class="num">${esc(v.clean.final)}</span><span class="ok-ink">✓</span></div>
        <div class="verdict-chip wrong"><span>On the trap chart</span><span class="num">${esc(v.trap.final)}</span><span class="no-ink">✗</span></div>`;
      $("#demoFoot").textContent = `${m} · same data, same question. Only the time axis direction changed, and the spike became a drop.`;
    }
  } catch (e) { $("#demo").style.display = "none"; }
}
loadDemo();

/* ---------------- boot ---------------- */
addEventListener("hashchange", () => { const n = location.hash.slice(1); if (document.getElementById(`tab-${n}`)) showTab(n); });
initFactory().then(() => showTab((location.hash || "#factory").slice(1)));
