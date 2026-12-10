import { textOf, uid, type Character, type Chat, type MemoryBlock, type Message, type Settings, type Usage } from '../types';
import { unsummarized } from './promptBuilder';
import { streamChat } from './openrouter';

/**
 * 계층형 기억 (1000턴 이상 대응)
 *
 *   먼 과거(아크)   ← 챕터가 너무 많아지면 오래된 챕터 절반을 하나로 압축
 *   지난 이야기(챕터) ← 요약할 때마다 "이번 구간에 일어난 일"이 한 칸씩 뒤에 추가 (기존 챕터는 안 건드림)
 *   현재 상태       ← 인물·관계·복선·현재 상황. 매번 통째로 갱신
 *   최근 원문
 *
 * 하나의 요약문을 계속 덮어쓰는 방식은 수백 턴이 지나면 오래된 사건이 점점 뭉개진다.
 * 챕터는 한 번 쓰면 그대로 남기 때문에 세부 사항이 보존되고, 앞부분이 안 바뀌어서 캐시에도 유리하다.
 */

/** 한 번에 요약할 최대 메시지 수 (긴 예전 대화를 처음 요약할 때 여러 번 나눠서 처리) */
const MAX_CHUNK = 60;

export function planSummary(chat: Chat, s: Settings, force = false): Message[] | null {
  const pending = unsummarized(chat);
  const overflow = pending.length - s.contextMessages;
  if (overflow <= 0) return null;
  if (!force && overflow < s.summaryBatch) return null;
  return pending.slice(0, Math.min(overflow, MAX_CHUNK));
}

const totalChars = (blocks: MemoryBlock[]) => blocks.reduce((n, b) => n + b.text.length, 0);

/** 챕터가 예산을 넘으면 오래된 절반을 압축 대상으로 고른다 */
export function planCompaction(chat: Chat, s: Settings): MemoryBlock[] | null {
  if (totalChars(chat.chapters) <= s.chapterBudgetChars || chat.chapters.length < 4) return null;
  return chat.chapters.slice(0, Math.floor(chat.chapters.length / 2));
}

export const memoryStats = (chat: Chat) => ({
  chapters: chat.chapters.length,
  arcs: chat.arcs.length,
  chapterChars: totalChars(chat.chapters),
  arcChars: totalChars(chat.arcs),
});

async function complete(s: Settings, system: string, user: string, maxChars: number) {
  return streamChat({
    apiKey: s.apiKey,
    model: s.summaryModel || s.model,
    temperature: 0.3,
    // 추론 모델은 생각하는 토큰도 이 한도에 포함되므로 넉넉히
    maxTokens: Math.max(6000, Math.ceil(maxChars * 3)),
    reasoning: s.reasoning,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
  });
}

const SUMMARY_SYSTEM = `너는 1000턴 넘게 이어지는 장편 롤플레이의 "기억 담당"이다.
새로 진행된 대화 구간을 받아서 두 가지를 쓴다. 이 기록이 작가에게 남는 유일한 과거다. 빠진 내용은 영원히 잊힌다.

1) <chapter> 이번 구간에서 일어난 일만 정리한 챕터 기록 ({{CH}}자 이내)
   - 시간순. 누가, 어디서, 무엇을, 왜. 결과와 감정 변화까지.
   - 이름, 장소, 숫자, 물건, 약속, 비밀, 인상적인 대사 한두 줄처럼 나중에 다시 나올 구체적 정보는 반드시 남긴다.
   - 첫 줄에 이 챕터를 대표하는 짧은 제목을 "제목: ..." 형식으로 쓴다.

2) <state> 지금 시점의 현재 상태 ({{ST}}자 이내). 기존 현재 상태를 이번 구간 내용으로 갱신한 전체본.
   ## 인물과 관계
   - (인물): 성격, 현재 감정, {{user}}와의 관계와 그 변화
   ## 약속 · 복선 · 미해결
   - 아직 해결 안 된 것만. 해결된 것은 빼고 챕터에 결과가 남는다.
   ## 현재 상황
   - 시간, 장소, 함께 있는 인물, 진행 중인 일, 중요한 소지품

규칙: 사실만 적고 지어내지 않는다. 한국어로 쓴다. 반드시 아래 형식만 출력한다.
<chapter>
...
</chapter>
<state>
...
</state>`;

export async function summarize(
  char: Character,
  chat: Chat,
  batch: Message[],
  s: Settings,
): Promise<{ chapter: string; state: string; until: number; usage?: Usage }> {
  const user = s.persona.name || '사용자';
  const transcript = batch.map((m) => `${m.role === 'assistant' ? char.name : user}: ${textOf(m)}`).join('\n\n');
  const recentChapters = chat.chapters.slice(-2).map((c) => c.text).join('\n\n');

  const { text, usage } = await complete(
    s,
    SUMMARY_SYSTEM.replace('{{CH}}', String(s.chapterMaxChars))
      .replace('{{ST}}', String(s.summaryMaxChars))
      .replaceAll('{{user}}', user),
    `# 등장 캐릭터: ${char.name} / 사용자 캐릭터: ${user}\n\n` +
      `# 직전 챕터 (흐름 참고용, 다시 쓰지 말 것)\n${recentChapters || '(없음 — 이야기의 시작)'}\n\n` +
      `# 기존 현재 상태\n${chat.summary.trim() || '(없음)'}\n\n` +
      `# 새로 진행된 대화 구간\n${transcript}`,
    s.chapterMaxChars + s.summaryMaxChars,
  );

  const chapter = text.match(/<chapter>([\s\S]*?)<\/chapter>/)?.[1]?.trim();
  const state = text.match(/<state>([\s\S]*?)<\/state>/)?.[1]?.trim();
  if (!chapter) throw new Error('요약 형식을 읽지 못했어요');
  return { chapter, state: state || chat.summary, until: batch[batch.length - 1].createdAt, usage };
}

const COMPACT_SYSTEM = `너는 장편 롤플레이의 "기억 담당"이다. 여러 챕터 기록을 하나의 "아크"(큰 줄기)로 압축한다.
- {{MAX}}자 이내, 한국어, 시간순.
- 큰 사건 흐름, 관계가 바뀐 계기, 이후에도 영향을 주는 사실(약속, 비밀, 얻거나 잃은 것, 죽거나 떠난 인물)은 남긴다.
- 그때만 의미 있던 자잘한 묘사는 버린다.
- 첫 줄에 "아크: (기간을 대표하는 제목)"을 쓴다. 압축본만 출력한다.`;

export async function compact(char: Character, blocks: MemoryBlock[], s: Settings) {
  const maxChars = Math.round(s.chapterBudgetChars / 8);
  const { text, usage } = await complete(
    s,
    COMPACT_SYSTEM.replace('{{MAX}}', String(maxChars)),
    `# 등장 캐릭터: ${char.name}\n\n# 압축할 챕터들\n${blocks.map((b) => b.text).join('\n\n---\n\n')}`,
    maxChars,
  );
  if (!text.trim()) throw new Error('압축 결과가 비어 있어요');
  return { arc: { id: uid(), text: text.trim() } as MemoryBlock, removeIds: blocks.map((b) => b.id), usage };
}
