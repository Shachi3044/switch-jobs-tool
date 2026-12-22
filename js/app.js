import { h, btn, link, field, select, bullets, toast } from './dom.js';
import * as Q from './questions.js';
import * as L from './logic.js';
import * as S from './store.js';
import * as P from './ai-prompts.js';
import { openAI } from './ai-dialog.js';

const main = document.getElementById('main');
let state;
let session = { cat: '', recent: [], q: null };
let stopTimer = () => {};

function save() {
  try { S.save(localStorage, state); return true; } catch {
    toast('保存できませんでした。端末の空き容量を確認し、設定から書き出してください');
    return false;
  }
}
const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };
const area = (obj, key, rows = 4, props = {}) =>
  h('textarea', { rows, value: obj[key], oninput: (e) => { obj[key] = e.target.value; save(); }, ...props });
const input = (obj, key, props = {}) => h('input', { value: obj[key], oninput: (e) => { obj[key] = e.target.value; save(); }, ...props });
const back = (label, href) => h('p', {}, h('a', { href }, `← ${label}`));
const questionById = (id) => S.allQuestions(state).find((q) => q.id === id);
const companyName = (c) => c.name || '（会社名未入力）';
const fmtDate = (d) => (d ? d.replace(/^\d{4}-(\d\d)-(\d\d)(?:T(.*))?$/, (_, m, day, t) => `${+m}月${+day}日${t ? ` ${t}` : ''}`) : '');

const statusText = (qid) => {
  if (L.needsRetry(state, qid)) return h('span', { cls: 'stuck' }, '面接で詰まった質問');
  const p = state.practice[qid];
  return p ? h('span', { cls: p.last }, `前回：${S.FEELS[p.last]}`) : h('span', {}, '未練習');
};

function applyText(doc, text) {
  doc.prev = doc.text;
  doc.text = text;
  save(); render(); toast('反映しました');
}
const undoBtn = (doc) => doc.prev !== null && doc.prev !== undefined && btn('元に戻す', () => {
  [doc.text, doc.prev] = [doc.prev, doc.text];
  save(); render(); toast('前の文と入れ替えました');
});

// ---- 練習 ----
function practiceView() {
  const pool = S.allQuestions(state).filter((q) =>
    session.cat === 'weak' ? L.isWeak(state, q.id) : !session.cat || q.cat === session.cat);
  if (!session.q || !pool.some((q) => q.id === session.q.id)) session.q = L.pickQuestion(state, pool, session.recent);
  const q = session.q;
  const filter = field('出題する範囲', select({ '': 'すべて（詰まった質問を優先）', weak: '苦手な質問だけ', ...Q.CATEGORIES }, session.cat, (v) => {
    session = { cat: v, recent: [], q: null }; render();
  }));
  const next = () => { if (q) session.recent.push(q.id); session.q = L.pickQuestion(state, pool.filter((x) => pool.length === 1 || x.id !== q?.id), session.recent); render(); };

  if (!q) return [h('h1', {}, '練習'), notices(), filter, h('p', { cls: 'card' }, '苦手な質問はまだありません。「すべて」で練習すると、ここにたまります。')];

  const card = h('section', { cls: 'card' });
  const heading = () => [h('p', { cls: 'sub' }, `${Q.CATEGORIES[q.cat]}・`, statusText(q.id)), h('p', { cls: 'question' }, q.text)];
  const ready = () => card.replaceChildren(...heading(),
    h('p', { cls: 'sub' }, '声に出して答えます。目安は1分です。'),
    h('div', { cls: 'row fill' }, btn('答え始める', speaking, 'main'), btn('別の質問', next)));

  function speaking() {
    const start = Date.now();
    const t = h('p', { cls: 'timer', role: 'timer' }, '0:00');
    const secs = () => Math.floor((Date.now() - start) / 1000);
    const id = setInterval(() => {
      const s = secs();
      t.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      t.classList.toggle('over', s > 60);
    }, 250);
    stopTimer = () => clearInterval(id);
    const done = btn('話し終えた', () => { stopTimer(); answered(secs()); }, 'main wide');
    card.replaceChildren(...heading(), t, done);
    done.focus();
  }

  function answered(seconds) {
    const own = state.questions.filter((x) => x.parent === q.id).map((x) => x.text);
    const probes = [...own, ...Q.probesFor(q.cat)].slice(0, Math.max(3, own.length));
    const note = state.answers[q.id]?.text;
    const rate = (r) => { L.recordPractice(state, q.id, r, seconds); save(); next(); toast('記録しました'); };
    card.replaceChildren(...heading(),
      h('p', {}, `${seconds}秒で話しました。`, seconds > 90 ? '結論から話し、例を1つに絞ってみましょう。' : seconds < 15 ? '理由か具体例を1つ足してみましょう。' : ''),
      h('h3', {}, '続けて聞かれたら？'), bullets(probes),
      note ? h('details', {}, h('summary', {}, '自分のメモを見る'), h('p', { cls: 'pre' }, note)) : '',
      h('h3', {}, '深掘りも含めて、どうでしたか？'),
      h('div', { cls: 'row fill rate' }, Object.entries(S.FEELS).map(([k, v]) => btn(v, () => rate(k), k))),
      link(note ? 'メモを直す' : '答えの要点をメモする', `#/answers/${q.id}`, ''));
    card.querySelector('.rate button').focus({ preventScroll: true });
  }
  ready();
  return [h('h1', {}, '練習'), notices(), filter, card];
}

