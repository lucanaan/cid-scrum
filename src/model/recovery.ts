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

/**
 * Recria as sprints que aparecem nas tarefas ([sprint:N]) e faltam na configuração.
 * - fim: a data de conclusão mais comum das tarefas (o app grava o fim da sprint nela);
 *   sem isso, o último dia em que alguma foi concluída; início = fim − 13 dias;
 *   sem nenhuma data, começa no dia seguinte ao fim da sprint anterior;
 * - status: a sprint com tarefas abertas que contém hoje (ou a primeira com abertas) é a ativa,
 *   se a configuração ainda não tiver uma; outras com abertas e fim futuro ficam planejadas; o resto, encerradas;
 * - encerradas ganham resultado calculado (entregue e por pessoa); o comprometido é estimado.
 */
export function reconstructSprints(tasks: Task[], existing: AppConfig, today: string = dateKey(new Date())): Sprint[] {
  const known = new Set(existing.sprints.map((s) => s.id));
  const ids = [
    ...new Set(tasks.map((t) => t.sprint).filter((id): id is number => id !== undefined && !known.has(id))),
  ].sort((a, b) => a - b);

  // Fim pelas tarefas: data de conclusão mais comum; senão, o último dia com tarefa concluída.
  const endFromTasks = (list: Task[]) =>
    mode(list.filter((t) => t.dueAt).map((t) => dateKey(t.dueAt!))) ??
    list
      .filter((t) => t.completedAt)
      .map((t) => dateKey(t.completedAt!))
      .sort()
      .pop();

  const ends = new Map<number, string>(existing.sprints.map((s) => [s.id, s.end]));
  const drafts = ids.map((id) => {
    const list = tasks.filter((t) => t.sprint === id);
    let end = endFromTasks(list);
    let start: string;
    if (end) {
      start = addDays(end, -13);
    } else {
      // Sem nenhuma data nas tarefas: logo depois da sprint anterior (ou a partir de hoje).
      const previous = [...ends.entries()].filter(([k]) => k < id).sort((a, b) => b[0] - a[0])[0];
      start = previous ? addDays(previous[1], 1) : today;
      end = addDays(start, 13);
    }
    ends.set(id, end);
    return { id, list, start, end, open: list.some((t) => !t.completedAt) };
  });

  const hasActive = existing.sprints.some((s) => s.status === 'active');
  const withOpen = drafts.filter((d) => d.open);
  const activeId = hasActive
    ? undefined
    : (withOpen.find((d) => d.start <= today && today <= d.end) ?? withOpen[0])?.id;

  return drafts.map(({ id, list, start, end, open }) => {
    const status: SprintStatus = id === activeId ? 'active' : open && end >= today ? 'planned' : 'closed';
    const sprint: Sprint = {
      id,
      name: `Sprint ${id}`,
      start,
      end,
      goal: '',
      status,
      absences: {},
      committed: sumPoints(list),
      reconstructed: true,
    };
    if (status === 'closed') sprint.result = computeResult(list, sprint);
    return sprint;
  });
}

/** Junta à configuração as sprints que ela ainda não tem. */
export function mergeSprints(config: AppConfig, extra: Sprint[]): AppConfig {
  const known = new Set(config.sprints.map((s) => s.id));
  const sprints = [...config.sprints, ...extra.filter((s) => !known.has(s.id))].sort(
    (a, b) => a.start.localeCompare(b.start) || a.id - b.id,
  );
  return { ...config, sprints };
}
