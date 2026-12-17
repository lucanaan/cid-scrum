import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  ConflictError,
  type TaskPatch,
  type GraphUser,
  type PlannerApi,
  type PlannerBucket,
  type PlannerPlan,
} from './graph/types';
import {
  backupDay,
  CONFIG_BACKUP_TITLE,
  CONFIG_DUPLICATE_TITLE,
  CONFIG_TASK_TITLE,
  configKind,
  emptyConfig,
  labelNames,
  sameLabels,
  parseConfig,
  readConfig,
  richness,
  serializeBackup,
  serializeConfig,
  type AppConfig,
  type ConfigKind,
  type ConfigStatus,
  type Sprint,
} from './model/appConfig';
import { pushHistory } from './model/configHistory';
import { parseTags, updateTags, type Tags } from './model/tags';
import { tasksToLoad } from './model/loading';
import { dateKey, dueForSprintEnd, sameDay } from './model/metrics';
import { STATUS_PERCENT, toTask, type Status, type Task } from './model/task';

interface State {
  plan: PlannerPlan | null;
  buckets: PlannerBucket[];
  tasks: Task[];
  config: AppConfig;
  configTaskId: string | null;
  users: Record<string, GraphUser>;
  /** Descrições (pontos e sprint) ainda chegando em segundo plano. */
  detailsProgress: { done: number; total: number } | null;
  /**
   * ok: configuração lida normalmente; missing: o plano não tem tarefa de configuração;
   * corrupt: existe, mas não dá para ler; suspicious: está vazia, mas as tarefas têm [sprint:N].
   * Nos três últimos casos o app abre a recuperação em vez de seguir como se não houvesse sprints.
   */
  configStatus: 'ok' | 'missing' | 'corrupt' | 'suspicious';
  /** Outras tarefas de configuração encontradas além da que está em uso. */
  duplicateConfigIds: string[];
  /** Tarefas cuja descrição (pontos e sprint) não pôde ser lida neste carregamento. */
  detailsFailed: number;
  loading: boolean;
  error: string | null;
}

export interface ConfigCandidate {
  id: string;
  title: string;
  kind: ConfigKind;
  createdAt: string;
  status: ConfigStatus;
  config: AppConfig;
  /** É a configuração que o app está usando. */
  current: boolean;
}

interface Store extends State {
  api: PlannerApi;
  me: GraphUser;
  /** Pessoas da equipe: com capacidade configurada ou responsáveis por alguma tarefa. */
  memberIds: string[];
  /** Todas as pessoas conhecidas (inclusive inativas), em ordem fixa; define a cor de cada uma. */
  allMemberIds: string[];
  openPlan(plan: PlannerPlan): Promise<void>;
  closePlan(): void;
  refresh(): Promise<void>;
  setTags(taskId: string, patch: Partial<Tags>): Promise<void>;
  /** Altera as tags a partir do valor atual no Planner (para não perder votos de outras pessoas). */
  mutateTags(taskId: string, fn: (current: Tags) => Partial<Tags>): Promise<void>;
  setTagsMany(taskIds: string[], patch: Partial<Tags>): Promise<void>;
  /**
   * Põe tarefas numa sprint (ou devolve ao backlog com `undefined`). Na sprint, a data de conclusão
   * vira a data final dela; de volta ao backlog, a data é apagada se ainda for a da sprint antiga.
   */
  moveToSprint(taskIds: string[], target: Sprint | undefined): Promise<void>;
  setStatus(taskId: string, status: Status): Promise<void>;
  /** Troca os responsáveis da tarefa por uma única pessoa (ou nenhuma). */
  setAssignee(taskId: string, userId: string | null): Promise<void>;
  updateConfig(fn: (c: AppConfig) => AppConfig): Promise<AppConfig>;
  /** Lê a descrição atual de uma tarefa (usado pelo poker) e atualiza o estado local. */
  reloadTask(taskId: string): Promise<Task | undefined>;
  reloadConfig(): Promise<AppConfig>;
  /** Tarefas de configuração do plano (oficial, cópias de segurança e duplicadas), com o que cada uma contém. */
  findConfigCandidates(): Promise<ConfigCandidate[]>;
  /** Grava esta configuração como a oficial do plano (cria a tarefa se faltar) e recarrega tudo. */
  restoreConfig(config: AppConfig): Promise<void>;
  /** Renomeia as outras tarefas de configuração como duplicadas, para o app sempre usar `keepId`. */
  markDuplicates(keepId: string): Promise<void>;
  /** Lê todas as tarefas do plano com descrição, inclusive concluídas antigas (para reconstruir sprints). */
  scanAllTasks(onProgress: (done: number, total: number) => void): Promise<{ tasks: Task[]; failed: number }>;
  userName(id: string): string;
  clearError(): void;
}

