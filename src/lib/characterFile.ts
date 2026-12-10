import { uid, type Character, type LoreEntry } from '../types';

/**
 * 캐릭터 한 명을 파일로 주고받는 형식.
 * 백업(전체 덮어쓰기)과 달리, 가져오면 기존 캐릭터·대화는 그대로 두고 캐릭터만 하나 추가된다.
 */
export interface CharacterFile {
  format: 'solo-chat-character';
  version: 1;
  character: Omit<Character, 'id' | 'createdAt'> & Partial<Pick<Character, 'id' | 'createdAt'>>;
}

export function exportCharacter(c: Character) {
  const file: CharacterFile = { format: 'solo-chat-character', version: 1, character: c };
  const blob = new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  // 파일 이름에 쓸 수 없는 문자는 뺀다
  a.download = `${c.name.replace(/[\\/:*?"<>|]/g, '').trim() || 'character'}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** 파일 내용을 읽어 새 캐릭터로 만든다. id는 새로 발급해서 기존 캐릭터와 겹치지 않게 한다 */
export function parseCharacterFile(text: string): Character {
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('JSON 형식이 아니에요');
  }
  const c = data?.format === 'solo-chat-character' ? data.character : data;
  if (!c || typeof c.name !== 'string' || typeof c.description !== 'string') {
    throw new Error('솔로챗 캐릭터 파일이 아니에요 (name, description이 필요해요)');
  }
  const lorebook: LoreEntry[] = Array.isArray(c.lorebook)
    ? c.lorebook
        .filter((e: any) => e && typeof e.content === 'string')
        .map((e: any) => ({
          id: uid(),
          title: typeof e.title === 'string' ? e.title : '',
          keys: Array.isArray(e.keys) ? e.keys.map(String) : [],
          content: e.content,
          enabled: e.enabled !== false,
        }))
    : [];
  return {
    id: uid(),
    name: c.name,
    avatar: typeof c.avatar === 'string' ? c.avatar : undefined,
    description: c.description,
    firstMessage: typeof c.firstMessage === 'string' ? c.firstMessage : '',
    lorebook,
    createdAt: Date.now(),
  };
}
