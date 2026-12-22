import { KINDS, matches, systemPrompt, userMessage } from './ai-prompts.js';

export const MODEL = 'claude-opus-5-6';
const PRICE = { input: 4, output: 20 }; // 100万トークンあたりの米ドル（2026年12月時点）

export class AIError extends Error {}

export function explain(err, Anthropic) {
  if (err instanceof AIError) return err.message;
  if (err instanceof Anthropic.APIUserAbortError) return '中止しました。';
  if (err instanceof Anthropic.APIConnectionError) return '通信できませんでした。電波の状態を確認して、もう一度お試しください。';
  if (err instanceof Anthropic.APIError) {
    // ストリーム途中のエラーは status が付かないため、種類でも判定する
    const is = (status, type) => err.status === status || err.type === type;
    if (is(401, 'authentication_error')) return 'APIキーが正しくないようです。設定で登録し直してください。';
    if (is(402, 'billing_error') || /credit balance/i.test(err.message)) return 'APIの残高が不足しています。Claude Consoleの支払い設定を確認してください。';
    if (is(403, 'permission_error')) return 'このAPIキーでは利用できません。Claude Consoleでキーの権限を確認してください。';
    if (is(429, 'rate_limit_error')) return '利用が集中しているか、上限に達しました。少し待つか、Claude Consoleで上限を確認してください。';
    if (err.status >= 500 || ['overloaded_error', 'api_error', 'timeout_error'].includes(err.type)) return 'AI側が混み合っています。少し待ってから、もう一度お試しください。';
    return `AIがリクエストを受け付けませんでした。（${err.status ?? ''} ${err.type ?? ''}）`;
  }
  return 'AIの返答を読み取れませんでした。もう一度お試しください。';
}

export function readResponse(kind, message) {
  switch (message.stop_reason) {
    case 'end_turn': break;
    case 'refusal': throw new AIError('AIがこの内容への回答を控えました。文章を見直してお試しください。');
    case 'max_tokens':
    case 'model_context_window_exceeded': throw new AIError('返答が長くなりすぎて途中で切れました。文章を短くしてお試しください。');
    default: throw new AIError('AIの返答を読み取れませんでした。もう一度お試しください。');
  }
  const text = message.content.filter((b) => b.type === 'text').at(-1)?.text ?? '';
  let data;
  try { data = JSON.parse(text); } catch { data = null; }
  if (!matches(KINDS[kind].schema, data)) throw new AIError('AIの返答を読み取れませんでした。もう一度お試しください。');
  return data;
}

export function usageOf(message) {
  const u = message.usage;
  const input = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0);
  return { input, output: u.output_tokens, usd: (input * PRICE.input + u.output_tokens * PRICE.output) / 1e6 };
}

export async function run({ kind, material, apiKey, signal, onProgress }) {
  let Anthropic;
  try {
    ({ default: Anthropic } = await import('../vendor/anthropic.js'));
  } catch {
    throw new AIError('AI機能を読み込めませんでした。通信状態を確認して、開き直してください。');
  }
  try {
    // 本人の端末で本人のキーを使う前提のため、ブラウザからの利用を許可する
    const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });
    const stream = client.beta.messages.stream(
      {
        model: MODEL,
        max_tokens: 16000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium', format: { type: 'json_schema', schema: KINDS[kind].schema } },
        system: systemPrompt(kind),
        messages: [{ role: 'user', content: userMessage(material) }],
      },
      { signal },
    );
    stream.on('text', (_, snapshot) => onProgress?.(snapshot.length));
    const message = await stream.finalMessage();
    return { data: readResponse(kind, message), usage: usageOf(message) };
  } catch (err) {
    throw new AIError(explain(err, Anthropic));
  }
}
