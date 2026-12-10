import { del, get, getMany, set, setMany } from 'idb-keyval';
import { DEFAULT_SETTINGS, type Character, type Chat, type Settings } from '../types';

// 브라우저 IndexedDB에 저장한다. 서버가 없으니 데이터는 이 브라우저에만 있다.
// 1000턴짜리 대화도 버티도록 대화방마다 따로 저장하고, 바뀐 대화방만 다시 쓴다.
//   settings / characters / chatIndex(대화방 id 목록) / chat:<id>

const chatKey = (id: string) => `chat:${id}`;

const normalize = (c: Chat): Chat => ({
  ...c,
  summaryUntil: c.summaryUntil ?? 0,
  chapters: c.chapters ?? [],
  arcs: c.arcs ?? [],
});

export async function loadAll() {
  const [settings, characters, legacy, index] = await Promise.all([
    get<Settings>('settings'),
    get<Character[]>('characters'),
    get<Chat[]>('chats'),
    get<string[]>('chatIndex'),
  ]);

  let chats: Chat[];
  if (legacy) {
    // v0.1~0.2 형식(대화 전체를 한 키에 저장) → 대화방별 저장으로 옮긴다
    chats = legacy.map(normalize);
    await setMany(chats.map((c) => [chatKey(c.id), c]));
    await set('chatIndex', chats.map((c) => c.id));
    await del('chats');
  } else {
    const ids = index ?? [];
    chats = ((await getMany<Chat>(ids.map(chatKey))).filter(Boolean) as Chat[]).map(normalize);
  }

  return {
    settings: { ...DEFAULT_SETTINGS, ...(settings ?? {}) },
    characters: characters ?? [],
    chats,
  };
}

export const saveSettings = (s: Settings) => set('settings', s);
export const saveCharacters = (c: Character[]) => set('characters', c);

/** 바뀐 대화방만 저장. saved는 마지막으로 저장한 객체들(참조 비교용) */
export async function saveChatsDiff(saved: Map<string, Chat>, next: Chat[]) {
  const writes: [string, Chat][] = [];
  for (const c of next) if (saved.get(c.id) !== c) writes.push([chatKey(c.id), c]);
  const nextIds = new Set(next.map((c) => c.id));
  const removed = [...saved.keys()].filter((id) => !nextIds.has(id));
  const indexChanged = removed.length > 0 || next.some((c) => !saved.has(c.id));

  if (writes.length) await setMany(writes);
  await Promise.all(removed.map((id) => del(chatKey(id))));
  if (indexChanged) await set('chatIndex', next.map((c) => c.id));

  saved.clear();
  for (const c of next) saved.set(c.id, c);
}

export function exportBackup(data: { settings: Settings; characters: Character[]; chats: Chat[] }) {
  // API 키는 백업 파일에 넣지 않는다
  const safe = { ...data, settings: { ...data.settings, apiKey: '' }, version: 2 };
  const blob = new Blob([JSON.stringify(safe)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `solo-chat-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export const normalizeChat = normalize;