function notices() {
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  return [
    !standalone && !state.meta.hideInstall && h('div', { cls: 'notice' },
      h('p', {}, 'ブラウザのメニューか共有ボタンから「ホーム画面に追加」すると、記録が消えにくくなります。入力を始める前に追加してください。'),
      btn('閉じる', () => { state.meta.hideInstall = true; save(); render(); }, 'quiet')),
    S.needsBackup(state) && h('div', { cls: 'notice' }, h('p', {}, '2週間以上、記録を書き出していません。'), link('設定で書き出す', '#/settings', '')),
  ];
}

// ---- 回答 ----
function answersView() {
  const newQ = { text: '', cat: 'surprise' };
  return [
    h('h1', {}, '回答'),
    h('ul', { cls: 'list' }, h('li', {}, h('a', { href: '#/career' }, h('strong', {}, '転職理由'), h('span', { cls: 'sub' }, state.career.text ? '作成済み。志望動機の土台になります' : 'まずここから。志望動機の土台になります')))),
    h('p', { cls: 'sub' }, '志望動機は「応募先」で会社ごとに作ります。'),
    h('h2', {}, '質問ごとのメモ'),
    Object.entries(Q.CATEGORIES).map(([cat, label]) => {
      const qs = S.allQuestions(state).filter((q) => q.cat === cat);
      const done = qs.filter((q) => state.answers[q.id]?.text).length;
      return h('details', {}, h('summary', {}, `${label}（メモ ${done}/${qs.length}）`),
        h('ul', { cls: 'list' }, qs.map((q) => h('li', {}, h('a', { href: `#/answers/${q.id}` }, h('strong', {}, q.text),
          h('span', { cls: 'sub' }, state.answers[q.id]?.text ? 'メモあり・' : '', statusText(q.id)))))));
    }),
    h('h2', {}, '質問を追加'),
    field('質問', h('input', { oninput: (e) => { newQ.text = e.target.value; } })),
    field('分類', select(Q.CATEGORIES, newQ.cat, (v) => { newQ.cat = v; })),
    btn('追加する', () => {
      const q = S.addQuestion(state, newQ.text, newQ.cat);
      if (!q) return toast('質問を入力してください');
      save(); go(`#/answers/${q.id}`);
    }),
  ];
}

