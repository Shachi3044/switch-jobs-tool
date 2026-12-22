import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../js/store.js';
import * as L from '../js/logic.js';
import * as P from '../js/ai-prompts.js';
import { QUESTIONS, CATEGORIES } from '../js/questions.js';
import { readResponse, usageOf } from '../js/ai.js';

const storage = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m }; };
const withInterview = (questions, result = 'failed') => {
  const s = S.emptyState();
  s.interviews.push({ ...S.newInterview('', '青空商事'), result, questions });
  return s;
};
const asked = (feel, at = 100, qid = 'motive-2', cat = 'motive') => ({ qid, text: 'x', cat, feel, at });

test('質問集のidと文は重複しない', () => {
  assert.equal(new Set(QUESTIONS.map((q) => q.id)).size, QUESTIONS.length);
  assert.equal(new Set(QUESTIONS.map((q) => q.text)).size, QUESTIONS.length);
  assert.ok(QUESTIONS.every((q) => CATEGORIES[q.cat]));
});

test('面接で詰まった質問を優先し、後の練習で言えたら戻す', () => {
  const s = withInterview([asked('stuck')]);
  assert.equal(L.weight(s, 'motive-2'), 12);
  L.recordPractice(s, 'motive-2', 'good', 40, 50);
  assert.equal(L.weight(s, 'motive-2'), 12, '面接より前の「言えた」では戻さない');
  L.recordPractice(s, 'motive-2', 'good', 40, 200);
  assert.equal(L.weight(s, 'motive-2'), 1);
  assert.equal(s.practice['motive-2'].count, 2);
});

test('出題は重みに従い、直前の質問を避ける', () => {
  const s = S.emptyState();
  const pool = QUESTIONS.slice(0, 3);
  L.recordPractice(s, pool[1].id, 'stuck', 10);
  assert.equal(L.pickQuestion(s, pool, [], () => 0.5).id, pool[1].id);
  for (let i = 0; i < 50; i++) assert.notEqual(L.pickQuestion(s, pool, [pool[1].id]).id, pool[1].id);
  assert.equal(L.pickQuestion(s, [pool[0]], [pool[0].id]).id, pool[0].id);
  assert.equal(L.pickQuestion(s, [], []), null);
});

test('件数が少ない間は傾向を示さない', () => {
  const s = withInterview([asked('stuck'), asked('stuck')]);
  assert.deepEqual(L.insight(s), { decided: 1, enough: false, weak: null });
  s.interviews[0].questions.push(asked('good'));
  assert.equal(L.insight(s).weak.stuck, 2);
  assert.deepEqual(L.stageStats(s), [{ stage: 'first', passed: 0, failed: 1, waiting: 0 }]);
});

test('保存・書き出し・読み込みで内容が変わらず、APIキーを含まない', () => {
  const s = withInterview([asked('stuck')]);
  s.companies.push({ ...S.newCompany(), name: '青空商事' });
  S.addQuestion(s, '新しい質問', 'surprise');
  s.answers['motive-1'] = { text: '回答', prev: null };
  L.recordPractice(s, 'motive-1', 'vague', 30);
  const st = storage();
  st.setItem(S.API_KEY, 'sk-ant-secret');
  S.save(st, s);
  assert.deepEqual(S.load(st), s);
  const out = S.exportText(S.load(st));
  assert.ok(!out.includes('sk-ant-secret'));
  assert.deepEqual(S.importText(out), s);
});

test('壊れたファイルを拒否する', () => {
  const wrap = (data) => JSON.stringify({ app: 'mensetsu-techo', data });
  for (const bad of ['{', 'null', '[]', '{}', wrap(null), wrap({ version: 99 }), wrap({ version: 1, companies: 'x' }), wrap({ version: 1, companies: [null] }), wrap({ version: 1, interviews: [{ id: 'a', questions: [1] }] }), wrap({ version: 1, answers: [] })])
    assert.throws(() => S.importText(bad), Error, bad);
  const s = S.importText(wrap({ version: 1, practice: { a: { last: 'toString' } }, answers: { a: null } }));
  assert.deepEqual(s.practice, {});
});

test('同じ質問は重複して追加しない', () => {
  const s = S.emptyState();
  assert.equal(S.addQuestion(s, ` ${QUESTIONS[0].text} `, 'motive').id, QUESTIONS[0].id);
  assert.equal(S.addQuestion(s, '  ', 'motive'), null);
  assert.equal(s.questions.length, 0);
});

test('会社名を伏せ、返答では元に戻す', () => {
  const s = S.emptyState();
  const c = { ...S.newCompany(), name: '株式会社青空', posting: '青空は成長中' };
  c.motive.text = '株式会社青空を志望します。青空の理念に共感し、青空フーズより魅力を感じます。';
  s.companies.push(c, { ...S.newCompany(), name: '青空フーズ' });
  const pairs = P.maskPairs(s, c);
  const masked = P.mask(P.motiveMaterial(s, c), pairs);
  assert.ok(!masked.includes('青空'), masked);
  assert.ok(masked.includes('【会社1】より'));
  assert.equal(P.unmask('【応募先】と【会社1】', pairs), '株式会社青空と青空フーズ');
});

test('AIの返答を検証する', () => {
  const msg = (stop_reason, text) => ({ stop_reason, content: [{ type: 'thinking' }, { type: 'text', text }] });
  assert.equal(readResponse('followups', msg('end_turn', '{"questions":[{"text":"a","aim":"b"}]}')).questions[0].text, 'a');
  for (const m of [msg('end_turn', '{"questions":[{"text":1}]}'), msg('end_turn', '{'), msg('max_tokens', '{}'), msg('refusal', ''), msg('schema_enforcement_failed', '{}'), { stop_reason: 'end_turn', content: [] }])
    assert.throws(() => readResponse('followups', m));
  assert.equal(usageOf({ usage: { input_tokens: 1000, output_tokens: 1000 } }).usd, 0.024);
});
