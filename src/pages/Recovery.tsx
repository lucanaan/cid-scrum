import { useMemo, useState } from 'react';
import { Modal } from '../components/Modal';
import { formatRange } from '../components/ui';
import { emptyConfig, richness, type AppConfig, type Sprint, type SprintStatus } from '../model/appConfig';
import { readHistory } from '../model/configHistory';
import { dateKey } from '../model/metrics';
import {
  extractConfig,
  finalizeSprint,
  mergeSprints,
  outsidePeriod,
  parseSprintDates,
  reconstructSprints,
  statusByDates,
} from '../model/recovery';
import type { Task } from '../model/task';
import { useStore, type ConfigCandidate } from '../store';

const STATUS: Record<SprintStatus, string> = { planned: 'Planejada', active: 'Ativa', closed: 'Encerrada' };

const when = (iso: string) => new Date(iso).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

/** Configuração escolhida como ponto de partida (do Planner, do navegador ou de um backup). */
interface Base {
  config: AppConfig;
  origin: string;
}

/**
 * Recupera a configuração das sprints: procura cópias no plano e no navegador, importa um backup
 * (por exemplo, um arquivo do Power Automate) e reconstrói o que faltar a partir das tarefas.
 * Nada é gravado sem a pessoa revisar e confirmar.
 */
export function Recovery({ onDismiss, onDone }: { onDismiss: () => void; onDone: (message: string) => void }) {
  const { plan, configStatus, config, restoreConfig } = useStore();
  const [base, setBase] = useState<Base | null>(null);
  const [extra, setExtra] = useState<Sprint[] | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);

  const start = base?.config ?? config;
  const final = useMemo(() => mergeSprints(start, extra ?? []), [start, extra]);
  const hasChanges = base !== null || (extra?.length ?? 0) > 0;

  const pick = (b: Base) => {
    setBase(b);
    setExtra(null); // a reconstrução depende do ponto de partida
  };

  const save = async () => {
    setSaving(true);
    try {
      await restoreConfig(final);
      onDone(`Configuração restaurada: ${final.sprints.length} sprints.`);
    } catch {
      // O erro já aparece na faixa vermelha do app.
    } finally {
      setSaving(false);
      setConfirming(false);
    }
  };

  return (
    <>
      <section className="card stack">
        <h2>Recuperar a configuração das sprints</h2>
        <p style={{ margin: 0 }}>
          Plano: <strong>{plan?.title}</strong>
        </p>
        <Intro status={configStatus} />
        <p className="faint" style={{ margin: 0 }}>
          Os pontos e a sprint de cada tarefa continuam gravados nas próprias tarefas. Nada é alterado até você revisar
          e confirmar no fim desta página.
        </p>
      </section>

      <SearchStep onPick={pick} />
      <ImportStep onPick={pick} />
      <RebuildStep base={start} extra={extra} setExtra={setExtra} />

      <section className="card stack">
        <h2>4. Revisar e restaurar</h2>
        {!hasChanges ? (
          <p className="muted" style={{ margin: 0 }}>
            Escolha uma configuração nos passos 1 ou 2, ou reconstrua as sprints no passo 3.
          </p>
        ) : (
          <>
            <p style={{ margin: 0 }}>
              Ponto de partida: <strong>{base?.origin ?? 'configuração atual'}</strong>
              {extra?.length ? ` + ${extra.length} sprint(s) reconstruída(s) pelas tarefas` : ''}.
            </p>
            <SprintTable sprints={final.sprints} reconstructed={new Set(extra?.map((s) => s.id))} />
            <p className="faint" style={{ margin: 0 }}>
              {Object.keys(final.members).length} pessoa(s) com capacidade definida.
              {Object.keys(final.members).length === 0 && ' Depois, ajuste as capacidades na aba Equipe.'}
            </p>
            <div className="row">
              <button className="primary" disabled={saving} onClick={() => setConfirming(true)}>
                Restaurar configuração
              </button>
              <button
                className="ghost"
                onClick={() => {
                  setBase(null);
                  setExtra(null);
                }}
              >
                Descartar
              </button>
            </div>
          </>
        )}
      </section>

      {configStatus === 'missing' && <StartFresh />}

      <div className="row">
        <button className="ghost" onClick={onDismiss}>
          {configStatus === 'ok' ? '← Voltar ao app' : 'Ver o app sem recuperar agora'}
        </button>
      </div>

      {confirming && (
        <Modal
          title="Restaurar configuração"
          onClose={() => setConfirming(false)}
          footer={
            <>
              <button className="ghost" onClick={() => setConfirming(false)}>
                Cancelar
              </button>
              <button className="primary" disabled={saving} onClick={save}>
                {saving ? 'Restaurando…' : 'Restaurar'}
              </button>
            </>
          }
        >
          <p>
            Isto substitui a configuração do plano <strong>{plan?.title}</strong>.
          </p>
          <p>
            Hoje: <strong>{config.sprints.length}</strong> sprint(s) → depois: <strong>{final.sprints.length}</strong>{' '}
            sprint(s).
          </p>
          <p className="faint">A configuração de agora fica guardada no histórico deste navegador (passo 1).</p>
        </Modal>
      )}
    </>
  );
}

