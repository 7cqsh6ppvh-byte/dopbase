// The HTML report page. build.ts replaces the data placeholder with the run.
// The page script avoids template literals so this file can hold it as one.
export const PAGE = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Dopbase e2e report</title>
<style>
:root {
  --bg: #f5f6f8; --surface: #ffffff; --fg: #18202c; --muted: #5d6676; --line: #dfe3ea;
  --accent: #3554c8; --accent-soft: #e8edfb;
  --pass: #1c7a45; --pass-soft: #e2f3e9; --fail: #b42318; --fail-soft: #fbe8e6;
  --flaky: #8a5a00; --flaky-soft: #fbf1db; --skip: #6b7280; --skip-soft: #eef0f3;
  --code: #eef1f5;
  --sans: ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #11151b; --surface: #181e27; --fg: #e3e7ee; --muted: #9aa3b2; --line: #2a323e;
    --accent: #8aa4ff; --accent-soft: #1e2943;
    --pass: #6fd39b; --pass-soft: #15301f; --fail: #ff8f86; --fail-soft: #3a1d1c;
    --flaky: #f0c46e; --flaky-soft: #33290f; --skip: #9aa3b2; --skip-soft: #222a35;
    --code: #141a22; color-scheme: dark;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--fg); font: 15px/1.55 var(--sans); }
.wrap { max-width: 1120px; margin: 0 auto; padding: 28px 16px 64px; display: flex; flex-direction: column; gap: 20px; }
h1 { font-size: 1.5rem; margin: 0; }
h2 { font-size: 1.1rem; margin: 0; }
h3 { font-size: 0.98rem; margin: 0; }
code, .mono { font-family: var(--mono); font-size: 0.85em; }
a { color: var(--accent); }
.meta { display: flex; flex-wrap: wrap; gap: 6px 16px; color: var(--muted); font-family: var(--mono); font-size: 0.8rem; }
.totals { display: flex; flex-wrap: wrap; gap: 10px; }
.total { padding: 6px 12px; border-radius: 8px; font-weight: 600; font-variant-numeric: tabular-nums; }
.passed { color: var(--pass); } .failed { color: var(--fail); } .flaky { color: var(--flaky); } .skipped { color: var(--skip); }
.total.passed { background: var(--pass-soft); } .total.failed { background: var(--fail-soft); }
.total.flaky { background: var(--flaky-soft); } .total.skipped { background: var(--skip-soft); }
.total.time { background: var(--surface); border: 1px solid var(--line); color: var(--fg); }
nav.tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
nav.tabs a { padding: 8px 14px; text-decoration: none; color: var(--muted); border-bottom: 2px solid transparent; font-weight: 600; }
nav.tabs a.on { color: var(--fg); border-color: var(--accent); }
nav.tabs a:focus-visible, button:focus-visible, select:focus-visible, input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.panel { display: flex; flex-direction: column; gap: 16px; }
.panel[hidden] { display: none; }
.box { background: var(--surface); border: 1px solid var(--line); border-radius: 10px; overflow-x: auto; }
table { border-collapse: collapse; width: 100%; font-size: 0.9rem; }
th, td { text-align: left; padding: 9px 12px; border-top: 1px solid var(--line); vertical-align: top; }
thead th { border-top: 0; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
td.num { font-variant-numeric: tabular-nums; text-align: right; }
.pill { display: inline-block; font-family: var(--mono); font-size: 0.7rem; font-weight: 700; padding: 1px 7px; border-radius: 999px; text-transform: uppercase; letter-spacing: 0.03em; }
.pill.passed, .pill.covered { background: var(--pass-soft); color: var(--pass); }
.pill.failed, .pill.missing { background: var(--fail-soft); color: var(--fail); }
.pill.flaky, .pill.skippedcov { background: var(--flaky-soft); color: var(--flaky); }
.pill.skipped { background: var(--skip-soft); color: var(--skip); }
.tag { font-family: var(--mono); font-size: 0.72rem; color: var(--muted); background: var(--code); padding: 1px 6px; border-radius: 4px; }
.filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.filters select, .filters input { font: inherit; font-size: 0.88rem; padding: 6px 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--surface); color: var(--fg); }
.filters input { min-width: 220px; flex: 1; }
.count { color: var(--muted); font-size: 0.85rem; }
details.scn { background: var(--surface); border: 1px solid var(--line); border-radius: 10px; }
details.scn > summary { list-style: none; cursor: pointer; padding: 10px 14px; display: grid; grid-template-columns: 70px 1fr auto; gap: 10px; align-items: baseline; }
details.scn > summary::-webkit-details-marker { display: none; }
details.scn[open] > summary { border-bottom: 1px solid var(--line); }
.scn-title { font-weight: 600; }
.scn-sub { color: var(--muted); font-size: 0.8rem; font-family: var(--mono); }
.scn-body { padding: 12px 14px 14px; display: flex; flex-direction: column; gap: 10px; }
.desc { color: var(--muted); }
ol.steps { margin: 0; padding-left: 22px; display: flex; flex-direction: column; gap: 4px; }
ol.steps li { padding-left: 4px; }
ol.steps .st { display: inline-flex; gap: 8px; align-items: baseline; flex-wrap: wrap; }
.ms { color: var(--muted); font-size: 0.78rem; font-variant-numeric: tabular-nums; }
.err { background: var(--fail-soft); color: var(--fail); border-radius: 8px; padding: 10px 12px; font-family: var(--mono); font-size: 0.8rem; white-space: pre-wrap; overflow-x: auto; margin: 0; }
pre.out { background: var(--code); border-radius: 8px; padding: 10px 12px; font-family: var(--mono); font-size: 0.78rem; white-space: pre-wrap; max-height: 320px; overflow: auto; margin: 0; }
.att { display: flex; flex-wrap: wrap; gap: 8px; font-size: 0.85rem; }
.shots { display: flex; flex-wrap: wrap; gap: 10px; }
.shots figure { margin: 0; width: 220px; display: flex; flex-direction: column; gap: 4px; }
.shots img { width: 100%; border: 1px solid var(--line); border-radius: 6px; }
.shots figcaption { font-size: 0.75rem; color: var(--muted); }
.rerun { font-family: var(--mono); font-size: 0.8rem; background: var(--code); padding: 6px 10px; border-radius: 6px; overflow-x: auto; white-space: nowrap; }
.grid td, .grid th { text-align: center; }
.grid td:first-child, .grid th:first-child { text-align: left; font-family: var(--mono); font-size: 0.8rem; }
.cell { font-weight: 700; }
.cell.ok { color: var(--pass); } .cell.bad { background: var(--fail-soft); color: var(--fail); }
.empty { color: var(--muted); padding: 18px; }
.bar { height: 6px; border-radius: 3px; background: var(--fail-soft); overflow: hidden; min-width: 80px; }
.bar > span { display: block; height: 100%; background: var(--pass); }
@media (max-width: 640px) { details.scn > summary { grid-template-columns: 1fr; } .shots figure { width: 100%; } }
</style>
</head>
<body>
<div class="wrap">
  <header style="display:flex;flex-direction:column;gap:10px">
    <h1>Dopbase e2e report</h1>
    <div class="meta" id="meta"></div>
    <div class="totals" id="totals"></div>
  </header>
  <nav class="tabs" id="tabs">
    <a href="#suites" data-tab="suites">Suites</a>
    <a href="#scenarios" data-tab="scenarios">Scenarios</a>
    <a href="#coverage" data-tab="coverage">Coverage</a>
    <a href="#failures" data-tab="failures">Failures</a>
  </nav>
  <section class="panel" id="panel-suites"></section>
  <section class="panel" id="panel-scenarios" hidden>
    <div class="filters">
      <select id="f-suite" aria-label="Suite"><option value="">All suites</option></select>
      <select id="f-tag" aria-label="Tag"><option value="">All tags</option></select>
      <select id="f-status" aria-label="Status"><option value="">Any status</option><option>passed</option><option>failed</option><option>flaky</option><option>skipped</option></select>
      <input id="f-text" type="search" placeholder="Search titles and steps" aria-label="Search">
      <span class="count" id="f-count"></span>
    </div>
    <div id="scenario-list" style="display:flex;flex-direction:column;gap:8px"></div>
  </section>
  <section class="panel" id="panel-coverage" hidden></section>
  <section class="panel" id="panel-failures" hidden></section>
</div>
<script id="data" type="application/json">/*__DATA__*/null</script>
<script>
(function () {
  var data = JSON.parse(document.getElementById("data").textContent) || {};
  var run = data.run || { meta: {}, tests: [], errors: [] };
  var tests = run.tests || [];
  var SUITES = ["cli", "api", "ui", "journeys"];
  var LABEL = { cli: "CLI", api: "API", ui: "UI", journeys: "Journeys" };

  function esc(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function rich(s) { return esc(s).replace(/\x60([^\x60]+)\x60/g, "<code>$1</code>"); }
  // Files under .e2e/ link relative to report/, so the CI artifact (which
  // holds .e2e/'s contents at its root) still opens them once extracted.
  function link(path) {
    var p = String(path);
    var rel = p.indexOf(".e2e/") === 0 ? "../" + p.slice(".e2e/".length) : "../../" + p;
    return rel.split("/").map(encodeURIComponent).join("/");
  }
  function time(ms) {
    if (ms == null) return "";
    if (ms < 1000) return ms + "ms";
    var s = ms / 1000;
    if (s < 60) return s.toFixed(1) + "s";
    return Math.floor(s / 60) + "m " + Math.round(s % 60) + "s";
  }
  function count(list, status) { return list.filter(function (t) { return t.status === status; }).length; }
  function $(id) { return document.getElementById(id); }

  // Header
  var m = run.meta || {};
  $("meta").innerHTML = [
    m.startedAt ? new Date(m.startedAt).toLocaleString() : "no run found",
    m.version ? "v" + m.version : "",
    m.branch ? m.branch + (m.commit ? " @" + m.commit : "") : "",
    m.binary ? "binary " + m.binary : "",
    m.grep ? "grep " + m.grep : ""
  ].filter(Boolean).map(function (x) { return "<span>" + esc(x) + "</span>"; }).join("");
  $("totals").innerHTML =
    '<span class="total passed">✓ ' + count(tests, "passed") + ' passed</span>' +
    '<span class="total failed">✗ ' + count(tests, "failed") + ' failed</span>' +
    '<span class="total flaky">~ ' + count(tests, "flaky") + ' flaky</span>' +
    '<span class="total skipped">↷ ' + count(tests, "skipped") + ' skipped</span>' +
    '<span class="total time">' + time(m.durationMs) + '</span>';

  // Suites tab
  function suitesPanel() {
    var rows = "";
    (data.unit || []).forEach(function (l) {
      rows += "<tr><td>" + esc(l.name) + ' <span class="tag">' + esc(l.command) + "</span></td><td class=num>–</td>" +
        '<td><span class="pill ' + l.status + '">' + l.status + "</span></td><td class=num></td><td class=num>" + time(l.durationMs) + "</td></tr>";
    });
    SUITES.forEach(function (s) {
      var list = tests.filter(function (t) { return t.project === s; });
      if (!list.length) return;
      var files = {}; list.forEach(function (t) { files[t.file] = 1; });
      var dur = list.reduce(function (n, t) { return n + (t.durationMs || 0); }, 0);
      var failed = count(list, "failed");
      rows += "<tr><td>" + LABEL[s] + "</td><td class=num>" + Object.keys(files).length + "</td>" +
        "<td>" + '<span class="passed">' + count(list, "passed") + " passed</span>" +
        (failed ? ', <span class="failed">' + failed + " failed</span>" : "") +
        (count(list, "flaky") ? ', <span class="flaky">' + count(list, "flaky") + " flaky</span>" : "") +
        (count(list, "skipped") ? ', <span class="skipped">' + count(list, "skipped") + " skipped</span>" : "") +
        "</td><td class=num>" + list.length + "</td><td class=num>" + time(dur) + "</td></tr>";
    });
    var html = '<div class="box"><table><thead><tr><th>Layer</th><th class=num>Files</th><th>Result</th><th class=num>Tests</th><th class=num>Time</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan=5 class="empty">No results. Run bun run test:e2e first.</td></tr>') + "</tbody></table></div>";
    if (data.coverage) {
      html += "<h2>Coverage</h2><div class=box><table><tbody>" + data.coverage.surfaces.map(function (s) {
        var done = s.covered + s.skipped, pct = s.total ? Math.round(done * 100 / s.total) : 100;
        return "<tr><td>" + esc(s.label) + "</td><td class=num>" + done + "/" + s.total + '</td><td style="width:50%"><div class=bar><span style="width:' + pct + '%"></span></div></td>' +
          "<td>" + (s.missing ? '<span class="failed">' + s.missing + " missing</span>" : '<span class="passed">complete</span>') + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    }
    var matrices = [];
    tests.forEach(function (t) {
      (t.attachments || []).forEach(function (a) {
        if (a.name === "access-matrix.json" && a.text) {
          try { matrices.push({ test: t, matrix: JSON.parse(a.text) }); } catch (e) {}
        }
      });
    });
    matrices.forEach(function (x) { html += matrixGrid(x.test, x.matrix); });
    if ((run.errors || []).length) {
      html += "<h2>Errors outside tests</h2>" + run.errors.map(function (e) { return '<pre class="err">' + esc(e) + "</pre>"; }).join("");
    }
    $("panel-suites").innerHTML = html;
  }

  // matrix: { columns: [action], rows: [{ label, cells: [{ expected, actual }] }] }
  function matrixGrid(test, matrix) {
    var bad = [];
    var body = (matrix.rows || []).map(function (r) {
      return "<tr><td>" + esc(r.label) + "</td>" + (r.cells || []).map(function (c, i) {
        var ok = c.expected === c.actual;
        if (!ok) bad.push(r.label + " · " + matrix.columns[i] + ": expected " + c.expected + ", got " + c.actual);
        var mark = c.actual === "allow" ? "✓" : c.actual === "deny" ? "✗" : esc(c.actual);
        return '<td class="cell ' + (ok ? "ok" : "bad") + '" title="expected ' + esc(c.expected) + '">' + mark + (ok ? "" : "!") + "</td>";
      }).join("") + "</tr>";
    }).join("");
    return "<h2>Access matrix</h2><p class=count>From " + esc(test.file) + ". ✓ allow, ✗ deny. Green matches the expected result; red cells broke.</p>" +
      '<div class="box grid"><table><thead><tr><th>Who</th>' + (matrix.columns || []).map(function (c) { return "<th>" + esc(c) + "</th>"; }).join("") +
      "</tr></thead><tbody>" + body + "</tbody></table></div>" +
      (bad.length ? '<pre class="err">' + esc(bad.join("\n")) + "</pre>" : "");
  }

  // Scenarios tab
  function stepsHtml(steps) {
    if (!steps || !steps.length) return "";
    return '<ol class="steps">' + steps.map(function (s) {
      return "<li><span class=st><span class=" + s.status + ">" + (s.status === "passed" ? "✓" : "✗") + "</span> " + rich(s.title) +
        ' <span class=ms>' + time(s.durationMs) + "</span>" +
        (s.screenshot ? ' <a href="' + link(s.screenshot) + '" target="_blank" rel="noopener">screenshot</a>' : "") + "</span>" +
        (s.error && s.status === "failed" && !(s.steps || []).length ? '<pre class="err">' + esc(s.error) + "</pre>" : "") +
        stepsHtml(s.steps) + "</li>";
    }).join("") + "</ol>";
  }
  function rerun(t) {
    // Same escaping as e2e/run.ts: a regex for --grep, single-quoted for the shell.
    var pattern = t.title.slice(0, 60).replace(/[.*+?^$\{}()|[\]\\]/g, "\\$&").replace(/'/g, "'\\''");
    return "bun run test:e2e --project " + t.project + " --grep '" + pattern + "'";
  }
  function attachmentsHtml(t, failureView) {
    var out = "", files = [];
    (t.attachments || []).forEach(function (a) {
      if (a.name.indexOf("screenshot: ") === 0) return;
      if (a.path) files.push('<a href="' + link(a.path) + '" target="_blank" rel="noopener">' + esc(a.name) + "</a>");
    });
    if (files.length) out += '<div class=att>' + files.join("") + "</div>";
    if (failureView) {
      var shots = (t.attachments || []).filter(function (a) { return a.contentType === "image/png" && a.path; });
      if (shots.length) out += '<div class=shots>' + shots.slice(-4).map(function (a) {
        return '<figure><a href="' + link(a.path) + '" target="_blank" rel="noopener"><img loading="lazy" src="' + link(a.path) + '" alt="' + esc(a.name) + '"></a><figcaption>' + esc(a.name) + "</figcaption></figure>";
      }).join("") + "</div>";
    }
    (t.attachments || []).forEach(function (a) {
      if (!a.text) return;
      if (a.name === "access-matrix.json") return;
      if (!failureView && a.name.indexOf("cli: ") !== 0) return;
      out += "<details><summary>" + esc(a.name) + '</summary><pre class="out">' + esc(failureView && a.name === "server.log" ? a.text.split("\n").slice(-40).join("\n") : a.text) + "</pre></details>";
    });
    return out;
  }
  function scenario(t, failureView) {
    return '<details class="scn"' + (failureView ? " open" : "") + "><summary>" +
      '<span><span class="pill ' + t.status + '">' + t.status + "</span></span>" +
      '<span><span class="scn-title">' + esc(t.title) + '</span><br><span class="scn-sub">' + esc(t.file) + ":" + t.line + "</span></span>" +
      '<span class="ms">' + (t.tags || []).map(function (g) { return '<span class="tag">' + esc(g) + "</span> "; }).join("") + time(t.durationMs) + "</span>" +
      '</summary><div class="scn-body">' +
      (t.description ? '<p class="desc">' + rich(t.description) + "</p>" : '<p class="desc failed">No description.</p>') +
      (failureView && t.failedStep ? "<div>Failed at step: <b>" + rich(t.failedStep) + "</b></div>" : "") +
      (t.error && t.status !== "passed" ? '<pre class="err">' + esc(t.error.message) + (t.error.location ? "\n  at " + esc(t.error.location) : "") + "</pre>" : "") +
      stepsHtml(t.steps) + attachmentsHtml(t, failureView) +
      (t.status === "failed" || t.status === "flaky" ? '<div class="rerun">' + esc(rerun(t)) + "</div>" : "") +
      "</div></details>";
  }

  var suiteSel = $("f-suite"), tagSel = $("f-tag");
  SUITES.forEach(function (s) { if (tests.some(function (t) { return t.project === s; })) suiteSel.insertAdjacentHTML("beforeend", '<option value="' + s + '">' + LABEL[s] + "</option>"); });
  var tags = {}; tests.forEach(function (t) { (t.tags || []).forEach(function (g) { tags[g] = 1; }); });
  Object.keys(tags).sort().forEach(function (g) { tagSel.insertAdjacentHTML("beforeend", "<option>" + esc(g) + "</option>"); });
  function flat(steps) { return (steps || []).map(function (s) { return s.title + " " + flat(s.steps); }).join(" "); }
  function renderScenarios() {
    var suite = suiteSel.value, tag = tagSel.value, status = $("f-status").value, text = $("f-text").value.toLowerCase();
    var list = tests.filter(function (t) {
      if (suite && t.project !== suite) return false;
      if (tag && (t.tags || []).indexOf(tag) < 0) return false;
      if (status && t.status !== status) return false;
      if (text && (t.title + " " + (t.description || "") + " " + t.file + " " + flat(t.steps)).toLowerCase().indexOf(text) < 0) return false;
      return true;
    });
    $("f-count").textContent = list.length + " of " + tests.length;
    $("scenario-list").innerHTML = list.map(function (t) { return scenario(t, false); }).join("") || '<p class="empty">Nothing matches.</p>';
  }
  ["f-suite", "f-tag", "f-status", "f-text"].forEach(function (id) { $(id).addEventListener("input", renderScenarios); });

  // Coverage tab
  function coveragePanel() {
    var c = data.coverage;
    if (!c) { $("panel-coverage").innerHTML = '<p class="empty">No coverage data. It is written by bun run test:e2e.</p>'; return; }
    var html = "<p class=count>Mode: " + esc(c.mode) + (c.fullRun ? "" : " (partial run, report only)") + ". A command, route or page counts as covered when a test in its own suite hits it.</p>";
    c.surfaces.forEach(function (s) {
      html += "<h2>" + esc(s.label) + " · " + (s.covered + s.skipped) + "/" + s.total + "</h2><div class=box><table><thead><tr><th>Entry</th><th>Status</th><th>Tests / reason</th></tr></thead><tbody>" +
        s.entries.slice().sort(function (a, b) { var o = { missing: 0, skipped: 1, covered: 2 }; return o[a.status] - o[b.status] || (a.id < b.id ? -1 : 1); }).map(function (e) {
          var cls = e.status === "skipped" ? "skippedcov" : e.status;
          return '<tr><td class="mono">' + esc(e.id) + '</td><td><span class="pill ' + cls + '">' + e.status + "</span></td><td>" +
            (e.reason ? esc(e.reason) : e.tests.map(esc).join("<br>")) + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    });
    if (c.unexplained.length) {
      html += "<h2>Tests without a description or steps</h2><div class=box><table><tbody>" + c.unexplained.map(function (u) {
        return "<tr><td>" + esc(u.test) + "</td><td>no " + esc(u.lacks.join(", no ")) + "</td></tr>";
      }).join("") + "</tbody></table></div>";
    }
    $("panel-coverage").innerHTML = html;
  }

  // Failures tab
  function failuresPanel() {
    var list = tests.filter(function (t) { return t.status === "failed" || t.status === "flaky"; });
    $("panel-failures").innerHTML = list.length ? list.map(function (t) { return scenario(t, true); }).join("") : '<p class="empty">No failures.</p>';
    var tab = document.querySelector('[data-tab="failures"]');
    tab.textContent = "Failures" + (list.length ? " (" + list.length + ")" : "");
  }

  function show(requested) {
    var name = requested || (location.hash || "#suites").slice(1);
    if (!$("panel-" + name)) name = "suites";
    ["suites", "scenarios", "coverage", "failures"].forEach(function (n) {
      $("panel-" + n).hidden = n !== name;
      document.querySelector('[data-tab="' + n + '"]').classList.toggle("on", n === name);
    });
  }
  suitesPanel(); renderScenarios(); coveragePanel(); failuresPanel();
  window.addEventListener("hashchange", function () { show(); });
  // Tabs switch on click too, for viewers where the hash can't change.
  Array.prototype.forEach.call(document.querySelectorAll("[data-tab]"), function (tab) {
    tab.addEventListener("click", function (event) {
      event.preventDefault();
      var name = tab.getAttribute("data-tab");
      try { history.replaceState(null, "", "#" + name); } catch (e) {}
      show(name);
    });
  });
  var failing = tests.some(function (t) { return t.status === "failed"; });
  show(location.hash ? undefined : failing ? "failures" : "suites");
})();
</script>
</body>
</html>
`;
