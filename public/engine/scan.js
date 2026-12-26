/* What is checked, what a barrier is, and when a repair may stay. MIT, Kerbramp. */
export const OPTIONS = {
  runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
  rules: { 'heading-order': { enabled: true }, 'empty-heading': { enabled: true } },
  preload: false, iframes: false, resultTypes: ['violations', 'incomplete'],
};
export const RULE_SET = 'axe-core 4.14.1, WCAG 2.0 and 2.1 levels A and AA, plus heading order and empty headings';

/* rule -> [what is wrong, what to ask a person]. Rules listed here can be repaired by a patch. */
const RULES = {
  'html-has-lang': ['The page does not say which language it is in.', 'Which language is this page in?'],
  'html-lang-valid': ['The page names a language that does not exist.', 'Which language is this page in?'],
  'valid-lang': ['This part names a language that does not exist.', 'Which language is this part in?'],
  'image-alt': ['The picture has no description.', 'What does this picture show, or is it only decoration?'],
  'input-image-alt': ['The picture button has no description.', 'What does this button do?'],
  'area-alt': ['This part of the picture map has no name.', 'Where does this part of the picture lead?'],
  'role-img-alt': ['The picture has no description.', 'What does this picture show?'],
  'svg-img-alt': ['The drawing has no description.', 'What does this drawing show?'],
  'button-name': ['The button has no name.', 'What does this button do?'],
  'input-button-name': ['The button has no name.', 'What does this button do?'],
  'aria-command-name': ['This control has no name.', 'What does this control do?'],
  'aria-input-field-name': ['The box has no name, so its purpose is not read out.', 'What should be entered here?'],
  'aria-toggle-field-name': ['The switch has no name.', 'What does this switch turn on or off?'],
  'summary-name': ['The fold-out has no name.', 'What does this fold-out hold?'],
  'link-name': ['The link has no text.', 'Where does this link go?'],
  'label-content-name-mismatch': ['The name read out leaves out words that are shown.', 'Which name fits both the words shown and what it does?'],
  label: ['The box has no label, so its purpose is not read out.', 'What should be entered here?'],
  'select-name': ['The list has no label, so its purpose is not read out.', 'What is chosen here?'],
  'color-contrast': ['Text is too pale to read.', 'Is this text easy to read against what is behind it?'],
  'heading-order': ['The heading skips a level.', 'Which level should this heading have?'],
  listitem: ['This list item is not inside a list.', 'Should this be a list, or something else?'],
  'empty-heading': ['The heading is empty.', 'What should this heading say, or should it go?'],
};
export const repairable = (rule) => Object.hasOwn(RULES, rule);
export const whyOf = (hit) => (RULES[hit.rule] ? RULES[hit.rule][0] : hit.msg || 'The checker reported a barrier here.');
export const askOf = (rule) => (RULES[rule] ? RULES[rule][1] : 'Can a person check this part of the page?');

const str = (v, n) => String(v == null ? '' : v).slice(0, n);
function clean(list, elements) {
  return (Array.isArray(list) ? list : []).slice(0, 20000).map((h) => ({
    key: str(h.key, 360), rule: str(h.rule, 60), idx: Number.isInteger(h.idx) && h.idx >= 0 && h.idx < elements ? h.idx : -1, selector: str(h.selector, 300), msg: str(h.msg, 300),
  }));
}
export async function scan(frame, elements, ms) {
  const r = await frame.call('scan', { options: OPTIONS }, ms, 'scan_timeout');
  return { violations: clean(r && r.violations, elements), incomplete: clean(r && r.incomplete, elements) };
}

/* A repair stays only if its own barriers are gone (not just "cannot tell") and nothing new appeared. */
export function decide(before, after, own) {
  const set = (l) => new Set(l.map((h) => h.key));
  const vb = set(before.violations), ib = set(before.incomplete), va = set(after.violations), ia = set(after.incomplete);
  if (own.some((k) => va.has(k))) return { keep: false, why: 'This repair did not remove the barrier, so it was undone.' };
  if (own.some((k) => ia.has(k))) return { keep: false, why: 'After this repair the checker could no longer judge the element, so it was undone.' };
  if ([...va].some((k) => !vb.has(k)) || [...ia].some((k) => !ib.has(k))) return { keep: false, why: 'This repair made a new barrier, so it was undone.' };
  return { keep: true, why: '' };
}
