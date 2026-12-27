/* The agent: read the page, scan, ask for repairs, try each on a copy, keep only what passes a second scan. */
import { createFrame, EngineError } from './frame.js';
import { RULE_SET, repairable, whyOf, askOf, scan, decide } from './scan.js';

/* Milliseconds from the start of a run. */
const T = { ask: 40000, abort: 50000, test: 55000 };
const ROUNDS = 3, CALLS = 8, PER_CALL = 12, IMAGES = 4, GROUP = 12;
const LATE = 'Not tested in time, so it was undone.';
const CANCEL = new EngineError('cancelled', 'The run was stopped.');
const DRAFT = ['alt', 'aria-label', 'title', 'lang'];
const sameTry = (i) => [i.hit.key, i.patch.op, i.patch.name, i.patch.value].join(' ');
const isDraft = (p) => p.op === 'setText' || (p.op === 'setAttr' && DRAFT.includes(p.name));
const cut = (v, n) => String(v == null ? '' : v).slice(0, n);
/* What a person can type to clear a rule, using only changes the frame allows. */
const ANSWERS = { 'image-alt': 'picture', 'input-image-alt': 'alt', 'area-alt': 'alt', 'role-img-alt': 'name', 'svg-img-alt': 'name', 'button-name': 'name', 'input-button-name': 'name',
  'aria-command-name': 'name', 'aria-input-field-name': 'name', 'aria-toggle-field-name': 'name', 'summary-name': 'name', 'link-name': 'name', label: 'name', 'select-name': 'name',
  'label-content-name-mismatch': 'name', 'html-has-lang': 'language', 'html-lang-valid': 'language', 'valid-lang': 'language', 'frame-title': 'title', 'heading-order': 'level' };
const ATTR = { picture: 'alt', alt: 'alt', name: 'aria-label', language: 'lang', title: 'title' };
const answerOf = (hit) => (hit.idx >= 0 && Object.hasOwn(ANSWERS, hit.rule) ? ANSWERS[hit.rule] : 'none');
/* A refusal is worded for the model; a person reads it about their own words. */
const yours = (why) => cut(String(why || 'This answer could not be used.').replace(/^The suggested (text|colour)/, 'Your $1'), 400);
const noCode = (v) => `"${cut(v, 35)}" is not a known language code. Try en for English or hi for Hindi.`;
const badLang = (scan, idx) => scan.violations.some((v) => v.idx === idx && /^(html-lang-valid|valid-lang)$/.test(v.rule));
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;

export const createEngine = (options) => new Engine(options);