const Ctx = createContext<Store | null>(null);

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error('useStore fora do StoreProvider');
  return s;
}

const PLAN_KEY = 'planner-sprints-plan';

export function rememberedPlanId(): string | null {
  try {
    return localStorage.getItem(PLAN_KEY);
  } catch {
    return null;
  }
}

const initial: State = {
  plan: null,
  buckets: [],
  tasks: [],
  config: emptyConfig(),
  configTaskId: null,
  users: {},
  detailsProgress: null,
  configStatus: 'ok',
  duplicateConfigIds: [],
  detailsFailed: 0,
  loading: false,
  error: null,
};

/** Repete leitura + gravação quando outra pessoa alterou a tarefa no meio do caminho. */
async function withRetry<T>(fn: () => Promise<T>, attempts = 4): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (!(e instanceof ConflictError) || i >= attempts - 1) throw e;
      await new Promise((r) => setTimeout(r, 300 + Math.random() * 500));
    }
  }
}

export function StoreProvider({ api, me, children }: { api: PlannerApi; me: GraphUser; children: ReactNode }) {
  const [state, setState] = useState<State>(initial);
  const tasksRef = useRef(state.tasks);
  tasksRef.current = state.tasks;
  const configRef = useRef(state.config);
  configRef.current = state.config;
  const planIdRef = useRef(state.plan?.id);
  planIdRef.current = state.plan?.id;

  const fail = useCallback((e: unknown) => {
    setState((s) => ({ ...s, loading: false, error: e instanceof Error ? e.message : String(e) }));
  }, []);

  // Cada carregamento tem um número; resultados de um carregamento antigo (troca de plano) são ignorados.
  const loadSeq = useRef(0);
  // Cópia de segurança diária da configuração no Planner (ver maybeBackup).
  const backupRef = useRef<{ taskId: string | null; day: string | null; configBucketId: string | null }>({
    taskId: null,
    day: null,
    configBucketId: null,
  });
  const planRef = useRef(state.plan);
  planRef.current = state.plan;
  const bucketsRef = useRef(state.buckets);
  bucketsRef.current = state.buckets;

  const load = useCallback(
    async (plan: PlannerPlan) => {
      const seq = ++loadSeq.current;
      const current = () => seq === loadSeq.current;
      setState((s) => ({ ...s, plan, loading: true, error: null, detailsProgress: null }));
      try {
        const [buckets, raw] = await Promise.all([api.listBuckets(plan.id), api.listTasks(plan.id)]);
        // Nunca cria a configuração sozinho: se ela não aparecer (instabilidade, tarefa apagada,
        // outro plano), o app abre a recuperação em vez de começar do zero por cima das sprints.
        const candidates = raw.filter((t) => configKind(t.title) === 'config');
        let configTaskId: string | null = null;
        let config = emptyConfig();
        let configStatus: State['configStatus'] = 'missing';
        if (candidates.length) {
          const read = await Promise.all(
            candidates.map(async (t) => ({ t, r: readConfig((await api.getDetails(t.id)).description) })),
          );
          const usable = read
            .filter((x) => x.r.status !== 'corrupt')
            .sort(
              (a, b) =>
                richness(b.r.config) - richness(a.r.config) ||
                (a.t.createdDateTime ?? '').localeCompare(b.t.createdDateTime ?? ''),
            );
          if (usable.length) {
            configTaskId = usable[0].t.id;
            config = usable[0].r.config;
            configStatus = 'ok';
          } else {
            configTaskId = read[0].t.id;
            configStatus = 'corrupt';
          }
        }
        const configTask = raw.find((t) => t.id === configTaskId);
        backupRef.current = {
          taskId: raw.find((t) => configKind(t.title) === 'backup')?.id ?? null,
          day: null,
          configBucketId: configTask?.bucketId ?? null,
        };
        if (configStatus === 'ok') pushHistory(plan.id, config);
        if (!current()) return;

        // Só abertas e concluídas das sprints atuais; as descrições chegam depois.
        const selected = tasksToLoad(
          raw.filter((t) => !configKind(t.title)),
          config,
        );
        const tasks = selected.map((t) => toTask({ ...t, details: { description: '', etag: '' } }));
        try {
          localStorage.setItem(PLAN_KEY, plan.id);
        } catch {
          /* ignora */
        }
        setState({
          plan,
          buckets,
          tasks,
          config,
          configTaskId,
          users: {},
          detailsProgress: tasks.length ? { done: 0, total: tasks.length } : null,
          configStatus,
          duplicateConfigIds: candidates.map((t) => t.id).filter((id) => id !== configTaskId),
          detailsFailed: 0,
          loading: false,
          error: null,
        });

        // Copia os nomes dos rótulos do plano para a configuração, que os relatórios do Power BI leem.
        // Só grava quando mudaram, e uma falha aqui nunca atrapalha o app.
        if (configStatus === 'ok' && configTaskId) {
          const id = configTaskId;
          api
            .getPlanDetails(plan.id)
            .then(async (d) => {
              const names = labelNames(d.categoryDescriptions);
              if (sameLabels(names, config.labels)) return;
              const saved = await withRetry(async () => {
                const cur = await api.getDetails(id);
                const read = readConfig(cur.description);
                if (read.status !== 'ok') return null;
                if (sameLabels(names, read.config.labels)) return read.config;
                const next = { ...read.config, labels: names };
                await api.updateDescription(id, cur.etag, serializeConfig(next));
                return next;
              });
              if (saved && current()) setState((s) => ({ ...s, config: saved }));
            })
            .catch(() => undefined);
        }

        const ids = new Set<string>(Object.keys(config.members));
        tasks.forEach((t) => t.assignees.forEach((a) => ids.add(a)));
        ids.add(me.id);
        api
          .getUsers([...ids])
          .then(
            (list) => current() && setState((s) => ({ ...s, users: Object.fromEntries(list.map((u) => [u.id, u])) })),
          )
          .catch(fail);

        const { failed } = await api.loadDetails(
          tasks.map((t) => t.id),
          (loaded, done, total) => {
            if (!current()) return;
            const apply = (t: Task) => {
              const d = loaded.get(t.id);
              // Não sobrescreve uma tarefa que a pessoa já editou enquanto carregava.
              return d && !t.detailsEtag ? toTask({ ...rawOf(t), details: d }) : t;
            };
            tasksRef.current = tasksRef.current.map(apply);
            setState((s) => ({ ...s, tasks: s.tasks.map(apply), detailsProgress: { done, total } }));
          },
        );
        if (!current()) return;
        // Configuração sem sprints num plano cujas tarefas têm [sprint:N]: foi perdida, não é um plano novo.
        const lost =
          configStatus === 'ok' && config.sprints.length === 0 && tasksRef.current.some((t) => t.sprint !== undefined);
        setState((s) => ({
          ...s,
          detailsProgress: null,
          detailsFailed: failed.length,
          configStatus: lost ? 'suspicious' : s.configStatus,
        }));
      } catch (e) {
        if (current()) fail(e);
      }
    },
    [api, me.id, fail],
  );

  // Atualiza também a referência na hora: gravações seguidas (descrição, depois rótulo)
  // precisam ver a versão mais nova da tarefa antes do próximo render.
  const replaceTask = (task: Task) => {
    tasksRef.current = tasksRef.current.map((t) => (t.id === task.id ? task : t));
    setState((s) => ({ ...s, tasks: s.tasks.map((t) => (t.id === task.id ? task : t)) }));
  };

  const reloadTask = useCallback(
    async (taskId: string) => {
      const details = await api.getDetails(taskId);
      const base = tasksRef.current.find((t) => t.id === taskId);
      if (!base) return undefined;
      const updated = toTask({ ...rawOf(base), details });
      replaceTask(updated);
      return updated;
    },
    [api],
  );

  const writeDescription = useCallback(
    async (taskId: string, fn: (desc: string) => string) => {
      await withRetry(async () => {
        const current = await api.getDetails(taskId);
        const next = fn(current.description);
        const details =
          next === current.description ? current : await api.updateDescription(taskId, current.etag, next);
        const base = tasksRef.current.find((t) => t.id === taskId);
        if (base) replaceTask(toTask({ ...rawOf(base), details }));
      });
    },
    [api],
  );

  const mutateTags = useCallback(
    (taskId: string, fn: (current: Tags) => Partial<Tags>) =>
      writeDescription(taskId, (d) => updateTags(d, fn(parseTags(d).tags))).catch((e) => {
        fail(e);
        throw e;
      }),
    [writeDescription, fail],
  );

  const setTags = useCallback((taskId: string, patch: Partial<Tags>) => mutateTags(taskId, () => patch), [mutateTags]);

  const setTagsMany = useCallback(
    async (taskIds: string[], patch: Partial<Tags>) => {
      // Poucas por vez, para não esbarrar no limite de requisições da Graph.
      for (let i = 0; i < taskIds.length; i += 4) {
        await Promise.all(taskIds.slice(i, i + 4).map((id) => writeDescription(id, (d) => updateTags(d, patch))));
      }
    },
    [writeDescription],
  );

  const patchTask = useCallback(
    async (taskId: string, patch: TaskPatch) => {
      const task = tasksRef.current.find((t) => t.id === taskId);
      if (!task) return;
      try {
        const raw = await api.updateTask(taskId, task.etag, patch);
        replaceTask(toTask({ ...raw, details: { description: task.description, etag: task.detailsEtag } }));
      } catch (e) {
        fail(
          e instanceof ConflictError ? new Error('A tarefa mudou no Planner. Clique em Atualizar e tente de novo.') : e,
        );
      }
    },
    [api, fail],
  );

  const moveToSprint = useCallback(
    async (taskIds: string[], target: Sprint | undefined) => {
      const move = async (id: string) => {
        const before = tasksRef.current.find((t) => t.id === id);
        const oldSprint = configRef.current.sprints.find((s) => s.id === before?.sprint);
        await writeDescription(id, (d) => updateTags(d, { sprint: target?.id }));
        if (target) {
          await patchTask(id, { dueDateTime: dueForSprintEnd(target.end) });
        } else if (oldSprint && sameDay(before?.dueAt, oldSprint.end)) {
          await patchTask(id, { dueDateTime: null });
        }
      };
      try {
        for (let i = 0; i < taskIds.length; i += 4) await Promise.all(taskIds.slice(i, i + 4).map(move));
      } catch (e) {
        fail(e);
        throw e;
      }
    },
    [writeDescription, patchTask, fail],
  );

  const setStatus = useCallback(
    (taskId: string, status: Status) => patchTask(taskId, { percentComplete: STATUS_PERCENT[status] }),
    [patchTask],
  );

  const setAssignee = useCallback(
    (taskId: string, userId: string | null) => {
      const task = tasksRef.current.find((t) => t.id === taskId);
      if (!task) return Promise.resolve();
      const assignments: TaskPatch['assignments'] = {};
      for (const a of task.assignees) if (a !== userId) assignments[a] = null;
      if (userId && !task.assignees.includes(userId)) {
        assignments[userId] = { '@odata.type': '#microsoft.graph.plannerAssignment', orderHint: ' !' };
      }
      return patchTask(taskId, { assignments });
    },
    [patchTask],
  );

  const reloadConfig = useCallback(async () => {
    if (!state.configTaskId) return state.config;
    const d = await api.getDetails(state.configTaskId);
    const config = parseConfig(d.description);
    setState((s) => ({ ...s, config }));
    return config;
  }, [api, state.configTaskId, state.config]);

  /** Cria uma tarefa concluída (fica escondida em "Tarefas concluídas") com esta descrição. */
  const createHiddenTask = useCallback(
    async (bucketId: string, title: string, description: string) => {
      const plan = planRef.current!;
      const created = await api.createTask(plan.id, bucketId, title);
      const details = await api.getDetails(created.id);
      await api.updateDescription(created.id, details.etag, description);
      await api.updateTask(created.id, created['@odata.etag'], { percentComplete: 100 });
      return created.id;
    },
    [api],
  );

  /**
   * No primeiro salvamento de cada dia, copia a configuração de antes da mudança para a tarefa de
   * cópia de segurança, num bucket diferente do da configuração. Nunca troca uma cópia por uma
   * configuração vazia. Falhas aqui não atrapalham o que a pessoa estava fazendo.
   */
  const maybeBackup = useCallback(
    async (previous: AppConfig) => {
      const today = dateKey(new Date());
      const b = backupRef.current;
      if (richness(previous) === 0 || b.day === today || !planRef.current) return;
      const text = serializeBackup(previous, today);
      if (b.taskId) {
        const d = await api.getDetails(b.taskId);
        if (backupDay(d.description) !== today) await api.updateDescription(b.taskId, d.etag, text);
      } else {
        const buckets = bucketsRef.current;
        const bucket = [...buckets].reverse().find((x) => x.id !== b.configBucketId) ?? buckets[buckets.length - 1];
        if (!bucket) return;
        b.taskId = await createHiddenTask(bucket.id, CONFIG_BACKUP_TITLE, text);
      }
      b.day = today;
    },
    [api, createHiddenTask],
  );

  const updateConfig = useCallback(
    async (fn: (c: AppConfig) => AppConfig) => {
      const id = state.configTaskId;
      try {
        if (!id || state.configStatus === 'missing') {
          throw new Error(
            'A configuração das sprints não foi encontrada. Use "Recuperar configuração" antes de continuar.',
          );
        }
        if (state.configStatus === 'corrupt') {
          throw new Error(
            'A configuração das sprints está danificada. Use "Recuperar configuração" antes de continuar.',
          );
        }
        let previous = emptyConfig();
        const next = await withRetry(async () => {
          const current = await api.getDetails(id);
          const read = readConfig(current.description);
          // Nunca grava por cima de uma configuração que não conseguiu ler.
          if (read.status === 'corrupt') {
            setState((s) => ({ ...s, configStatus: 'corrupt' }));
            throw new Error(
              'A configuração das sprints no Planner está danificada. Use "Recuperar configuração" antes de continuar.',
            );
          }
          previous = read.config;
          const updated = fn(read.config);
          await api.updateDescription(id, current.etag, serializeConfig(updated));
          return updated;
        });
        if (planRef.current) {
          pushHistory(planRef.current.id, previous);
          pushHistory(planRef.current.id, next);
        }
        setState((s) => ({ ...s, config: next }));
        await maybeBackup(previous).catch(() => undefined);
        return next;
      } catch (e) {
        fail(e);
        throw e;
      }
    },
    [api, state.configTaskId, state.configStatus, fail, maybeBackup],
  );

  const findConfigCandidates = useCallback(async () => {
    const plan = planRef.current;
    if (!plan) return [];
    const raw = await api.listTasks(plan.id);
    const found = raw.filter((t) => configKind(t.title));
    const list = await Promise.all(
      found.map(async (t): Promise<ConfigCandidate> => {
        const r = readConfig((await api.getDetails(t.id)).description);
        return {
          id: t.id,
          title: t.title,
          kind: configKind(t.title)!,
          createdAt: t.createdDateTime,
          status: r.status,
          config: r.config,
          current: t.id === state.configTaskId,
        };
      }),
    );
    return list.sort((a, b) => richness(b.config) - richness(a.config));
  }, [api, state.configTaskId]);

  const restoreConfig = useCallback(
    async (config: AppConfig) => {
      const plan = planRef.current;
      if (!plan) return;
      try {
        let id = state.configTaskId;
        if (id && state.configStatus === 'corrupt') {
          // Preserva o texto danificado para consulta: a tarefa vira "duplicada" e a configuração vai para uma nova.
          const t = (await api.listTasks(plan.id)).find((x) => x.id === id);
          if (t) await api.updateTask(t.id, t['@odata.etag'], { title: CONFIG_DUPLICATE_TITLE });
          id = null;
        }
        if (id) {
          await withRetry(async () => {
            const d = await api.getDetails(id!);
            // Guarda o que estava lá antes, se tinha dados, para dar para voltar atrás.
            pushHistory(plan.id, readConfig(d.description).config);
            await api.updateDescription(id!, d.etag, serializeConfig(config));
          });
        } else {
          const bucket = bucketsRef.current[0];
          if (!bucket) throw new Error('O plano não tem nenhum bucket. Crie um no Planner primeiro.');
          id = await createHiddenTask(bucket.id, CONFIG_TASK_TITLE, serializeConfig(config));
        }
        pushHistory(plan.id, config);
        await load(plan);
      } catch (e) {
        fail(e);
        throw e;
      }
    },
    [api, state.configTaskId, state.configStatus, createHiddenTask, load, fail],
  );

  const markDuplicates = useCallback(
    async (keepId: string) => {
      const plan = planRef.current;
      if (!plan) return;
      try {
        const raw = await api.listTasks(plan.id);
        for (const t of raw.filter((x) => configKind(x.title) === 'config' && x.id !== keepId)) {
          await withRetry(async () => {
            await api.updateTask(t.id, t['@odata.etag'], { title: CONFIG_DUPLICATE_TITLE });
          });
        }
        await load(plan);
      } catch (e) {
        fail(e);
        throw e;
      }
    },
    [api, load, fail],
  );

  const scanAllTasks = useCallback(
    async (onProgress: (done: number, total: number) => void) => {
      const plan = planRef.current;
      if (!plan) return { tasks: [], failed: 0 };
      const raw = (await api.listTasks(plan.id)).filter((t) => !configKind(t.title));
      const details = new Map<string, { description: string; etag: string }>();
      onProgress(0, raw.length);
      const { failed } = await api.loadDetails(
        raw.map((t) => t.id),
        (loaded, done, total) => {
          loaded.forEach((d, id) => details.set(id, d));
          onProgress(done, total);
        },
      );
      const tasks = raw.map((t) => toTask({ ...t, details: details.get(t.id) ?? { description: '', etag: '' } }));
      return { tasks, failed: failed.length };
    },
    [api],
  );

  const store = useMemo<Store>(() => {
    const ids = new Set<string>(Object.keys(state.config.members));
    state.tasks.forEach((t) => t.assignees.forEach((a) => ids.add(a)));
    const allMemberIds = [...ids].sort((a, b) =>
      (state.users[a]?.displayName ?? a).localeCompare(state.users[b]?.displayName ?? b),
    );
    const memberIds = allMemberIds.filter((id) => state.config.members[id]?.active !== false);
    return {
      ...state,
      api,
      me,
      memberIds,
      allMemberIds,
      openPlan: load,
      closePlan: () => {
        loadSeq.current++;
        try {
          localStorage.removeItem(PLAN_KEY);
        } catch {
          /* ignora */
        }
        setState(initial);
      },
      refresh: async () => {
        if (state.plan) await load(state.plan);
      },
      setTags,
      mutateTags,
      setTagsMany,
      moveToSprint,
      setStatus,
      setAssignee,
      updateConfig,
      reloadTask,
      reloadConfig,
      findConfigCandidates,
      restoreConfig,
      markDuplicates,
      scanAllTasks,
      userName: (id: string) => (id === '' ? 'Sem responsável' : (state.users[id]?.displayName ?? 'Carregando…')),
      clearError: () => setState((s) => ({ ...s, error: null })),
    };
  }, [
    state,
    api,
    me,
    load,
    setTags,
    mutateTags,
    setTagsMany,
    moveToSprint,
    setStatus,
    setAssignee,
    updateConfig,
    reloadTask,
    reloadConfig,
    findConfigCandidates,
    restoreConfig,
    markDuplicates,
    scanAllTasks,
  ]);

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

/** Reconstrói o formato da Graph a partir da Task para reaplicar toTask com novos detalhes. */
function rawOf(t: Task) {
  return {
    id: t.id,
    planId: '',
    bucketId: t.bucketId,
    title: t.title,
    percentComplete: t.percentComplete,
    createdDateTime: t.createdAt,
    completedDateTime: t.completedAt,
    dueDateTime: t.dueAt,
    orderHint: t.orderHint,
    assignments: Object.fromEntries(t.assignees.map((a) => [a, {}])),
    '@odata.etag': t.etag,
  };
}
