// POST /api/fix: suggests one small change per barrier. Nothing is applied here.
import { checkPost, endpoint, json } from "../_lib/http.js";
import { readInput } from "../_lib/input.js";
import { scanHtml } from "../_lib/scan.js";
import { hasBypass, takeSlot, visitorIp } from "../_lib/quota.js";
import { askModels } from "../_lib/models.js";
import { savedFor } from "../_lib/saved.js";
import { byRule, settled } from "../_lib/rules.js";
import { checkPatch, isPicture, sentence } from "../_lib/patches.js";

const MODEL_ISSUES = 12;

export const onRequest = endpoint("POST", async ({ request, env }) => {
  checkPost(request);
  const input = await readInput(request);
  const pasted = input.html !== undefined;
  const scan = pasted ? await scanHtml(input.html) : null;
  const page = pasted ? { title: scan.title, lang: "", url: "" } : input.page;
  const issues = pasted ? scan.issues : input.issues;

  // Nothing to repair costs nothing.
  const tester = issues.length > 0 && await hasBypass(request, env);
  const saved = tester ? null : savedFor(input.sample, issues);
  const slot = !issues.length || saved ? "none" : await takeSlot(env, {
    kind: "run", ip: visitorIp(request), run: input.run, skipVisitor: tester,
  });
  let asked = saved && { ...saved, answers: usable(saved.answers, issues, false) };
  if (slot === "ok") {
    const sent = issues.filter((issue) => !(pasted && isPicture(issue.rule)) && !settled(issue, page)).slice(0, MODEL_ISSUES);
    asked = await askModels(env, request.cf?.country, page, sent, (answers) => usable(answers, issues, pasted), tester, visitorIp(request));
  }

  const byModel = asked?.answers?.size ? asked.answers : null;
  const notice = ["limit", "off"].includes(slot) ? slot : asked?.spent && !byModel ? asked.spent : null;
  const fixes = [];
  const needsHuman = [];
  for (const issue of issues) {
    let answer = byModel?.get(issue.id) ?? byRule(issue, page);
    // What the page itself proves goes before a guess.
    if (answer.patch && guessed(answer)) {
      const proven = byRule(issue, page);
      if (proven.patch && !guessed(proven)) answer = proven;
    }
    if (!answer.patch) { needsHuman.push({ id: issue.id, why: answer.person }); continue; }
    if (guessed(answer)) { needsHuman.push({ id: issue.id, why: `The page does not prove a name. A draft that was not used: "${answer.patch.value}".` }); continue; }
    fixes.push({
      id: issue.id,
      ...(issue.srcIndex === undefined ? {} : { srcIndex: issue.srcIndex }),
      selector: issue.selector, hash: issue.hash, patch: answer.patch, why: answer.why, confidence: answer.confidence,
    });
  }
  return json({
    title: page.title.trim() || "Untitled page",
    model: byModel ? asked.model : "rules",
    mode: byModel ? "ai" : "rules",
    ...(notice ? { notice } : {}),
    ...(saved && byModel ? { saved: saved.at } : {}),
    fixes, needsHuman,
  });
});

// A name nobody is sure of would clear the check and may mislead the listener, so a person chooses it.
const guessed = ({ patch, confidence }) => confidence !== "high" && (patch.op === "setText" || ["aria-label", "title"].includes(patch.name));

// Keeps the model answers that pass the gate. What is dropped here is answered by a fixed rule.
function usable(answers, issues, pasted) {
  const kept = new Map();
  for (const issue of issues) {
    const answer = answers.get(issue.id);
    if (!answer) continue;
    const patch = answer.patch && checkPatch(issue, answer.patch);
    if (patch && patch !== "person") {
      kept.set(issue.id, {
        patch,
        why: sentence(answer.why, "A model suggested this change; check that it fits."),
        // What a picture means is always for a person to confirm.
        confidence: answer.confidence === "high" && !isPicture(issue.rule) ? "high" : "low",
      });
    } else if (!pasted && (patch === "person" || "person" in answer)) {
      kept.set(issue.id, { person: sentence(answer.person, "The code does not say enough. A person must choose the words.") });
    }
  }
  return kept;
}
