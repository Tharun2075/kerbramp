// Kerbramp screen. Everything that comes from a page or a model is written with textContent, never as HTML.
const $ = s => document.querySelector(s);
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const many = (n, one, more = one + "s") => `${n} ${n === 1 ? one : more}`;
function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value" || k === "checked") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat().filter(k => k != null && k !== false));
  return el;
}
const ICON = {
  step: "M5 12h14", kept: "M5 13l4.5 4.5L19 7", undone: "M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-2",
  refused: "M6 6l12 12M18 6L6 18", ask: "M9 9a3 3 0 1 1 4 2.8c-.8.4-1 1-1 2.2M12 18v.1",
};
function icon(name, cls = "") {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS(s.namespaceURI, "path");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("class", "ico " + cls); s.setAttribute("aria-hidden", "true");
  p.setAttribute("d", ICON[name]); s.append(p);
  return s;
}

// Plain names. [what is wrong, what the repair is, label on the page]
const RULE = {
  "image-alt": ["An image has no description", "Image description", "image, no description"],
  "button-name": ["A button has no name", "Button name", "button, no name"],
  "link-name": ["A link has no name", "Link name", "link, no name"],
  "label": ["A form field has no label", "Field label", "field, no label"],
  "select-name": ["A choice list has no label", "Field label", "list, no label"],
  "frame-title": ["An embedded frame has no title", "Frame title", "frame, no title"],
  "html-has-lang": ["The page does not say its language", "Page language", "no language"],
  "html-lang-valid": ["The page language is not valid", "Page language", "wrong language"],
  "document-title": ["The page has no title", "Page title", "no title"],
  "color-contrast": ["Text is too pale to read", "Text colour", "too pale"],
  "heading-order": ["A heading level is skipped", "Heading level", "level skipped"],
  "empty-heading": ["A heading is empty", "Heading text", "empty heading"],
  "listitem": ["A list item is out of place", "Tab or menu structure", "list item out of place"],
  "video-caption": ["A video may have no captions", "Video captions", "captions?"],
  "meta-viewport": ["Zooming is blocked", "Zoom setting", "zoom blocked"],
  "input-image-alt": ["An image button has no description", "Button description", "button, no name"],
  "svg-img-alt": ["A drawing has no description", "Image description", "image, no description"],
};
const rule = id => RULE[id] || [`Barrier: ${String(id).replaceAll("-", " ")}`, `Repair: ${String(id).replaceAll("-", " ")}`, String(id).replaceAll("-", " ")];
const ERROR = {
  bad_url: ["That is not a web address we can read. Check the spelling, for example example.org.", "address", "sample"],
  blocked_host: ["We only read public web pages. This address is private or not allowed.", "address", "sample"],
  blocked_caller: ["This service only answers its own page. Open Kerbramp at its own address and try again.", "retry"],
  not_html: ["That address is a file, not a web page. Give the address of a page.", "address", "sample"],
  too_big: ["That page is over 3 MB, more than one run can read. Paste the part you care about.", "html", "address"],
  rate_limited: ["We cannot fetch another page right now: too many runs in a short time, or our usage counter is not answering. Wait a minute, then try again, or use the sample.", "retry", "sample"],
  upstream_error: ["The website did not give us the page. It may block tools like this one. Open it, copy its HTML and paste it.", "html", "retry"],
  upstream_timeout: ["The website took too long to answer. Try again, or paste its HTML.", "retry", "html"],
  bad_input: ["There was nothing in that request we could repair. Paste the full HTML of a page.", "html", "sample"],
  frame_failed: ["The copy of the page did not open in your browser. Try again, or use a sample.", "retry", "sample"],
  frame_navigated: ["The page tried to leave the test frame, so we stopped the run. Paste its HTML.", "html", "sample"],
  js_only: ["This page is empty until its scripts run, and we do not run them. Open it, copy the finished HTML and paste it.", "html", "sample"],
  scan_timeout: ["The page is too large to check in time. Paste one part of it.", "html", "sample"],
  other: ["Something went wrong in this run. Nothing was changed anywhere. Try again.", "retry", "sample"],
};
const NOTE = {
  "css-blocked": "Some of the page's styles did not load. Its colours are judged without them, so look at colour repairs closely.",
  truncated: "The page is long. We read the first 3 MB and left the rest alone.",
  "js-only": "Parts of this page are drawn by scripts, which we do not run. Those parts were not checked.",
  limit: "The limit on AI calls was reached. What came after it was repaired by fixed rules only, and missing words are left for you. Try again in an hour. If the AI is still off then, it comes back at midnight UTC, 5:30 am in India.",
  units: "Today's free AI units are used up or nearly used up. They come back at midnight UTC, 5:30 am in India. Until then fixed rules do the repairs, and missing words, such as image descriptions, are left for you.",
  off: "The AI is switched off on this copy of the site, so this run uses fixed rules only. Missing words, such as image descriptions, are left for you.",
  rules: "The AI model is not available, so this run uses fixed rules only. Missing words, such as image descriptions, are left for you.",
};
const STEP = { fetch: "Read the page", scan: "Count the barriers", look: "Look at the code", propose: "Write repairs", apply: "Put repairs on the copy", test: "Test each repair" };
const NEXT = { fetch: "Counting the barriers", scan: "Writing repairs", propose: "Testing each repair", test: "Checking the page again" };

let results = null, axe = "", S = fresh();
function fresh() { return { fixes: new Map(), people: [], counts: [], ok: new Map(), meta: {}, seen: false, ended: false }; }
const setState = s => { document.body.dataset.state = s; delete document.body.dataset.blank; };
let sayTimer;
const say = t => { clearTimeout(sayTimer); sayTimer = setTimeout(() => { $("#say").textContent = t; }, 60); };

