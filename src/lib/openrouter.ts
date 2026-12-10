import type { ApiMessage, Settings, Usage } from '../types';

interface StreamOptions {
  apiKey: string;
  model: string;
  messages: ApiMessage[];
  temperature: number;
  maxTokens: number;
  /** 같은 대화방은 같은 제공사로 보내서 캐시를 살린다 (OpenRouter sticky routing) */
  sessionId?: string;
  reasoning?: Settings['reasoning'];
  minP?: number;
  repetitionPenalty?: number;
  signal?: AbortSignal;
  onText?: (fullText: string) => void;
}

/** OpenRouter reasoning 파라미터. 'default'면 아예 안 보내서 모델 기본값을 따른다 */
function reasoningParam(r?: Settings['reasoning']) {
  if (!r || r === 'default') return {};
  if (r === 'off') return { reasoning: { enabled: false } };
  return { reasoning: { effort: r, exclude: true } }; // 생각 과정 텍스트는 받지 않음 (토큰은 청구됨)
}

export interface ChatResult {
  text: string;
  usage?: Usage;
}

function parseUsage(u: any): Usage | undefined {
  if (!u) return undefined;
  return {
    prompt: u.prompt_tokens ?? 0,
    cached: u.prompt_tokens_details?.cached_tokens ?? 0,
    cacheWrite: u.prompt_tokens_details?.cache_write_tokens ?? 0,
    completion: u.completion_tokens ?? 0,
    cost: typeof u.cost === 'number' ? u.cost : undefined,
  };
}

/** OpenRouter 스트리밍 호출. 받은 텍스트 전체를 onText로 계속 넘겨주고, 끝나면 텍스트와 사용량을 반환 */
export async function streamChat(o: StreamOptions): Promise<ChatResult> {
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${o.apiKey}`,
      'Content-Type': 'application/json',
      'HTTP-Referer': location.origin,
      'X-Title': 'Solo Chat',
    },
    body: JSON.stringify({
      model: o.model,
      messages: o.messages,
      temperature: o.temperature,
      max_tokens: o.maxTokens,
      stream: true,
      usage: { include: true },
      ...reasoningParam(o.reasoning),
      ...(o.minP ? { min_p: o.minP } : {}),
      ...(o.repetitionPenalty && o.repetitionPenalty !== 1 ? { repetition_penalty: o.repetitionPenalty } : {}),
      ...(o.sessionId ? { session_id: o.sessionId } : {}),
    }),
    signal: o.signal,
  });

  if (!res.ok || !res.body) {
    const body = await res.text().catch(() => '');
    throw new Error(`OpenRouter 오류 ${res.status}: ${body.slice(0, 300)}`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let full = '';
  let usage: Usage | undefined;

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let nl: number;
    while ((nl = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (!line.startsWith('data:')) continue; // ": OPENROUTER PROCESSING" 같은 주석 줄 무시
      const data = line.slice(5).trim();
      if (data === '[DONE]') return { text: full, usage };

      let json: any;
      try {
        json = JSON.parse(data);
      } catch {
        continue;
      }
      if (json.error) throw new Error(json.error.message ?? '스트리밍 중 오류');
      if (json.usage) usage = parseUsage(json.usage); // 사용량은 마지막 조각에 온다
      const delta = json.choices?.[0]?.delta?.content;
      if (delta) {
        full += delta;
        o.onText?.(full);
      }
    }
  }
  return { text: full, usage };
}
