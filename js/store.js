import { CATEGORIES, QUESTIONS } from './questions.js';

export const DATA_KEY = 'mensetsu.data.v1';
export const API_KEY = 'mensetsu.apikey'; // データとは別に保存し、書き出しに含めない
export const VERSION = 1;
const APP = 'mensetsu-techo';

export const COMPANY_STATUS = { before: '応募前', docs: '書類選考中', interview: '面接中', offer: '内定', closed: '終了' };
export const STAGES = { casual: 'カジュアル面談', first: '一次面接', second: '二次面接', final: '最終面接', other: 'その他' };
export const RESULTS = { waiting: '結果待ち', passed: '通過', failed: '不通過', declined: '辞退' };
export const FEELS = { good: '言えた', vague: 'あいまい', stuck: '詰まった' };

export const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const doc = () => ({ fields: {}, text: '', prev: null, checks: [] });

export const emptyState = () => ({
  version: VERSION,
  questions: [],
  answers: {},
  practice: {},
  career: doc(),
  companies: [],
  interviews: [],
  debrief: null,
  meta: { createdAt: Date.now(), lastExport: 0, hideInstall: false },
});

export const newCompany = () => ({
  id: uid(), name: '', role: '', status: 'before', date: '', posting: '', asks: '', memo: '', motive: doc(),
});
export const newInterview = (companyId = '', companyName = '') => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return {
    id: uid(), companyId, companyName, stage: 'first', result: 'waiting', note: '', questions: [],
    date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`,
  };
};

// ---- 検証 ----
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const fail = (what) => { throw new Error(`データの形式が正しくありません（${what}）`); };
const str = (v) => (typeof v === 'string' ? v : '');
const num = (v) => (Number.isFinite(v) ? v : 0);
const pick = (map, v, d) => (typeof v === 'string' && Object.hasOwn(map, v) ? v : d);
const list = (v, what) => (v === undefined ? [] : Array.isArray(v) && v.every(isObj) ? v : fail(what));
const dict = (v, what) => (v === undefined ? {} : isObj(v) ? v : fail(what));
const safeEntries = (o) => Object.entries(o).filter(([k]) => k !== '__proto__');

function cleanDoc(v) {
  const d = dict(v, '文章');
  return {
    fields: Object.fromEntries(safeEntries(dict(d.fields, '入力欄')).map(([k, x]) => [k, str(x)])),
    text: str(d.text),
    prev: typeof d.prev === 'string' ? d.prev : null,
    checks: Array.isArray(d.checks) ? d.checks.map(Boolean) : [],
  };
}

// 知っている項目だけで組み直す。想定外の形ならエラー
export function cleanState(raw) {
  if (!isObj(raw)) fail('全体');
  if (raw.version !== VERSION) fail('版番号');
  const base = emptyState();
  const meta = dict(raw.meta, '設定');
  return {
    version: VERSION,
    questions: list(raw.questions, '質問').map((q) => {
      if (!str(q.id) || !str(q.text)) fail('質問');
      return { id: q.id, text: q.text, cat: pick(CATEGORIES, q.cat, 'surprise'), parent: str(q.parent), source: str(q.source) };
    }),
    answers: Object.fromEntries(safeEntries(dict(raw.answers, '回答')).map(([k, a]) => [k, { text: str(a?.text), prev: typeof a?.prev === 'string' ? a.prev : null }])),
    practice: Object.fromEntries(
      safeEntries(dict(raw.practice, '練習')).filter(([, p]) => isObj(p) && Object.hasOwn(FEELS, str(p.last)))
        .map(([k, p]) => [k, { last: p.last, at: num(p.at), count: num(p.count), seconds: num(p.seconds) }]),
    ),
    career: cleanDoc(raw.career),
    companies: list(raw.companies, '応募先').map((c) => ({
      id: str(c.id) || fail('応募先'), name: str(c.name), role: str(c.role), status: pick(COMPANY_STATUS, c.status, 'before'),
      date: str(c.date), posting: str(c.posting), asks: str(c.asks), memo: str(c.memo), motive: cleanDoc(c.motive),
    })),
    interviews: list(raw.interviews, '面接記録').map((i) => ({
      id: str(i.id) || fail('面接記録'), companyId: str(i.companyId), companyName: str(i.companyName),
      stage: pick(STAGES, i.stage, 'other'), result: pick(RESULTS, i.result, 'waiting'), note: str(i.note), date: str(i.date),
      questions: list(i.questions, '聞かれた質問').map((q) => ({
        qid: str(q.qid), text: str(q.text), cat: pick(CATEGORIES, q.cat, 'surprise'), feel: pick(FEELS, q.feel, 'vague'), at: num(q.at),
      })),
    })),
    debrief: isObj(raw.debrief) ? { text: str(raw.debrief.text), at: num(raw.debrief.at) } : null,
    meta: { createdAt: num(meta.createdAt) || base.meta.createdAt, lastExport: num(meta.lastExport), hideInstall: meta.hideInstall === true },
  };
}

// ---- 保存 ----
export function load(storage) {
  const raw = storage.getItem(DATA_KEY);
  if (raw === null) return emptyState();
  return cleanState(JSON.parse(raw)); // 壊れている場合は例外。呼び出し側は上書きしない
}
export const save = (storage, state) => storage.setItem(DATA_KEY, JSON.stringify(state));

export const exportText = (state) =>
  JSON.stringify({ app: APP, exportedAt: new Date().toISOString(), data: state }, null, 2);

export function importText(text) {
  let raw;
  try { raw = JSON.parse(text); } catch { throw new Error('ファイルを読み取れませんでした。書き出したJSONファイルを選んでください。'); }
  if (!isObj(raw) || raw.app !== APP) throw new Error('このアプリで書き出したファイルではありません。');
  return cleanState(raw.data);
}

const hasContent = (s) =>
  s.companies.length + s.interviews.length + s.questions.length + Object.keys(s.answers).length + Object.keys(s.practice).length > 0 || !!s.career.text;
export const needsBackup = (s, now = Date.now()) => hasContent(s) && now - (s.meta.lastExport || s.meta.createdAt) > 14 * 864e5;

export const allQuestions = (state) => [...QUESTIONS, ...state.questions];

export function addQuestion(state, text, cat, extra = {}) {
  const t = text.trim();
  if (!t) return null;
  const found = allQuestions(state).find((q) => q.text === t);
  if (found) return found;
  const q = { id: `c-${uid()}`, text: t, cat, parent: '', source: 'user', ...extra };
  state.questions.push(q);
  return q;
}