/* ---------- the stage: two layers and one slider ---------- */
const stage = $("#stage"), slide = $("#slide"), canvas = $("#canvas");
let slideTouched = false, followStopped = false, glide = 0, base = 1200;
function paintSlide() {
  const v = +slide.value;
  const x = 22 + v / 100 * (stage.clientWidth - 44), left = stage.getBoundingClientRect().left;
  stage.style.setProperty("--x", `${x}px`);
  // A label the slider would cut in half is hidden until it fits on its own side.
  const cut = [...stage.querySelectorAll(".mark b,.tag")].map(b => [b, b.getBoundingClientRect(), b.matches("#marksa b,.ta")]);
  for (const [b, box, after] of cut) b.classList.toggle("cut", after ? box.left - left < x : box.right - left > x);
  slide.setAttribute("aria-valuetext", v >= 99 ? "all before" : v <= 1 ? "all after" : `${v} parts before, ${100 - v} parts after`);
}
function glideTo(to) {
  cancelAnimationFrame(glide);
  if (slideTouched) return;
  const from = +slide.value, t0 = performance.now();
  const tick = t => {
    const p = reduced.matches ? 1 : Math.min(1, (t - t0) / 900), e = 1 - (1 - p) ** 4;
    slide.value = Math.round(from + (to - from) * e); paintSlide();
    if (p < 1) glide = requestAnimationFrame(tick);
  };
  tick(t0);
}
slide.addEventListener("input", () => { slideTouched = true; cancelAnimationFrame(glide); paintSlide(); });
function layout() {
  // The engine lays pages out 1280 px wide and scales them itself. The drawn example is 1200 wide and keeps its
  // content in the left part, so a phone can show it larger.
  const page = canvas.querySelector("iframe");
  base = page ? page.offsetWidth || 1280 : document.body.dataset.state === "idle" && stage.clientWidth < 560 ? 700 : 1200;
  canvas.style.setProperty("--s", stage.clientWidth / base);
  const tall = Math.max(...[...canvas.querySelectorAll(".frame")].map(e => e.offsetHeight));
  stage.style.maxHeight = tall > 200 ? `${tall + 3}px` : "";
  canvas.style.height = `${Math.max(tall, stage.clientHeight)}px`;
  document.querySelectorAll(".mark").forEach(placeMark);
  labels($("#marksb")); labels($("#marksa"));
  paintSlide();
}
const sizes = new ResizeObserver(layout);
sizes.observe(stage);
for (const [id, title] of [["#before", "The page before repair"], ["#afterframe", "The page after repair"]]) {
  sizes.observe($(id));
  new MutationObserver(() => {
    for (const f of document.querySelectorAll(id + " iframe")) {
      f.tabIndex = -1;
      if (!f.title) f.title = title;
    }
    layout();
  }).observe($(id), { childList: true });
}
$("#scroll").addEventListener("wheel", () => { followStopped = true; }, { passive: true });
$("#scroll").addEventListener("touchmove", () => { followStopped = true; }, { passive: true });
$("#scroll").addEventListener("keydown", () => { followStopped = true; });

function placeMark(el) {
  const [x, y, w, t] = el.box, s = stage.clientWidth / base;
  Object.assign(el.style, { left: `${x * s}px`, top: `${y * s}px`, width: `${w * s}px`, height: `${t * s}px` });
}
// The newest label wins the free spot: above its box, else beside it, else only the outline stays.
function labels(layer) {
  const marks = [...layer.children].reverse(), edge = layer.clientWidth, taken = marks.map(el => [el, el.offsetLeft, el.offsetTop, el.offsetWidth, el.offsetHeight]);
  for (const el of marks) {
    const tag = el.firstChild; el.classList.remove("side", "mute");
    const w = tag.offsetWidth, t = tag.offsetHeight, x = el.offsetLeft, y = el.offsetTop, right = layer.id === "marksa";
    const free = (l, o) => l >= 0 && o >= 0 && l + w <= edge && taken.every(([e, a, b, c, d]) => e === el || l >= a + c || l + w <= a || o >= b + d || o + t <= b);
    const above = [right ? x + el.offsetWidth - w : x, y - t], side = [right ? x - w : x + el.offsetWidth, y], spot = free(...above) ? above : free(...side) ? side : null;
    el.classList.toggle("side", spot === side); el.classList.toggle("mute", !spot);
    if (spot) taken.push([tag, ...spot, w, t]);
  }
  paintSlide();
}
// The whole page, or something without a size, has no place to point at.
const hasPlace = box => box?.w > 0 && !(box.w > 700 && box.h > 500);
function mark(layer, key, box, text, cls = "") {
  if (!hasPlace(box)) return;
  layer.querySelectorAll(".mark").forEach(m => { if (m.dataset.key === key) m.remove(); });
  const el = h("div", { class: "mark " + cls, "data-key": key }, h("b", null, text));
  el.box = [box.x, box.y, box.w, box.h];
  layer.append(el); placeMark(el); labels(layer);
}
const boxOf = b => !b ? null : Array.isArray(b) ? { x: b[0], y: b[1], w: b[2], h: b[3] } : { x: b.x, y: b.y, w: b.w ?? b.width, h: b.h ?? b.height };
function goTo(box, force) {
  if (!box || (followStopped && !force)) return;
  const s = stage.clientWidth / base, el = $("#scroll");
  if (force || box.y * s < el.scrollTop || (box.y + box.h) * s > el.scrollTop + el.clientHeight)
    el.scrollTo({ top: Math.max(0, box.y * s - 60), behavior: reduced.matches ? "instant" : "smooth" });
}

/* ---------- the big number and the ramp ---------- */
let shown = 0, falling = 0;
function fall(to) {
  cancelAnimationFrame(falling);
  const from = shown, t0 = performance.now(), big = $("#big");
  if (big.textContent === "" || reduced.matches) { shown = to; big.textContent = to; return; }
  const tick = t => {
    const p = Math.min(1, (t - t0) / 800);
    shown = Math.round(from + (to - from) * (1 - (1 - p) ** 3)); big.textContent = shown;
    if (p < 1) falling = requestAnimationFrame(tick);
  };
  tick(t0);
}
function ramp(counts) {
  // Height is barriers left. One count is a kerb; each round makes it a ramp.
  const top = Math.max(1, counts[0] ?? 1), y = c => 92 - 84 * c / top, n = counts.length;
  let d = `M0 ${y(counts[0] ?? 1)}`;
  if (n < 2) d += "H150V92H320";
  else {
    const w = 230 / (n - 1);
    d += "H45";
    for (let i = 1; i < n; i++) d += `L${45 + w * i} ${y(counts[i])}`;
    d += "H320";
  }
  $("#ramp .edge").setAttribute("d", d);
  $("#ramp .fill").setAttribute("d", d + "V96H0Z");
}
function bigText(strong, ...rest) { $("#bigtext").replaceChildren(h("strong", null, strong), ...rest); }

