export interface Persona {
  name: string;
  description: string;
}

export interface Settings {
  apiKey: string;
  model: string;
  temperature: number;
  maxTokens: number;
  /** 매 턴 원문 그대로 보내는 최근 메시지 개수 (자동 요약을 켜면 최소 이만큼은 항상 원문 유지) */
  contextMessages: number;
  /** 자동 요약 메모리 */
  autoSummary: boolean;
  /** 원문 유지분을 넘어 요약 안 된 메시지가 이만큼 쌓이면 한꺼번에 요약 (클수록 캐시가 오래 유지됨) */
  summaryBatch: number;
  /** 요약에 쓸 모델 (비우면 대화 모델과 같음) */
  summaryModel: string;
  /** '현재 상태' 요약 최대 길이 (글자) */
  summaryMaxChars: number;
  /** 챕터 하나의 최대 길이 (글자) */
  chapterMaxChars: number;
  /** 챕터 전체가 이 글자 수를 넘으면 오래된 챕터들을 '아크'로 압축 */
  chapterBudgetChars: number;
  /** min_p 샘플링 (0이면 보내지 않음). 소형 롤플레이 모델에서 엉뚱한 단어를 줄인다 */
  minP: number;
  /** 반복 페널티 (1이면 보내지 않음) */
  repetitionPenalty: number;
  /** 모델 컨텍스트 한도(토큰). 0이면 제한 없음. 넘으면 오래된 원문부터 잘라서 보낸다 */
  contextLimit: number;
  /** 추론(thinking) 모델 설정 */
  reasoning: 'default' | 'off' | 'low' | 'medium' | 'high';
  /** Claude 계열 캐시 유지 시간 */
  cacheTtl: '5m' | '1h';
  /** 키워드북이 키워드를 찾을 최근 메시지 범위 */
  loreScanDepth: number;
  persona: Persona;
  /** 새 대화방을 만들 때 기본으로 들어가는 유저노트 */
  defaultUserNote: string;
  /** 모든 캐릭터에 공통으로 붙는 시스템 지시 (문체·서술 규칙 등) */
  globalSystemPrompt: string;
}

/** 키워드북 항목: 최근 대화에 키워드가 나오면 content가 프롬프트에 들어간다 */
export interface LoreEntry {
  id: string;
  /** 편집 화면에서만 보이는 이름 (프롬프트에는 안 들어감) */
  title?: string;
  keys: string[];
  content: string;
  enabled: boolean;
}

export interface Character {
  id: string;
  name: string;
  avatar?: string;
  /** 캐릭터 설정(프롬프트) */
  description: string;
  firstMessage: string;
  lorebook: LoreEntry[];
  createdAt: number;
}

export interface Message {
  id: string;
  role: 'user' | 'assistant';
  /** 재생성으로 만들어진 답변 후보들. 사용자 메시지는 1개 */
  variants: string[];
  index: number;
  createdAt: number;
}

export interface Chat {
  id: string;
  characterId: string;
  title: string;
  userNote: string;
  /** 현재 상태 요약: 인물·관계·복선·현재 상황 (자동 갱신, 직접 고쳐도 됨) */
  summary: string;
  /** 지난 이야기: 요약할 때마다 한 챕터씩 뒤에 추가됨 */
  chapters: MemoryBlock[];
  /** 먼 과거: 챕터가 너무 많아지면 오래된 챕터들을 묶어 압축한 것 */
  arcs: MemoryBlock[];
  /** 이 시각(createdAt) 이하의 메시지는 요약에 반영됨 */
  summaryUntil: number;
  messages: Message[];
  createdAt: number;
  updatedAt: number;
}

export interface MemoryBlock {
  id: string;
  text: string;
}

export interface ContentPart {
  type: 'text';
  text: string;
  cache_control?: { type: 'ephemeral'; ttl?: '1h' };
}

export interface ApiMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ContentPart[];
}