function answerView(id) {
  const q = questionById(id);
  if (!q) return missing('回答', '#/answers');
  const a = state.answers[id] ?? { text: '', prev: null };
  const text = h('textarea', { rows: 8, value: a.text, oninput: (e) => {
    a.text = e.target.value;
    if (a.text || a.prev) state.answers[id] = a; else delete state.answers[id];
    save();
  } });
  const ai = (kind) => {
    if (!a.text.trim()) return toast('先に回答を書いてください');
    openAI({
      kind, state, original: a.text, material: P.answerMaterial(state, q, kind === 'review'),
      onApply: kind === 'review' ? (v) => applyText(a, v) : (list) => {
        list.forEach((t) => S.addQuestion(state, t, q.cat, { parent: q.id, source: 'ai' }));
        save(); render(); toast('練習に追加しました');
      },
    });
  };
  const children = state.questions.filter((x) => x.parent === id);
  return [
    back('回答', '#/answers'),
    h('p', { cls: 'sub' }, `${Q.CATEGORIES[q.cat]}・`, statusText(id)), h('h1', {}, q.text),
    field('回答の要点', text, '結論 → 理由 → 具体的な場面 の順に。丸暗記の原稿より、要点の方が話しやすくなります。'),
    h('div', { cls: 'row' }, btn('AIで添削', () => ai('review'), 'main'), btn('AIで深掘り質問を作る', () => ai('followups')), undoBtn(a)),
    h('h2', {}, '深掘り質問'), 
    children.length > 0 && h('ul', { cls: 'list' }, children.map((c) => h('li', {}, h('a', { href: `#/answers/${c.id}` }, c.text)))),
    bullets(Q.probesFor(q.cat)),
    h('div', { cls: 'row' }, btn('この質問を練習する', () => { session = { cat: '', recent: [], q }; go('#/practice'); }),
      state.questions.includes(q) && btn('質問を削除', () => {
        if (!confirm('この質問と、メモ・練習記録を削除しますか？')) return;
        state.questions = state.questions.filter((x) => x.id !== id);
        delete state.answers[id]; delete state.practice[id];
        save(); go('#/answers');
      }, 'danger')),
  ];
}

// 転職理由と志望動機で共通の、入力欄 → 文章 → 点検 の画面
function docEditor(doc, fields, checks, askAI) {
  return [
    h('h2', {}, '1. 材料を書き出す'),
    fields.map((f) => field(f.label, area(doc.fields, f.key, 2, { value: doc.fields[f.key] ?? '' }), f.hint)),
    btn('材料をつなげて下書きにする', () => {
      const t = L.composeText(fields, doc.fields);
      if (!t) return toast('先に材料を書いてください');
      if (doc.text.trim()) applyText(doc, t);
      else { doc.text = t; save(); render(); }
    }),
    h('h2', {}, '2. 話す文章に整える'),
    field('文章', area(doc, 'text', 8), '1分で話せるのは300〜350字ほどです。'),
    h('div', { cls: 'row' }, btn('AIで添削', () => (doc.text.trim() ? askAI() : toast('先に文章を書いてください')), 'main'), undoBtn(doc)),
    h('h2', {}, '3. 自分で点検する'),
    checks.map((c, i) => h('label', { cls: 'check' }, h('input', { type: 'checkbox', checked: !!doc.checks[i], onchange: (e) => {
      doc.checks = checks.map((_, n) => (n === i ? e.target.checked : !!doc.checks[n])); save();
    } }), c)),
  ];
}

const careerView = () => [
  back('回答', '#/answers'), h('h1', {}, '転職理由'),
  docEditor(state.career, Q.CAREER_FIELDS, Q.CAREER_CHECKS, () => openAI({
    kind: 'review', state, original: state.career.text, material: P.careerMaterial(state), onApply: (v) => applyText(state.career, v),
  })),
];

// ---- 応募先 ----
function companiesView() {
  const order = { interview: 0, docs: 1, before: 2, offer: 3, closed: 4 };
  const items = [...state.companies].sort((a, b) => order[a.status] - order[b.status] || (a.date || '9').localeCompare(b.date || '9'));
  return [
    h('h1', {}, '応募先'),
    items.length ? h('ul', { cls: 'list' }, items.map((c) => h('li', {}, h('a', { href: `#/companies/${c.id}` }, h('strong', {}, companyName(c)),
      h('span', { cls: 'sub' }, [S.COMPANY_STATUS[c.status], c.date && `面接 ${fmtDate(c.date)}`, !c.motive.text && '志望動機がまだありません'].filter(Boolean).join('・'))))))
      : h('p', { cls: 'card' }, '応募先を追加すると、会社ごとの志望動機と、面接直前に見返す画面を作れます。'),
    btn('応募先を追加', () => { const c = S.newCompany(); state.companies.push(c); save(); go(`#/companies/${c.id}`); }, 'main wide'),
  ];
}

