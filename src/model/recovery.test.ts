import { describe, expect, it } from 'vitest';
import { emptyConfig, serializeConfig, type AppConfig, type Sprint } from './appConfig';
import { extractConfig, mergeSprints, reconstructSprints } from './recovery';
import type { Task } from './task';

const sprint = (id: number, status: Sprint['status'], start: string, end: string): Sprint => ({
  id,
  name: `Sprint ${id}`,
  start,
  end,
  goal: '',
  status,
  absences: {},
});

const backup: AppConfig = {
  ...emptyConfig(),
  sprints: [sprint(1, 'closed', '2026-11-02', '2026-11-15'), sprint(2, 'active', '2026-11-16', '2026-11-29')],
  members: { ana: { capacity: 10, active: true } },
};
const description = serializeConfig(backup);

function task(p: Partial<Task>): Task {
  return {
    id: Math.random().toString(36),
    title: 't',
    bucketId: 'b',
    assignees: [],
    percentComplete: 0,
    createdAt: '2026-10-01T12:00:00Z',
    completedAt: null,
    dueAt: null,
    orderHint: '',
    description: '',
    etag: '',
    detailsEtag: '',
    ...p,
  };
}

describe('extractConfig', () => {
  it('aceita o JSON da configuração e a descrição inteira', () => {
    expect(extractConfig(JSON.stringify(backup))).toMatchObject({ config: { sprints: [{ id: 1 }, { id: 2 }] } });
    expect(extractConfig(description)).toMatchObject({ source: 'texto colado' });
  });

  it('acha a configuração no tarefas.json do primeiro fluxo', () => {
    const arquivo = {
      geradoEm: '2026-12-10T10:00:00Z',
      tarefas: [
        { id: 'a', title: 'CID1 Tarefa', description: '[pts:5] [sprint:2]\n{"sprints":"não é config"}' },
        { id: 'c', title: '⚙ Config Sprints (não apague)', description },
      ],
    };
    const r = extractConfig(JSON.stringify(arquivo));
    expect('config' in r && r.config.sprints).toHaveLength(2);
  });

  it('acha a configuração no descricoes.json e no situacao.json com config', () => {
    const descricoes = [
      { id: 'a', description: '[pts:5] [sprint:2]' },
      { id: 'c', description },
    ];
    expect(extractConfig(JSON.stringify(descricoes))).toMatchObject({ source: 'lista de descrições' });
    expect(extractConfig(JSON.stringify({ tarefas: [], config: description }))).toMatchObject({
      source: 'arquivo do Power Automate (config)',
    });
  });

  it('com várias cópias, fica com a que tem mais dados', () => {
    const vazia = serializeConfig(emptyConfig());
    const arquivo = {
      tarefas: [
        { id: 'nova', title: '⚙ Config Sprints (não apague)', description: vazia },
        { id: 'copia', title: '⚙ Config Sprints – cópia de segurança (não apague)', description },
      ],
    };
    const r = extractConfig(JSON.stringify(arquivo));
    expect('config' in r && r.config.sprints).toHaveLength(2);
  });

  it('explica quando não acha nada', () => {
    expect(extractConfig('')).toHaveProperty('error');
    expect(extractConfig('{"tarefas":[]}')).toHaveProperty('error');
    expect(extractConfig('qualquer texto')).toHaveProperty('error');
  });
});

describe('reconstructSprints', () => {
  const tarefas = [
    // Sprint 1: encerrada, tudo concluído, data de conclusão = fim da sprint
    task({ sprint: 1, points: 5, assignees: ['ana'], completedAt: '2026-11-12T12:00:00', dueAt: '2026-11-15T12:00:00', percentComplete: 100 }),
    task({ sprint: 1, points: 3, assignees: ['bob'], completedAt: '2026-11-14T12:00:00', dueAt: '2026-11-15T12:00:00', percentComplete: 100 }),
    // Sprint 2: ativa (hoje = 2026-11-20), com tarefa aberta
    task({ sprint: 2, points: 8, assignees: ['ana'], dueAt: '2026-11-29T12:00:00' }),
    task({ sprint: 2, points: 2, completedAt: '2026-11-18T12:00:00', dueAt: '2026-11-29T12:00:00', percentComplete: 100 }),
    // Sprint 3: planejada, sem data de conclusão nas tarefas
    task({ sprint: 3, points: 5 }),
    task({ points: 13 }),
  ];

  it('recria datas, status e resultados a partir das tarefas', () => {
    const s = reconstructSprints(tarefas, emptyConfig(), '2026-11-20');
    expect(s.map((x) => [x.id, x.status, x.start, x.end])).toEqual([
      [1, 'closed', '2026-11-02', '2026-11-15'],
      [2, 'active', '2026-11-16', '2026-11-29'],
      [3, 'planned', '2026-11-30', '2026-12-13'],
    ]);
    expect(s[0].result).toMatchObject({ delivered: 8, perPerson: { ana: 5, bob: 3 }, completedTasks: 2 });
    expect(s[1].committed).toBe(10);
    expect(s.every((x) => x.reconstructed)).toBe(true);
  });

  it('só recria as sprints que faltam e respeita a ativa do backup', () => {
    const s = reconstructSprints(tarefas, backup, '2026-11-20');
    expect(s.map((x) => x.id)).toEqual([3]);
    expect(s[0].status).toBe('planned');
    const merged = mergeSprints(backup, s);
    expect(merged.sprints.map((x) => x.id)).toEqual([1, 2, 3]);
    expect(merged.members).toEqual(backup.members);
  });
});
