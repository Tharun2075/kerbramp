/* Parent side of one page copy: a sandboxed frame with an opaque origin, spoken to over
   one MessageChannel. Everything that comes back is untrusted data. MIT, Kerbramp. */
export const WIDTH = 1280;
const VIEW = 900, MAX_HEIGHT = 20000;

export class EngineError extends Error {
  constructor(code, hint) { super(hint || code); this.code = code; this.hint = hint || ''; }
}

export function createFrame({ container, paste = false, title = 'Copy of the page', onNavigated = () => {} }) {
  const el = document.createElement('iframe');
  el.setAttribute('sandbox', 'allow-scripts');
  el.setAttribute('referrerpolicy', 'no-referrer');
  el.title = title;
  el.tabIndex = -1;
  el.style.cssText = `position:absolute;left:0;top:0;border:0;width:${WIDTH}px;height:${VIEW}px;transform-origin:0 0;background:#fff`;
  el.src = paste ? '/frame-paste' : '/frame';

  const channel = new MessageChannel(), waiting = new Map();
  let next = 1, loads = 0, dead = null, height = VIEW, ready, failed;
  const opened = new Promise((ok, no) => { ready = ok; failed = no; });
  opened.catch(() => {});

  const kill = (err) => {
    if (dead) return;
    dead = err;
    channel.port1.onmessage = null;
    channel.port1.close();
    failed(err);
    waiting.forEach((w) => { clearTimeout(w.timer); w.no(err); });
    waiting.clear();
  };
  el.addEventListener('load', () => {
    if (++loads === 1) { el.contentWindow.postMessage('port', '*', [channel.port2]); ready(); return; }
    if (dead) return;
    const err = new EngineError('frame_navigated', 'The page copy tried to move somewhere else, so the run was stopped.');
    kill(err);
    onNavigated(err);
  });
  channel.port1.onmessage = ({ data }) => {
    const w = data && waiting.get(data.i);
    if (!w) return;
    waiting.delete(data.i);
    clearTimeout(w.timer);
    if ('x' in data) w.no(new EngineError('frame_failed', String(data.x).slice(0, 300)));
    else w.ok(data.r);
  };

  const fit = () => {
    const scale = (container.clientWidth || WIDTH) / WIDTH;
    el.style.transform = `scale(${scale})`;
    container.style.setProperty('--frame-scale', scale);
    container.style.height = `${Math.ceil(height * scale)}px`;
  };
  const watch = new ResizeObserver(fit);

  async function call(op, arg = {}, ms = 10000, code = 'frame_failed') {
    if (dead) throw dead;
    const slow = () => new EngineError(code, code === 'scan_timeout' ? 'The check of this page took too long.' : 'The page copy did not answer.');
    const t0 = performance.now();
    let gate;
    await Promise.race([opened, new Promise((_, no) => { gate = setTimeout(() => no(slow()), Math.max(0, ms)); })]).finally(() => clearTimeout(gate));
    if (dead) throw dead;
    return new Promise((ok, no) => {
      const i = next++;
      const timer = setTimeout(() => { waiting.delete(i); no(slow()); }, Math.max(0, ms - (performance.now() - t0)));
      waiting.set(i, { ok, no, timer });
      channel.port1.postMessage({ i, op, arg });
    });
  }

  if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
  container.style.overflow = 'hidden';
  container.replaceChildren(el);
  watch.observe(container);
  fit();

  return {
    el,
    call,
    async load(html, base, ms = 12000) {
      const r = await call('load', { html, base, paste }, ms);
      if (!r || !(r.width > 0)) throw new EngineError('frame_failed', 'The page copy has no size on the screen.');
      height = Math.min(MAX_HEIGHT, Math.max(VIEW, Number(r.height) || VIEW));
      el.style.height = `${height}px`;
      fit();
      return { title: String(r.title).slice(0, 200), lang: String(r.lang).slice(0, 35), elements: Number(r.elements) || 0, scripts: Number(r.scripts) || 0, jsOnly: r.jsOnly === true, cssBlocked: r.cssBlocked === true };
    },
    destroy() { kill(new EngineError('frame_failed', 'The page copy was closed.')); watch.disconnect(); el.remove(); },
  };
}
