import { useEffect, useMemo, useState } from 'react';
import { uid, type Character, type LoreEntry } from '../types';
import { exportCharacter } from '../lib/characterFile';

interface Props {
  character: Character | null;
  onSave: (c: Character) => void;
  onDelete: (id: string) => void;
  onStartChat: (c: Character) => void;
  /** 저장 안 한 변경이 있는지 App에 알려서, 다른 화면으로 갈 때 확인창을 띄운다 */
  onDirtyChange: (dirty: boolean) => void;
}

const empty = (): Character => ({
  id: uid(),
  name: '',
  description: '',
  firstMessage: '',
  lorebook: [],
  createdAt: Date.now(),
});

/** 한국어 기준 대략적인 토큰 수 */
const tok = (s: string) => Math.ceil(s.length * 0.9);

function Count({ text }: { text: string }) {
  return (
    <span className="muted small">
      {text.length.toLocaleString()}자 · 약 {tok(text).toLocaleString()} 토큰
    </span>
  );
}

const entryLabel = (e: LoreEntry) => e.title?.trim() || e.keys.filter((k) => k.trim()).join(', ') || '(키워드 없음)';

export default function CharacterEditor({ character, onSave, onDelete, onStartChat, onDirtyChange }: Props) {
  const [c, setC] = useState<Character>(character ?? empty());
  const [dirty, setDirty] = useState(false);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [testText, setTestText] = useState('');
  const isNew = !character;

  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(
    () => () => {
      onDirtyChange(false);
    },
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const patch = (p: Partial<Character>) => {
    setC((x) => ({ ...x, ...p }));
    setDirty(true);
  };
  const setLore = (fn: (l: LoreEntry[]) => LoreEntry[]) => {
    setC((x) => ({ ...x, lorebook: fn(x.lorebook) }));
    setDirty(true);
  };
  const patchLore = (id: string, p: Partial<LoreEntry>) => setLore((l) => l.map((e) => (e.id === id ? { ...e, ...p } : e)));
  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const onAvatar = (file?: File) => {
    if (!file) return;
    const r = new FileReader();
    r.onload = () => patch({ avatar: String(r.result) });
    r.readAsDataURL(file);
  };

  const save = () => {
    if (!c.name.trim()) return alert('이름을 입력하세요.');
    // 빈 키워드 정리
    const cleaned = { ...c, lorebook: c.lorebook.map((e) => ({ ...e, keys: e.keys.map((k) => k.trim()).filter(Boolean) })) };
    setC(cleaned);
    onSave(cleaned);
    setDirty(false);
  };

  // Ctrl+S 저장
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        save();
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  });

  const addEntry = () => {
    const e: LoreEntry = { id: uid(), title: '', keys: [], content: '', enabled: true };
    setLore((l) => [e, ...l]);
    setOpen((s) => new Set(s).add(e.id));
    setQuery('');
  };
  const move = (id: string, dir: -1 | 1) =>
    setLore((l) => {
      const i = l.findIndex((e) => e.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= l.length) return l;
      const n = [...l];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  const q = query.trim().toLowerCase();
  const shown = q
    ? c.lorebook.filter((e) => [e.title ?? '', e.keys.join(' '), e.content].join('\n').toLowerCase().includes(q))
    : c.lorebook;

  // 키워드 테스트: 이 문장이 대화에 나오면 어떤 항목이 붙는지
  const testHits = useMemo(() => {
    const t = testText.trim().toLowerCase();
    if (!t) return [];
    return c.lorebook.filter((e) => e.enabled && e.keys.some((k) => k.trim() && t.includes(k.trim().toLowerCase())));
  }, [testText, c.lorebook]);

  const loreChars = c.lorebook.reduce((n, e) => n + e.content.length, 0);

  return (
    <div className="editor">
      <div className="row spread sticky-head">
        <h2>
          {isNew ? '새 캐릭터' : c.name || '캐릭터'} {dirty && <span className="badge">저장 안 됨</span>}
        </h2>
        <div className="row">
          {!isNew && (
            <>
              <button onClick={() => (dirty ? alert('먼저 저장하세요.') : exportCharacter(c))}>내보내기</button>
              <button onClick={() => (dirty ? alert('먼저 저장하세요.') : onStartChat(c))}>이 캐릭터와 새 대화</button>
            </>
          )}
          <button className="primary" onClick={save} disabled={!dirty && !isNew} title="Ctrl+S">
            {dirty || isNew ? '저장' : '저장됨'}
          </button>
        </div>
      </div>

      <div className="avatar-row">
        {c.avatar ? <img className="avatar-lg" src={c.avatar} alt="" /> : <div className="avatar-lg ph">{c.name.slice(0, 1) || '?'}</div>}
        <label className="file-btn">
          이미지 선택
          <input type="file" accept="image/*" hidden onChange={(e) => onAvatar(e.target.files?.[0])} />
        </label>
        {c.avatar && <button onClick={() => patch({ avatar: undefined })}>이미지 제거</button>}
      </div>

      <label>
        이름
        <input value={c.name} onChange={(e) => patch({ name: e.target.value })} />
      </label>

      <label>
        <span className="row spread">
          <span>
            캐릭터 설정 · 세계관 <span className="muted small">— 매 턴 항상 들어가는 부분. {'{{char}}'} / {'{{user}}'} 사용 가능</span>
          </span>
          <Count text={c.description} />
        </span>
        <textarea rows={18} value={c.description} onChange={(e) => patch({ description: e.target.value })} />
      </label>

      <label>
        <span className="row spread">
          <span>
            첫 메시지 <span className="muted small">— 새 대화를 시작하면 캐릭터가 먼저 보내는 장면</span>
          </span>
          <Count text={c.firstMessage} />
        </span>
        <textarea rows={8} value={c.firstMessage} onChange={(e) => patch({ firstMessage: e.target.value })} />
      </label>

      <div className="section">
        <div className="row spread">
          <h3>
            키워드북{' '}
            <span className="muted small">
              {c.lorebook.length}개 · {loreChars.toLocaleString()}자
            </span>
          </h3>
          <div className="row">
            <button onClick={() => setOpen(new Set(shown.map((e) => e.id)))}>모두 펼치기</button>
            <button onClick={() => setOpen(new Set())}>모두 접기</button>
            <button className="primary" onClick={addEntry}>+ 항목</button>
          </div>
        </div>
        <p className="muted small">
          최근 대화에 키워드가 나오면 그 항목만 프롬프트에 붙어요. 키워드는 글자 그대로 찾기 때문에 '린', '안'처럼 너무 짧은 말은 다른 단어
          안에서도 걸려요(예: '어린', '안녕'). 두 글자 이상의 이름이나 별명을 쓰세요.
        </p>

        <div className="row">
          <input className="grow" placeholder="검색: 제목, 키워드, 내용" value={query} onChange={(e) => setQuery(e.target.value)} />
          {q && <span className="muted small">{shown.length}개</span>}
        </div>

        <details className="lore-test">
          <summary>키워드 테스트 — 이 문장이 대화에 나오면 어떤 항목이 붙는지 확인</summary>
          <input placeholder="예: 교실의 세카이에서 시호를 만났다" value={testText} onChange={(e) => setTestText(e.target.value)} />
          {testText.trim() && (
            <div className="muted small">
              {testHits.length ? `걸리는 항목 ${testHits.length}개: ${testHits.map(entryLabel).join(' / ')}` : '걸리는 항목이 없어요'}
            </div>
          )}
        </details>

        {shown.map((e) => {
          const isOpen = open.has(e.id);
          return (
            <div key={e.id} className={`lore ${e.enabled ? '' : 'off'}`}>
              <div className="row lore-head">
                <button className="icon small" onClick={() => toggle(e.id)} title={isOpen ? '접기' : '펼치기'}>
                  {isOpen ? '▾' : '▸'}
                </button>
                <button className="lore-title" onClick={() => toggle(e.id)}>
                  <strong>{entryLabel(e)}</strong>
                  {!isOpen && <span className="muted small"> · {e.content.length}자 · {e.content.slice(0, 40).replace(/\n/g, ' ')}…</span>}
                </button>
                <label className="inline">
                  <input type="checkbox" checked={e.enabled} onChange={(ev) => patchLore(e.id, { enabled: ev.target.checked })} />
                  사용
                </label>
                {!q && (
                  <>
                    <button className="icon small" title="위로" onClick={() => move(e.id, -1)}>↑</button>
                    <button className="icon small" title="아래로" onClick={() => move(e.id, 1)}>↓</button>
                  </>
                )}
                <button
                  className="icon small"
                  title="삭제"
                  onClick={() => confirm(`'${entryLabel(e)}' 항목을 삭제할까요?`) && setLore((l) => l.filter((x) => x.id !== e.id))}
                >
                  ✕
                </button>
              </div>
              {isOpen && (
                <div className="lore-body">
                  <input
                    placeholder="제목 (나만 보는 이름, 프롬프트에는 안 들어감) 예: 인물 · 히노모리 시호"
                    value={e.title ?? ''}
                    onChange={(ev) => patchLore(e.id, { title: ev.target.value })}
                  />
                  <input
                    placeholder="키워드 (쉼표로 구분) 예: 시호, 히노모리"
                    value={e.keys.join(', ')}
                    onChange={(ev) => patchLore(e.id, { keys: ev.target.value.split(',').map((k) => k.trimStart()) })}
                  />
                  <div className="row spread">
                    <span className="muted small">내용 — 키워드가 나왔을 때 프롬프트에 붙는 설정</span>
                    <Count text={e.content} />
                  </div>
                  <textarea rows={8} value={e.content} onChange={(ev) => patchLore(e.id, { content: ev.target.value })} />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!isNew && (
        <div className="section">
          <button className="danger" onClick={() => onDelete(c.id)}>캐릭터 삭제</button>
        </div>
      )}
    </div>
  );
}
