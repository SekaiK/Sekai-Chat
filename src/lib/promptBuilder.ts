import {
  textOf,
  type ApiMessage,
  type Character,
  type Chat,
  type ContentPart,
  type Message,
  type Settings,
} from '../types';

/**
 * 프롬프트 조립기 — 이 앱의 핵심.
 *
 * 캐싱이 잘 되려면 "앞부분이 매 턴 글자 하나까지 똑같아야" 한다.
 * 그래서 잘 안 바뀌는 것 → 자주 바뀌는 것 순서로 쌓는다.
 *
 *  [system]  공통 지시 · 캐릭터 설정 · 페르소나 · 먼 과거(아크) · 지난 이야기(챕터) · 현재 상태
 *            ← 요약이 갱신될 때만 바뀜   🔖캐시
 *  [대화]    요약 지점 이후의 메시지 원문                       ← 끝에만 추가됨            🔖캐시(마지막 메시지)
 *  [꼬리]    키워드북(걸린 것) · 유저노트                        ← 매 턴 바뀔 수 있음 → 캐시 밖
 *
 * 예전 방식(최근 N개만 보내기)은 매 턴 맨 앞 메시지가 밀려나서 캐시가 매번 깨졌다.
 * 지금은 "요약 지점 이후 전부"를 보내고, 일정량 쌓이면 한꺼번에 요약해서 지점을 옮긴다.
 * → 요약이 일어나는 턴만 캐시가 새로 쓰이고, 나머지 턴은 앞부분이 전부 캐시 적중.
 */

const macros = (text: string, char: Character, s: Settings) =>
  text.replaceAll('{{char}}', char.name).replaceAll('{{user}}', s.persona.name || '사용자');

/** Claude 계열만 캐시 지점을 직접 표시해야 한다. 나머지(GPT, Gemini, DeepSeek, Kimi 등)는 자동 */
export const needsExplicitCache = (model: string) => /(^|\/|~)anthropic\/|claude/i.test(model);

export function findLoreHits(char: Character, history: Message[], depth: number) {
  const scan = history
    .slice(-depth)
    .map(textOf)
    .join('\n')
    .toLowerCase();
  return char.lorebook.filter(
    (e) => e.enabled && e.content.trim() && e.keys.some((k) => k.trim() && scan.includes(k.trim().toLowerCase())),
  );
}

/** 요약에 아직 반영 안 된 메시지 */
export const unsummarized = (chat: Chat, history: Message[] = chat.messages) =>
  history.filter((m) => m.createdAt > chat.summaryUntil);

/** 실제로 원문으로 보낼 대화 범위 */
export function historyToSend(chat: Chat, history: Message[], s: Settings) {
  if (!s.autoSummary) return history.slice(-s.contextMessages);
  // 요약 지점 이후 전부. 요약이 밀려 있어도 내용이 빠지지는 않게 한다.
  return unsummarized(chat, history);
}

export function buildPrompt(char: Character, chat: Chat, history: Message[], s: Settings): ApiMessage[] {
  const m = (t: string) => macros(t, char, s);
  const explicit = needsExplicitCache(s.model);
  const cc: ContentPart['cache_control'] = s.cacheTtl === '1h' ? { type: 'ephemeral', ttl: '1h' } : { type: 'ephemeral' };

  // ── 1. 고정부 (system)
  const sections: string[] = [];
  if (s.globalSystemPrompt.trim()) sections.push(s.globalSystemPrompt.trim());
  sections.push(`# {{char}} 설정\n${char.description.trim()}`);
  if (s.persona.description.trim())
    sections.push(`# {{user}} (사용자 캐릭터) 설정\n이름: ${s.persona.name}\n${s.persona.description.trim()}`);
  if (chat.arcs.length)
    sections.push(`# 먼 과거 (큰 줄기)\n${chat.arcs.map((a) => a.text.trim()).join('\n\n')}`);
  if (chat.chapters.length)
    sections.push(
      `# 지난 이야기 (챕터별 기록, 오래된 순)\n${chat.chapters.map((c, i) => `[챕터 ${i + 1}]\n${c.text.trim()}`).join('\n\n')}`,
    );
  if (chat.summary.trim()) sections.push(`# 현재 상태 (인물·관계·복선·상황)\n${chat.summary.trim()}`);
  const systemText = m(sections.join('\n\n'));

  const out: ApiMessage[] = [
    { role: 'system', content: explicit ? [{ type: 'text', text: systemText, cache_control: cc }] : systemText },
  ];

  // ── 2. 대화 원문
  let sent = historyToSend(chat, history, s);
  // 컨텍스트 한도가 작은 모델: 넘치면 오래된 원문부터 잘라낸다 (최소 4개는 남김)
  if (s.contextLimit > 0) {
    const budget = s.contextLimit - s.maxTokens - 600; // 꼬리(유저노트·키워드북) 여유분
    const fixed = Math.ceil(systemText.length * 0.9);
    let total = fixed + sent.reduce((n, msg) => n + Math.ceil(textOf(msg).length * 0.9), 0);
    while (total > budget && sent.length > 4) {
      total -= Math.ceil(textOf(sent[0]).length * 0.9);
      sent = sent.slice(1);
    }
  }
  for (const msg of sent) out.push({ role: msg.role, content: textOf(msg) });

  // ── 3. 꼬리 (매 턴 바뀌는 것). system 메시지를 중간에 끼우면 일부 제공사는 맨 위 system으로 합쳐 버려서
  //       캐시가 깨지므로, 마지막 user 메시지 뒤에 별도 블록으로 붙인다.
  const tail: string[] = [];
  const lore = findLoreHits(char, history, s.loreScanDepth);
  if (lore.length) tail.push(`[참고 설정]\n${lore.map((e) => `- ${e.content.trim()}`).join('\n')}`);
  if (chat.userNote.trim()) tail.push(`[유저노트 — 반드시 따를 것]\n${chat.userNote.trim()}`);
  const tailText = tail.length ? m(tail.join('\n\n')) : '';

  const last = out[out.length - 1];
  if (last.role === 'user') {
    const parts: ContentPart[] = [{ type: 'text', text: last.content as string }];
    if (explicit) parts[0].cache_control = cc; // 다음 턴에도 여기까지는 똑같으므로 캐시 지점
    if (tailText) parts.push({ type: 'text', text: `\n\n${tailText}` });
    last.content = parts;
  } else {
    // 마지막이 캐릭터 메시지(= 빈 칸 전송으로 이어 쓰기)일 때
    if (explicit && out.length > 1) {
      last.content = [{ type: 'text', text: last.content as string, cache_control: cc }];
    }
    out.push({ role: 'user', content: `(이어서 다음 장면을 진행하세요)${tailText ? `\n\n${tailText}` : ''}` });
  }
  return out;
}

export const contentText = (c: ApiMessage['content']) =>
  typeof c === 'string' ? c : c.map((p) => p.text).join('');

/** 대충의 토큰 수 (한국어는 글자당 약 1토큰으로 보수적으로 잡음) */
export const roughTokens = (msgs: ApiMessage[]) =>
  msgs.reduce((n, x) => n + Math.ceil(contentText(x.content).length * 0.9), 0);
