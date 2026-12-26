// Answers a model gave earlier for our own sample pages, so pressing a sample spends nothing.
// They pass the same gate as a new answer. What has no saved answer is left to a fixed rule.
import SAVED from "./saved-data.js";

export const keyOf = (issue) => `${issue.srcIndex}:${issue.rule}:${issue.hash}`;

export function savedFor(sample, issues) {
  if (!sample || !Object.hasOwn(SAVED, sample)) return null;
  const { at, model, answers: known } = SAVED[sample];
  const answers = new Map();
  for (const issue of issues) if (Object.hasOwn(known, keyOf(issue))) answers.set(issue.id, known[keyOf(issue)]);
  return { at, model, answers };
}