class Engine extends EventTarget {
  constructor({ beforeEl, afterEl }) {
    super();
    Object.assign(this, { beforeEl, afterEl, busy: false, lock: Promise.resolve(), fixes: [], persons: [], n: 0 });
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  step(name, from, detail) { this.emit('step', { n: ++this.n, name, ms: Math.round(performance.now() - from), detail }); }
  now() { return performance.now() - this.t0; }

  async run(input) {
    if (this.busy) throw new EngineError('bad_input', 'A run is already going.');
    this.busy = true;
    this.before?.destroy(); this.after?.destroy();
    Object.assign(this, {
      t0: performance.now(), runId: crypto.randomUUID(), stop: new AbortController(), fixes: [], persons: [], n: 0, ids: 0, calls: 0,
      before: null, after: null, first: null, last: null, scanMs: 500, handed: new Map(), seen: new Set(), lastWhy: new Map(), tried: new Set(), failed: new Set(),
      meta: { title: '', url: '', mode: 'ai', model: '', notes: [] }, answers: { ai: 0, rules: 0 }, late: false,
    });
    this.halted = new Promise((_, no) => this.stop.signal.addEventListener('abort', () => no(this.stop.signal.reason), { once: true }));
    this.halted.catch(() => {});
    try {
      try { await this.work(input || {}); } catch (e) { if (e !== CANCEL) throw e; if (!this.last) return null; }
      return await this.finish();
    } catch (e) {
      const err = e instanceof EngineError ? e : new EngineError('frame_failed', 'The page copy stopped working. Try again or paste the page.');
      this.stop.abort(err);
      this.emit('error', { code: err.code, hint: err.hint });
      throw err;
    } finally { this.busy = false; }
  }

  cancel() { if (this.busy) this.stop.abort(CANCEL); }
  wait(promise) { promise.catch?.(() => {}); return Promise.race([promise, this.halted]); }

  async work(input) {
    let from = performance.now();
    const page = await this.wait(this.read(input));
    Object.assign(this, page);
    this.sample = input.sample == null ? '' : String(input.sample);
    this.step('fetch', from, `Page read, ${Math.max(1, Math.round(page.source.length / 1024))} KB`);
    from = performance.now();
    const gone = (e) => this.stop.abort(e);
    this.before = createFrame({ container: this.beforeEl, paste: page.paste, title: 'The page before', onNavigated: gone });
    this.after = createFrame({ container: this.afterEl, paste: page.paste, title: 'The page after', onNavigated: gone });
    const [, info] = await this.wait(Promise.all([this.before.load(page.source, page.base), this.after.load(page.source, page.base)]));
    this.info = info;
    this.setMeta({ title: info.title, url: page.url, notes: [page.truncated && 'truncated', info.cssBlocked && 'css-blocked', info.jsOnly && 'js-only'].filter(Boolean) });
    if (info.jsOnly) throw new EngineError('js_only', 'This page is built by a script in the browser, so there was nothing to read. Open it, copy its HTML and paste it here.');
    await this.scanNow(30000, true);
    for (const v of this.first.violations) if (!repairable(v.rule) || v.idx < 0) this.hand(v, whyOf(v));
    this.step('scan', from, `${plural(this.first.violations.length, 'barrier')}${this.needs() ? `, ${this.needs()} already known to need a person` : ''}`);
    this.count(0);
    for (let round = 1; round <= ROUNDS && this.now() < T.ask && this.calls < CALLS; round++) {
      const todo = this.last.violations.filter((v) => !this.handed.has(v.key) && !this.tried.has(v.key));
      if (!todo.length || !(await this.round(round, todo))) break;
      this.count(round);
    }
  }

  /* ---- reading the page ---- */
  async read({ url, html, sample }) {
    if (typeof html === 'string' && html.trim()) return { source: html, base: '', url: '', paste: true };
    if (sample == null && !url) throw new EngineError('bad_url', 'Give a web address, a sample or some HTML.');
    if (sample != null && !/^[a-z0-9-]{1,30}$/i.test(sample)) throw new EngineError('bad_url', 'There is no such sample.');
    const path = sample != null ? `/samples/${sample}` : `/api/page?u=${encodeURIComponent(url)}`;
    let res, text;
    try {
      res = await fetch(path, { signal: AbortSignal.any([this.stop.signal, AbortSignal.timeout(20000)]) });
      text = await res.text();
    } catch (e) {
      throw this.stop.signal.aborted ? this.stop.signal.reason : new EngineError(e.name === 'TimeoutError' ? 'upstream_timeout' : 'upstream_error', 'The page could not be fetched. Paste its HTML instead.');
    }
    if (!res.ok || /json/.test(res.headers.get('content-type') || '')) {
      let j = null; try { j = JSON.parse(text); } catch { /* not JSON */ }
      throw new EngineError(cut(j?.error || 'upstream_error', 40), cut(j?.hint || 'The page could not be fetched. Paste its HTML instead.', 300));
    }
    if (sample != null) return { source: text, base: location.origin + path, url: '', paste: false };
    const final = res.headers.get('x-final-url') || url;
    return { source: text, base: final, url: final, paste: false, truncated: res.headers.get('x-truncated') === '1' };
  }

  setMeta(change) { this.meta = { ...this.meta, ...change }; this.emit('meta', { ...this.meta, notes: [...this.meta.notes] }); }

  /* ---- counting ---- */
  async scanNow(ms, first) {
    const from = performance.now();
    const r = await this.wait(scan(this.after, this.info.elements, ms));
    this.scanMs = performance.now() - from;
    if (first) this.first = this.last = r;
    return r;
  }
  hand(hit, why, question) { this.handed.set(hit.key, { hit, rule: hit.rule, selector: hit.selector, why: cut(why, 300), question: cut(question || askOf(hit.rule), 300) }); }
  needs() { const open = new Set(this.last.violations.map((v) => v.key)); return this.last.incomplete.length + [...this.handed.keys()].filter((k) => open.has(k)).length; }
  count(round) { this.shown = { round, barriers: this.last.violations.length, needsPerson: this.needs() }; this.emit('count', { ...this.shown }); }

  async finish() {
    for (const v of this.last.violations) if (!this.handed.has(v.key) && !this.seen.has(v.key)) this.hand(v, `${whyOf(v)} No repair was found for it in this run.`);
    if (this.needs() !== this.shown?.needsPerson) this.count(this.shown?.round || 0);
    const open = this.last.violations.filter((v) => this.handed.has(v.key)).map((v) => this.handed.get(v.key));
    const unsure = this.last.incomplete.map((h) => ({ hit: h, unsure: true, rule: h.rule, selector: h.selector, why: cut('The checker could not tell: ' + (h.msg || whyOf(h)), 300), question: askOf(h.rule) }));
    const all = [...open, ...unsure], ms = Math.round(this.now()), at = all.length ? await this.places(all) : [];
    this.persons = all.map((p, i) => ({ id: 'p' + (i + 1), ...p, answer: p.unsure ? 'none' : answerOf(p.hit), ...at[i] }));
    for (const { hit, unsure: _, ...p } of this.persons) this.emit('person', p);
    const done = { before: this.first.violations.length, after: this.last.violations.length, fixes: this.kept().length, ms };
    this.emit('done', done);
    return done;
  }
  /* Where each question lies on the repaired copy. What has no size there gets no place, and a copy that does not answer gives none. */
  async places(persons) {
    const seen = await this.after.call('info', { idx: persons.map((p) => p.hit.idx) }, 3000).catch(() => null);
    return persons.map((p, i) => { const b = seen?.[i]?.box; return b?.w > 0 && b.h > 0 ? { box: b } : {}; });
  }
  kept() { return this.fixes.filter((f) => f.pub.state === 'applied'); }

  /* ---- one round: look, ask, try ---- */
  async round(round, todo) {
    let from = performance.now();
    this.plain = [];
    const issues = await this.look(todo), plain = this.plain;
    const spent = { apply: 0, scan: 0, scans: 0, kept: 0, undone: 0, proposed: 0, silent: 0, left: 0 };
    const report = (at) => {
      this.step('apply', at - spent.apply, `${spent.kept} kept, ${spent.undone} undone`);
      this.step('test', at - spent.scan, `Each repair applied and scanned again, ${plural(spent.scans, 'scan')}`);
    };
    /* What needs no model is tried while the model thinks. */
    let queue = (async () => { for (let i = 0; i < plain.length; i += GROUP) await this.attempt(plain.slice(i, i + GROUP), spent); })();
    queue.catch(() => {}); /* seen where it is awaited */
    if (!issues.length) {
      await this.wait(queue);
      if (plain.length) report(performance.now());
      return !this.late;
    }
    const pictures = issues.filter((i) => i.send.image).length, all = issues.flatMap((i) => [i, ...i.twins]);
    this.step('look', from, `Read the code of ${plural(new Set(all.map((i) => i.hit.idx)).size, 'element')}${pictures ? ` and ${plural(pictures, 'picture')}` : ''}${all.length > issues.length ? `; alike ones share a question, so ${plural(issues.length, 'question')}` : ''}`);
    const chunks = this.pack(issues, round);
    from = performance.now();
    spent.left = chunks.length;
    await this.wait(Promise.all(chunks.map(async (chunk) => {
      const answer = await this.ask(chunk);
      if (answer) spent.proposed += chunk.reduce((n, i) => n + (answer.fixes.some((f) => f.id === i.send.id) ? 1 + i.twins.length : 0), 0); else spent.silent++;
      if (--spent.left === 0) this.step('propose', from, `${plural(spent.proposed, 'repair')} proposed${spent.silent ? `, ${plural(spent.silent, 'question')} without an answer` : ''}${this.answers.ai && this.answers.rules ? ', part of them by plain rules' : ''}`);
      if (answer) { queue = queue.then(() => this.take(chunk, answer, round, spent)); await queue; }
    })));
    await this.wait(queue);
    report(performance.now());
    return !this.late;
  }

  async look(todo) {
    const seen = await this.wait(this.after.call('describe', { items: todo.map((v) => ({ idx: v.idx, rule: v.rule, last: this.lastWhy.get(v.key) })) }));
    /* A link or button around a picture without words waits: describing the picture mostly names both. */
    const pictured = new Set(todo.filter((v) => v.rule === 'image-alt').map((v) => v.idx));
    return this.wait(Promise.all(todo.map(async (hit, i) => {
      const d = seen?.[i];
      if (d && pictured.has(d.picture)) return null;
      if (d?.quiet) {
        this.tried.add(hit.key);
        this.plain.push({ id: String(++this.ids), hit, idx: hit.idx, pair: -1, human: false, quiet: true, patch: { op: 'setAttr', name: 'alt', value: '' },
          why: `This small picture sits inside a link or button that already says "${cut(d.quiet, 80)}". A fixed rule gave it an empty description, so the words are not read out twice.` });
        return null;
      }
      if (d?.part) {
        this.tried.add(hit.key);
        this.plain.push({ id: String(++this.ids), hit, idx: hit.idx, pair: -1, human: false, quiet: true, patch: { op: 'setAttr', name: 'role', value: 'presentation' },
          why: d.part === 'tab' ? 'A list item stood between a set of tabs and its tab, so the tab was not read as part of the set. A fixed rule took the list item out of the way.'
            : 'A list item stood between a menu and its entry, so the entry was not read as part of the menu. A fixed rule took the list item out of the way.' });
        return null;
      }
      if (!d || !d.html || hit.rule === 'listitem') { this.hand(hit, whyOf(hit)); return null; }
      const hash = await hash16(cut(d.tag, 100000));
      return { hit, hash, d, twins: [], image: d.img, pair: Number.isInteger(d.pair) ? d.pair : -1,
        send: { id: String(++this.ids), srcIndex: hit.idx, rule: hit.rule, selector: hit.selector || 'html', hash, html: cut(d.html, 2000), context: cut(d.context, 490), image: null } };
    }))).then(async (list) => {
      const first = new Map(), issues = [];
      for (const i of await this.joined(list.filter(Boolean))) {
        const lead = i.d.same && first.get(i.d.same);
        if (lead) { lead.twins.push(i); continue; }
        if (i.d.same) first.set(i.d.same, i);
        issues.push(i);
      }
      issues.sort((a, b) => b.twins.length - a.twins.length); /* the answers that help most elements first */
      const pictures = issues.filter((i) => i.image).slice(0, IMAGES * 5);
      await this.wait(Promise.all(pictures.map(async (i) => { i.send.image = await this.picture(i.image).catch(() => null) || (i.d.spare ? await this.picture(i.d.spare).catch(() => null) : null); })));
      return issues;
    });
  }

  /* The browser makes several links of one that is never closed. A copy with nothing in it takes the answer of a copy that holds something. */
  async joined(list) {
    const links = list.filter((i) => i.hit.rule === 'link-name' && i.d.same), hollow = (i) => i.d.html.slice(i.d.tag.length).trim() === '</a>';
    const pairs = links.filter(hollow).flatMap((i) => links.filter((o) => !hollow(o) && o.d.tag === i.d.tag && o.d.round === i.d.round).map((o) => [i, o]));
    if (!pairs.length) return list;
    const nodes = (await import('./patch.js')).sourceElements(this.source), at = (i) => nodes[i.hit.idx]?.tagName === 'a' ? nodes[i.hit.idx].sourceCodeLocation?.startOffset : undefined;
    for (const [i, o] of pairs) if (at(i) !== undefined && at(i) === at(o)) i.d.same = o.d.same;
    return [...list.filter((i) => !hollow(i)), ...list.filter(hollow)]; /* the copy that holds something is asked about */
  }

  /* The issues of one element stay together; small packs, so that answers land early. */
  pack(issues, round) {
    const calls = Math.max(1, CALLS - this.calls - (ROUNDS - round)), size = Math.min(PER_CALL, Math.max(4, Math.ceil(issues.length / Math.min(5, calls))));
    const groups = new Map();
    for (const i of issues) groups.set(i.hit.idx, [...(groups.get(i.hit.idx) || []), i]);
    const chunks = [];
    const pics = (l) => l.filter((i) => i.send.image).length;
    for (const g of groups.values()) {
      const part = g.slice(0, PER_CALL);
      const home = chunks.find((c) => c.length + part.length <= size && pics(c) + pics(part) <= IMAGES);
      if (home) home.push(...part); else chunks.push([...part]);
    }
    return chunks.slice(0, calls);
  }

  async ask(chunk) {
    if (this.now() >= T.ask) return null;
    this.calls++;
    const page = { title: cut(this.info.title, 200), lang: cut(this.info.lang, 100), url: cut(this.url, 2048) };
    try {
      const res = await fetch('/api/fix', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ run: this.runId, ...(this.sample ? { sample: this.sample } : {}), page, issues: chunk.map((i) => i.send) }),
        signal: AbortSignal.any([this.stop.signal, AbortSignal.timeout(Math.max(1, T.abort - this.now()))]) });
      const a = await res.json();
      if (!res.ok || !Array.isArray(a?.fixes)) return null;
      const rules = a.mode === 'rules';
      this.answers[rules ? 'rules' : 'ai']++;
      const next = { mode: this.answers.ai ? 'ai' : 'rules', model: rules && this.answers.ai ? this.meta.model : cut(a.model, 80), notes: [...new Set([...this.meta.notes, ...['limit', 'units', 'off'].filter((n) => a.notice === n), ...(a.saved ? ['saved'] : [])])], ...(a.saved ? { saved: a.saved } : {}) };
      if (next.mode !== this.meta.mode || next.model !== this.meta.model || next.notes.length !== this.meta.notes.length) this.setMeta(next);
      return { rules, fixes: a.fixes.slice(0, 50).filter((f) => f && typeof f === 'object'), needsHuman: (Array.isArray(a.needsHuman) ? a.needsHuman : []).slice(0, 50) };
    } catch { return null; }
  }

  /* Match an answer to what was sent, then try the good part of it. */
  async take(chunk, answer, round, spent) {
    const late = this.late;
    const all = chunk.flatMap((lead) => [{ issue: lead, lead }, ...lead.twins.map((issue) => ({ issue, lead }))]);
    const seen = late ? null : await this.wait(this.after.call('describe', { items: all.map(({ issue: i }) => ({ idx: i.hit.idx, rule: i.hit.rule })) }));
    const batch = [];
    for (const [k, { issue, lead }] of all.entries()) {
      const { hit, send } = issue, person = answer.needsHuman.find((h) => h?.id === lead.send.id);
      const item = { id: send.id, hit, idx: hit.idx, pair: -1, human: false };
      if (this.sample === '3' && round === 1 && hit.rule === 'heading-order') {
        Object.assign(item, { patch: { op: 'setTag', name: '', value: 'h1' }, planted: true });
      } else {
        if (answer.rules) this.tried.add(hit.key);
        if (person) { this.hand(hit, person.why || whyOf(hit)); continue; }
        const f = answer.fixes.find((x) => x.id === lead.send.id);
        if (!f) continue;
        const p = f.patch || {};
        item.patch = { op: cut(p.op, 20), name: cut(p.name, 40), value: cut(p.value, 500) };
        item.why = cut(f.why, 300);
        if (f.srcIndex !== lead.hit.idx || f.hash !== lead.send.hash) { this.refuse(item, 'The answer did not match this element, so it was not used.'); continue; }
        if (p.name === 'id' || p.name === 'for') item.pair = issue.pair;
      }
      if (late) { item.res = { before: issue.d.tag, after: `${item.patch.name || item.patch.op}: ${item.patch.value}` }; this.undone(item, LATE, spent); continue; }
      if (!seen?.[k] || (await hash16(cut(seen[k].tag, 100000))) !== send.hash) { this.refuse(item, 'The element changed after the question, so the answer was not used.'); continue; }
      if (this.failed.has(sameTry(item))) { this.hand(hit, `${whyOf(hit)} The only repair found was tried and undone.`); continue; }
      batch.push(item);
    }
    for (let i = 0; i < batch.length; i += GROUP) await this.attempt(batch.slice(i, i + GROUP), spent);
  }

  /* Try a batch as one; when it fails, undo it and try its repairs one by one. */
  async attempt(batch, spent) {
    if (this.now() + this.scanMs * 1.5 > T.test) { this.late = true; for (const i of batch) this.undone(i, LATE, spent); return; }
    let from = performance.now(), live = [];
    try {
      const res = await this.after.call('apply', { fixes: batch.map(({ idx, patch, pair, human }) => ({ idx, patch, pair, human })) });
      batch.forEach((i, k) => {
        const r = res?.[k] || { status: 'refused', why: 'The repair could not be read.' };
        Object.assign(i, { res: r });
        if (r.status === 'applied') live.push(i);
        else if (r.status === 'human') this.hand(i.hit, r.why);
        else this.refuse(i, r.why);
      });
      spent.apply += performance.now() - from;
      if (!live.length) return;
      from = performance.now();
      const after = await this.scanNow(Math.max(200, T.test - this.now()));
      spent.scan += performance.now() - from; spent.scans++;
      const v = decide(this.last, after, live.map((i) => i.hit.key));
      if (v.keep) { this.last = after; for (const i of live) await this.keep(i, spent); return; }
      await this.undo(live);
      if (live.length === 1) { this.undone(live[0], v.why, spent); return; }
    } catch (e) {
      if (this.stop.signal.aborted && this.stop.signal.reason !== CANCEL) throw this.stop.signal.reason;
      if (e !== CANCEL && e.code !== 'scan_timeout') throw e;
      this.late = true;
      await this.undo(live, 2000);
      for (const i of live) this.undone(i, LATE, spent);
      if (e === CANCEL) throw e;
      return;
    }
    for (const i of live) await this.attempt([i], spent);
  }

  async undo(items, ms = 5000) {
    const tokens = items.map((i) => i.res.token);
    if (tokens.length) await this.after.call('undo', { tokens }, ms, 'scan_timeout');
  }

  /* ---- results ---- */
  publish(item, state, why, now) {
    const r = item.res || {}, was = r.info || {};
    const pub = { id: item.id, state, rule: item.hit.rule, selector: item.hit.selector, box: now?.box || was.box || { x: 0, y: 0, w: 0, h: 0 }, why: cut(why, 400), before: cut(r.before, 2000), after: cut(r.after, 2000),
      role: cut(now?.role || was.role, 60), nameBefore: cut(was.name, 300), nameAfter: cut(now ? now.name : was.name, 300), draft: isDraft(item.patch) && !item.quiet };
    if (item.answered) pub.human = true;
    this.seen.add(item.hit.key);
    this.fixes.push(Object.assign(item, { pub, approved: false }));
    this.emit('fix', { ...pub });
  }
  async keep(item, spent) {
    const [now] = (await this.after.call('info', { idx: [item.idx] })) || [];
    spent.kept++;
    this.publish(item, 'applied', item.why || whyOf(item.hit), now);
  }
  undone(item, why, spent) {
    spent.undone++;
    if (why !== LATE) this.failed.add(sameTry(item));
    this.lastWhy.set(item.hit.key, cut(`${item.patch.op} ${item.patch.name} "${cut(item.patch.value, 60)}": ${why}`, 200));
    this.publish(item, 'rolled-back', item.planted ? `Demo sample with a wrong answer planted on purpose. ${why}` : why);
  }
  refuse(item, why) {
    this.lastWhy.set(item.hit.key, cut(why, 200));
    this.publish(item, 'refused', why);
  }

  /* A small drawing can repeat itself a thousand million times, and drawing it cannot be stopped once begun. It is
     read here without being drawn: at most 20 references in all, and whatever is referred to holds none, in itself,
     in its parts or in what it stands in (parts take on its colours). A gradient draws nothing, so it may name another.
     What cannot be read for certain is not drawn. */
  calm(text) {
    const svg = new DOMParser().parseFromString(text, 'image/svg+xml'), all = [...svg.querySelectorAll('*')], ids = new Map();
    if (svg.getElementsByTagName('parsererror').length || all.length > 50000 || /<\?xml-stylesheet/i.test(text)) return false;
    const plain = (s) => s.replace(/[\t\n\r]/g, '').replace(/(%[0-9a-f]{2})+/gi, (m) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(Uint8Array.from(m.slice(1).split('%'), (x) => parseInt(x, 16)))).trim();
    for (const e of all) if (e.id) { const id = e.id.trim(), l = ids.get(id); if (/["'%\t\n\r\ufffd]/.test(id) || id.length > 200) return false; if (l) l.push(e); else ids.set(id, [e]); }
    /* Every # that is followed by an id of this drawing is a reference, wherever it is written. */
    const named = function* (s) {
      for (const { index, input } of plain(s).matchAll(/#/g)) {
        const rest = input.slice(index + 1, index + 300), to = [...new Set([/$/, /["']/, /;/, /\)/, /[\s"');,]/].map((end) => rest.split(end)[0].trim()))].flatMap((x) => ids.get(x) || []);
        if (to.length) yield to;
      }
    };
    const any = (s) => !named(s).next().done, foreign = (s) => /data:(?!image\/(png|jpe?g|gif|webp|avif|bmp)[;,]|font\/|application\/[\w-]*font)/i.test(plain(s));
    const gradient = (e) => /^(linear|radial)Gradient$/.test(e.localName), parts = new Set(), refs = [];
    let count = 0;
    const note = (s, holders) => {
      for (const to of named(s)) {
        if (++count > 20) return false;
        const drawn = to.filter((e) => !gradient(e));
        drawn.forEach((e) => parts.add(e));
        for (const h of holders) if (drawn.length || !gradient(h)) refs.push([h, drawn]);
        if (parts.size > 100 || refs.length > 2000) return false;
      }
      return true;
    };
    const read = (rules, deep = 0) => deep < 6 && [...rules].every((r) => {
      if (!any(r.cssText)) return true;
      if (r.selectorText) return !r.cssRules.length && !/[&:]/.test(r.selectorText) && note(r.cssText, [...svg.querySelectorAll(r.selectorText)]);
      return [CSSMediaRule, CSSSupportsRule, CSSLayerBlockRule].some((k) => r instanceof k) && read(r.cssRules, deep + 1);
    });
    for (const e of all) {
      const moves = /^(set|animate)/.test(e.localName);
      for (const { localName, value } of e.attributes) {
        /* A code for a letter can hide a reference, and a movement can give one to another element. */
        if ((value.includes('\\') && value.includes('(')) || foreign(value) || (moves && (any(value) || /^(class|style|id|(\w+:)?href)$/i.test(value.trim())))) return false;
        if (localName !== 'id' && !note(value, [e])) return false;
      }
      if (e.localName !== 'style') continue;
      if (/\\|@import/i.test(e.textContent) || foreign(e.textContent)) return false;
      const sheet = new CSSStyleSheet();
      try { sheet.replaceSync(e.textContent); if (!read(sheet.cssRules)) return false; } catch { return false; }
    }
    if (refs.some(([h]) => [...parts].some((p) => p.contains(h) || h.contains(p)))) return false;
    /* A part is drawn at most once for every shape and point of what refers to it. */
    const known = new Map(), size = (e) => { if (!known.has(e)) known.set(e, (e.outerHTML.match(/<|\d+/g) || []).length); return known.get(e); }, sum = (l) => l.reduce((n, e) => n + size(e), 0);
    const heavy = refs.filter(([, to]) => to.length);
    let work = 0;
    return heavy.every((ref) => (work += sum(ref[1]) * (size(ref[0]) + heavy.reduce((n, o) => n + (o !== ref && ref[0].contains(o[0]) ? sum(o[1]) : 0), 0))) < 5e7);
  }

  /* ---- pictures for the model: JPEG, longest side 512, at most 60 KB ---- */
  async picture(address) {
    let src = address, drop = null, drawing = '';
    const own = this.sample && address.startsWith(location.origin + '/');
    if (!address.startsWith('data:image/')) {
      if (this.paste || !/^https?:/.test(address)) return null;
      const res = await fetch(own ? address : `/api/image?u=${encodeURIComponent(address)}`, { signal: AbortSignal.any([this.stop.signal, AbortSignal.timeout(6000)]) });
      if (!res.ok) return null;
      const blob = await res.blob();
      if (/svg/i.test(blob.type)) drawing = await blob.text(); else src = drop = URL.createObjectURL(blob);
    } else if (/^data:image\/svg/i.test(address)) {
      const at = address.indexOf(','), body = decodeURIComponent(address.slice(at + 1));
      drawing = /;\s*base64\s*$/i.test(address.slice(0, at)) ? new TextDecoder().decode(Uint8Array.from(atob(body), (x) => x.charCodeAt(0))) : body;
    }
    try {
      if (drawing) {
        drawing = drawing.replace(/^\s*<\?xml\s[^>]*\?>/, ''); /* what is drawn is the text that was read, in one encoding */
        if (!this.calm(drawing)) return null;
        src = drop = URL.createObjectURL(new Blob([drawing], { type: 'image/svg+xml;charset=utf-8' }));
      }
      const img = new Image();
      await Promise.race([new Promise((ok, no) => { img.onload = ok; img.onerror = no; img.src = src; }), new Promise((_, no) => setTimeout(no, 4000))]);
      const w = img.naturalWidth || 300, h = img.naturalHeight || 150, k = Math.min(1, 512 / Math.max(w, h));
      const c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(w * k)), height: Math.max(1, Math.round(h * k)) }), g = c.getContext('2d');
      // White drawings vanish on white, so a flat result is drawn once more on grey. Still one flat colour?
      // Then it is a placeholder waiting for the real picture: nothing to describe, so a person looks.
      const flat = ['white', '#666'].every((back) => {
        g.fillStyle = back; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        const px = g.getImageData(0, 0, c.width, c.height).data;
        return !px.some((v, i) => i % 4 < 3 && Math.abs(v - px[i % 4]) > 8);
      });
      if (flat) return null;
      for (const q of [0.8, 0.6, 0.4, 0.2]) {
        const b64 = c.toDataURL('image/jpeg', q).split(',')[1] || '';
        if (b64 && b64.length * 0.75 <= 60 * 1024) return { mime: 'image/jpeg', b64 };
      }
      return null;
    } finally { if (drop) URL.revokeObjectURL(drop); }
  }

  /* ---- after the run: the person decides ---- */
  setApproved(id, ok) { const f = this.fixes.find((x) => x.id === String(id)); if (f && f.pub.state === 'applied') f.approved = ok === true; }
  alone(job) {
    if (this.busy) return Promise.reject(new EngineError('bad_input', 'Wait until the run has ended.'));
    const p = this.lock.then(job);
    this.lock = p.catch(() => {});
    return p;
  }

  editFix(id, value) {
    return this.alone(async () => {
      const f = this.fixes.find((x) => x.id === String(id) && x.pub.state === 'applied');
      if (!f) throw new EngineError('bad_input', 'This repair was not kept, so it cannot be changed.');
      const no = (why) => ({ ...f.pub, state: 'refused', why: yours(why) });
      if (value && !String(value).trim()) return no('The suggested text is empty.');
      const chain = this.kept().filter((x) => x === f || (this.fixes.indexOf(x) > this.fixes.indexOf(f) && (x.idx === f.idx || x.idx === f.pair || x.pair === f.idx)));
      const put = (edit) => this.after.call('apply', { fixes: chain.map((x) => ({ idx: x.idx, patch: x === f && edit ? edit : x.patch, pair: x.pair, human: x.human || (x === f && !!edit) })) });
      const patch = { ...f.patch, value: cut(value, 500) };
      await this.undo(chain);
      const res = await put(patch);
      const bad = res.find((r) => r.status !== 'applied');
      const lang = patch.name === 'lang';
      let v = { keep: false, why: bad === res[chain.indexOf(f)] && lang && bad ? noCode(patch.value) : bad?.why }, after = null;
      if (!bad) { after = await scan(this.after, this.info.elements, 15000); v = decide(this.last, after, chain.map((x) => x.hit.key)); if (!v.keep && lang && badLang(after, f.idx)) v.why = noCode(patch.value); }
      if (!v.keep) {
        await this.after.call('undo', { tokens: res.filter((r) => r.status === 'applied').map((r) => r.token) });
        (await put(null)).forEach((r, i) => { chain[i].res = { ...chain[i].res, token: r.token }; });
        return no(v.why);
      }
      res.forEach((r, i) => { chain[i].res = { ...chain[i].res, token: r.token }; });
      const [now] = await this.after.call('info', { idx: [f.idx] });
      const mine = res[chain.indexOf(f)];
      Object.assign(f, { patch, human: true });
      f.pub = { ...f.pub, after: cut(mine.after, 2000), nameAfter: cut(now?.name, 300), box: now?.box || f.pub.box };
      const closed = this.settle(after);
      return closed.length ? { ...f.pub, closed } : { ...f.pub };
    });
  }

  /* A new scan of the repaired copy: drop the questions it has closed and show the new counts. */
  settle(after) {
    this.last = after;
    const open = new Set([...after.violations, ...after.incomplete].map((h) => h.key));
    const gone = this.persons.filter((p) => !open.has(p.hit.key)).map((p) => p.id);
    this.persons = this.persons.filter((p) => open.has(p.hit.key));
    if (after.violations.length !== this.shown.barriers || this.needs() !== this.shown.needsPerson) this.count(this.shown.round);
    return gone;
  }

  /* A person answers a handed question. Their words are applied, scanned and kept or undone like any other repair.
     An empty answer means "only decoration" and is taken for a picture only. */
  answer(personId, value) {
    return this.alone(async () => {
      const p = this.persons.find((x) => x.id === String(personId));
      if (!p || p.answer === 'none') throw new EngineError('bad_input', 'This question takes no answer, or it is already answered.');
      const no = (why) => ({ state: 'refused', why: yours(why) });
      const words = cut(value, 500).replace(/\s+/g, ' ').trim();
      if (!words && (value || p.answer !== 'picture')) return no('Type an answer first.');
      const lang = p.answer === 'language';
      const patch = p.answer === 'level' ? { op: 'setTag', name: '', value: words.toLowerCase() } : { op: 'setAttr', name: ATTR[p.answer], value: words };
      const [r] = await this.after.call('apply', { fixes: [{ idx: p.hit.idx, patch, pair: -1, human: true }] });
      if (r?.status !== 'applied') return no(lang ? noCode(words) : r?.why);
      const undo = () => this.after.call('undo', { tokens: [r.token] });
      let after;
      try { after = await scan(this.after, this.info.elements, 15000); }
      catch { await undo(); return no('The page could not be checked again, so nothing was changed.'); }
      const v = decide(this.last, after, [p.hit.key]);
      if (!v.keep) { await undo(); return no(lang && badLang(after, p.hit.idx) ? noCode(words) : v.why); }
      const [now] = await this.after.call('info', { idx: [p.hit.idx] });
      const did = !words ? 'A person said this picture is only decoration.' : p.answer === 'level' ? 'A person chose the heading level.' : p.answer === 'language' ? 'A person gave the language code.' : 'A person gave the words.';
      const item = { id: String(++this.ids), hit: p.hit, idx: p.hit.idx, pair: -1, human: true, quiet: true, answered: true, patch, res: r };
      this.publish(item, 'applied', `${whyOf(p.hit)} ${did}`, now);
      return { ...item.pub, closed: this.settle(after) };
    });
  }

  /* Start again from the raw source with the approved repairs only, then scan the patched source itself. */
  exportPatch() {
    return this.alone(async () => {
      if (!this.last) throw new EngineError('bad_input', 'There is no finished run to export.');
      const { place, unified } = await import('./patch.js');
      const box = document.createElement('div');
      box.setAttribute('aria-hidden', 'true');
      box.style.cssText = 'position:fixed;left:0;top:0;width:1280px;opacity:0;pointer-events:none;z-index:-1';
      const inner = box.appendChild(document.createElement('div'));
      document.body.append(box);
      const open = async (html) => { const f = createFrame({ container: inner, paste: this.paste, title: 'Check of the patch', onNavigated() {} }); return { f, info: await f.load(html, this.base) }; };
      const shut = [];
      try {
        const one = await open(this.source); shut.push(one.f);
        const before = (await scan(one.f, one.info.elements, 30000)).violations.length;
        const yes = this.kept().filter((x) => x.approved), good = [], byHand = [];
        const say = (x, why) => byHand.push({ id: x.id, rule: x.hit.rule, selector: x.hit.selector, why, before: x.pub.before, after: x.pub.after });
        for (const x of yes) {
          const [r] = await one.f.call('apply', { fixes: [{ idx: x.idx, patch: x.patch, pair: x.pair, human: x.human }] });
          if (r.status === 'applied') good.push(x); else say(x, 'place by hand: ' + r.why);
        }
        const edits = await one.f.call('edits');
        const out = place(this.source, edits, good.map((x) => ({ id: x.id, idx: x.pair >= 0 ? [x.idx, x.pair] : [x.idx] })));
        for (const x of good) if (out.byHand.includes(x.id)) say(x, out.torn.includes(x.id) ? 'place by hand: this tag is never closed, so the browser makes several elements of it, and some hold other content. Close it in the file first.' : 'place by hand');
        one.f.destroy();
        const two = await open(out.patched); shut.push(two.f);
        const after = (await scan(two.f, two.info.elements, 30000)).violations.length;
        const fixes = good.filter((x) => !out.byHand.includes(x.id)).map((x) => ({ id: x.id, rule: x.hit.rule, selector: x.hit.selector, srcIndex: x.idx, patch: x.patch, why: x.pub.why, before: x.pub.before, after: x.pub.after, draft: x.pub.draft, editedByPerson: x.human }));
        const check = { before, after };
        return { unifiedText: unified(this.source, out.cuts), json: { url: this.meta.url, title: this.meta.title, mode: this.meta.mode, model: this.meta.model, ruleSet: RULE_SET, check, fixes, byHand }, check };
      } finally { shut.forEach((f) => f.destroy()); box.remove(); }
    });
  }

  exportReport() { return { html: report(this) }; }
}

async function hash16(text) {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...b.slice(0, 8)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/* One file without outside parts; colours are the light tokens of the brand. */
const CSS = `body{margin:0;background:#f6f3ec;color:#16181d;font:16px/1.5 system-ui,sans-serif}main{max-width:60rem;margin:auto;padding:2rem 1rem}h1,h2{line-height:1.2}dl{display:grid;grid-template-columns:max-content 1fr;gap:.25rem 1rem}dt{color:#5b5f66}dd{margin:0;overflow-wrap:anywhere}li{background:#fffdf8;border:1px solid #d9d4c7;border-radius:6px;padding:.75rem 1rem;margin:0 0 .75rem}ol{list-style:none;padding:0}code{overflow-wrap:anywhere;white-space:pre-wrap}p{margin:.25rem 0}b.applied{color:#285f33}b.rolled-back{color:#8f4200}b.refused{color:#a5002c}`;
function report(e) {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const of = (s) => e.fixes.filter((f) => f.pub.state === s);
  const row = (f, word) => `<li><p><b class="${f.pub.state}">${word}</b> ${esc(f.pub.why)}</p><p>${esc(f.pub.rule)}, <code>${esc(f.pub.selector)}</code></p>${f.pub.before || f.pub.after ? `<p>Before: <code>${esc(f.pub.before)}</code></p><p>${f.pub.state === 'applied' ? 'After' : 'Tried'}: <code>${esc(f.pub.after)}</code></p>` : ''}</li>`;
  const list = (title, rows, none) => `<h2>${title}</h2>${rows.length ? `<ol>${rows.join('')}</ol>` : `<p>${none}</p>`}`;
  const m = e.meta, first = e.first?.violations.length ?? 0, last = e.last?.violations.length ?? 0;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Kerbramp report: ${esc(m.title || 'page')}</title><style>${CSS}</style></head><body><main><h1>Kerbramp report</h1>
<dl><dt>Page</dt><dd>${esc(m.title || 'No title')}</dd>${m.url ? `<dt>Address</dt><dd>${esc(m.url)}</dd>` : ''}<dt>Date</dt><dd>${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC</dd><dt>Checked with</dt><dd>${esc(RULE_SET)}</dd><dt>Repairs written by</dt><dd>${m.mode === 'rules' ? 'plain rules, no AI model' : esc(m.model || 'no answer')}</dd><dt>Barriers found</dt><dd>${first} before, ${last} after the repairs on the copy</dd><dt>Needs a person</dt><dd>${e.persons.length}</dd></dl>
<p>An automatic checker finds on average 57% of WCAG issues. A person still needs to test this page, best with a keyboard and a screen reader.</p>
${list('Repairs that passed the second scan', of('applied').map((f) => row(f, f.approved ? 'Approved.' : 'Not approved.')), 'None.')}
${list('Tried and undone', of('rolled-back').map((f) => row(f, 'Undone.')), 'None.')}
${list('Refused', of('refused').map((f) => row(f, 'Refused.')), 'None.')}
${list('Needs a person', e.persons.map((p) => `<li><p>${esc(p.why)}</p><p>${esc(p.question)}</p><p>${esc(p.rule)}, <code>${esc(p.selector)}</code></p></li>`), 'Nothing was handed over.')}
</main></body></html>`;
}