function companyView(id, sub) {
  const c = state.companies.find((x) => x.id === id);
  if (!c) return missing('応募先', '#/companies');
  if (sub === 'brief') return briefView(c);
  if (sub === 'motive') return [
    back(companyName(c), `#/companies/${id}`), h('h1', {}, '志望動機'),
    h('div', { cls: 'notice' }, h('strong', {}, '転職理由（つながっていますか？）'),
      state.career.text ? h('p', { cls: 'pre' }, state.career.text) : h('p', {}, 'まだありません。', link('先に作る', '#/career', ''))),
    docEditor(c.motive, Q.MOTIVE_FIELDS, Q.MOTIVE_CHECKS, () => openAI({
      kind: 'review', state, company: c, original: c.motive.text, material: P.motiveMaterial(state, c), onApply: (v) => applyText(c.motive, v),
    })),
  ];
  return [
    back('応募先', '#/companies'), h('h1', {}, companyName(c)),
    h('div', { cls: 'row fill' }, link('志望動機', `#/companies/${id}/motive`, 'btn main'), link('面接直前に見る', `#/companies/${id}/brief`)),
    field('会社名', input(c, 'name', { autocomplete: 'off' })), field('職種', input(c, 'role')),
    field('状況', select(S.COMPANY_STATUS, c.status, (v) => { c.status = v; save(); })),
    field('次の面接', input(c, 'date', { type: 'datetime-local' })),
    field('求人の要点', area(c, 'posting', 5), '業務内容、求める経験、会社の特徴など。AIの添削にも使います。'),
    field('逆質問', area(c, 'asks', 4), '3つ以上あると安心です。調べれば分かることは避けます。'),
    field('メモ', area(c, 'memo', 3)),
    h('div', { cls: 'row' }, btn('面接の記録をつける', () => startInterview(c)),
      btn('応募先を削除', () => {
        if (!confirm(`${companyName(c)}を削除しますか？志望動機も消えます。面接の記録は残ります。`)) return;
        state.interviews.forEach((i) => { if (i.companyId === id) { i.companyName = c.name; i.companyId = ''; } });
        state.companies = state.companies.filter((x) => x !== c); save(); go('#/companies');
      }, 'danger')),
  ];
}

function briefView(c) {
  const weak = S.allQuestions(state).filter((q) => L.isWeak(state, q.id)).sort((a, b) => L.weight(state, b.id) - L.weight(state, a.id)).slice(0, 5);
  const part = (title, text) => h('section', {}, h('h2', {}, title), h('p', { cls: 'pre' }, text || '未記入'));
  return [
    back(companyName(c), `#/companies/${c.id}`), h('h1', {}, companyName(c)),
    h('p', { cls: 'sub' }, [c.role, fmtDate(c.date)].filter(Boolean).join('・')),
    part('志望動機', c.motive.text), part('転職理由', state.career.text), part('逆質問', c.asks),
    weak.length > 0 && [h('h2', {}, '苦手な質問'), weak.map((q) => h('details', {}, h('summary', {}, q.text), h('p', { cls: 'pre' }, state.answers[q.id]?.text || 'メモなし')))],
    part('求人の要点', c.posting), c.memo && part('メモ', c.memo),
    h('div', { cls: 'row' }, btn('面接が終わったら記録する', () => startInterview(c), 'main wide')),
  ];
}

// ---- 振り返り ----
const ivName = (iv) => state.companies.find((c) => c.id === iv.companyId)?.name || iv.companyName || '（会社名未入力）';
function startInterview(c) {
  const iv = S.newInterview(c?.id, c?.name);
  state.interviews.push(iv); save(); go(`#/review/${iv.id}`);
}

