import { describe, expect, it } from 'vitest';
import { emptyConfig, serializeConfig, type AppConfig, type Sprint } from './appConfig';
import {
  extractConfig,
  finalizeSprint,
  mergeSprints,
  outsidePeriod,
  parseSprintDates,
  reconstructSprints,
} from './recovery';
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
    task({
      sprint: 1,
      points: 5,
      assignees: ['ana'],
      completedAt: '2026-11-12T12:00:00',
      dueAt: '2026-11-15T12:00:00',
      percentComplete: 100,
    }),
    task({
      sprint: 1,
      points: 3,
      assignees: ['bob'],
      completedAt: '2026-11-14T12:00:00',
      dueAt: '2026-11-15T12:00:00',
      percentComplete: 100,
    }),
    // Sprint 2: ativa (hoje = 2026-11-20), com tarefa aberta
    task({ sprint: 2, points: 8, assignees: ['ana'], dueAt: '2026-11-29T12:00:00' }),
    task({
      sprint: 2,
      points: 2,
      completedAt: '2026-11-18T12:00:00',
      dueAt: '2026-11-29T12:00:00',
      percentComplete: 100,
    }),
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

describe('parseSprintDates', () => {
  it('lê o texto como a equipe escreve', () => {
    const { dates, errors } = parseSprintDates(
      'Sprint 1: 16/11 a 27/11\nSprint 2: 30/11 a 11/12\nSprint 3: 14/12 a 18/12',
      '2026-12-17',
    );
    expect(errors).toEqual([]);
    expect([...dates]).toEqual([
      [1, { start: '2026-11-16', end: '2026-11-27' }],
      [2, { start: '2026-11-30', end: '2026-12-11' }],
      [3, { start: '2026-12-14', end: '2026-12-18' }],
    ]);
  });

  it('aceita outros formatos e a virada do ano', () => {
    const { dates } = parseSprintDates(
      'sprint 4 - 21/12 até 08/01\nSPRINT 5: 2027-01-11 – 2027-01-22\nSprint 6: 25/01/2027 a 05/02/27',
      '2026-12-17',
    );
    expect(dates.get(4)).toEqual({ start: '2026-12-21', end: '2027-01-08' });
    expect(dates.get(5)).toEqual({ start: '2027-01-11', end: '2027-01-22' });
    expect(dates.get(6)).toEqual({ start: '2027-01-25', end: '2027-02-05' });
  });

  it('aponta as linhas que não entendeu', () => {
    const { dates, errors } = parseSprintDates(
      'Sprint 1: 16/11 a 27/11\nsprint dois amanhã\nSprint 3: 31/02 a 05/03',
      '2026-12-17',
    );
    expect(dates.size).toBe(1);
    expect(errors).toHaveLength(2);
  });
});

describe('reconstrução com as datas informadas', () => {
  // O caso real: sprints 1 e 2 encerradas, 3 em andamento (hoje = 17/12/2026)
  const cards = [
    task({ sprint: 1, points: 5, assignees: ['ana'], completedAt: '2026-11-20T12:00:00', percentComplete: 100 }),
    task({ sprint: 1, points: 3, assignees: ['bob'], completedAt: '2026-11-26T12:00:00', percentComplete: 100 }),
    task({
      sprint: 2,
      points: 8,
      assignees: ['ana'],
      completedAt: '2026-12-10T12:00:00',
      dueAt: '2026-12-11T12:00:00',
      percentComplete: 100,
    }),
    task({ sprint: 2, points: 2, assignees: ['bob'], completedAt: '2026-11-10T12:00:00', percentComplete: 100 }),
    task({ sprint: 3, points: 5, assignees: ['ana'], dueAt: '2026-12-18T12:00:00' }),
    task({
      sprint: 3,
      points: 3,
      assignees: ['bob'],
      completedAt: '2026-12-15T12:00:00',
      dueAt: '2026-12-18T12:00:00',
      percentComplete: 100,
    }),
  ];
  const { dates } = parseSprintDates(
    'Sprint 1: 16/11 a 27/11\nSprint 2: 30/11 a 11/12\nSprint 3: 14/12 a 18/12',
    '2026-12-17',
  );

  it('usa as datas exatas e o status pelo calendário', () => {
    const s = reconstructSprints(cards, emptyConfig(), '2026-12-17', dates);
    expect(s.map((x) => [x.id, x.start, x.end, x.status])).toEqual([
      [1, '2026-11-16', '2026-11-27', 'closed'],
      [2, '2026-11-30', '2026-12-11', 'closed'],
      [3, '2026-12-14', '2026-12-18', 'active'],
    ]);
  });

  it('encerradas: entregue pelas tarefas e comprometido desconhecido', () => {
    const [s1, s2, s3] = reconstructSprints(cards, emptyConfig(), '2026-12-17', dates);
    expect(s1.result).toMatchObject({ delivered: 8, perPerson: { ana: 5, bob: 3 } });
    expect(s1.committedEstimated).toBe(true);
    expect(s1.committed).toBeUndefined();
    expect(s2.result?.delivered).toBe(10);
    expect(s3.committed).toBe(8);
    expect(s3.committedEstimated).toBeUndefined();
    expect(s3.result).toBeUndefined();
  });

  it('confere tarefas concluídas fora do período', () => {
    const [s1, s2] = reconstructSprints(cards, emptyConfig(), '2026-12-17', dates);
    expect(outsidePeriod(s1, cards)).toBe(0);
    expect(outsidePeriod(s2, cards)).toBe(1); // concluída em 10/11, antes da sprint 2 começar
  });

  it('comprometido informado à mão vale; mudar o status recalcula', () => {
    const [s1] = reconstructSprints(cards, emptyConfig(), '2026-12-17', dates);
    const informed = finalizeSprint({ ...s1, committed: 13, committedEstimated: false }, cards);
    expect(informed.committed).toBe(13);
    expect(informed.result?.committed).toBe(13);
    expect(informed.committedEstimated).toBe(false);
    const reopened = finalizeSprint({ ...s1, status: 'active' }, cards);
    expect(reopened.result).toBeUndefined();
    expect(reopened.committed).toBe(8);
  });

  it('sprint informada sem nenhuma tarefa também é criada', () => {
    const extra = parseSprintDates('Sprint 9: 05/01 a 16/01', '2026-12-17').dates;
    const s = reconstructSprints([], emptyConfig(), '2026-12-17', extra);
    expect(s).toMatchObject([{ id: 9, start: '2027-01-05', end: '2027-01-16', status: 'planned' }]);
  });
});