/* ---------- idle: a drawn page, and the last real run if there is one ---------- */
function drawn(after) {
  const pale = after ? "var(--ink)" : "var(--line)";
  return `<svg viewBox="0 0 1200 900" role="img" aria-label="${after ? "Drawn clinic page after repair" : "Drawn clinic page before repair"}">
<rect width="1200" height="900" fill="var(--surface)"/><rect width="1200" height="74" fill="var(--tint)"/>
<g fill="var(--ink)" font-family="Atkinson,Verdana,sans-serif" font-size="24"><text x="40" y="46" font-weight="700">Asha Community Clinic</text><text x="800" y="46">Doctors</text><text x="920" y="46">Visits</text><text x="1030" y="46">Find us</text></g>
<g transform="translate(40 118)"><rect width="600" height="290" rx="6" fill="var(--track)"/><path d="M0 232H600V284a6 6 0 0 1-6 6H6a6 6 0 0 1-6-6Z" fill="var(--line)"/><rect x="250" y="40" width="300" height="192" fill="var(--surface)"/><path d="M236 40H564L540 14H260Z" fill="var(--accent)"/><rect x="430" y="92" width="80" height="140" fill="var(--highlight)"/><circle cx="496" cy="166" r="5" fill="var(--surface)"/><rect x="285" y="92" width="100" height="70" fill="var(--track)" stroke="var(--muted)" stroke-width="4"/><path d="M335 92V162M285 127H385" stroke="var(--muted)" stroke-width="4"/><path d="M60 262L420 232H520V262Z" fill="var(--accent)"/><path d="M90 220L420 190M90 220V258M200 210V249M310 200V240M420 190V232" fill="none" stroke="var(--ink)" stroke-width="5"/></g>
<text x="40" y="478" fill="${pale}" font-family="Atkinson,Verdana,sans-serif" font-size="30">Open 9 to 5, Monday to Saturday</text>
${after ? `<text x="40" y="540" fill="var(--ink)" font-family="Atkinson,Verdana,sans-serif" font-size="24" font-weight="700">Phone number</text>` : ""}
<rect x="40" y="556" width="410" height="62" rx="6" fill="var(--bg)" stroke="var(--muted)" stroke-width="3"/>
<rect x="470" y="556" width="${after ? 170 : 76}" height="62" rx="6" fill="var(--ink)"/>
${after ? `<text x="488" y="596" fill="var(--surface)" font-family="Atkinson,Verdana,sans-serif" font-size="24" font-weight="700">Book a visit</text>` : `<path d="M494 587H520M509 575L521 587L509 599" fill="none" stroke="var(--surface)" stroke-width="5"/>`}
<text x="40" y="${after ? 702 : 694}" fill="var(--ink)" font-family="Bricolage,Verdana,sans-serif" font-weight="700" font-size="${after ? 40 : 24}">Services</text>
<g fill="var(--ink)" font-family="Atkinson,Verdana,sans-serif" font-size="24"><text x="40" y="752">Eye tests, blood tests and vaccines.</text></g>
<g transform="translate(720 118)"><rect width="440" height="500" rx="6" fill="var(--bg)"/><g fill="var(--ink)" font-family="Atkinson,Verdana,sans-serif" font-size="24"><text x="32" y="58" font-weight="700" font-size="28">This week</text><text x="32" y="118">Monday: eye clinic</text><text x="32" y="168">Tuesday: vaccines for children</text><text x="32" y="218">Thursday: blood tests</text><text x="32" y="268">Saturday: open until noon</text></g></g></svg>`;
}
function idle() {
  setState("idle");
  S = fresh(); slideTouched = followStopped = false;
  $("#run").hidden = $("#review").hidden = $("#stop").hidden = true;
  $("#before").innerHTML = drawn(false); $("#afterframe").innerHTML = drawn(true); // our own fixed drawing
  $("#marksb").replaceChildren(); $("#marksa").replaceChildren();
  $("#scroll").scrollTop = 0;
  slide.value = 30; layout();
  const b = (x, y, w, t) => ({ x, y, w, h: t });
  for (const [k, box, was, now] of [
    ["img", b(40, 118, 600, 290), "image, no description", "Front door with a ramp"],
    ["pale", b(34, 446, 470, 44), "too pale", "dark enough"],
    ["lab", b(40, 556, 410, 62), "field, no label", ""],
    ["btn", b(470, 556, 76, 62), "no name", ""],
  ]) { mark($("#marksb"), k, box, was); if (now) mark($("#marksa"), k, box, now); }
  const r = results?.lastRealRun;
  $("#big").textContent = "";
  $("#caption").textContent = "Drawn example, not a measurement.";
  if (r) {
    shown = r.after; $("#big").textContent = r.after;
    bigText("automatic checks left", ` of ${r.before} on ${r.title || r.url}, last real run, ${day(r.at)}`);
    ramp([r.before, r.after]);
    if (r.shots) {
      for (const [id, src, alt] of [["#before", r.shots.before, "Page before repair"], ["#afterframe", r.shots.after, "Page after repair"]])
        $(id).replaceChildren(h("img", { src, alt, width: 1200, onload: layout }));
      $("#marksb").replaceChildren(); $("#marksa").replaceChildren();
      $("#caption").textContent = `${r.title || r.url}, last real run.`;
    }
  } else { bigText("Automatic checks", results ? "Last real run: not measured yet." : "Loading the last run."); ramp([1, 0]); }
}
const moment = t => t ? `${new Date(t).toLocaleString("en-GB", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }).replace(" at ", ", ")} UTC` : "";
const day = t => t ? new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) : "";

/* ---------- measured pages ---------- */
function table() {
  const box = $("#results"), ps = results?.pages || [];
  document.querySelectorAll("[data-axe]").forEach(e => { e.textContent = axe; });
  document.querySelectorAll("[data-axev]").forEach(e => { e.textContent = results?.axe ? `Checker: axe-core ${results.axe}` : "Checker: axe-core"; });
  if (!ps.length) { box.replaceChildren(h("p", { class: "empty" }, "Not measured yet."), h("p", null, "The results of a fixed set of pages will be listed here, good and bad.")); return; }
  const had = ps.filter(p => p.before > 0), half = had.filter(p => p.after <= p.before / 2).length;
  box.replaceChildren(
    h("p", { class: "empty" }, `${half} of ${many(had.length, "page")} with barriers had them at least halved.`),
    h("p", null, `${axe} Measured ${day(results.updated)}. These are automatic checks, a person still needs to test.`),
    h("div", { class: "tablewrap", tabindex: 0, role: "region", "aria-label": "Results per page" }, h("table", null,
      h("thead", null, h("tr", null, ["Page", "Kind", "Before", "After", "After, rules only", "Seconds", "Undone", "Needs a person"].map(t => h("th", { scope: "col" }, t)))),
      h("tbody", null, ps.map(p => h("tr", null, h("td", null, /^https?:/.test(p.url) ? h("a", { href: p.url, rel: "noopener" }, p.name) : p.name),
        h("td", null, p.kind ?? ""), h("td", null, cell(p.before)), h("td", { class: "key" }, cell(p.after)), h("td", null, cell(p.rulesOnlyAfter)),
        h("td", null, p.ms == null ? "not measured" : (p.ms / 1000).toFixed(1)), h("td", null, cell(p.rolledBack)), h("td", null, cell(p.needsPerson))))))));
}
const cell = v => v == null ? "not measured" : String(v);

