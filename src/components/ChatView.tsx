import { useEffect, useRef, useState } from 'react';
import { textOf, uid, type Character, type Chat, type Message, type Settings, type Usage } from '../types';
import { buildPrompt, findLoreHits, historyToSend, needsExplicitCache, roughTokens, unsummarized } from '../lib/promptBuilder';
import { streamChat } from '../lib/openrouter';
import { compact, memoryStats, planCompaction, planSummary, summarize } from '../lib/summarizer';
import MemoryModal from './MemoryModal';

interface Props {
  chat: Chat;
  character: Character;
  settings: Settings;
  updateChat: (id: string, fn: (c: Chat) => Chat) => void;
}

/** *서술*은 기울임, 나머지는 그대로. HTML은 먼저 이스케이프 */
function renderRP(text: string) {
  const esc = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc.replace(/\*([^*\n]+)\*/g, '<em>$1</em>').replace(/\n/g, '<br/>');
}

// 휴대폰·태블릿: Enter는 줄바꿈, 전송은 버튼으로
const isTouch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

type Target = { kind: 'new' } | { kind: 'variant'; messageId: string };

export default function ChatView({ chat, character, settings, updateChat }: Props) {
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamText, setStreamText] = useState('');
  const [streamTarget, setStreamTarget] = useState<Target | null>(null);
  const [error, setError] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [showNotes, setShowNotes] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const [showMemory, setShowMemory] = useState(false);
  const [shown, setShown] = useState(80); // 화면에 그릴 최근 메시지 수 (2000개를 한 번에 그리면 느려짐)
  const [lastUsage, setLastUsage] = useState<Usage | null>(null);
  const [summarizing, setSummarizing] = useState(false);
  const [summaryError, setSummaryError] = useState('');
  const summaryFailedAt = useRef(-1);
  const abortRef = useRef<AbortController | null>(null);
  const partialRef = useRef('');
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [chat.messages.length, streamText]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const setMessages = (fn: (m: Message[]) => Message[]) => updateChat(chat.id, (c) => ({ ...c, messages: fn(c.messages) }));

  const commit = (text: string, target: Target) => {
    if (!text.trim()) return;
    if (target.kind === 'new') {
      setMessages((ms) => [...ms, { id: uid(), role: 'assistant', variants: [text], index: 0, createdAt: Date.now() }]);
    } else {
      setMessages((ms) =>
        ms.map((m) =>
          m.id === target.messageId ? { ...m, variants: [...m.variants, text], index: m.variants.length } : m,
        ),
      );
    }
  };

  async function generate(history: Message[], target: Target) {
    if (!settings.apiKey || !settings.model) {
      setError('설정에서 OpenRouter API 키와 모델을 먼저 입력하세요.');
      return;
    }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    partialRef.current = '';
    setStreaming(true);
    setStreamText('');
    setStreamTarget(target);
    setError('');
    try {
      const { text, usage } = await streamChat({
        apiKey: settings.apiKey,
        model: settings.model,
        temperature: settings.temperature,
        maxTokens: settings.maxTokens,
        messages: buildPrompt(character, chat, history, settings),
        sessionId: chat.id,
        reasoning: settings.reasoning,
        minP: settings.minP,
        repetitionPenalty: settings.repetitionPenalty,
        signal: ctrl.signal,
        onText: (t) => {
          partialRef.current = t;
          setStreamText(t);
        },
      });
      commit(text, target);
      if (usage) setLastUsage(usage);
    } catch (e) {
      if (ctrl.signal.aborted) commit(partialRef.current, target); // 중단해도 받은 만큼은 남긴다
      else setError(e instanceof Error ? e.message : String(e));
    } finally {
      setStreaming(false);
      setStreamText('');
      setStreamTarget(null);
    }
  }

  // ── 자동 요약: 답변이 끝나고 쉬는 동안 백그라운드에서 실행
  async function runMemoryJob(job: () => Promise<void>) {
    setSummarizing(true);
    setSummaryError('');
    try {
      await job();
      summaryFailedAt.current = -1;
    } catch (e) {
      summaryFailedAt.current = chat.messages.length; // 같은 상태로 무한 재시도하지 않도록
      setSummaryError(e instanceof Error ? e.message : String(e));
    } finally {
      setSummarizing(false);
    }
  }

  const runSummary = (batch: Message[]) =>
    runMemoryJob(async () => {
      const r = await summarize(character, chat, batch, settings);
      updateChat(chat.id, (c) => ({
        ...c,
        chapters: [...c.chapters, { id: uid(), text: r.chapter }],
        summary: r.state,
        summaryUntil: Math.max(c.summaryUntil, r.until),
      }));
    });

  const runCompaction = (blocks: Chat['chapters']) =>
    runMemoryJob(async () => {
      const r = await compact(character, blocks, settings);
      updateChat(chat.id, (c) => ({
        ...c,
        arcs: [...c.arcs, r.arc],
        chapters: c.chapters.filter((x) => !r.removeIds.includes(x.id)),
      }));
    });

  useEffect(() => {
    if (!settings.autoSummary || streaming || summarizing || !settings.apiKey || !settings.model) return;
    if (summaryFailedAt.current === chat.messages.length) return;
    const old = planCompaction(chat, settings);
    if (old) return void runCompaction(old);
    const batch = planSummary(chat, settings);
    if (batch) runSummary(batch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chat.messages.length, chat.summaryUntil, chat.chapters.length, streaming, summarizing, settings.autoSummary]);

  const summarizeNow = () => {
    const batch = planSummary(chat, settings, true);
    if (!batch) return alert(`원문 유지분(${settings.contextMessages}개)보다 쌓인 메시지가 적어서 요약할 게 없어요.`);
    runSummary(batch);
  };

  const send = () => {
    if (streaming) return;
    const text = input.trim();
    let history = chat.messages;
    if (text) {
      const userMsg: Message = { id: uid(), role: 'user', variants: [text], index: 0, createdAt: Date.now() };
      history = [...history, userMsg];
      setMessages(() => history);
      setInput('');
    }
    // 입력이 비어 있으면 AI가 이야기를 이어서 진행
    generate(history, { kind: 'new' });
  };

  const regenerate = () => {
    const last = chat.messages.at(-1);
    if (streaming || !last || last.role !== 'assistant') return;
    generate(chat.messages.slice(0, -1), { kind: 'variant', messageId: last.id });
  };

  const swipe = (m: Message, dir: -1 | 1) => {
    const isLast = chat.messages.at(-1)?.id === m.id;
    if (dir === 1 && m.index === m.variants.length - 1) {
      if (isLast) regenerate();
      return;
    }
    setMessages((ms) =>
      ms.map((x) => (x.id === m.id ? { ...x, index: Math.max(0, Math.min(x.variants.length - 1, x.index + dir)) } : x)),
    );
  };

  const saveEdit = (m: Message) => {
    setMessages((ms) =>
      ms.map((x) => (x.id === m.id ? { ...x, variants: x.variants.map((v, i) => (i === x.index ? editText : v)) } : x)),
    );
    setEditingId(null);
  };

  const deleteMsg = (m: Message) => {
    if (!confirm('이 메시지를 삭제할까요?')) return;
    setMessages((ms) => ms.filter((x) => x.id !== m.id));
  };

  const preview = showPrompt ? buildPrompt(character, chat, chat.messages, settings) : [];
  const pendingCount = unsummarized(chat).length;
  const sentCount = historyToSend(chat, chat.messages, settings).length;
  const summarizedCount = chat.messages.length - pendingCount;
  const untilNext = Math.max(0, settings.contextMessages + settings.summaryBatch - pendingCount);
  const mem = memoryStats(chat);
  const visible = chat.messages.slice(-shown);
  const hiddenCount = chat.messages.length - visible.length;
  const loreHits = findLoreHits(character, chat.messages, settings.loreScanDepth);
  const lastId = chat.messages.at(-1)?.id;

  return (
    <div className="chat">
      <header className="chat-header">
        <div className="chat-header-title">
          {character.avatar && <img src={character.avatar} alt="" />}
          <strong>{character.name}</strong>
          <span className="muted small">{chat.title}</span>
        </div>
        <div className="row">
          {summarizing && <span className="badge">요약 중…</span>}
          {lastUsage && (
            <span
              className="badge dim"
              title={`입력 ${lastUsage.prompt} · 캐시 적중 ${lastUsage.cached} · 캐시 저장 ${lastUsage.cacheWrite} · 출력 ${lastUsage.completion}`}
            >
              입력 {lastUsage.prompt.toLocaleString()}
              {lastUsage.prompt > 0 && ` (캐시 ${Math.round((lastUsage.cached / lastUsage.prompt) * 100)}%)`} · 출력{' '}
              {lastUsage.completion.toLocaleString()}
              {lastUsage.cost !== undefined && ` · $${lastUsage.cost.toFixed(4)}`}
            </span>
          )}
          {loreHits.length > 0 && <span className="badge" title={loreHits.map((e) => e.keys.join(', ')).join(' / ')}>키워드북 {loreHits.length}</span>}
          <button className={showNotes ? 'active' : ''} onClick={() => setShowNotes((v) => !v)}>
            유저노트 · 요약
          </button>
          <button onClick={() => setShowPrompt(true)}>프롬프트 보기</button>
        </div>
      </header>

      {showNotes && (
        <div className="notes">
          <label>
            유저노트 <span className="muted small">— 매 턴 최근 대화 바로 뒤에 들어가서 가장 강하게 반영돼요</span>
            <textarea
              rows={4}
              value={chat.userNote}
              onChange={(e) => updateChat(chat.id, (c) => ({ ...c, userNote: e.target.value }))}
              placeholder="예: 서술은 3인칭, 한 번에 3~5문단. {{user}}의 대사는 쓰지 말 것."
            />
          </label>
          <label>
            <span className="row spread">
              <span>
                현재 상태{' '}
                <span className="muted small">
                  — 요약됨 {summarizedCount}개 · 원문 전송 {sentCount}개
                  {settings.autoSummary ? ` · 다음 자동 요약까지 ${untilNext}개` : ' · 자동 요약 꺼짐'}
                </span>
              </span>
              <span className="row">
                <button className="small-btn" onClick={() => setShowMemory(true)}>
                  장기 기억 (챕터 {mem.chapters} · 아크 {mem.arcs})
                </button>
                <button className="small-btn" onClick={summarizeNow} disabled={summarizing || streaming}>지금 요약</button>
                <button
                  className="small-btn"
                  disabled={summarizing}
                  onClick={() =>
                    confirm('현재 상태·챕터·아크를 모두 지우고 처음부터 다시 요약할까요?') &&
                    updateChat(chat.id, (c) => ({ ...c, summary: '', summaryUntil: 0, chapters: [], arcs: [] }))
                  }
                >
                  초기화
                </button>
              </span>
            </span>
            {summaryError && <span className="error small">요약 실패: {summaryError} (다음 메시지 후 다시 시도)</span>}
            <textarea
              rows={4}
              value={chat.summary}
              onChange={(e) => updateChat(chat.id, (c) => ({ ...c, summary: e.target.value }))}
              placeholder="인물과 관계, 약속·복선·미해결, 현재 상황 (요약할 때마다 자동 갱신)"
            />
          </label>
        </div>
      )}

      <div className="messages">
        {hiddenCount > 0 && (
          <button className="load-more" onClick={() => setShown((n) => n + 80)}>
            이전 메시지 {hiddenCount.toLocaleString()}개 중 80개 더 보기
          </button>
        )}
        {visible.map((m) => {
          const isStreamingVariant = streamTarget?.kind === 'variant' && streamTarget.messageId === m.id;
          return (
            <div key={m.id} className={`msg ${m.role}`}>
              <div className="msg-name">{m.role === 'assistant' ? character.name : settings.persona.name || '나'}</div>
              {editingId === m.id ? (
                <div className="edit-box">
                  <textarea rows={6} value={editText} onChange={(e) => setEditText(e.target.value)} />
                  <div className="row">
                    <button className="primary" onClick={() => saveEdit(m)}>저장</button>
                    <button onClick={() => setEditingId(null)}>취소</button>
                  </div>
                </div>
              ) : (
                <div
                  className="bubble"
                  dangerouslySetInnerHTML={{ __html: renderRP(isStreamingVariant ? streamText || '…' : textOf(m)) }}
                />
              )}
              {!streaming && editingId !== m.id && (
                <div className="msg-actions">
                  {m.role === 'assistant' && (m.variants.length > 1 || m.id === lastId) && (
                    <>
                      <button className="icon small" onClick={() => swipe(m, -1)} disabled={m.index === 0}>‹</button>
                      <span className="muted small">{m.index + 1}/{m.variants.length}</span>
                      <button className="icon small" onClick={() => swipe(m, 1)} title={m.id === lastId ? '다음 / 새로 생성' : '다음'}>›</button>
                    </>
                  )}
                  {m.role === 'assistant' && m.id === lastId && (
                    <button className="icon small" onClick={regenerate} title="재생성">↻</button>
                  )}
                  <button className="icon small" title="수정" onClick={() => { setEditingId(m.id); setEditText(textOf(m)); }}>✎</button>
                  <button className="icon small" title="삭제" onClick={() => deleteMsg(m)}>✕</button>
                </div>
              )}
            </div>
          );
        })}
        {streaming && streamTarget?.kind === 'new' && (
          <div className="msg assistant">
            <div className="msg-name">{character.name}</div>
            <div className="bubble" dangerouslySetInnerHTML={{ __html: renderRP(streamText || '…') }} />
          </div>
        )}
        {error && <div className="error">{error}</div>}
        <div ref={bottomRef} />
      </div>

      <div className="composer">
        <textarea
          rows={3}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            // 한글 조합 중 Enter는 무시 (안 그러면 마지막 글자가 두 번 전송됨)
            if (!isTouch && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
          placeholder={isTouch ? '메시지 입력 (빈 칸으로 전송하면 AI가 이어서 진행)' : '메시지 입력 (Enter 전송, Shift+Enter 줄바꿈, 빈 칸으로 전송하면 AI가 이어서 진행)'}
        />
        {streaming ? (
          <button className="danger" onClick={() => abortRef.current?.abort()}>중단</button>
        ) : (
          <button className="primary" onClick={send}>전송</button>
        )}
      </div>

      {showMemory && (
        <MemoryModal chat={chat} settings={settings} updateChat={updateChat} onClose={() => setShowMemory(false)} />
      )}

      {showPrompt && (
        <div className="modal" onClick={() => setShowPrompt(false)}>
          <div className="modal-body" onClick={(e) => e.stopPropagation()}>
            <div className="row spread">
              <strong>다음 턴에 보낼 프롬프트</strong>
              <span className="muted small">
                약 {roughTokens(preview).toLocaleString()} 토큰 · 메시지 {preview.length}개 ·{' '}
                {needsExplicitCache(settings.model) ? `🔖 캐시 지점 직접 지정 (${settings.cacheTtl})` : '자동 캐싱 모델'}
              </span>
              <button onClick={() => setShowPrompt(false)}>닫기</button>
            </div>
            <div className="prompt-list">
              {preview.map((p, i) => (
                <div key={i} className={`prompt-item ${p.role}`}>
                  <div className="muted small">{p.role}</div>
                  {typeof p.content === 'string' ? (
                    <pre>{p.content}</pre>
                  ) : (
                    p.content.map((part, j) => (
                      <div key={j}>
                        <pre>{part.text}</pre>
                        {part.cache_control && <div className="cache-mark">🔖 여기까지 캐시</div>}
                      </div>
                    ))
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
