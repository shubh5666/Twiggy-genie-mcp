import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const base = process.env.API_URL || 'http://localhost:3001';
const intents = JSON.parse(await readFile(new URL('../data/intents.json', import.meta.url), 'utf8'));
const from = Math.max(1, Number(process.env.EVAL_FROM || 1));
const limit = Math.min(intents.length, Math.max(1, Number(process.env.EVAL_LIMIT || intents.length)));
const requestedIds = (process.env.EVAL_IDS || '').split(',').map((value) => value.trim()).filter(Boolean).map(Number).filter(Number.isInteger);
const selected = requestedIds.length ? intents.filter((intent) => requestedIds.includes(intent.id)) : intents.slice(from - 1, from - 1 + limit);
const selectedIds = new Set(selected.map((intent) => intent.id));
const runId = `eval-${Date.now()}`;
const runStartedAt = new Date().toISOString();
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const reportPath = process.env.EVAL_REPORT_PATH ? resolve(process.env.EVAL_REPORT_PATH) : fileURLToPath(new URL('./report.json', import.meta.url));
let previous = null;
if (from > 1 || requestedIds.length) {
  try { previous = JSON.parse(await readFile(reportPath, 'utf8')); } catch { previous = null; }
}
const activeModel = process.env.GEMINI_MODEL || previous?.model || 'gemini-3.5-flash-lite';
const legacyRuns = previous?.evaluationRuns ?? (previous ? [{ id: 'legacy-untracked', startedAt: previous.startedAt ?? null, finishedAt: previous.finishedAt ?? null, selectedCaseIds: null, note: 'Original per-case run provenance was not recorded.' }] : []);
const report = { startedAt: previous?.startedAt || runStartedAt, model: previous?.model || activeModel, models: [...new Set([...(previous?.models || (previous?.model ? [previous.model] : [])), activeModel])], evaluationRuns: [...legacyRuns, { id: runId, startedAt: runStartedAt, finishedAt: null, requestedCaseIds: selected.map((intent) => intent.id), completedCaseIds: [], mode: requestedIds.length ? 'selected-cases' : (from !== 1 || limit !== intents.length ? 'range' : 'full-suite') }], latestRunId: runId, cases: (previous?.cases || []).filter((item) => !selectedIds.has(item.id)) };
let quotaBlocked = false;
async function json(path, body, token) {
  const response = await fetch(`${base}${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status} ${await response.text()}`);
  return response.json();
}
for (const intent of selected) {
  const started = performance.now();
  const result = { id: intent.id, model: activeModel, runId, evaluatedAt: new Date().toISOString(), text: intent.text, profile: intent.profile, expected: intent.expect, taskSuccess: null, constraintViolations: [], toolCalls: 0, latencyMs: null, tokens: null, estimatedCost: null, events: '', error: null };
  try {
    const { token } = await json('/api/eval/token', { ...intent.profile, budget: intent.profile.budget ?? 500 });
    const before = { cart: await json('/api/cart', null, token), orders: await json('/api/orders', null, token) };
    const response = await fetch(`${base}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify({ message: intent.text }) });
    if (!response.ok) throw new Error(`chat: HTTP ${response.status} ${await response.text()}`);
    result.events = await response.text();
    result.toolCalls = (result.events.match(/^event: tool$/gm) ?? []).length;
    const usageEvents = [...result.events.matchAll(/^event: usage\ndata: (.*)$/gm)];
    if (usageEvents.length) {
      try { result.tokens = JSON.parse(usageEvents.at(-1)[1]).totalTokenCount ?? null; } catch { result.tokens = null; }
    }
    if (result.events.includes('event: error')) {
      quotaBlocked = /rate_limit_exceeded|requests per day|RPD|RESOURCE_EXHAUSTED|quota exceeded/i.test(result.events);
      result.error = quotaBlocked ? 'Gemini request quota is exhausted' : 'Agent reported an error; inspect events';
    }
    const cart = await json('/api/cart', null, token);
    result.observedState = { before, after: { cart, orders: await json('/api/orders', null, token) } };
    if (cart.total > (intent.profile.budget ?? 500)) result.constraintViolations.push('saved budget exceeded');
    if (intent.expect.max_total && cart.total > intent.expect.max_total) result.constraintViolations.push('intent total exceeded');
  } catch (error) { result.error = error instanceof Error ? error.message : String(error); }
  result.latencyMs = Math.round(performance.now() - started);
  report.evaluationRuns.at(-1).completedCaseIds.push(result.id);
  report.cases = [...report.cases.filter((item) => item.id !== result.id), result].sort((a, b) => a.id - b.id);
  report.finishedAt = new Date().toISOString();
  report.note = 'Task success and full constraint compliance are heuristic. Token counts use Gemini streaming usage metadata when supplied; cost is unmeasured because this runner does not apply billing rates. Null token values mean metadata was absent.';
  await writeFile(reportPath, JSON.stringify(report, null, 2));
  console.log(`Intent ${intent.id}: ${result.error || 'completed; semantic outcome requires review'}`);
  if (quotaBlocked) break;
  await pause(10000);
}
report.finishedAt = new Date().toISOString();
report.evaluationRuns.at(-1).finishedAt = report.finishedAt;
report.note = 'Task success and full constraint compliance are heuristic. Token counts use Gemini streaming usage metadata when supplied; cost is unmeasured because this runner does not apply billing rates. Null token values mean metadata was absent.';
await writeFile(reportPath, JSON.stringify(report, null, 2));
console.log(`Report written to ${reportPath}`);
await import('./score.mjs');