function reviewView() {
  const info = L.insight(state);
  const stages = L.stageStats(state);
  const cats = L.categoryStats(state);
  return [
    h('h1', {}, '振り返り'),
    btn('面接を記録する', () => startInterview(), 'main wide'),
    h('p', { cls: 'sub' }, '面接の直後、覚えているうちに聞かれた質問を書きます。詰まった質問は、練習で優先して出ます。'),
    stages.length > 0 && h('section', { cls: 'card' },
      h('h2', {}, '段階ごとの結果'),
      h('table', {}, h('thead', {}, h('tr', {}, ['段階', '通過', '不通過', '結果待ち'].map((t) => h('th', {}, t)))),
        h('tbody', {}, stages.map((r) => h('tr', {}, [S.STAGES[r.stage], r.passed, r.failed, r.waiting].map((v) => h('td', {}, String(v))))))),
      !info.enough && h('p', { cls: 'sub' }, `結果が出た面接は${info.decided}件です。${L.MIN_RESULTS}件たまるまでは、まだ傾向は判断できません。`)),
    cats.length > 0 && h('section', { cls: 'card' },
      h('h2', {}, '詰まりやすい質問'),
      h('table', {}, h('thead', {}, h('tr', {}, ['分類', '詰まった', '聞かれた'].map((t) => h('th', {}, t)))),
        h('tbody', {}, cats.map((r) => h('tr', {}, [r.label, r.stuck, r.asked].map((v) => h('td', {}, String(v))))))),
      info.weak ? [h('p', {}, `「${info.weak.label}」は、${info.weak.asked}問中${info.weak.stuck}問で詰まっています。`),
        btn('この分類を練習する', () => { session = { cat: info.weak.cat, recent: [], q: null }; go('#/practice'); })]
        : h('p', { cls: 'sub' }, `同じ分類の質問が${L.MIN_ASKED}問たまると、詰まりやすい分類を示します。`)),
    state.interviews.length > 0 && [
      h('div', { cls: 'row' }, btn('AIで振り返る', () => openAI({
        kind: 'debrief', state,
        // 応募先の名前を後から変えても、記録と伏せ字の対象がそろうようにする
        material: P.debriefMaterial({ ...state, interviews: state.interviews.map((i) => ({ ...i, companyName: ivName(i) })) }),
        onApply: (text) => { state.debrief = { text, at: Date.now() }; save(); render(); toast('保存しました'); },
      }))),
      state.debrief && h('details', { open: true }, h('summary', {}, `AIの振り返り（${new Date(state.debrief.at).toLocaleDateString('ja-JP')}・推測を含みます）`), h('p', { cls: 'pre' }, state.debrief.text)),
      h('h2', {}, '面接の記録'),
      h('ul', { cls: 'list' }, [...state.interviews].sort((a, b) => b.date.localeCompare(a.date)).map((iv) => h('li', {}, h('a', { href: `#/review/${iv.id}` },
        h('strong', {}, ivName(iv)), h('span', { cls: 'sub' }, `${fmtDate(iv.date)}・${S.STAGES[iv.stage]}・${S.RESULTS[iv.result]}・質問${iv.questions.length}件`))))),
    ],
  ];
}

