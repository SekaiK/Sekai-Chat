import { useEffect, useRef, useState } from 'react';
import { DEFAULT_SETTINGS, uid, type Character, type Chat, type Settings } from './types';
import { loadAll, normalizeChat, saveCharacters, saveChatsDiff, saveSettings } from './lib/storage';
import Sidebar from './components/Sidebar';
import ChatView from './components/ChatView';
import CharacterEditor from './components/CharacterEditor';
import SettingsPanel from './components/SettingsPanel';
import { parseCharacterFile } from './lib/characterFile';

export type View =
  | { kind: 'home' }
  | { kind: 'chat'; chatId: string }
  | { kind: 'character'; characterId: string | null }
  | { kind: 'settings' };

export default function App() {
  const [loaded, setLoaded] = useState(false);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [characters, setCharacters] = useState<Character[]>([]);
  const [chats, setChats] = useState<Chat[]>([]);
  const [view, setViewRaw] = useState<View>({ kind: 'home' });
  // 캐릭터 편집 화면에 저장 안 한 변경이 있으면 다른 화면으로 갈 때 확인
  const editorDirty = useRef(false);
  const [navOpen, setNavOpen] = useState(false); // 모바일 서랍 메뉴
  const setView = (v: View) => {
    if (editorDirty.current && !confirm('저장하지 않은 변경이 있어요. 버리고 이동할까요?')) return;
    editorDirty.current = false;
    setViewRaw(v);
    setNavOpen(false);
  };
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (editorDirty.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, []);
  const savedChats = useRef(new Map<string, Chat>());
  const latestChats = useRef<Chat[]>([]);
  latestChats.current = chats;

  useEffect(() => {
    loadAll().then((d) => {
      setSettings(d.settings);
      setCharacters(d.characters);
      setChats(d.chats);
      d.chats.forEach((c) => savedChats.current.set(c.id, c));
      setLoaded(true);
      if (!d.settings.apiKey || !d.settings.model) setView({ kind: 'settings' });
    });
  }, []);

  // 로드가 끝난 뒤부터 변경될 때마다 저장
  useEffect(() => void (loaded && saveSettings(settings)), [settings, loaded]);
  useEffect(() => void (loaded && saveCharacters(characters)), [characters, loaded]);
  // 대화는 0.3초 모아서, 바뀐 대화방만 저장 (스트리밍·타이핑 중 매번 전체 저장하지 않도록)
  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => saveChatsDiff(savedChats.current, chats), 300);
    return () => clearTimeout(t);
  }, [chats, loaded]);
  useEffect(() => {
    const flush = () => saveChatsDiff(savedChats.current, latestChats.current);
    window.addEventListener('beforeunload', flush);
    return () => window.removeEventListener('beforeunload', flush);
  }, []);

  const updateChat = (id: string, fn: (c: Chat) => Chat) =>
    setChats((cs) => cs.map((c) => (c.id === id ? { ...fn(c), updatedAt: Date.now() } : c)));

  const startChat = (char: Character) => {
    const now = Date.now();
    const chat: Chat = {
      id: uid(),
      characterId: char.id,
      title: `${char.name} · ${new Date(now).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`,
      userNote: settings.defaultUserNote,
      summary: '',
      summaryUntil: 0,
      chapters: [],
      arcs: [],
      messages: char.firstMessage.trim()
        ? [{ id: uid(), role: 'assistant', variants: [char.firstMessage], index: 0, createdAt: now }]
        : [],
      createdAt: now,
      updatedAt: now,
    };
    setChats((cs) => [chat, ...cs]);
    setView({ kind: 'chat', chatId: chat.id });
  };

  const deleteChat = (id: string) => {
    setChats((cs) => cs.filter((c) => c.id !== id));
    if (view.kind === 'chat' && view.chatId === id) setView({ kind: 'home' });
  };

  if (!loaded) return <div className="center muted">불러오는 중…</div>;

  let main: JSX.Element;
  if (view.kind === 'settings') {
    main = (
      <SettingsPanel
        settings={settings}
        onChange={setSettings}
        data={{ settings, characters, chats }}
        onImport={(d) => {
          setCharacters(d.characters);
          setChats(d.chats.map(normalizeChat));
          setSettings({ ...DEFAULT_SETTINGS, ...d.settings, apiKey: settings.apiKey });
        }}
      />
    );
  } else if (view.kind === 'character') {
    const existing = characters.find((c) => c.id === view.characterId) ?? null;
    main = (
      <CharacterEditor
        key={view.characterId ?? 'new'}
        character={existing}
        onSave={(c) => {
          setCharacters((cs) => (cs.some((x) => x.id === c.id) ? cs.map((x) => (x.id === c.id ? c : x)) : [...cs, c]));
          editorDirty.current = false;
          setView({ kind: 'character', characterId: c.id });
        }}
        onDelete={(id) => {
          if (!confirm('캐릭터와 그 캐릭터의 대화가 모두 삭제됩니다. 계속할까요?')) return;
          editorDirty.current = false;
          setCharacters((cs) => cs.filter((x) => x.id !== id));
          setChats((cs) => cs.filter((x) => x.characterId !== id));
          setView({ kind: 'home' });
        }}
        onStartChat={startChat}
        onDirtyChange={(d) => {
          editorDirty.current = d;
        }}
      />
    );
  } else if (view.kind === 'chat') {
    const chat = chats.find((c) => c.id === view.chatId);
    const char = chat && characters.find((c) => c.id === chat.characterId);
    main =
      chat && char ? (
        <ChatView key={chat.id} chat={chat} character={char} settings={settings} updateChat={updateChat} />
      ) : (
        <div className="center muted">대화를 찾을 수 없어요.</div>
      );
  } else {
    main = (
      <div className="center muted">
        {characters.length ? '왼쪽에서 캐릭터를 골라 대화를 시작하세요.' : '먼저 왼쪽 아래 “+ 캐릭터”로 캐릭터를 만드세요.'}
      </div>
    );
  }

  return (
    <div className={`layout ${navOpen ? 'nav-open' : ''}`}>
      <div className="mobile-bar">
        <button className="icon" onClick={() => setNavOpen(true)} aria-label="메뉴 열기">
          ☰
        </button>
        <span className="mobile-title">
          {view.kind === 'chat'
            ? characters.find((c) => c.id === chats.find((x) => x.id === view.chatId)?.characterId)?.name ?? 'Solo Chat'
            : view.kind === 'settings'
              ? '설정'
              : view.kind === 'character'
                ? '캐릭터 편집'
                : 'Solo Chat'}
        </span>
      </div>
      <div className="backdrop" onClick={() => setNavOpen(false)} />
      <Sidebar
        characters={characters}
        chats={chats}
        view={view}
        setView={setView}
        startChat={startChat}
        deleteChat={deleteChat}
        renameChat={(id, title) => updateChat(id, (c) => ({ ...c, title }))}
        importCharacter={(file) =>
          file.text().then((t) => {
            try {
              const c = parseCharacterFile(t);
              const same = characters.find((x) => x.name === c.name);
              if (
                same &&
                confirm(
                  `'${c.name}' 캐릭터가 이미 있어요.\n\n확인: 기존 캐릭터의 설정·첫 메시지·키워드북을 새 파일 내용으로 바꿔요 (대화는 그대로 유지)\n취소: 새 캐릭터로 따로 추가해요`,
                )
              ) {
                const updated = { ...same, description: c.description, firstMessage: c.firstMessage, lorebook: c.lorebook, avatar: c.avatar ?? same.avatar };
                setCharacters((cs) => cs.map((x) => (x.id === same.id ? updated : x)));
                setView({ kind: 'character', characterId: same.id });
                return;
              }
              setCharacters((cs) => [...cs, c]);
              setView({ kind: 'character', characterId: c.id });
            } catch (e) {
              alert('가져오기 실패: ' + (e instanceof Error ? e.message : e));
            }
          })
        }
      />
      <main className="main">{main}</main>
    </div>
  );
}
