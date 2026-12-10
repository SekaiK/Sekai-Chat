import type { Character, Chat } from '../types';
import type { View } from '../App';

interface Props {
  characters: Character[];
  chats: Chat[];
  view: View;
  setView: (v: View) => void;
  startChat: (c: Character) => void;
  deleteChat: (id: string) => void;
  renameChat: (id: string, title: string) => void;
  importCharacter: (file: File) => void;
}

export default function Sidebar({ characters, chats, view, setView, startChat, deleteChat, renameChat, importCharacter }: Props) {
  return (
    <aside className="sidebar">
      <div className="brand">Solo Chat</div>
      <div className="side-scroll">
        {characters.map((ch) => {
          const list = chats
            .filter((c) => c.characterId === ch.id)
            .sort((a, b) => b.updatedAt - a.updatedAt);
          return (
            <div key={ch.id} className="char-group">
              <div className="char-row">
                <button
                  className={`char-name ${view.kind === 'character' && view.characterId === ch.id ? 'active' : ''}`}
                  onClick={() => setView({ kind: 'character', characterId: ch.id })}
                  title="캐릭터 편집"
                >
                  {ch.avatar ? <img src={ch.avatar} alt="" /> : <span className="avatar-ph">{ch.name.slice(0, 1)}</span>}
                  {ch.name}
                </button>
                <button className="icon" title="새 대화" onClick={() => startChat(ch)}>
                  ＋
                </button>
              </div>
              {list.map((c) => (
                <div key={c.id} className={`chat-row ${view.kind === 'chat' && view.chatId === c.id ? 'active' : ''}`}>
                  <button className="chat-title" onClick={() => setView({ kind: 'chat', chatId: c.id })}>
                    {c.title}
                  </button>
                  <button
                    className="icon small"
                    title="이름 바꾸기"
                    onClick={() => {
                      const t = prompt('대화 이름', c.title);
                      if (t?.trim()) renameChat(c.id, t.trim());
                    }}
                  >
                    ✎
                  </button>
                  <button
                    className="icon small"
                    title="삭제"
                    onClick={() => confirm('이 대화를 삭제할까요?') && deleteChat(c.id)}
                  >
                    ✕
                  </button>
                </div>
              ))}
            </div>
          );
        })}
      </div>
      <div className="side-footer">
        <button onClick={() => setView({ kind: 'character', characterId: null })}>+ 캐릭터</button>
        <label className="file-btn small" title="캐릭터 파일(.json)을 가져와 추가합니다. 기존 캐릭터와 대화는 그대로 남아요">
          가져오기
          <input
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importCharacter(f);
              e.target.value = '';
            }}
          />
        </label>
        <button className={view.kind === 'settings' ? 'active' : ''} onClick={() => setView({ kind: 'settings' })}>
          ⚙ 설정
        </button>
      </div>
    </aside>
  );
}