/* ---------- a run ---------- */
let engine = null, lastInput = null, clock = 0, started = 0, doing = "";
async function start(input) {
  engine?.cancel?.(); clearInterval(clock); hush();
  lastInput = input; S = fresh(); slideTouched = followStopped = false;
  const run = S;
  for (const id of ["#before", "#afterframe", "#marksb", "#marksa", "#trace", "#notes", "#offer", "#after", "#lists", "#exported"]) $(id).replaceChildren();
  setState("running");
  $("#review").hidden = true; $("#run").hidden = $("#stop").hidden = $("#busy").hidden = false;
  $("#runtitle").textContent = "What the agent is doing";
  $("#big").textContent = ""; bigText("Automatic checks", "Counting what fails on this page."); ramp([1]);
  $("#caption").textContent = "A copy in your browser. The live site is not touched.";
  $("#scroll").scrollTop = 0; slide.value = 100; layout();
  scrollTo({ top: 0, behavior: "instant" }); $("#runtitle").focus({ preventScroll: true });
  started = performance.now(); doing = input.html ? "Opening your HTML" : "Reading the page"; tickClock(); clock = setInterval(tickClock, 1000);
  say("The run has started.");
  try {
    const { createEngine } = await import("/engine/loop.js");
    if (run !== S) return;
    engine = createEngine({ beforeEl: $("#before"), afterEl: $("#afterframe") });
    for (const [type, fn] of Object.entries({ step: onStep, count: onCount, fix: onFix, meta: onMeta, person: onPerson, done: onDone, error: onError }))
      engine.addEventListener(type, e => { if (run === S) fn(e.detail); });
    await engine.run(input);
  } catch (e) { if (run === S && !run.ended) onError({ code: e?.code || "other" }); }
}
function tickClock() {
  const s = Math.floor((performance.now() - started) / 1000);
  $("#busy").textContent = s < 20 ? `${doing}, ${s} s` : `Still working. ${doing}, ${s} s. Every run ends within a minute.`;
}
function stopClock() { clearInterval(clock); $("#busy").hidden = $("#stop").hidden = true; }
function trace(cls, ic, tone, title, small, time) {
  const t = $("#trace");
  t.append(h("li", { class: cls }, icon(ic, tone), h("div", null, title, small ? h("small", null, small) : null), time ? h("time", null, time) : null));
  t.scrollTop = t.scrollHeight;
}
function onStep(d) {
  trace("step", "step", "", STEP[d.name] || d.name, d.detail, d.ms == null ? "" : `${(d.ms / 1000).toFixed(1)} s`);
  doing = NEXT[d.name] || "Working"; tickClock();
}
const noAI = meta => ["limit", "units", "off"].some(n => meta.notes?.includes(n));
// Without the AI: a saved run of sample 1, which no limit counts. No saved answers, or no reply: no button.
// The address box is emptied, so nobody takes the sample for the page they gave.
async function offer(run) {
  const at = await fetch("/api/saved").then(r => r.ok ? r.json() : null).then(days => days?.[1]).catch(() => null);
  if (!at || run !== S) return;
  $("#offer").replaceChildren(h("button", { type: "button", "aria-describedby": "offertext", onclick: () => { $("#u").value = ""; start({ sample: 1 }); } }, "Open a saved AI run"),
    h("p", { class: "note", id: "offertext" }, `Our clinic sample, with repairs the AI wrote on ${day(at)}.`));
}
function onMeta(d) {
  S.meta = d;
  if (d.title) $("#caption").textContent = `${d.title}. A copy in your browser, the live site is not touched.`;
  const given = d.notes || [], notes = given.includes("units") ? given.filter(n => n !== "limit") : given, r = results?.lastRealRun, spent = notes.includes("units"), told = noAI(d);
  const lines = [...notes, ...(d.mode === "rules" && !told ? ["rules"] : [])].map(n => n === "saved"
    ? `The AI wrote these repairs on ${day(d.saved)} and we saved them, so a sample uses no AI units. The page is counted and every repair is tested now, in your browser.` : NOTE[n]);
  if (spent && r) lines.push(`Last run with the AI: ${r.title || r.url}, ${moment(r.at)}. Automatic checks failing went from ${r.before} to ${r.after}.`);
  $("#notes").replaceChildren(...lines.filter(Boolean).map(t => h("p", { class: "notice" }, t)));
}
function onCount(d) {
  S.counts.push(d.barriers);
  const first = S.counts[0];
  fall(d.barriers); ramp(S.counts);
  const p = d.needsPerson ? `${many(d.needsPerson, "more question")} for a person.` : "";
  if (S.counts.length === 1) bigText("automatic checks fail", `on this page. ${p}`);
  else { bigText("automatic checks fail", `down from ${first}. ${p}`); trace("step", "step", "", `${d.barriers} left, was ${S.counts.at(-2)}`, "Counted again on the repaired copy"); }
  say(`${many(d.barriers, "automatic check")} ${d.barriers === 1 ? "fails" : "fail"}${S.counts.length > 1 ? `, down from ${first}` : ""}.`);
}
const OUTCOME = { applied: ["kept", "ok", "Kept"], "rolled-back": ["undone", "warn", "Undone"], refused: ["refused", "bad", "Refused"] };
function onFix(f) {
  f = { ...f, id: String(f.id), box: boxOf(f.box) };
  const isNew = !S.fixes.has(f.id);
  S.fixes.set(f.id, f);
  const [ic, tone, word] = OUTCOME[f.state] || ["refused", "warn", "Not kept"], name = rule(f.rule);
  if (isNew) trace("fix", ic, tone, `${word}: ${name[1].toLowerCase()}`, f.state === "applied" ? told(f, true) : f.why);
  const key = f.rule + f.selector;
  mark($("#marksb"), key, f.box, name[2]);
  mark($("#marksa"), key, f.box, f.state === "applied" ? (f.nameAfter || name[1]) : name[2], f.state === "applied" ? "" : "still");
  if (f.state === "applied") { glideTo(35); goTo(f.box); }
}
function onPerson(p) {
  p = { ...p, box: boxOf(p.box) };
  S.people.push(p);
  const same = S.people.filter(x => x.question === p.question && x.why === p.why).length;
  if (same === 1) { trace("fix", "ask", "ask", `For a person: ${p.question}`, p.why); p.row = $("#trace").lastElementChild; }
  else { p.row = S.people.find(x => x.question === p.question && x.why === p.why).row; let n = p.row.querySelector(".places"); if (!n) { n = h("small", { class: "places" }); p.row.querySelector("small").after(n); } n.textContent = `${same} places on the page`; }
}
function onDone(d) {
  if (S.ended) return;
  S.ended = true; stopClock(); setState("done"); S.done = d;
  const cleared = Math.max(0, d.before - d.after), kept = [...S.fixes.values()].filter(f => f.state === "applied").length;
  if (S.counts.at(-1) !== d.after) { S.counts.push(d.after); ramp(S.counts); }
  fall(d.after);
  const line = `${cleared} of ${d.before} automatic checks cleared, a person still needs to test`;
  bigText(d.before ? "automatic checks still fail" : "automatic checks fail", d.before ? line + "." : "Nothing to repair here, a person still needs to test.");
  $("#runtitle").textContent = "What the agent did";
  trace("step", "kept", "ok", `Finished in ${(d.ms / 1000).toFixed(1)} s`, `${many(kept, "repair")} kept`);
  $("#after").replaceChildren(
    S.fixes.size || S.people.length ? h("button", { class: "main", type: "button", onclick: () => { $("#review").scrollIntoView(); $("#reviewtitle").focus({ preventScroll: true }); } }, kept ? `Review ${many(kept, "repair")}` : "See what is left") : "",
    h("button", { type: "button", onclick: over }, "Try another page"));
  glideTo(10); review();
  if (noAI(S.meta)) offer(S);
  say(`Finished. ${line}.${kept ? ` ${many(kept, "repair")} to review.` : ""}`);
}
function over() { idle(); scrollTo({ top: 0, behavior: "instant" }); $("#u").focus(); }
function onError(d) {
  if (S.ended) return;
  S.ended = true; stopClock();
  const [text, ...next] = ERROR[d.code] || ERROR.other;
  const ACT = {
    address: ["Change the address", () => { over(); $("#u").select(); }], html: ["Paste HTML instead", () => { idle(); paste(true); }],
    sample: ["Try the clinic sample", () => start({ sample: 1 })], retry: ["Try again", () => start(lastInput)],
  };
  setState("done"); $("#runtitle").textContent = "The run stopped";
  if (!S.counts.length) document.body.dataset.blank = ""; // nothing was measured: no picture, no ramp
  $("#after").replaceChildren(h("div", { class: "oops", "data-code": d.code }, h("p", null, text), h("div", null, next.map((k, i) => h("button", { type: "button", class: i ? "" : "main", onclick: ACT[k][1] }, ACT[k][0])))));
  if (S.fixes.size) review();
  say(text); $("#after button").focus({ preventScroll: true });
}