function interviewView(id) {
  const iv = state.interviews.find((x) => x.id === id);
  if (!iv) return missing('振り返り', '#/review');
  const list = h('ul', { cls: 'list' });
  const draw = () => {
    list.hidden = !iv.questions.length;
    list.replaceChildren(...iv.questions.map((q, i) => h('li', { cls: 'asked' }, h('strong', {}, q.text), h('div', { cls: 'sub' }, Q.CATEGORIES[q.cat]),
      h('div', { cls: 'row' }, h('span', { cls: q.feel }, S.FEELS[q.feel]), btn('取り消す', () => { iv.questions.splice(i, 1); save(); draw(); }, 'quiet', { 'aria-label': `「${q.text}」を取り消す` })))));
  };
  draw();
  const text = h('input', { autocomplete: 'off' });
  let cat = 'surprise';
  const catSel = select(Q.CATEGORIES, cat, (v) => { cat = v; });
  const known = h('select', { onchange: () => {
    const q = questionById(known.value);
    if (q) { text.value = q.text; cat = catSel.value = q.cat; }
  } }, h('option', { value: '' }, '一覧から選ぶ'), Object.entries(Q.CATEGORIES).map(([k, label]) =>
    h('optgroup', { label }, S.allQuestions(state).filter((q) => q.cat === k).map((q) => h('option', { value: q.id }, q.text)))));
  const add = (feel) => {
    const q = S.addQuestion(state, text.value, cat, { source: 'interview' });
    if (!q) return toast('聞かれた質問を入力してください');
    iv.questions.push({ qid: q.id, text: q.text, cat: q.cat, feel, at: Date.now() });
    save(); draw(); text.value = ''; known.value = ''; toast('追加しました');
  };
  return [
    back('振り返り', '#/review'), h('h1', {}, '面接の記録'),
    field('応募先', select({ '': '（一覧にない・未登録）', ...Object.fromEntries(state.companies.map((c) => [c.id, companyName(c)])) }, iv.companyId, (v) => {
      iv.companyId = v; iv.companyName = state.companies.find((c) => c.id === v)?.name ?? ''; save(); render();
    })),
    !iv.companyId && field('会社名', input(iv, 'companyName', { autocomplete: 'off' })),
    field('面接日', input(iv, 'date', { type: 'date' })),
    field('段階', select(S.STAGES, iv.stage, (v) => { iv.stage = v; save(); })),
    field('結果', select(S.RESULTS, iv.result, (v) => { iv.result = v; save(); })),
    h('h2', {}, '聞かれた質問'), list,
    h('div', { cls: 'card' }, field('質問', text), field('近い質問があれば', known), field('分類', catSel),
      h('p', { cls: 'sub' }, '答えの手応えを選ぶと追加されます'),
      h('div', { cls: 'row fill rate' }, Object.entries(S.FEELS).map(([k, v]) => btn(v, () => add(k), k)))),
    field('気づいたこと', area(iv, 'note', 5), '面接官の反応、話が長くなった場面、言えなかったことなど'),
    h('div', { cls: 'row' }, link('記録を終える', '#/review', 'btn main'), btn('この記録を削除', () => {
      if (!confirm('この面接の記録を削除しますか？')) return;
      state.interviews = state.interviews.filter((x) => x !== iv); save(); go('#/review');
    }, 'danger')),
  ];
}