function Intro({ status }: { status: ReturnType<typeof useStore>['configStatus'] }) {
  if (status === 'missing') {
    return (
      <p className="status-over" style={{ margin: 0 }}>
        ▲ Não encontrei a configuração do CID Scrum neste plano (a tarefa "⚙ Config Sprints"). Ela pode ter sido
        apagada, ou o Planner não a entregou por uma instabilidade. Nada foi criado nem alterado.
      </p>
    );
  }
  if (status === 'corrupt') {
    return (
      <p className="status-over" style={{ margin: 0 }}>
        ▲ A configuração existe, mas o texto dela está danificado e não pode ser lido. Para não perder nada, o app não
        grava por cima dela.
      </p>
    );
  }
  if (status === 'suspicious') {
    return (
      <p className="status-over" style={{ margin: 0 }}>
        ▲ A configuração deste plano está vazia, mas há tarefas marcadas com sprints ([sprint:N]). Parece que as sprints
        se perderam. Recupere antes de criar sprints novas.
      </p>
    );
  }
  return (
    <p className="muted" style={{ margin: 0 }}>
      Restaure uma cópia da configuração ou complete as sprints a partir das tarefas.
    </p>
  );
}

function SearchStep({ onPick }: { onPick: (b: Base) => void }) {
  const { plan, findConfigCandidates, markDuplicates } = useStore();
  const [items, setItems] = useState<ConfigCandidate[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const local = plan ? readHistory(plan.id) : [];
  const configs = items?.filter((c) => c.kind === 'config') ?? [];

  const search = async () => {
    setBusy(true);
    setProblem(null);
    try {
      setItems(await findConfigCandidates());
    } catch (e) {
      setProblem(`Não consegui procurar no plano: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const keep = async (id: string) => {
    setBusy(true);
    try {
      await markDuplicates(id);
      setItems(await findConfigCandidates());
    } catch {
      // O erro já aparece na faixa vermelha do app.
    } finally {
      setBusy(false);
    }
  };

  const kindLabel = { config: 'Configuração', backup: 'Cópia de segurança', duplicate: 'Duplicada' } as const;

  return (
    <section className="card stack">
      <h2>1. Procurar cópias no plano e neste navegador</h2>
      <div>
        <button disabled={busy} onClick={search}>
          {busy ? 'Procurando…' : 'Procurar no plano'}
        </button>
      </div>
      {problem && (
        <p className="status-over" style={{ margin: 0 }}>
          {problem}
        </p>
      )}
      {items && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>No Planner</th>
                <th>Criada em</th>
                <th className="num">Sprints</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((c) => (
                <tr key={c.id}>
                  <td>
                    {kindLabel[c.kind]}
                    {c.current && <span className="chip active-chip">em uso</span>}
                    {c.status === 'corrupt' && <span className="chip status-over">danificada</span>}
                  </td>
                  <td className="muted">{c.createdAt ? when(c.createdAt) : '—'}</td>
                  <td className="num">{c.config.sprints.length}</td>
                  <td className="row" style={{ justifyContent: 'flex-end' }}>
                    {richness(c.config) > 0 && (
                      <button
                        className="small"
                        onClick={() => onPick({ config: c.config, origin: `${kindLabel[c.kind]} no Planner` })}
                      >
                        Usar esta
                      </button>
                    )}
                    {c.kind === 'config' && configs.length > 1 && (
                      <button
                        className="small ghost"
                        disabled={busy}
                        onClick={() => keep(c.id)}
                        title="As outras viram “duplicada”"
                      >
                        Manter só esta
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {items.length === 0 && (
                <tr>
                  <td colSpan={4} className="muted">
                    Nenhuma tarefa de configuração no plano.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
      {local.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Neste navegador</th>
                <th className="num">Sprints</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {local.map((h) => (
                <tr key={h.at}>
                  <td>Salva em {when(h.at)}</td>
                  <td className="num">{h.config.sprints.length}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button
                      className="small"
                      onClick={() => onPick({ config: h.config, origin: `cópia do navegador de ${when(h.at)}` })}
                    >
                      Usar esta
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ImportStep({ onPick }: { onPick: (b: Base) => void }) {
  const [text, setText] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  const read = (content: string) => {
    const r = extractConfig(content);
    if ('error' in r) {
      setMessage(r.error);
    } else {
      setMessage(`Encontrei ${r.config.sprints.length} sprint(s) em: ${r.source}.`);
      onPick({ config: r.config, origin: `backup (${r.source})` });
    }
  };

  return (
    <section className="card stack">
      <h2>2. Importar um backup</h2>
      <p className="muted" style={{ margin: 0 }}>
        Aceita o arquivo do Power Automate (<code>tarefas.json</code>, <code>descricoes.json</code> ou{' '}
        <code>situacao.json</code>, inclusive versões antigas do histórico do SharePoint), um arquivo exportado pela aba
        Equipe ou o texto da tarefa "⚙ Config Sprints".
      </p>
      <label className="row">
        <span>Arquivo:</span>
        <input
          type="file"
          accept=".json,application/json,text/plain"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (file) read(await file.text());
          }}
        />
      </label>
      <textarea
        rows={4}
        placeholder="…ou cole o conteúdo aqui"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <div className="row">
        <button disabled={!text.trim()} onClick={() => read(text)}>
          Ler o texto colado
        </button>
        {message && <span className={message.startsWith('Encontrei') ? 'status-ok' : 'status-over'}>{message}</span>}
      </div>
    </section>
  );
}

function RebuildStep({
  base,
  extra,
  setExtra,
}: {
  base: AppConfig;
  extra: Sprint[] | null;
  setExtra: (s: Sprint[] | null) => void;
}) {
  const { scanAllTasks } = useStore();
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [datesText, setDatesText] = useState('');
  const [tasks, setTasks] = useState<Task[] | null>(null);
  const today = dateKey(new Date());
  const parsed = useMemo(() => parseSprintDates(datesText, today), [datesText, today]);

  const rebuild = (list: Task[]) => {
    const found = reconstructSprints(list, base, today, parsed.dates);
    setExtra(found);
    return found;
  };

  const run = async () => {
    setNote(null);
    setProgress({ done: 0, total: 0 });
    try {
      const { tasks: list, failed } = await scanAllTasks((done, total) => setProgress({ done, total }));
      setTasks(list);
      const found = rebuild(list);
      setNote(
        (found.length
          ? `${found.length} sprint(s) para recriar. Confira as datas, o status e a conferência abaixo.`
          : 'Todas as sprints das tarefas já estão na configuração escolhida.') +
          (failed ? ` Atenção: ${failed} tarefa(s) não puderam ser lidas; tente de novo depois.` : ''),
      );
    } catch (e) {
      setNote(`Não consegui ler as tarefas: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setProgress(null);
    }
  };

  // Mudar datas recalcula o status pelo calendário; mudar status ou comprometido recalcula o resultado.
  const edit = (id: number, patch: Partial<Sprint>) =>
    setExtra(
      (extra ?? []).map((s) => {
        if (s.id !== id) return s;
        const next = { ...s, ...patch };
        if ((patch.start || patch.end) && !patch.status) next.status = statusByDates(next.start, next.end, today);
        return finalizeSprint(next, tasks ?? []);
      }),
    );

  const count = (id: number) => (tasks ?? []).filter((t) => t.sprint === id);

  return (
    <section className="card stack">
      <h2>3. Reconstruir pelas tarefas</h2>
      <p className="muted" style={{ margin: 0 }}>
        Lê todos os cartões do plano, inclusive os concluídos antigos, junta os <code>[pts:N] [sprint:N]</code> e recria
        as sprints que faltam na configuração. Pode levar alguns minutos.
      </p>
      <label className="stack" style={{ gap: 4 }}>
        <span>
          <strong>Datas das sprints</strong> <span className="faint">(opcional, uma por linha)</span>
        </span>
        <textarea
          rows={4}
          placeholder={'Sprint 1: 16/11 a 27/11\nSprint 2: 30/11 a 11/12'}
          value={datesText}
          onChange={(e) => setDatesText(e.target.value)}
        />
        <span className="faint">
          {datesText.trim()
            ? `${parsed.dates.size} sprint(s) com data.` + (parsed.errors.length ? ' ' + parsed.errors.join(' ') : '')
            : 'Sem datas, o app deduz pelas tarefas: a data de conclusão que o app grava é o fim da sprint.'}
        </span>
      </label>
      <div className="row">
        <button disabled={progress !== null} onClick={run}>
          {progress ? `Lendo tarefas… ${progress.done} de ${progress.total || '?'}` : 'Ler todas as tarefas'}
        </button>
        {tasks && (
          <button className="ghost" disabled={progress !== null} onClick={() => rebuild(tasks)}>
            Aplicar as datas de novo
          </button>
        )}
      </div>
      {note && <p style={{ margin: 0 }}>{note}</p>}
      {extra && extra.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Sprint</th>
                <th>Início</th>
                <th>Fim</th>
                <th>Status</th>
                <th className="num">Tarefas</th>
                <th className="num">Comprometido</th>
                <th className="num">Entregue</th>
                <th>Conferência</th>
              </tr>
            </thead>
            <tbody>
              {extra.map((s) => {
                const list = count(s.id);
                const outside = outsidePeriod(s, tasks ?? []);
                return (
                  <tr key={s.id}>
                    <td>
                      <input
                        value={s.name}
                        onChange={(e) => edit(s.id, { name: e.target.value })}
                        style={{ width: 110 }}
                        aria-label="Nome da sprint"
                      />
                    </td>
                    <td>
                      <input type="date" value={s.start} onChange={(e) => edit(s.id, { start: e.target.value })} />
                    </td>
                    <td>
                      <input
                        type="date"
                        value={s.end}
                        min={s.start}
                        onChange={(e) => edit(s.id, { end: e.target.value })}
                      />
                    </td>
                    <td>
                      <select value={s.status} onChange={(e) => edit(s.id, { status: e.target.value as SprintStatus })}>
                        {(Object.keys(STATUS) as SprintStatus[]).map((k) => (
                          <option key={k} value={k}>
                            {STATUS[k]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="num">
                      {list.filter((t) => t.completedAt).length}/{list.length}
                    </td>
                    <td className="num">
                      {s.status === 'closed' ? (
                        <input
                          type="number"
                          min={0}
                          style={{ width: 84, textAlign: 'right' }}
                          placeholder="?"
                          aria-label={`Comprometido da ${s.name}`}
                          value={s.committedEstimated === false && s.committed !== undefined ? s.committed : ''}
                          onChange={(e) =>
                            edit(
                              s.id,
                              e.target.value === ''
                                ? { committed: undefined, committedEstimated: true }
                                : { committed: Number(e.target.value), committedEstimated: false },
                            )
                          }
                        />
                      ) : (
                        s.committed
                      )}
                    </td>
                    <td className="num">{s.result?.delivered ?? '—'}</td>
                    <td className={outside ? 'status-warn' : 'status-ok'}>
                      {outside ? `! ${outside} concluída(s) fora do período` : '✓'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="faint">
            Tarefas: concluídas/total marcadas com a sprint. Comprometido das encerradas: as tarefas não concluídas
            saíram da sprint quando ela foi fechada, então o valor original não pode ser recalculado. Deixe "?" (fica de
            fora da taxa de entrega) ou digite o número, se souber. Depois de restaurar, revise as capacidades na aba
            Equipe.
          </p>
        </div>
      )}
    </section>
  );
}

function SprintTable({ sprints, reconstructed }: { sprints: Sprint[]; reconstructed: Set<number> }) {
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Sprint</th>
            <th>Período</th>
            <th>Status</th>
            <th className="num">Entregue</th>
            <th>Origem</th>
          </tr>
        </thead>
        <tbody>
          {sprints.map((s) => (
            <tr key={s.id}>
              <td>{s.name}</td>
              <td className="muted">{formatRange(s.start, s.end)}</td>
              <td>{STATUS[s.status]}</td>
              <td className="num">{s.result?.delivered ?? '—'}</td>
              <td className="faint">{reconstructed.has(s.id) || s.reconstructed ? 'reconstruída' : 'backup'}</td>
            </tr>
          ))}
          {sprints.length === 0 && (
            <tr>
              <td colSpan={5} className="muted">
                Nenhuma sprint.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/** Último recurso, quando não há nada para recuperar (plano novo de verdade). */
function StartFresh() {
  const { plan, restoreConfig } = useStore();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <section className="card stack">
      <h2>Começar do zero</h2>
      <p className="muted" style={{ margin: 0 }}>
        Só se este plano nunca usou o CID Scrum. Cria uma configuração vazia, sem sprints.
      </p>
      <div>
        <button className="ghost" onClick={() => setConfirming(true)}>
          Criar configuração vazia…
        </button>
      </div>
      {confirming && (
        <Modal
          title="Criar configuração vazia"
          onClose={() => setConfirming(false)}
          footer={
            <>
              <button className="ghost" onClick={() => setConfirming(false)}>
                Cancelar
              </button>
              <button
                className="primary"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await restoreConfig(emptyConfig());
                  } catch {
                    // O erro já aparece na faixa vermelha do app.
                  } finally {
                    setBusy(false);
                    setConfirming(false);
                  }
                }}
              >
                Criar vazia
              </button>
            </>
          }
        >
          <p>
            Confirme que o plano <strong>{plan?.title}</strong> nunca teve sprints no CID Scrum. Se ele já teve, use os
            passos de recuperação.
          </p>
        </Modal>
      )}
    </section>
  );
}
