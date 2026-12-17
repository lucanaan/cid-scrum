// Recuperação da configuração do CID Scrum: achar a configuração dentro de um backup
// e reconstruir sprints a partir das tags [sprint:N] e das datas das tarefas.
import { configKind, readConfig, richness, type AppConfig, type Sprint, type SprintStatus } from './appConfig';
import { addDays, computeResult, dateKey, sumPoints } from './metrics';
import type { Task } from './task';

export interface FoundConfig {
  config: AppConfig;
  /** De onde a configuração saiu, para mostrar na prévia. */
  source: string;
}

/** Lê uma descrição e só aceita se for de fato uma configuração (tem a lista de sprints). */
function asConfig(description: unknown): AppConfig | null {
  if (typeof description !== 'string' || !description.includes('"sprints"')) return null;
  const { config, status } = readConfig(description);
  return status === 'ok' ? config : null;
}

/**
 * Acha a configuração em qualquer formato de backup que a usuária possa ter:
 * o JSON da configuração, a descrição inteira, o tarefas.json / situacao.json do Power Automate
 * (lista de tarefas ou propriedade `config`) ou o descricoes.json (lista de {id, description}).
 * Se houver mais de uma, devolve a que tem mais dados.
 */
export function extractConfig(text: string): FoundConfig | { error: string } {
  const clean = text.replace(/^\uFEFF/, '').trim();
  if (!clean) return { error: 'Cole o conteúdo do backup ou escolha um arquivo.' };

  let data: unknown;
  try {
    data = JSON.parse(clean);
  } catch {
    // Não é JSON puro: pode ser a descrição copiada da tarefa ("Configuração usada... {json}").
    const config = asConfig(clean);
    return config
      ? { config, source: 'texto colado' }
      : { error: 'Não encontrei uma configuração do CID Scrum nesse conteúdo.' };
  }

  const found: FoundConfig[] = [];
  const fromTasks = (list: unknown[], source: string) => {
    for (const item of list) {
      if (!item || typeof item !== 'object') continue;
      const t = item as { title?: string; description?: unknown };
      // Tarefas com título (tarefas.json): só as de configuração. Sem título (descricoes.json): qualquer uma.
      if (t.title !== undefined && !configKind(t.title)) continue;
      const config = asConfig(t.description);
      if (config) found.push({ config, source: t.title ? `${source}: ${t.title}` : source });
    }
  };

  if (Array.isArray(data)) {
    fromTasks(data, 'lista de descrições');
  } else if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(obj.sprints)) {
      const config = asConfig(JSON.stringify(obj));
      if (config) found.push({ config, source: 'JSON da configuração' });
    }
    if (obj.config !== undefined) {
      const config = asConfig(typeof obj.config === 'string' ? obj.config : JSON.stringify(obj.config));
      if (config) found.push({ config, source: 'arquivo do Power Automate (config)' });
    }
    if (Array.isArray(obj.tarefas)) fromTasks(obj.tarefas, 'arquivo do Power Automate');
    if (Array.isArray(obj.value)) fromTasks(obj.value, 'resposta da Graph');
  }

  if (!found.length) return { error: 'Não encontrei uma configuração do CID Scrum nesse conteúdo.' };
  return found.reduce((best, f) => (richness(f.config) > richness(best.config) ? f : best));
}

/** Valor mais frequente; empate fica com o maior. */
function mode(values: string[]): string | undefined {
  const counts = new Map<string, number>();
  values.forEach((v) => counts.set(v, (counts.get(v) ?? 0) + 1));
  let best: string | undefined;
  for (const [v, c] of counts) {
    if (best === undefined || c > counts.get(best)! || (c === counts.get(best)! && v > best)) best = v;
  }
  return best;
}

