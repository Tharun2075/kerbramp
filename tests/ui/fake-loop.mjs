// Stands in for public/engine/loop.js in the screen tests: same contract, plays the recorded events.
// Served only by tests/ui/serve.mjs. window.fake = {speed, error, notes, mode, hang} steers it.
import { clinic, repairs } from "/tests/clinic.mjs";
const WIDTH = 1280;
export function createEngine({ beforeEl, afterEl }) {
  const e = new EventTarget(), opt = window.fake || {}, wait = ms => new Promise(r => setTimeout(r, ms * (opt.speed ?? 1)));
  const send = (type, detail) => e.dispatchEvent(new CustomEvent(type, { detail })), fixes = new Map(), approved = new Set();
  let off = false;
  const frame = box => new Promise(ok => {
    const f = document.createElement("iframe");
    f.sandbox = "allow-same-origin"; f.srcdoc = clinic; f.title = "Copy of the page"; f.tabIndex = -1;
    f.style.cssText = `position:absolute;left:0;top:0;width:${WIDTH}px;height:1100px;transform-origin:0 0;background:#fff`;
    const fit = () => { const s = (box.clientWidth || WIDTH) / WIDTH; f.style.transform = `scale(${s})`; box.style.height = `${Math.ceil(1100 * s)}px`; };
    f.onload = () => ok(f); box.style.position = "relative"; box.style.overflow = "hidden"; box.replaceChildren(f);
    new ResizeObserver(fit).observe(box); fit();
  });
  e.cancel = () => { off = true; };
  e.run = async input => {
    window.fakeInput = input;
    if (opt.error) { await wait(200); send("error", { code: opt.error, hint: "" }); return; }
    const [, after] = await Promise.all([frame(beforeEl), frame(afterEl)]);
    for (const { type, detail } of await (await fetch("/tests/events.json")).json()) {
      await wait(type === "step" ? Math.min(detail.ms, 1500) : 450);
      if (off) return;
      if (opt.hang && type === "count") await wait(opt.hang);
      if (type === "fix") { fixes.set(String(detail.id), { ...detail }); if (detail.state === "applied") repairs[detail.id]?.(after.contentDocument); }
      send(type, type === "meta" ? { ...detail, notes: opt.notes || detail.notes, mode: opt.mode || detail.mode, saved: opt.saved } : detail);
      if (type === "done") return detail;
    }
  };
  e.setApproved = (id, on) => { approved[on ? "add" : "delete"](String(id)); window.fakeApproved = [...approved]; };
  e.editFix = async (id, value) => { const f = fixes.get(String(id)); Object.assign(f, { after: value, nameAfter: value, ...(value === "" ? { role: "none" } : {}) }); return { ...f }; };
  e.exportPatch = async () => ({ unifiedText: [...approved].map(id => `fix ${id}: ${fixes.get(id).after}`).join("\n"), json: { fixes: [...approved] }, check: { before: 10, after: 10 - approved.size } });
  e.exportReport = () => ({ html: `<!doctype html><title>Report</title><p>${approved.size} approved</p>` });
  return e;
}
