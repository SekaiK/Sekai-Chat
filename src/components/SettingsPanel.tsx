import { useState } from 'react';
import { MODEL_PRESETS, type Character, type Chat, type Settings } from '../types';
import { exportBackup } from '../lib/storage';

interface Props {
  settings: Settings;
  onChange: (s: Settings) => void;
  data: { settings: Settings; characters: Character[]; chats: Chat[] };
  onImport: (d: { settings: Settings; characters: Character[]; chats: Chat[] }) => void;
}

export default function SettingsPanel({ settings: s, onChange, data, onImport }: Props) {
  const [showKey, setShowKey] = useState(false);
  const [presetId, setPresetId] = useState(MODEL_PRESETS[0].id);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => onChange({ ...s, [k]: v });

  const importFile = (file?: File) => {
    if (!file) return;
    file.text().then((t) => {
      try {
        const d = JSON.parse(t);
        if (!Array.isArray(d.characters) || !Array.isArray(d.chats)) throw new Error('형식이 맞지 않아요');
        if (confirm('현재 데이터를 백업 파일 내용으로 덮어씁니다. 계속할까요?')) onImport(d);
      } catch (e) {
        alert('불러오기 실패: ' + (e instanceof Error ? e.message : e));
      }
    });
  };

  return (
    <div className="editor">
      <h2>설정</h2>

      <div className="section">
        <h3>API</h3>
        <label>
          OpenRouter API 키 <span className="muted small">— 이 브라우저에만 저장돼요</span>
          <div className="row">
            <input
              className="grow"
              type={showKey ? 'text' : 'password'}
              value={s.apiKey}
              onChange={(e) => set('apiKey', e.target.value.trim())}
              placeholder="sk-or-..."
            />
            <button onClick={() => setShowKey((v) => !v)}>{showKey ? '숨기기' : '보기'}</button>
          </div>
        </label>
        <label>
          모델 ID{' '}
          <span className="muted small">
            — <a href="https://openrouter.ai/models" target="_blank" rel="noreferrer">openrouter.ai/models</a>에서 모델 이름 옆의 ID를 복사해 붙여넣기
          </span>
          <input value={s.model} onChange={(e) => set('model', e.target.value.trim())} placeholder="예: provider/model-name" />
        </label>
        <div className="preset-box">
          <div className="row">
            <select className="grow" value={presetId} onChange={(e) => setPresetId(e.target.value)}>
              {MODEL_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <button
              className="primary"
              onClick={() => {
                const p = MODEL_PRESETS.find((x) => x.id === presetId)!;
                if (confirm(`'${p.label}' 권장값으로 모델과 출력·기억 설정을 바꿀까요?\n(API 키, 페르소나, 공통 지시, 요약용 모델은 그대로예요)`))
                  onChange({ ...s, ...p.values });
              }}
            >
              프리셋 적용
            </button>
          </div>
          <span className="muted small">{MODEL_PRESETS.find((x) => x.id === presetId)?.note} 모델 ID는 OpenRouter 모델 페이지와 같은지 확인하세요.</span>
        </div>
        <label>
          추론(thinking){' '}
          <span className="muted small">— 추론 모델은 답하기 전에 생각하는 토큰도 출력 비용과 최대 출력 토큰에 포함돼요</span>
          <select value={s.reasoning} onChange={(e) => set('reasoning', e.target.value as Settings['reasoning'])}>
            <option value="default">모델 기본값</option>
            <option value="off">끄기 (지원하지 않는 모델은 오류)</option>
            <option value="low">낮음 — 빠르고 저렴</option>
            <option value="medium">보통</option>
            <option value="high">높음 — 복잡한 전개에 유리, 느림</option>
          </select>
        </label>
        <div className="grid3">
          <label>
            Temperature ({s.temperature})
            <input type="range" min={0} max={1.5} step={0.05} value={s.temperature} onChange={(e) => set('temperature', +e.target.value)} />
          </label>
          <label>
            최대 출력 토큰 (추론 포함)
            <input type="number" min={100} max={8000} value={s.maxTokens} onChange={(e) => set('maxTokens', +e.target.value)} />
          </label>
          <label>
            원문으로 유지할 최근 메시지 수
            <input type="number" min={4} max={400} value={s.contextMessages} onChange={(e) => set('contextMessages', +e.target.value)} />
          </label>
        </div>
        <div className="grid3">
          <label>
            min_p ({s.minP}) <span className="muted small">0이면 끔</span>
            <input type="range" min={0} max={0.3} step={0.01} value={s.minP} onChange={(e) => set('minP', +e.target.value)} />
          </label>
          <label>
            반복 페널티 ({s.repetitionPenalty}) <span className="muted small">1이면 끔</span>
            <input type="range" min={1} max={1.3} step={0.01} value={s.repetitionPenalty} onChange={(e) => set('repetitionPenalty', +e.target.value)} />
          </label>
          <label>
            컨텍스트 한도 (토큰) <span className="muted small">0이면 제한 없음</span>
            <input type="number" min={0} max={2000000} step={1000} value={s.contextLimit} onChange={(e) => set('contextLimit', +e.target.value)} />
          </label>
        </div>
        <p className="muted small">
          컨텍스트 한도를 정하면 프롬프트가 그보다 커질 때 오래된 원문부터 잘라서 보내요(요약·챕터 기억은 유지). 이 경우 앞부분이 매번 달라져 캐시는 덜 맞아요.
          min_p·반복 페널티는 지원하는 모델에서만 적용돼요.
        </p>
      </div>

      <div className="section">
        <h3>기억 · 비용</h3>
        <label className="inline">
          <input type="checkbox" checked={s.autoSummary} onChange={(e) => set('autoSummary', e.target.checked)} />
          자동 요약 메모리 사용
        </label>
        <div className="grid3">
          <label>
            요약 주기 (메시지)
            <input type="number" min={6} max={100} value={s.summaryBatch} onChange={(e) => set('summaryBatch', +e.target.value)} />
          </label>
          <label>
            현재 상태 최대 길이 (글자)
            <input type="number" min={500} max={8000} step={100} value={s.summaryMaxChars} onChange={(e) => set('summaryMaxChars', +e.target.value)} />
          </label>
          <label>
            챕터 하나 최대 길이 (글자)
            <input type="number" min={200} max={3000} step={100} value={s.chapterMaxChars} onChange={(e) => set('chapterMaxChars', +e.target.value)} />
          </label>
          <label>
            챕터 압축 기준 (전체 글자)
            <input type="number" min={5000} max={200000} step={5000} value={s.chapterBudgetChars} onChange={(e) => set('chapterBudgetChars', +e.target.value)} />
          </label>
          <label>
            Claude 캐시 유지 시간
            <select value={s.cacheTtl} onChange={(e) => set('cacheTtl', e.target.value as Settings['cacheTtl'])}>
              <option value="5m">5분 (기본)</option>
              <option value="1h">1시간 (저장 비용 더 큼)</option>
            </select>
          </label>
        </div>
        <label>
          요약용 모델 ID <span className="muted small">— 비우면 대화 모델 사용. 요약 품질이 곧 기억력이라 너무 싼 모델은 비추천</span>
          <input value={s.summaryModel} onChange={(e) => set('summaryModel', e.target.value.trim())} placeholder="(대화 모델과 같음)" />
        </label>
        <p className="muted small">
          원문 유지 {s.contextMessages}개 + 요약 주기 {s.summaryBatch}개 = 원문이 최대 {s.contextMessages + s.summaryBatch}개까지 쌓이면,
          오래된 {s.summaryBatch}개를 챕터 하나로 기록하고 현재 상태를 갱신해요. 챕터가 {s.chapterBudgetChars.toLocaleString()}자를 넘으면
          오래된 절반을 아크 하나로 압축해요. 주기가 길수록 캐시가 오래 유지되어 저렴하지만, 한 턴에 보내는 원문은 늘어나요.
          Claude는 마지막 요청 후 캐시 유지 시간이 지나면 캐시가 사라져요. 답장을 오래 고민하는 편이면 1시간이 유리할 수 있어요.
        </p>
      </div>

      <div className="section">
        <h3>내 페르소나</h3>
        <label>
          이름
          <input value={s.persona.name} onChange={(e) => set('persona', { ...s.persona, name: e.target.value })} />
        </label>
        <label>
          설정
          <textarea rows={4} value={s.persona.description} onChange={(e) => set('persona', { ...s.persona, description: e.target.value })} />
        </label>
      </div>

      <div className="section">
        <h3>공통 지시</h3>
        <label>
          모든 캐릭터에 붙는 시스템 프롬프트 <span className="muted small">— 문체, 서술 규칙 등</span>
          <textarea rows={7} value={s.globalSystemPrompt} onChange={(e) => set('globalSystemPrompt', e.target.value)} />
        </label>
        <label>
          새 대화방 기본 유저노트
          <textarea rows={3} value={s.defaultUserNote} onChange={(e) => set('defaultUserNote', e.target.value)} />
        </label>
        <label>
          키워드북 검색 범위 (최근 메시지 수)
          <input type="number" min={1} max={20} value={s.loreScanDepth} onChange={(e) => set('loreScanDepth', +e.target.value)} />
        </label>
      </div>

      <div className="section">
        <h3>백업</h3>
        <p className="muted small">데이터는 이 브라우저에만 저장돼요. 브라우저 데이터를 지우면 사라지니 가끔 내보내 두세요. (API 키는 백업에 포함되지 않아요)</p>
        <div className="row">
          <button onClick={() => exportBackup(data)}>백업 내보내기</button>
          <label className="file-btn">
            백업 불러오기
            <input type="file" accept="application/json" hidden onChange={(e) => importFile(e.target.files?.[0])} />
          </label>
        </div>
      </div>
    </div>
  );
}
