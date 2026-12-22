import { CATEGORIES } from './questions.js';

export const MIN_RESULTS = 3; // 結果が出た面接がこの件数未満なら傾向を示さない
export const MIN_ASKED = 3; // 分類ごとの質問がこの件数未満なら順位に含めない

// 面接で最後に「詰まった」と記録した時刻
export function lastInterviewStuck(state, qid) {
  let at = 0;
  for (const iv of state.interviews)
    for (const q of iv.questions) if (q.qid === qid && q.feel === 'stuck') at = Math.max(at, q.at);
  return at;
}

// 面接で詰まり、その後の練習でまだ「言えた」になっていない質問か
export function needsRetry(state, qid) {
  const at = lastInterviewStuck(state, qid);
  const p = state.practice[qid];
  return at > 0 && !(p && p.last === 'good' && p.at > at);
}

export function weight(state, qid) {
  if (needsRetry(state, qid)) return 12;
  return { stuck: 8, vague: 4, good: 1 }[state.practice[qid]?.last] ?? 3;
}

export function isWeak(state, qid) {
  return needsRetry(state, qid) || ['stuck', 'vague'].includes(state.practice[qid]?.last);
}

export function pickQuestion(state, pool, recent = [], random = Math.random) {
  if (!pool.length) return null;
  // 直前の質問は、ほかに候補がある限り続けて出さない
  const avoid = new Set(recent.slice(-Math.min(3, pool.length - 1)));
  if (pool.length === 1) avoid.clear();
  const items = pool.filter((q) => !avoid.has(q.id));
  const weights = items.map((q) => weight(state, q.id));
  let r = random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < items.length; i++) {
    r -= weights[i];
    if (r < 0) return items[i];
  }
  return items.at(-1);
}

export function recordPractice(state, qid, rating, seconds, now = Date.now()) {
  const p = (state.practice[qid] ??= { last: rating, at: now, count: 0, seconds: 0 });
  Object.assign(p, { last: rating, at: now, count: p.count + 1, seconds });
}

export function stageStats(state) {
  const rows = {};
  for (const iv of state.interviews) {
    const r = (rows[iv.stage] ??= { stage: iv.stage, passed: 0, failed: 0, waiting: 0 });
    if (iv.result === 'passed') r.passed++;
    else if (iv.result === 'failed') r.failed++;
    else if (iv.result === 'waiting') r.waiting++;
  }
  return Object.values(rows);
}

export function categoryStats(state) {
  const rows = {};
  for (const iv of state.interviews)
    for (const q of iv.questions) {
      const r = (rows[q.cat] ??= { cat: q.cat, label: CATEGORIES[q.cat], asked: 0, stuck: 0 });
      r.asked++;
      if (q.feel === 'stuck') r.stuck++;
    }
  return Object.values(rows).sort((a, b) => b.stuck / b.asked - a.stuck / a.asked || b.asked - a.asked);
}

// 件数が足りない場合は判断しない
export function insight(state) {
  const decided = state.interviews.filter((i) => ['passed', 'failed'].includes(i.result)).length;
  const weak = categoryStats(state).find((c) => c.asked >= MIN_ASKED && c.stuck > 0) ?? null;
  return { decided, enough: decided >= MIN_RESULTS, weak };
}

export function composeText(fields, values) {
  return fields
    .map((f) => (values[f.key] ?? '').trim())
    .filter(Boolean)
    .map((t) => (/[。！？!?]$/.test(t) ? t : `${t}。`))
    .join('\n');
}
