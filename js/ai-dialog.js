import { h, btn, link, field, bullets, toast } from './dom.js';
import { KINDS, copyPrompt, maskPairs, mask, unmask } from './ai-prompts.js';
import { run, MODEL } from './ai.js';
import { API_KEY } from './store.js';

/**
 * kind: KINDS のキー / material: 送る資料 / company: 応募先（あれば）
 * original: 添削前の文 / onApply: 結果を反映する関数
 */
export function openAI({ kind, material, company, state, original, onApply }) {
  const pairs = maskPairs(state, company);
  const controller = new AbortController();
  const key = localStorage.getItem(API_KEY);

  const text = h('textarea', { rows: 10, value: mask(material, pairs) });
  const hide = h('input', { type: 'checkbox', checked: true, onchange: () => {
    text.value = hide.checked ? mask(text.value, pairs) : unmask(text.value, pairs);
  } });
  const out = h('div', { 'aria-live': 'polite' });
  const close = () => dialog.close();
  const apply = (value) => { onApply(value); close(); };

  const runBtn = btn('アプリ内で実行', async () => {
    runBtn.disabled = true;
    const status = h('p', {}, 'AIが考えています…（1分ほどかかることがあります）');
    out.replaceChildren(h('div', { cls: 'notice' }, status, btn('中止', () => controller.abort(), 'quiet')));
    out.scrollIntoView({ block: 'nearest' });
    try {
      const { data, usage } = await run({
        kind, material: text.value, apiKey: key, signal: controller.signal,
        onProgress: (n) => { status.textContent = `回答を作成しています…（${n}文字）`; },
      });
      const plain = JSON.parse(JSON.stringify(data), (_, v) => (typeof v === 'string' ? unmask(v, pairs) : v));
      out.replaceChildren(
        renderResult[kind](plain, original, apply),
        h('p', { cls: 'sub' }, `使用量：入力${usage.input}・出力${usage.output}トークン、概算 $${usage.usd.toFixed(3)}（請求額とは異なる場合があります）`),
      );
      out.scrollIntoView({ block: 'start' });
    } catch (e) {
      if (dialog.open) out.replaceChildren(h('p', { cls: 'error card', role: 'alert' }, e.message));
    } finally {
      // 中止後は、開き直すまで再実行できない
      runBtn.disabled = controller.signal.aborted;
    }
  }, 'main');

  const copy = async () => {
    const prompt = copyPrompt(kind, text.value);
    try {
      await navigator.clipboard.writeText(prompt);
      toast('コピーしました。AIチャットに貼り付けてください');
    } catch {
      const box = h('textarea', { rows: 8, value: prompt, readonly: true });
      out.replaceChildren(field('コピーできませんでした。下の文を選んでコピーしてください', box));
      box.select();
    }
  };

  const pasted = h('textarea', { rows: 5 });
  const pasteLabel = {
    review: ['AIの改善案を貼り付ける', '改善案の文章だけを貼り付けてください。今の文は「元に戻す」で戻せます。', '回答に反映'],
    followups: ['AIが作った質問を貼り付ける', '1行が1つの質問になります。', '練習に追加'],
    debrief: ['AIの振り返りを貼り付ける', '最新の1件を「振り返り」に保存します。', '保存'],
  }[kind];

  const dialog = h('dialog', { 'aria-label': KINDS[kind].title },
    h('div', { cls: 'head' }, h('h1', {}, KINDS[kind].title), btn('閉じる', close, 'quiet')),
    field('AIに渡す内容', text, '送る前に確認し、出したくない情報は消してください。ここで消しても、元の文は変わりません。'),
    h('label', { cls: 'check' }, hide, '登録した会社名を伏せる（略称やサービス名は伏せられません）'),
    key
      ? [
          h('div', { cls: 'row fill' }, runBtn, btn('依頼文をコピー', copy)),
          h('p', { cls: 'sub' }, `Claude API（${MODEL}）に送信します。APIの利用料がかかります。`),
        ]
      : [
          h('div', { cls: 'row fill' }, btn('依頼文をコピー', copy, 'main')),
          h('p', { cls: 'sub' }, '普段使っているAIチャットに貼り付けてください。APIキーを登録すると、アプリの中で実行できます。'),
          h('p', {}, link('APIキーを登録する', '#/settings', '')),
        ],
    out,
    h('details', { open: !key },
      h('summary', {}, pasteLabel[0]),
      h('p', { cls: 'sub' }, pasteLabel[1]),
      h('label', {}, h('span', { cls: 'sub' }, '貼り付け欄'), pasted),
      h('div', { cls: 'row' }, btn(pasteLabel[2], () => {
        const v = unmask(pasted.value, pairs).trim();
        if (!v) return toast('貼り付け欄が空です');
        apply(kind === 'followups' ? v.split('\n').map((l) => l.replace(/^\s*(?:[-・*]|\d+[.)．、）])\s*/, '').trim()).filter(Boolean) : v);
      })),
    ),
  );
  dialog.addEventListener('close', () => {
    controller.abort();
    document.body.append(document.getElementById('toast'));
    dialog.remove();
  });
  dialog.addEventListener('click', (e) => { if (e.target.closest('a')) close(); });
  document.body.append(dialog);
  dialog.showModal();
}

