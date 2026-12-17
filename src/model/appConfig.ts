// Configuração do app (sprints, capacidade da equipe, sessão de poker).
// Fica em JSON na descrição de uma tarefa especial do plano, marcada como concluída
// para não poluir o quadro do Planner.

export const CONFIG_TASK_TITLE = '⚙ Config Sprints (não apague)';
/** Cópia diária da configuração, num bucket diferente, para sobreviver se a original sumir. */
export const CONFIG_BACKUP_TITLE = '⚙ Config Sprints – cópia de segurança (não apague)';
/** Título dado às configurações extras quando a pessoa escolhe qual manter. */
export const CONFIG_DUPLICATE_TITLE = '⚙ Config Sprints – duplicada (pode apagar)';

export type SprintStatus = 'planned' | 'active' | 'closed';

export interface SprintResult {
  committed: number;
  delivered: number;
  perPerson: Record<string, number>; // userId -> pontos entregues
  completedTasks: number;
  totalTasks: number;
}

export interface Sprint {
  id: number;
  name: string;
  start: string; // AAAA-MM-DD
  end: string; // AAAA-MM-DD (inclusive)
  goal: string;
  status: SprintStatus;
  absences: Record<string, number>; // userId -> dias úteis de ausência
  committed?: number; // pontos no início da sprint
  result?: SprintResult; // gravado ao encerrar
  /** Recriada pela recuperação a partir das tarefas. */
  reconstructed?: boolean;
  /**
   * Comprometido desconhecido (sprint encerrada reconstruída: as tarefas não concluídas já tinham saído dela).
   * `false` quando alguém informou o valor à mão. Telas e relatórios não usam o comprometido quando é `true`.
   */
  committedEstimated?: boolean;
}

export interface MemberConfig {
  capacity: number; // pontos por sprint de 2 semanas (10 dias úteis)
  active: boolean;
}

export interface AppConfig {
  version: 1;
  sprints: Sprint[];
  members: Record<string, MemberConfig>;
  defaultCapacity: number;
  pokerTaskId?: string;
  /** Nomes dos rótulos do plano (category14 → "CFIIOPP"), copiados do Planner para os relatórios. */
  labels?: Record<string, string>;
  /** Rótulos que indicam a área demandante (marcados na aba Equipe). */
  areaLabels?: string[];
}

export function emptyConfig(): AppConfig {
  return { version: 1, sprints: [], members: {}, defaultCapacity: 8 };
}

export type ConfigStatus = 'ok' | 'empty' | 'corrupt';

/**
 * Lê a configuração da descrição da tarefa.
 * - `empty`: descrição sem JSON (tarefa recém-criada ou apagada à mão);
 * - `corrupt`: há texto de configuração, mas o JSON não pode ser lido. Nunca gravar por cima.
 */
export function readConfig(description: string | null | undefined): { config: AppConfig; status: ConfigStatus } {
  const base = emptyConfig();
  const text = description ?? '';
  const start = text.indexOf('{');
  if (start < 0) return { config: base, status: text.trim() ? 'corrupt' : 'empty' };
  try {
    const raw = JSON.parse(text.slice(start)) as Partial<AppConfig>;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { config: base, status: 'corrupt' };
    return {
      config: {
        ...base,
        ...raw,
        version: 1,
        sprints: Array.isArray(raw.sprints) ? raw.sprints : [],
        members: raw.members && typeof raw.members === 'object' ? raw.members : {},
      },
      status: 'ok',
    };
  } catch {
    return { config: base, status: 'corrupt' };
  }
}

export function parseConfig(description: string): AppConfig {
  return readConfig(description).config;
}

/** Quanto de informação a configuração tem: serve para escolher entre cópias. */
export function richness(config: AppConfig): number {
  return config.sprints.length * 1000 + Object.keys(config.members).length;
}

/** Título sem emoji, acento, caixa e espaços extras, para reconhecer a tarefa mesmo se o Planner mexer no texto. */
export function normalizeTitle(title: string | null | undefined): string {
  return (title ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export type ConfigKind = 'config' | 'backup' | 'duplicate';

export function configKind(title: string | null | undefined): ConfigKind | null {
  const t = normalizeTitle(title);
  if (!t.includes('config sprints')) return null;
  if (t.includes('copia de seguranca')) return 'backup';
  if (t.includes('duplicada')) return 'duplicate';
  return 'config';
}

export function serializeBackup(config: AppConfig, day: string): string {
  return `Cópia de segurança automática do CID Scrum (${day}). Não edite à mão.\n` + JSON.stringify(config);
}

/** Dia (AAAA-MM-DD) gravado no cabeçalho de uma cópia de segurança. */
export function backupDay(description: string | null | undefined): string | null {
  return /\((\d{4}-\d{2}-\d{2})\)/.exec(description ?? '')?.[1] ?? null;
}

export function serializeConfig(config: AppConfig): string {
  return 'Configuração usada pelo app de sprints. Não edite à mão.\n' + JSON.stringify(config);
}

export function memberConfig(config: AppConfig, userId: string): MemberConfig {
  return config.members[userId] ?? { capacity: config.defaultCapacity, active: true };
}

export function nextSprintId(config: AppConfig): number {
  return config.sprints.reduce((max, s) => Math.max(max, s.id), 0) + 1;
}

/** Só os rótulos que têm nome, sem espaços nas pontas, em ordem (category1, category2…). */
export function labelNames(categoryDescriptions: Record<string, string | null | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(categoryDescriptions)
      .map(([code, name]) => [code, (name ?? '').trim()] as const)
      .filter(([, name]) => name)
      .sort(([a], [b]) => Number(a.replace(/\D/g, '')) - Number(b.replace(/\D/g, ''))),
  );
}

export function sameLabels(a: Record<string, string> | undefined, b: Record<string, string> | undefined): boolean {
  return JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});
}