// ---- 設定 ----
async function saveFile(text, name) {
  const file = new File([text], name, { type: 'application/json' });
  // iPhoneのホーム画面版ではダウンロードが効かないことがあるため、共有を優先する
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(file);
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

function settingsView() {
  const key = localStorage.getItem(S.API_KEY);
  const keyInput = h('input', { type: 'password', autocomplete: 'off', placeholder: 'sk-ant-…' });
  const file = h('input', { type: 'file', accept: '.json,application/json', onchange: async () => {
    const f = file.files[0];
    if (!f) return;
    try {
      const next = S.importText(await f.text());
      if (!confirm('今の記録を、ファイルの内容に置き換えますか？今の記録は消えます。')) return;
      const old = state; state = next;
      if (!save()) { state = old; return; }
      session = { cat: '', recent: [], q: null };
      render(); toast('読み込みました');
    } catch (e) { toast(e.message); } finally { file.value = ''; }
  } });
  return [
    h('h1', {}, '設定'),
    h('section', { cls: 'card' }, h('h2', {}, '記録の控え'),
      h('p', {}, '記録はこの端末のブラウザだけにあります。機種変更やブラウザのデータ削除で消えるため、ときどき書き出してください。'),
      h('p', { cls: 'sub' }, state.meta.lastExport ? `前回の書き出し：${new Date(state.meta.lastExport).toLocaleDateString('ja-JP')}` : 'まだ書き出していません'),
      btn('記録を書き出す', async () => {
        if (!(await saveFile(S.exportText(state), `talk-notes-${new Date().toLocaleDateString('sv')}.json`))) return;
        state.meta.lastExport = Date.now(); save(); render(); toast('書き出しました。ファイルが保存されたか確認してください');
      }, 'main'),
      field('書き出したファイルを読み込む', file)),
    h('section', { cls: 'card' }, h('h2', {}, 'アプリ内のAI（任意）'),
      h('p', {}, 'Claude APIのキーを登録すると、アプリの中で添削できます。キーがなくても、依頼文をコピーする方法でAIを使えます。'),
      h('ul', { cls: 'sub' },
        h('li', {}, 'Claudeの月額プランとは別に、使った分の料金がかかります。Claude Consoleで、このアプリ専用のキーを作り、低い利用上限を設定してください。'),
        h('li', {}, '送った内容は、Anthropic側で30日間保持されます。'),
        h('li', {}, 'キーはこの端末のブラウザに、暗号化せずに保存します。書き出しファイルには含めません。共用の端末では登録しないでください。')),
      h('p', {}, h('a', { href: 'https://platform.claude.com/settings/keys', target: '_blank', rel: 'noopener noreferrer' }, 'Claude Consoleを開く')),
      key ? h('div', { cls: 'row' }, h('span', {}, `登録済み（末尾 ${key.slice(-4)}）`), btn('キーを削除', () => { localStorage.removeItem(S.API_KEY); render(); toast('削除しました'); }, 'danger'))
        : [field('APIキー', keyInput), btn('登録する', () => {
          const v = keyInput.value.trim();
          if (!/^sk-ant-[\x21-\x7e]+$/.test(v)) return toast('「sk-ant-」で始まるキーを入力してください');
          try { localStorage.setItem(S.API_KEY, v); } catch { return toast('保存できませんでした'); }
          render(); toast('登録しました');
        })]),
    h('section', { cls: 'card' }, h('h2', {}, 'すべて削除'), btn('記録とAPIキーを削除', () => {
      if (!confirm('この端末にあるすべての記録とAPIキーを削除しますか？元に戻せません。')) return;
      localStorage.removeItem(S.DATA_KEY); localStorage.removeItem(S.API_KEY);
      state = S.emptyState(); session = { cat: '', recent: [], q: null }; go('#/practice');
    }, 'danger')),
  ];
}

const missing = (label, href) => [h('h1', {}, '見つかりませんでした'), back(label, href)];

// ---- 画面の切り替え ----
function render() {
  stopTimer();
  const [page = 'practice', id, sub] = location.hash.replace(/^#\//, '').split('/').map(decodeURIComponent).filter(Boolean);
  const views = {
    practice: practiceView, answers: () => (id ? answerView(id) : answersView()), career: careerView,
    companies: () => (id ? companyView(id, sub) : companiesView()), review: () => (id ? interviewView(id) : reviewView()), settings: settingsView,
  };
  const nodes = (Object.hasOwn(views, page) ? views[page] : practiceView)();
  main.replaceChildren(...nodes.flat(Infinity).filter(Boolean));
  for (const a of document.querySelectorAll('.tabs a')) {
    if (a.getAttribute('href') === `#/${page === 'career' ? 'answers' : page}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

function broken(raw) {
  main.replaceChildren(h('h1', {}, '記録を読み込めませんでした'),
    h('p', {}, '保存された記録が壊れているか、新しい版の形式です。記録はそのまま残しています。'),
    h('div', { cls: 'row' }, btn('保存データをそのまま書き出す', () => saveFile(raw, 'talk-notes-broken.json'), 'main'),
      btn('記録を消して始める', () => { if (confirm('保存されている記録を消しますか？元に戻せません。')) { localStorage.removeItem(S.DATA_KEY); location.reload(); } }, 'danger')));
}

function start() {
  try { state = S.load(localStorage); } catch { broken(localStorage.getItem(S.DATA_KEY)); return; }
  window.addEventListener('hashchange', () => { render(); scrollTo(0, 0); main.focus({ preventScroll: true }); });
  // 別のタブで変更されたら読み直し、古い内容で上書きしない
  window.addEventListener('storage', (e) => {
    if (e.key !== S.DATA_KEY && e.key !== S.API_KEY && e.key !== null) return;
    try { state = S.load(localStorage); document.querySelector('dialog[open]')?.close(); render(); } catch { location.reload(); }
  });
  render();
  navigator.storage?.persist?.().catch(() => {});
}
start();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