const block = (title, items) => items.length > 0 && [h('h3', {}, title), bullets(items)];

const renderResult = {
  review: (d, original, apply) => h('section', { cls: 'card' },
    h('h2', {}, '添削結果'),
    block('良い点', d.strengths),
    d.weaknesses.length > 0 && [h('h3', {}, '弱い点'), h('ul', {}, d.weaknesses.map((w) => h('li', {}, h('strong', {}, w.point), h('br'), w.reason)))],
    block('食い違い', d.conflicts),
    block('答えると良くなる質問', d.questions),
    h('div', { cls: 'compare' },
      h('div', {}, h('h3', {}, '今の文'), h('p', { cls: 'pre' }, original)),
      h('div', {}, h('h3', {}, '改善案'), h('p', { cls: 'pre' }, d.improved)),
    ),
    h('p', { cls: 'sub' }, '事実と違う点や、自分の言葉でない表現がないか確かめてください。'),
    h('div', { cls: 'row' }, btn('改善案を反映', () => apply(d.improved), 'main')),
  ),
  followups: (d, _, apply) => {
    const items = d.questions.map((q) => ({ q, box: h('input', { type: 'checkbox', checked: true }) }));
    return h('section', { cls: 'card' },
      h('h2', {}, '深掘り質問'),
      items.map(({ q, box }) => h('label', { cls: 'check' }, box, h('span', {}, q.text, h('br'), h('span', { cls: 'sub' }, `確かめたいこと：${q.aim}`)))),
      h('div', { cls: 'row' }, btn('選んだ質問を練習に追加', () => {
        const chosen = items.filter((i) => i.box.checked).map((i) => i.q.text);
        if (!chosen.length) return toast('質問を選んでください');
        apply(chosen);
      }, 'main')),
    );
  },
  debrief: (d, _, apply) => {
    const text = [
      ['記録から言えること', d.facts],
      ['考えられる原因（推測）', d.hypotheses.map((x) => `${x.guess}（根拠：${x.basis}）`)],
      ['次に試すこと', d.actions],
      ['今後記録するとよいこと', d.missing],
    ].filter(([, l]) => l.length).map(([t, l]) => `${t}\n${l.map((x) => `・${x}`).join('\n')}`).join('\n\n');
    return h('section', { cls: 'card' },
      h('h2', {}, '振り返り'), h('p', { cls: 'pre' }, text),
      h('div', { cls: 'row' }, btn('保存する', () => apply(text), 'main')));
  },
};