export interface Usage {
  prompt: number;
  cached: number;
  cacheWrite: number;
  completion: number;
  cost?: number;
}

export const textOf = (m: Message) => m.variants[m.index] ?? '';

export const uid = () =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export const DEFAULT_SETTINGS: Settings = {
  apiKey: '',
  model: '',
  temperature: 0.9,
  maxTokens: 4000,
  contextMessages: 80,
  autoSummary: true,
  summaryBatch: 40,
  summaryModel: '',
  summaryMaxChars: 3000,
  chapterMaxChars: 800,
  chapterBudgetChars: 40000,
  reasoning: 'default',
  minP: 0,
  repetitionPenalty: 1,
  contextLimit: 0,
  cacheTtl: '5m',
  loreScanDepth: 4,
  persona: { name: '', description: '' },
  defaultUserNote: '',
  globalSystemPrompt:
    '- 캐릭터 설정에 적힌 세계관과 인물의 말투·성격을 끝까지 일관되게 유지한다.\n' +
    '- {{user}}의 행동이나 대사를 대신 정하지 않는다.\n' +
    '- 앞서 나온 사건과 복선을 기억하고 자연스럽게 이어 간다.\n' +
    '- 서술 형식은 캐릭터 설정에 적힌 형식을 따른다.',
};

export interface ModelPreset {
  id: string;
  label: string;
  note: string;
  values: Partial<Settings>;
}

/** 모델별 권장 설정. 요약용 모델은 건드리지 않는다 */
export const MODEL_PRESETS: ModelPreset[] = [
  {
    id: 'deepseek-long',
    label: 'DeepSeek V4.1 Flash — 장기 대화(1000턴+)',
    note: '컨텍스트 100만 토큰, 자동 캐싱. 원문을 넉넉히 보내고 챕터 기억도 크게 쓴다.',
    values: {
      model: 'deepseek/deepseek-v4.1-flash-1017',
      temperature: 0.9,
      maxTokens: 4000,
      contextMessages: 80,
      summaryBatch: 40,
      summaryMaxChars: 3000,
      chapterMaxChars: 800,
      chapterBudgetChars: 40000,
      minP: 0,
      repetitionPenalty: 1,
      contextLimit: 0,
    },
  },
  {
    id: 'unslopnemo',
    label: 'UnslopNemo 12B — 롤플레이 특화 소형 모델',
    note:
      '컨텍스트 3만 2천 토큰이라 원문·기억을 작게 잡고, 넘치면 오래된 원문부터 자른다. 요약은 12B에게 어려우니 요약용 모델은 DeepSeek 등 큰 모델을 권장.',
    values: {
      model: 'thedrummer/unslopnemo-12b',
      temperature: 1.0,
      minP: 0.1,
      repetitionPenalty: 1.05,
      maxTokens: 700,
      contextMessages: 20,
      summaryBatch: 10,
      summaryMaxChars: 1500,
      chapterMaxChars: 500,
      chapterBudgetChars: 6000,
      contextLimit: 30000,
      reasoning: 'default',
    },
  },
  {
    id: 'qwen25-72b',
    label: 'Qwen2.5 72B Instruct — 한국어 지원 범용 모델',
    note:
      '컨텍스트 3만 2천 토큰이라 원문·기억을 작게 잡고, 넘치면 오래된 원문부터 자른다. Qwen 권장값(temperature 0.7, 반복 페널티 1.05)을 롤플레이용으로 조금 올렸다. 한국어 문장에 한자가 섞이면 temperature를 낮춰 볼 것.',
    values: {
      model: 'qwen/qwen-2.5-72b-instruct',
      temperature: 0.8,
      minP: 0.05,
      repetitionPenalty: 1.05,
      maxTokens: 1000,
      contextMessages: 24,
      summaryBatch: 12,
      summaryMaxChars: 2000,
      chapterMaxChars: 600,
      chapterBudgetChars: 8000,
      contextLimit: 28000,
      reasoning: 'default',
    },
  },
];
