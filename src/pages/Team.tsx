import { useState } from 'react';
import { Avatar } from '../components/ui';
import { memberConfig, normalizeTitle, serializeConfig } from '../model/appConfig';
import { dateKey } from '../model/metrics';
import { useStore } from '../store';

export function Team() {
  const { config, tasks, users, userName, updateConfig } = useStore();
  const [draft, setDraft] = useState<Record<string, { capacity?: string; active?: boolean }>>({});
  const [defaultCap, setDefaultCap] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Todas as pessoas conhecidas, inclusive as desativadas.
  const ids = new Set<string>(Object.keys(config.members));
  tasks.forEach((t) => t.assignees.forEach((a) => ids.add(a)));
  const people = [...ids].sort((a, b) => userName(a).localeCompare(userName(b)));
  const dirty = Object.keys(draft).length > 0 || defaultCap !== null;

  const save = async () => {
    setSaving(true);
    try {
      await updateConfig((c) => {
        const members = { ...c.members };
        for (const [id, d] of Object.entries(draft)) {
          const cur = memberConfig(c, id);
          members[id] = {
            capacity: d.capacity !== undefined ? Math.max(0, Number(d.capacity) || 0) : cur.capacity,
            active: d.active ?? cur.active,
          };
        }
        return {
          ...c,
          members,
          defaultCapacity: defaultCap !== null ? Math.max(0, Number(defaultCap) || 0) : c.defaultCapacity,
        };
      });
      setDraft({});
      setDefaultCap(null);
    } catch {
      // O erro já aparece na faixa vermelha do app.
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <section className="card stack">
        <h2>Equipe e capacidade</h2>
        <p className="muted" style={{ margin: 0 }}>
          Capacidade = quantos pontos a pessoa costuma entregar numa sprint completa. Ausências são descontadas
          proporcionalmente na aba Planejamento. As pessoas aparecem aqui quando são responsáveis por alguma tarefa no
          Planner.
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Pessoa</th>
                <th className="num">Pontos por sprint</th>
                <th>Participa das sprints</th>
              </tr>
            </thead>
            <tbody>
              {people.map((id) => {
                const cur = memberConfig(config, id);
                const d = draft[id] ?? {};
                return (
                  <tr key={id}>
                    <td>
                      <span className="row">
                        <Avatar id={id} />
                        {users[id]?.displayName ?? userName(id)}
                        {!config.members[id] && <span className="chip">padrão</span>}
                      </span>
                    </td>
                    <td className="num">
                      <input
                        type="number"
                        min={0}
                        style={{ width: 80, textAlign: 'right' }}
                        value={d.capacity ?? String(cur.capacity)}
                        onChange={(e) => setDraft((x) => ({ ...x, [id]: { ...x[id], capacity: e.target.value } }))}
                        aria-label={`Capacidade de ${userName(id)}`}
                      />
                    </td>
                    <td>
                      <input
                        type="checkbox"
                        checked={d.active ?? cur.active}
                        onChange={(e) => setDraft((x) => ({ ...x, [id]: { ...x[id], active: e.target.checked } }))}
                        aria-label={`${userName(id)} participa`}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <label className="row">
          Capacidade padrão para pessoas novas
          <input
            type="number"
            min={0}
            style={{ width: 80 }}
            value={defaultCap ?? String(config.defaultCapacity)}
            onChange={(e) => setDefaultCap(e.target.value)}
          />
          pts
        </label>
        <div>
          <button className="primary" disabled={!dirty || saving} onClick={save}>
            {saving ? 'Salvando…' : 'Salvar'}
          </button>
        </div>
      </section>
      <PlanLabels />
      <ConfigSafety />
    </>
  );
}

/** Exportar a configuração (cópia guardada fora do Planner) e abrir a recuperação. */
/** Cores dos rótulos do Planner, na ordem category1..category25 (aproximadas, só para reconhecer). */
const LABEL_COLORS = [
  '#f3b3d1',
  '#f1a1a1',
  '#f8e08e',
  '#b6dfa1',
  '#a8cdf0',
  '#cdb4e6',
  '#d9a77a',
  '#d6ec8f',
  '#99e0e5',
  '#c8c6c4',
  '#dfe3e6',
  '#c4a58a',
  '#e3889d',
  '#f7b26f',
  '#fbc9a8',
  '#f5c75b',
  '#c5e5b4',
  '#7fb77e',
  '#7dc8c1',
  '#b4d7f2',
  '#7ea2d6',
  '#c9c2ea',
  '#b07aa1',
  '#e1dfdd',
  '#a19f9d',
];

/** Rótulos do plano (nomes vindos do Planner) e quais indicam a área demandante, para os relatórios. */
function PlanLabels() {
  const { config, updateConfig } = useStore();
  const [busy, setBusy] = useState<string | null>(null);
  // Mostra a marcação na hora, enquanto a gravação no Planner termina.
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const labels = Object.entries(config.labels ?? {});
  const areas = new Set(config.areaLabels ?? []);
  const isArea = (code: string) => pending[code] ?? areas.has(code);

  const toggle = async (code: string) => {
    setBusy(code);
    setPending((p) => ({ ...p, [code]: !isArea(code) }));
    try {
      await updateConfig((c) => {
        const set = new Set(c.areaLabels ?? []);
        if (set.has(code)) set.delete(code);
        else set.add(code);
        return { ...c, areaLabels: [...set].sort() };
      });
    } catch {
      // O erro já aparece na faixa vermelha do app.
    } finally {
      setBusy(null);
      setPending((p) => {
        const next = { ...p };
        delete next[code];
        return next;
      });
    }
  };

  return (
    <section className="card stack">
      <h2>Rótulos do plano</h2>
      <p className="muted" style={{ margin: 0 }}>
        Os nomes vêm do Planner. Marque os rótulos que indicam a <strong>área demandante</strong>: o relatório dos
        demandantes usa essa marcação para filtrar as demandas por área.
      </p>
      {labels.length === 0 ? (
        <p className="faint" style={{ margin: 0 }}>
          Nenhum rótulo com nome neste plano. Dê nome aos rótulos no Planner e clique em ↻ Atualizar.
        </p>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Rótulo</th>
                <th>Área demandante</th>
              </tr>
            </thead>
            <tbody>
              {labels.map(([code, name]) => (
                <tr key={code}>
                  <td>
                    <span
                      className="chip"
                      style={{
                        background: LABEL_COLORS[Number(code.replace(/\D/g, '')) - 1] ?? 'var(--surface-2)',
                        color: '#1b1b1b',
                      }}
                    >
                      {name}
                    </span>
                  </td>
                  <td>
                    <input
                      type="checkbox"
                      checked={isArea(code)}
                      disabled={busy !== null}
                      onChange={() => toggle(code)}
                      aria-label={`${name} é área demandante`}
                    />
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

function ConfigSafety() {
  const { config, plan } = useStore();
  const exportConfig = () => {
    const blob = new Blob([serializeConfig(config)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cid-scrum-config-${normalizeTitle(plan?.title).replace(/ /g, '-') || 'plano'}-${dateKey(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <section className="card stack">
      <h2>Cópia de segurança das sprints</h2>
      <p className="muted" style={{ margin: 0 }}>
        As sprints ficam na tarefa "⚙ Config Sprints" do plano, e o app guarda uma cópia diária em "⚙ Config Sprints –
        cópia de segurança". Exporte um arquivo de vez em quando e guarde fora do Planner.
      </p>
      <div className="row">
        <button
          onClick={exportConfig}
          disabled={config.sprints.length === 0 && Object.keys(config.members).length === 0}
        >
          ⤓ Exportar configuração
        </button>
        <button className="ghost" onClick={() => (location.hash = 'recuperar')}>
          Recuperar configuração…
        </button>
      </div>
    </section>
  );
}