export interface SprintDates {
  start: string; // AAAA-MM-DD
  end: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "16/11", "16/11/26", "16/11/2026" ou "2026-11-16" → AAAA-MM-DD. Sem ano, usa o mais próximo de hoje. */
function toDateKey(text: string, today: string): string | null {
  let y: number | undefined;
  let m: number;
  let d: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (iso) {
    [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  } else {
    const br = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?$/.exec(text);
    if (!br) return null;
    [d, m] = [Number(br[1]), Number(br[2])];
    if (br[3]) y = br[3].length === 2 ? 2000 + Number(br[3]) : Number(br[3]);
  }
  if (y === undefined) {
    y = Number(today.slice(0, 4));
    const key = `${y}-${pad(m)}-${pad(d)}`;
    if (key > addDays(today, 180)) y -= 1;
    else if (key < addDays(today, -185)) y += 1;
  }
  const key = `${y}-${pad(m)}-${pad(d)}`;
  return dateKey(new Date(y, m - 1, d)) === key ? key : null; // descarta 31/02 etc.
}

/**
 * Lê as datas das sprints coladas pela pessoa, uma por linha, como "Sprint 1: 16/11 a 27/11".
 * Aceita "a", "até", "-" ou "–" entre as datas, com ou sem ano.
 */
export function parseSprintDates(
  text: string,
  today: string = dateKey(new Date()),
): { dates: Map<number, SprintDates>; errors: string[] } {
  const dates = new Map<number, SprintDates>();
  const errors: string[] = [];
  const date = String.raw`(\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)`;
  const re = new RegExp(String.raw`sprint\D*?(\d+)\D*?` + date + String.raw`\s*(?:a|até|ate|-|–|—)\s*` + date, 'i');
  for (const line of text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)) {
    const m = re.exec(line);
    const start = m && toDateKey(m[2], today);
    let end = m && toDateKey(m[3], today);
    if (!m || !start || !end) {
      errors.push(`Não entendi a linha: "${line}"`);
      continue;
    }
    // "21/12 a 08/01" sem ano: o fim fica no ano seguinte.
    const endHasYear = /^\d{4}-/.test(m[3]) || /^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(m[3]);
    if (end < start && !endHasYear) end = `${Number(end.slice(0, 4)) + 1}${end.slice(4)}`;
    if (end < start) {
      errors.push(`O fim vem antes do início: "${line}"`);
      continue;
    }
    dates.set(Number(m[1]), { start, end });
  }
  return { dates, errors };
}

/** Status pelo calendário: já terminou → encerrada; contém hoje → ativa; ainda não começou → planejada. */
export function statusByDates(start: string, end: string, today: string): SprintStatus {
  if (end < today) return 'closed';
  if (start > today) return 'planned';
  return 'active';
}

/**
 * Recalcula o que depende do status. Encerrada: resultado (entregue e por pessoa) pelas tarefas concluídas,
 * e comprometido desconhecido, a não ser que alguém o tenha informado. Ativa ou planejada: comprometido = escopo atual.
 */
export function finalizeSprint(sprint: Sprint, tasks: Task[]): Sprint {
  const list = tasks.filter((t) => t.sprint === sprint.id);
  const next: Sprint = { ...sprint };
  delete next.result;
  if (next.status === 'closed') {
    const informed = sprint.committedEstimated === false && sprint.committed !== undefined;
    if (!informed) delete next.committed;
    next.committedEstimated = !informed;
    next.result = computeResult(list, next);
  } else {
    next.committed = sumPoints(list);
    delete next.committedEstimated;
  }
  return next;
}

/** Tarefas da sprint concluídas fora do período dela (3 dias de folga depois do fim). Ajuda a conferir as datas. */
export function outsidePeriod(sprint: Sprint, tasks: Task[]): number {
  const limit = addDays(sprint.end, 3);
  return tasks.filter((t) => {
    if (t.sprint !== sprint.id || !t.completedAt) return false;
    const day = dateKey(t.completedAt);
    return day < sprint.start || day > limit;
  }).length;
}

/**
 * Recria as sprints que aparecem nas tarefas ([sprint:N]), ou nas datas informadas, e faltam na configuração.
 * - datas: as informadas pela pessoa; senão, o fim é a data de conclusão mais comum das tarefas (o app grava
 *   o fim da sprint nela) ou o último dia com tarefa concluída, e o início fica até 13 dias antes, sem invadir
 *   a sprint anterior; sem nenhuma data, começa no dia seguinte ao fim da anterior;
 * - status pelo calendário; se nenhuma contém hoje, a mais recente já iniciada e com tarefa aberta fica ativa;
 * - encerradas ganham resultado calculado pelas tarefas e comprometido desconhecido (ver finalizeSprint).
 */
export function reconstructSprints(
  tasks: Task[],
  existing: AppConfig,
  today: string = dateKey(new Date()),
  informed: Map<number, SprintDates> = new Map(),
): Sprint[] {
  const known = new Set(existing.sprints.map((s) => s.id));
  const tagged = tasks.map((t) => t.sprint).filter((id): id is number => id !== undefined);
  const ids = [...new Set([...tagged, ...informed.keys()])].filter((id) => !known.has(id)).sort((a, b) => a - b);

  const endFromTasks = (list: Task[]) =>
    mode(list.filter((t) => t.dueAt).map((t) => dateKey(t.dueAt!))) ??
    list
      .filter((t) => t.completedAt)
      .map((t) => dateKey(t.completedAt!))
      .sort()
      .pop();

  const ends = new Map<number, string>(existing.sprints.map((s) => [s.id, s.end]));
  const previousEnd = (id: number) => [...ends.entries()].filter(([k]) => k < id).sort((a, b) => b[0] - a[0])[0]?.[1];

  const drafts: Sprint[] = ids.map((id) => {
    const list = tasks.filter((t) => t.sprint === id);
    let { start, end } = informed.get(id) ?? { start: '', end: '' };
    if (!start) {
      const prev = previousEnd(id);
      const fromTasks = endFromTasks(list);
      if (fromTasks) {
        end = fromTasks;
        start = addDays(end, -13);
        if (prev && start <= prev) start = addDays(prev, 1);
      } else {
        start = prev ? addDays(prev, 1) : today;
        end = addDays(start, 13);
      }
    }
    ends.set(id, end);
    return {
      id,
      name: `Sprint ${id}`,
      start,
      end,
      goal: '',
      status: statusByDates(start, end, today),
      absences: {},
      reconstructed: true,
    };
  });

  // Uma só ativa: a da configuração, se já houver; senão a do calendário ou, no intervalo entre sprints,
  // a mais recente já iniciada que ainda tem tarefas abertas.
  const hasActive = existing.sprints.some((s) => s.status === 'active');
  if (hasActive) {
    drafts.forEach((d) => d.status === 'active' && (d.status = 'planned'));
  } else if (!drafts.some((d) => d.status === 'active')) {
    const late = [...drafts]
      .reverse()
      .find((d) => d.start <= today && tasks.some((t) => t.sprint === d.id && !t.completedAt));
    if (late) late.status = 'active';
  }

  return drafts.map((d) => finalizeSprint(d, tasks));
}

/** Junta à configuração as sprints que ela ainda não tem. */
export function mergeSprints(config: AppConfig, extra: Sprint[]): AppConfig {
  const known = new Set(config.sprints.map((s) => s.id));
  const sprints = [...config.sprints, ...extra.filter((s) => !known.has(s.id))].sort(
    (a, b) => a.start.localeCompare(b.start) || a.id - b.id,
  );
  return { ...config, sprints };
}
