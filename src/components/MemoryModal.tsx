import type { Chat, MemoryBlock, Settings } from '../types';
import { memoryStats } from '../lib/summarizer';

interface Props {
  chat: Chat;
  settings: Settings;
  updateChat: (id: string, fn: (c: Chat) => Chat) => void;
  onClose: () => void;
}

/** 장기 기억(아크·챕터) 보기·수정·삭제 */
export default function MemoryModal({ chat, settings, updateChat, onClose }: Props) {
  const mem = memoryStats(chat);
  const edit = (key: 'chapters' | 'arcs', id: string, text: string) =>
    updateChat(chat.id, (c) => ({ ...c, [key]: c[key].map((b) => (b.id === id ? { ...b, text } : b)) }));
  const remove = (key: 'chapters' | 'arcs', id: string) =>
    confirm('이 기억을 삭제할까요? 되돌릴 수 없어요.') &&
    updateChat(chat.id, (c) => ({ ...c, [key]: c[key].filter((b) => b.id !== id) }));

  const list = (key: 'chapters' | 'arcs', label: string, blocks: MemoryBlock[]) =>
    blocks.map((b, i) => (
      <div key={b.id} className="mem-block">
        <div className="row spread">
          <span>
            {label} {i + 1} · {b.text.length.toLocaleString()}자
          </span>
          <button className="icon small" onClick={() => remove(key, b.id)}>✕</button>
        </div>
        <textarea rows={Math.min(12, Math.max(3, Math.ceil(b.text.length / 60)))} value={b.text} onChange={(e) => edit(key, b.id, e.target.value)} />
      </div>
    ));

  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-body" onClick={(e) => e.stopPropagation()}>
        <div className="row spread">
          <strong>장기 기억</strong>
          <span className="muted small">
            챕터 {mem.chapters}개 · {mem.chapterChars.toLocaleString()}자 / 압축 기준 {settings.chapterBudgetChars.toLocaleString()}자 · 아크 {mem.arcs}개 ·{' '}
            {mem.arcChars.toLocaleString()}자
          </span>
          <button onClick={onClose}>닫기</button>
        </div>
        <div className="prompt-list">
          {mem.arcs > 0 && <h3>먼 과거 (아크)</h3>}
          {list('arcs', '아크', chat.arcs)}
          <h3>지난 이야기 (챕터)</h3>
          {mem.chapters === 0 && <p className="muted small">아직 없어요. 원문이 일정량 쌓이면 자동으로 생겨요.</p>}
          {list('chapters', '챕터', chat.chapters)}
        </div>
      </div>
    </div>
  );
}