/* ---------- what a screen reader is told ---------- */
const ROLE = { img: "image", image: "image", textbox: "text field", combobox: "choice list", document: "page", iframe: "frame", generic: "text", paragraph: "text", "": "text" };
const langName = c => { try { return new Intl.DisplayNames(["en"], { type: "language" }).of(c); } catch { return c; } };
const langOf = s => /lang\s*=\s*["']?([\w-]+)/i.exec(s || "")?.[1] || "";
const isLang = f => /lang/.test(f.rule), isImage = f => /^(image-alt|svg-img-alt|role-img-alt)$/.test(f.rule);
function told(f, after) {
  const role = ROLE[f.role ?? ""] ?? f.role, name = after ? f.nameAfter : f.nameBefore;
  if (isLang(f)) { const c = langOf(after ? f.after : f.before) || (after ? name : ""); return c ? `page in ${langName(c)}` : "page, language not given"; }
  if (f.rule === "heading-order") { const l = /h([1-6])/i.exec((after ? f.after : f.before) || "")?.[1]; return `heading${l ? ` level ${l}` : ""}: ${name}`; }
  if (f.rule === "listitem") return after ? "nothing for the list item, only the tab or menu entry inside it" : "list item, outside a list";
  if (after && isImage(f) && !name) return "nothing, the image is decorative and is skipped";
  return name ? `${role}: ${name}` : `${role}, ${isImage(f) ? "no description" : "no name"}`;
}
const voice = window.speechSynthesis;
let speaking = null;
function hush() { voice?.cancel(); if (speaking) speaking.textContent = speaking.dataset.rest || "Hear before and after"; speaking = null; }
// side: "before" or "after" for one of the two, nothing for both.
function speak(f, btn, side) {
  const mine = speaking === btn; hush();
  if (mine) return;
  speaking = btn; btn.textContent = "Stop reading";
  const texts = side ? [`${told(f, side === "after")}.`] : [`Before. ${told(f, false)}.`, `After. ${told(f, true)}.`];
  const parts = texts.map(t => { const u = new SpeechSynthesisUtterance(t); u.lang = "en"; return u; });
  const last = parts.at(-1); last.onend = last.onerror = () => { if (speaking === btn) hush(); };
  parts.forEach(u => voice.speak(u));
}

/* The empty box in the drawn page. The words always show; the buttons only where the browser has a voice. */
const BOX = { rule: "label", role: "textbox", nameBefore: "", nameAfter: "Phone number" };
$("#hearb").textContent = told(BOX, false); $("#heara").textContent = told(BOX, true);
const hearButtons = [...document.querySelectorAll("[data-hear]")];
for (const b of hearButtons) { b.dataset.rest = b.textContent; b.addEventListener("click", () => speak(BOX, b, b.dataset.hear)); }
const voices = () => { const none = !voice?.getVoices().length; hearButtons.forEach(b => { b.hidden = none; }); };
voices(); voice?.addEventListener?.("voiceschanged", voices); // some browsers load their voices late

/* ---------- the approval list ---------- */
const kept = draft => [...S.fixes.values()].filter(f => f.state === "applied" && !!f.draft === draft && !f.human);
const given = () => [...S.fixes.values()].filter(f => f.state === "applied" && f.human);
function review() {
  const words = kept(true), plain = kept(false), not = [...S.fixes.values()].filter(f => f.state !== "applied");
  const lists = $("#lists"); lists.replaceChildren(); $("#exported").replaceChildren();
  $("#review").hidden = false;
  if (words.length || plain.length) lists.append(h("p", { class: "notice", id: "notreal" }, "Below you see what a screen reader is told before and after. This does not replace testing with a real screen reader."));
  if (words.length) lists.append(group("words", S.meta.mode === "rules" ? "Words to check" : "Words the AI wrote", "Each one is a draft. Read it, change it if it is wrong, then approve or reject it.", null, words.map(wordItem)));
  if (plain.length) lists.append(group("plain", "Repairs worked out by rules", "Colours, heading levels, label links, tabs and menus, and pictures that only repeat the words beside them. No words were written.",
    h("button", { type: "button", id: "all", class: "main", onclick: () => { plain.forEach(f => decide(f, true)); document.querySelectorAll("#plain input").forEach(i => { i.checked = true; }); say(`${many(plain.length, "repair")} approved.`); } }, plain.length === 1 ? "Approve this repair" : `Approve all ${plain.length} rule repairs`), plain.map(plainItem)));
  if (S.people.length) lists.append(group("people", "Questions for a person", "Only a person can answer these.", null, [...S.people.filter(canAnswer).map(askItem), ...plainQuestions()]));
  if (not.length) lists.append(group("not", "Tried and not kept", "These are not in the patch. The barrier is still there.", null, not.map(f => h("div", { class: "item", "data-state": f.state },
    h("div", null, h("h4", null, icon((OUTCOME[f.state] || OUTCOME.refused)[0], (OUTCOME[f.state] || OUTCOME.refused)[1]), `${f.state === "rolled-back" ? "Undone" : f.state === "refused" ? "Refused" : "Not tested in time"}: ${rule(f.rule)[1].toLowerCase()}`), h("p", { class: "where" }, f.selector)),
    h("div", { class: "work2" }, h("p", null, f.why), told(f, false) === told(f, true) ? null : tellBlock(f, "It would have said"))))));
  const end = h("p", { id: "end", tabindex: -1 }, "That is the whole list.");
  lists.append(end);
  new IntersectionObserver((es, o) => { if (es.some(e => e.isIntersecting)) { o.disconnect(); S.seen = true; totals(); } }).observe(end);
  totals();
}
const group = (id, title, text, action, items) => h("section", { class: "group", id, "aria-labelledby": id + "t" },
  h("div", { class: "grouphead" }, h("div", null, h("h3", { id: id + "t" }, title), h("p", null, text)), action), h("div", null, items));
const tellBlock = (f, now = "After") => h("div", null, h("p", { class: "toldhead" }, "A screen reader is told"), h("dl", { class: "told" },
  h("dt", null, "Before"), h("dd", null, told(f, false)), h("dt", null, now), h("dd", { class: "now" }, told(f, true))),
  f.rule === "color-contrast" ? h("p", { class: "where plainwhere" }, "Same words. This repair helps people with low vision.") : null);
const code = f => h("details", null, h("summary", null, "Change in the code"), h("pre", { tabindex: 0, "aria-label": "Code before and after" }, h("span", { class: "del" }, `- ${f.before}\n`), h("span", { class: "add" }, `+ ${f.after}`)));
/* ---------- questions a person can answer ---------- */
const canAnswer = p => !!p.answer && p.answer !== "none";
const ASK = { name: "Name read aloud for this control", picture: "What the picture shows", alt: "What this image button or area does", language: "Language code of the page, for example en or fr", title: "Title of this frame", level: "Heading level" };
const plainQuestions = () => [...Map.groupBy(S.people.filter(p => !canAnswer(p)), p => p.question + p.why).values()].map(([p, ...more]) => h("div", { class: "item", "data-plain": "" },
  h("div", null, h("h4", null, icon("ask", "ask"), p.question), h("p", { class: "where" }, p.selector),
    more.length ? h("details", null, h("summary", null, `${many(more.length, "more place")} with the same question`), more.map(x => h("p", { class: "where" }, x.selector))) : null), h("p", null, p.why)));
/* Focus moves only for a person who is still in this item, or nowhere. Someone typing in another box stays there. */
const here = item => document.activeElement === document.body || !!item?.contains(document.activeElement);
/* An answered question closes and the next one slides under the finger. A second tap within this time belongs to
   the first, so the list takes no press until it has passed. */
const REST = 600;
let restUntil = 0, resting;
function rest() {
  restUntil = performance.now() + REST; clearTimeout(resting);
  document.querySelectorAll("#people .answer button:not([aria-disabled])").forEach(b => { b.classList.add("rest"); b.setAttribute("aria-disabled", "true"); });
  resting = setTimeout(() => document.querySelectorAll(".rest").forEach(b => { b.classList.remove("rest"); b.removeAttribute("aria-disabled"); }), REST);
}
$("#lists").addEventListener("click", e => { if (e.timeStamp < restUntil) { e.preventDefault(); e.stopPropagation(); } }, true);
$("#lists").addEventListener("keydown", e => { if (e.repeat && e.key === "Enter") e.preventDefault(); }); // a key held down is one press
function askItem(p) {
  const id = `q${p.id}`, lang = p.answer === "language";
  const about = { "aria-describedby": `${id}h ${id}s ${id}e` };
  const input = p.answer === "level"
    ? h("select", { id, ...about }, h("option", { value: "" }, "Choose a level"), [1, 2, 3, 4, 5, 6].map(n => h("option", { value: `h${n}` }, `Level ${n}`)))
    : h("input", { type: "text", id, ...about, class: lang ? "code" : "", autocomplete: "off", spellcheck: lang || p.answer === "name" ? "false" : "true", maxlength: lang ? "35" : "500" });
  const err = h("p", { class: "bad", id: `${id}e` });
  const draft = /A draft that was not used: "([^"]+)"/.exec(p.why || "")?.[1];
  const wrong = text => { err.textContent = text; input.setAttribute("aria-invalid", "true"); say(text); if (here(form)) input.focus(); };
  const reply = async value => {
    if (form.dataset.busy) return;
    const run = S, buttons = form.querySelectorAll("button");
    form.dataset.busy = "1"; input.readOnly = true; err.textContent = ""; input.removeAttribute("aria-invalid"); buttons.forEach(b => b.setAttribute("aria-disabled", "true")); say("Checking your answer on the page.");
    let r; try { r = await engine.answer(p.id, value); } catch (e) { r = { state: "refused", why: e?.message }; }
    if (run !== S) return;
    delete form.dataset.busy; input.readOnly = false; buttons.forEach(b => b.removeAttribute("aria-disabled"));
    if (r?.state !== "applied") return wrong(`Not used: ${r?.why || "this answer did not pass the check."}`);
    answered(p, r, form.closest(".item"));
  };
  const form = h("form", { class: "edit answer", novalidate: true, onsubmit: e => { e.preventDefault(); const t = input.value.trim(); if (!t) return wrong(p.answer === "picture" ? "Write a description, or press It is decoration." : "Type an answer first."); reply(t); } },
    h("label", { for: id }, ASK[p.answer] || "Your answer"), input, err,
    draft && p.answer !== "level" ? h("p", { class: "suggest" }, `Suggestion, not used: "${draft}" `, h("button", { type: "button", class: "link", onclick: () => { input.value = draft; input.focus(); } }, "Put it in the box")) : null,
    h("div", { class: "acts" }, h("button", { class: "main", "aria-describedby": `${id}h ${id}s` }, "Use and approve"),
      p.answer === "picture" ? h("button", { type: "button", "aria-describedby": `${id}h ${id}s`, onclick: () => reply("") }, "It is decoration") : null));
  return h("div", { class: "item", "data-q": p.id }, h("div", null, h("h4", { id: `${id}h` }, icon("ask", "ask"), p.question), h("p", { class: "where", id: `${id}s` }, p.selector), h("p", null, p.why)),
    h("div", { class: "work2" }, form, hasPlace(p.box) ? h("div", { class: "more" }, h("button", { type: "button", class: "link", onclick: e => showOnPage(p, e.currentTarget, "p" + p.id) }, "Show it on the page")) : null));
}
/* The person wrote it, so it counts as approved. Only the parts that changed are redrawn: other typed answers stay. */
function answered(p, r, item) {
  const { closed = [], ...fix } = r, f = { ...fix, id: String(fix.id), box: boxOf(fix.box) };
  S.fixes.set(f.id, f); decide(f, true);
  const after = [...document.querySelectorAll("#people [data-q]")], at = after.indexOf(item), move = here(item);
  closeQuestions([p.id, ...closed]);
  addGiven(f); rest();
  const next = [...after.slice(at + 1), ...after.slice(0, at)].find(x => x.isConnected);
  if (move || document.activeElement === document.body) (next ? next.querySelector("input, select") : $("#patch")).focus();
  const left = S.counts.at(-1), b = $("#after button.main");
  if (b) b.textContent = `Review ${many([...S.fixes.values()].filter(x => x.state === "applied").length, "repair")}`;
  say(`Answer used and approved. ${many(left, "automatic check")} ${left === 1 ? "fails" : "fail"} now.`);
}
function closeQuestions(ids) {
  if (!ids?.length) return;
  S.people = S.people.filter(p => !ids.includes(p.id));
  for (const id of ids) {
    document.querySelectorAll(".mark").forEach(m => { if (m.dataset.key === "p" + id) m.remove(); });
    $(`#people [data-q="${CSS.escape(id)}"]`)?.remove();
  }
  document.querySelectorAll("#people [data-plain]").forEach(x => x.remove());
  $("#people .grouphead")?.nextElementSibling.append(...plainQuestions());
  if (!S.people.length) $("#people")?.remove();
}
const givenItem = f => /^heading/.test(f.rule) ? plainItem(f) : wordItem(f);
function addGiven(f) {
  if (!$("#given")) {
    const at = $("#people") || $("#not") || $("#end");
    at.before(group("given", "Words you gave", "These came from you, so they are approved. You can still change the words, or reject any of them.", null, []));
    if (!$("#notreal")) $("#lists").prepend(h("p", { class: "notice", id: "notreal" }, "Below you see what a screen reader is told before and after. This does not replace testing with a real screen reader."));
  }
  $("#given .grouphead").nextElementSibling.append(givenItem(f));
}
function tools(f) {
  return [voice ? h("button", { type: "button", class: "link hear", onclick: e => speak(f, e.currentTarget) }, "Hear before and after") : null,
    f.box ? h("button", { type: "button", class: "link", onclick: e => showOnPage(f, e.currentTarget) }, "Show it on the page") : null];
}
function showOnPage(f, from, key = f.rule + f.selector) {
  // A page can have hundreds of questions, so only the one asked about is drawn.
  document.querySelectorAll(".mark.ask").forEach(m => m.remove());
  if (f.question) for (const id of ["#marksb", "#marksa"]) mark($(id), key, f.box, "for a person", "ask");
  document.querySelectorAll(".mark").forEach(m => m.classList.toggle("lit", m.dataset.key === key));
  goTo(f.box, true); $(".show").scrollIntoView({ block: "start" }); $("#scroll").focus({ preventScroll: true });
  $("#back")?.remove();
  $(".show").append(h("button", { type: "button", id: "back", onclick: e => { e.currentTarget.remove(); const to = from.isConnected ? from : $("#reviewtitle"); to.scrollIntoView({ block: "center" }); to.focus({ preventScroll: true }); } }, "Back to the list"));
}
const side = (f, tell) => h("div", null, h("h4", null, rule(f.rule)[0]), h("p", null, f.why && f.why !== rule(f.rule)[0] ? f.why : ""), h("p", { class: "where" }, f.selector), tell);
function plainItem(f) {
  const box = h("input", { type: "checkbox", checked: S.ok.get(f.id) === true, onchange: e => decide(f, e.currentTarget.checked) });
  return h("div", { class: "item", "data-id": f.id }, side(f, tellBlock(f)), h("div", { class: "work2" }, h("label", { class: "keep" }, box, "Keep this repair"), h("div", { class: "more" }, code(f), tools(f))));
}
function wordItem(f) {
  const state = S.ok.get(f.id), what = rule(f.rule)[1], fid = `w${f.id}`;
  const value = isLang(f) ? langOf(f.after) || f.nameAfter : f.nameAfter;
  if (state !== undefined) return h("div", { class: "item closed", "data-id": f.id, "data-word": "" },
    h("h4", null, icon(state ? "kept" : "refused", state ? "ok" : "bad"), `${state ? "Approved" : "Rejected"}: ${what.toLowerCase()}`),
    f.human ? h("p", { class: "where" }, f.selector) : null,
    h("div", { class: "grouphead" }, h("span", null, value || "Decorative, skipped"), h("button", { type: "button", class: "link", "aria-label": `Change ${what.toLowerCase()}: ${value || "decorative"}`, onclick: () => { S.ok.delete(f.id); send(f, false); redo(f); $("#" + CSS.escape(fid)).focus(); } }, "Change")));
  const input = h("input", { type: "text", id: fid, value, "aria-describedby": fid + "e", spellcheck: isLang(f) ? "false" : "true" }), err = h("p", { class: "bad", id: fid + "e", role: "alert" });
  const settle = async (ok, text) => {
    const run = S, buttons = form.querySelectorAll("button");
    if (form.dataset.busy) return;
    if (ok && text !== value) {
      form.dataset.busy = "1"; err.textContent = ""; buttons.forEach(b => b.setAttribute("aria-disabled", "true")); say("Checking your words on the page.");
      let r; try { r = await engine.editFix(f.id, text); } catch (e) { r = { state: "refused", why: e?.message }; }
      if (run !== S) return;
      delete form.dataset.busy; buttons.forEach(b => b.removeAttribute("aria-disabled"));
      if (!r || (r.state && r.state !== "applied")) { err.textContent = `Not used: ${r?.why || "these words did not pass the check."}`; if (here(form)) input.focus(); return; }
      const { closed, ...changed } = r;
      f = { ...f, ...changed, id: f.id, box: boxOf(r.box) || f.box, draft: !f.human }; S.fixes.set(f.id, f); closeQuestions(closed);
      mark($("#marksa"), f.rule + f.selector, f.box, f.nameAfter || "decorative");
    }
    const move = here(form.closest(".item"));
    decide(f, ok); redo(f); if (f.human) rest();
    if (move) nextWord();
  };
  const form = h("form", { class: "edit", novalidate: true, onsubmit: e => { e.preventDefault(); const t = input.value.trim(); if (!t) { err.textContent = isImage(f) ? "Write a description, or mark the image as decorative." : "Write a few words, or reject this repair."; input.focus(); return; } settle(true, t); } },
    h("label", { for: fid }, `${what}, ${f.human ? "your words" : "draft"}`), input, err,
    h("div", { class: "acts" }, h("button", { class: "main" }, "Approve"), h("button", { type: "button", onclick: () => settle(false) }, "Reject"),
      isImage(f) ? h("button", { type: "button", onclick: () => settle(true, "") }, "Mark as decorative") : null));
  return h("div", { class: "item", "data-id": f.id, "data-word": "" }, side(f, tellBlock(f)), h("div", { class: "work2" }, form, h("div", { class: "more" }, code(f), tools(f))));
}
const redo = f => { hush(); $(`#lists .item[data-id="${CSS.escape(f.id)}"]`).replaceWith(wordItem(f)); };
function nextWord() {
  const next = $("#words .item:not(.closed) input") || $("#given .item:not(.closed) input[type=text]") || (kept(false).some(f => S.ok.get(f.id) === undefined) ? $("#all") : null) || $("#patch");
  next.focus();
}
const send = (f, ok) => { engine.setApproved(f.id, ok); $("#exported").replaceChildren(); totals(); };
function decide(f, ok) { S.ok.set(f.id, ok); send(f, ok); }
function totals() {
  const all = [...kept(true), ...kept(false), ...given()], yes = all.filter(f => S.ok.get(f.id) === true).length, left = all.filter(f => S.ok.get(f.id) === undefined).length;
  $("#approved").textContent = `${yes} of ${many(all.length, "repair")} approved`;
  const why = !S.seen ? "Look through the whole list to unlock the downloads." : !yes ? "Approve at least one repair to get a patch." : left ? `${left} still to decide. Only approved repairs go in the patch.` : "Only approved repairs go in the patch.";
  $("#why").textContent = why;
  $("#patch").textContent = yes ? `Download patch with ${many(yes, "repair")}` : "Download patch";
  for (const [id, locked] of [["#patch", !S.seen || !yes], ["#report", !S.seen]]) locked ? $(id).setAttribute("aria-disabled", "true") : $(id).removeAttribute("aria-disabled");
}
function save(name, text, type) {
  const a = h("a", { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const byHand = x => {
  const why = String(x.why || "").replace(/^place by hand(: )?/, "") || "The tool could not match it to a line in the source, often because a tag is left out there.";
  return h("li", null, `${rule(x.rule)[1]}: ${why[0].toUpperCase()}${why.slice(1)}`, h("p", { class: "where" }, `Place: ${x.selector}`), x.before ? h("code", null, `Now: ${x.before}`) : "", h("code", null, `Change to: ${x.after}`));
};
const locked = e => e.currentTarget.getAttribute("aria-disabled") === "true" && (say($("#why").textContent), true);
$("#patch").addEventListener("click", async e => {
  if (locked(e)) return;
  const btn = e.currentTarget, out = $("#exported"), run = S;
  btn.setAttribute("aria-disabled", "true"); $("#why").textContent = "Checking the approved repairs once more.";
  try {
    const p = await engine.exportPatch(); if (run !== S) return;
    // An approved repair whose tag is not written in the source cannot be a line in the patch. Say so.
    const hand = p.json?.byHand || [], some = !!p.unifiedText.trim(), title = some ? "Patch downloaded" : "No patch: every approved repair has to be placed by hand";
    if (some) save("kerbramp.patch", p.unifiedText, "text/x-diff");
    totals();
    const missing = hand.length ? `${many(hand.length, "approved repair")} ${hand.length === 1 ? "is" : "are"} not in the patch and must be placed by hand.` : "";
    const line = p.check ? `Checked again with only your approved repairs: ${p.check.before} automatic checks failed before, ${p.check.after} after.` : "The approved repairs were not checked again.";
    const pre = h("pre", { tabindex: 0, "aria-label": "Patch" }); 
    for (const l of p.unifiedText.split("\n")) pre.append(h("span", { class: /^\+(?!\+\+)/.test(l) ? "add" : /^-(?!--)/.test(l) ? "del" : "" }, l + "\n"));
    out.replaceChildren(h("p", { class: "strong" }, title), missing ? h("div", { class: "notice", id: "byhand" }, h("p", { class: "strong" }, missing), h("ul", null, hand.map(byHand))) : "",
      h("p", null, `${line} ${axe} A person still needs to test.`), ...(some ? [h("p", null, "Apply it to your own source, not to the live site."), pre] : []));
    say(`${title}. ${missing} ${line}`);
  } catch { totals(); out.replaceChildren(h("p", { class: "notice" }, "The patch could not be made. Your choices are kept. Try the download again.")); say("The patch could not be made."); }
});
$("#report").addEventListener("click", async e => {
  if (locked(e)) return;
  try { save("kerbramp-report.html", (await engine.exportReport()).html, "text/html"); say("Report downloaded."); }
  catch { $("#exported").replaceChildren(h("p", { class: "notice" }, "The report could not be made. Try again.")); }
});

/* ---------- the form ---------- */
function paste(on) {
  $("#byhtml").hidden = !on; $("#byurl").hidden = on;
  $("#swap").setAttribute("aria-expanded", on); $("#swap").textContent = on ? "Use a web address instead" : "Paste HTML instead";
  $(on ? "#html" : "#u").focus();
}
$("#swap").addEventListener("click", () => paste($("#byhtml").hidden));
$("#ask").addEventListener("submit", e => {
  e.preventDefault();
  if (!$("#byhtml").hidden) { const html = $("#html").value; start(html.trim() ? { html } : { html: "" }); return; }
  const u = $("#u").value.trim();
  start({ url: !u || /^[a-z][a-z0-9+.-]*:/i.test(u) && !/^[\w.-]+:\d/.test(u) ? u : "https://" + u });
});
document.querySelectorAll("[data-sample]").forEach(b => b.addEventListener("click", () => start({ sample: +b.dataset.sample })));
$("#stop").addEventListener("click", () => { S.ended = true; engine?.cancel?.(); stopClock(); over(); say("Run stopped."); });
addEventListener("pagehide", hush);

idle();
fetch("/results.json").then(r => r.json()).then(r => { results = r; axe = `Checked with axe-core ${r.axe}: ${r.ruleSet}.`; }).catch(() => { results = { pages: [] }; })
  .finally(() => { table(); if (document.body.dataset.state === "idle") idle(); });
