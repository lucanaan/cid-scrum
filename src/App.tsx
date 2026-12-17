import { useEffect, useState } from 'react';
import { BarsCoaster, Blob, Burst, CID, Cloud, DashedCurve, Sparkle } from './components/Doodles';
import { MockPlannerApi } from './graph/mock';
import type { PlannerPlan } from './graph/types';
import { isConfigured } from './config';
import { logout } from './auth/msal';
import { rememberedPlanId, useStore } from './store';
import { Backlog } from './pages/Backlog';
import { Estimate } from './pages/Estimate';
import { Planning } from './pages/Planning';
import { ActiveSprint } from './pages/ActiveSprint';
import { Productivity } from './pages/Productivity';
import { Team } from './pages/Team';
import { Recovery } from './pages/Recovery';

const TABS = [
  { id: 'backlog', label: 'Backlog', Page: Backlog },
  { id: 'estimativa', label: 'Estimativa', Page: Estimate },
  { id: 'planejamento', label: 'Planejamento', Page: Planning },
  { id: 'sprint', label: 'Sprint ativa', Page: ActiveSprint },
  { id: 'produtividade', label: 'Produtividade', Page: Productivity },
  { id: 'equipe', label: 'Equipe', Page: Team },
] as const;

const RECOVERY = 'recuperar';

function useHashTab() {
  const read = () =>
    location.hash === `#${RECOVERY}` ? RECOVERY : (TABS.find((t) => `#${t.id}` === location.hash)?.id ?? 'backlog');
  const [tab, setTab] = useState<string>(read);
  useEffect(() => {
    const on = () => setTab(read());
    addEventListener('hashchange', on);
    return () => removeEventListener('hashchange', on);
  }, []);
  return [tab, (id: string) => (location.hash = id)] as const;
}

export function App() {
  const {
    plan,
    loading,
    error,
    clearError,
    detailsProgress,
    configStatus,
    duplicateConfigIds,
    detailsFailed,
    refresh,
  } = useStore();
  const [tab, setTab] = useHashTab();
  const [dismissed, setDismissed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  if (!plan) return <PlanPicker />;
  // Configuração ausente, danificada ou perdida: abre a recuperação em vez de seguir sem sprints.
  const showRecovery = tab === RECOVERY || (configStatus !== 'ok' && !dismissed);
  return (
    <>
      <Backdrop />
      <Header />
      <main>
        <DemoBanner />
        {error && (
          <div className="error" role="alert">
            <span className="grow">{error}</span>
            <button className="small" onClick={clearError}>
              Fechar
            </button>
          </div>
        )}
        {detailsProgress && (
          <div className="banner" role="status">
            <span className="grow">
              Carregando estimativas… {detailsProgress.done} de {detailsProgress.total} tarefas. Pontos e sprints
              aparecem conforme chegam.
            </span>
            <span className="progress" aria-hidden>
              <span style={{ width: `${(detailsProgress.done / detailsProgress.total) * 100}%` }} />
            </span>
          </div>
        )}
        {notice && (
          <div className="banner" role="status">
            <span className="grow status-ok">✓ {notice}</span>
            <button className="small" onClick={() => setNotice(null)}>
              Fechar
            </button>
          </div>
        )}
        {!loading && !showRecovery && configStatus !== 'ok' && (
          <div className="error" role="alert">
            <span className="grow">
              {configStatus === 'suspicious'
                ? 'As sprints deste plano parecem ter se perdido: a configuração está vazia, mas as tarefas têm sprint.'
                : 'A configuração das sprints não foi carregada; criar ou mudar sprints está bloqueado.'}
            </span>
            <button className="small" onClick={() => setTab(RECOVERY)}>
              Recuperar
            </button>
          </div>
        )}
        {!loading && duplicateConfigIds.length > 0 && configStatus === 'ok' && !showRecovery && (
          <div className="banner" role="status">
            <span className="grow">
              Este plano tem {duplicateConfigIds.length + 1} tarefas de configuração. Estou usando a mais completa.
            </span>
            <button className="small" onClick={() => setTab(RECOVERY)}>
              Resolver
            </button>
          </div>
        )}
        {!loading && detailsFailed > 0 && !detailsProgress && (
          <div className="error" role="alert">
            <span className="grow">
              {detailsFailed} tarefa(s) não carregaram pontos e sprint: o Planner não respondeu. Elas aparecem sem
              estimativa até você atualizar.
            </span>
            <button className="small" onClick={refresh}>
              ↻ Atualizar
            </button>
          </div>
        )}
        {loading && showRecovery && (
          <div className="banner" role="status">
            Recarregando o plano…
          </div>
        )}
        {loading && !showRecovery ? (
          <div className="card empty-state">Carregando tarefas do Planner…</div>
        ) : showRecovery ? (
          <Recovery
            onDismiss={() => {
              setDismissed(true);
              if (tab === RECOVERY) setTab('backlog');
            }}
            onDone={(message) => {
              setNotice(message);
              setDismissed(false);
              setTab('planejamento');
            }}
          />
        ) : (
          <CurrentTab />
        )}
      </main>
    </>
  );
}

/** Manchas e curva tracejada atrás do conteúdo, como os morros do banner. */
export function Backdrop() {
  return (
    <div className="backdrop" aria-hidden>
      <Blob size={520} style={{ left: -160, bottom: -120 }} />
      <Blob size={300} color={CID.cream} style={{ left: 120, bottom: -150, opacity: 0.8 }} />
      <Blob size={420} style={{ right: -170, top: 140, opacity: 0.7 }} />
      <DashedCurve size={280} style={{ right: 24, bottom: 18 }} />
    </div>
  );
}

/** Ilustração do topo das telas de entrada. */
export function EntryArt() {
  return (
    <div className="entry-art" aria-hidden>
      <BarsCoaster size={170} />
      <Cloud size={70} style={{ left: 0, top: 6 }} />
      <Sparkle size={26} style={{ right: 18, top: 14 }} />
    </div>
  );
}

function CurrentTab() {
  const [tab] = useHashTab();
  const { Page } = TABS.find((t) => t.id === tab) ?? TABS[0];
  return <Page />;
}

function Header() {
  const { plan, me, api, refresh, loading } = useStore();
  const [tab, setTab] = useHashTab();
  return (
    <header className="app-header">
      <div className="header-row">
        <span className="brand">
          <BarsCoaster size={40} />
          CID Scrum
        </span>
        <span className="brand-sep">·</span>
        <span className="plan-title">{plan?.title}</span>
        <span className="spacer" />
        <span className="header-deco" aria-hidden>
          <Cloud size={56} />
          <Burst size={22} />
        </span>
        <button className="small" onClick={refresh} disabled={loading} title="Recarregar dados do Planner">
          ↻ Atualizar
        </button>
        <span className="faint">{me.displayName}</span>
        {!api.demo && (
          <button className="small ghost" onClick={logout}>
            Sair
          </button>
        )}
      </div>
      <nav className="tabs">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
      </nav>
    </header>
  );
}

function DemoBanner() {
  const { api } = useStore();
  if (!api.demo) return null;
  return (
    <div className="banner">
      <span className="grow">
        <strong>Modo demonstração.</strong> Dados fictícios, salvos só neste navegador.
        {!isConfigured && ' O app se conecta ao Planner assim que a DTI enviar o Client ID e o Tenant ID.'}
      </span>
      <button
        className="small"
        onClick={() => {
          MockPlannerApi.reset();
          location.reload();
        }}
      >
        Restaurar dados de exemplo
      </button>
    </div>
  );
}

/** Extrai o ID do plano de um link do Planner (ou aceita o ID puro). */
function parsePlanId(input: string): string {
  const s = input.trim();
  const m = s.match(/plan\/([A-Za-z0-9_-]{20,})/) ?? s.match(/[?&]planId=([A-Za-z0-9_-]+)/);
  return m ? m[1] : s;
}

function PlanPicker() {
  const { api, openPlan, error } = useStore();
  const [plans, setPlans] = useState<PlannerPlan[] | null>(null);
  const [link, setLink] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .listPlans()
      .then((p) => {
        if (!alive) return;
        setPlans(p);
        const remembered = rememberedPlanId();
        const found = p.find((x) => x.id === remembered);
        if (found) openPlan(found);
        else if (p.length === 1 && !remembered) openPlan(p[0]);
        else if (remembered)
          api
            .getPlan(remembered)
            .then(openPlan)
            .catch(() => undefined);
      })
      .catch((e) => alive && (setPlans([]), setMsg(String(e.message ?? e))));
    return () => {
      alive = false;
    };
  }, [api, openPlan]);

  const openByLink = async () => {
    setMsg(null);
    try {
      await openPlan(await api.getPlan(parsePlanId(link)));
    } catch {
      setMsg('Não encontrei esse plano. Confira o link e se você é membro dele.');
    }
  };

  return (
    <div className="center-page">
      <Backdrop />
      <section className="card stack" style={{ gap: 14 }}>
        <EntryArt />
        <h1>Escolha o plano do Planner</h1>
        {(error || msg) && <div className="error">{error ?? msg}</div>}
        {plans === null ? (
          <p className="muted">Buscando seus planos…</p>
        ) : (
          <div className="task-list">
            {plans.map((p) => (
              <button
                key={p.id}
                className="task-item clickable"
                style={{ textAlign: 'left' }}
                onClick={() => openPlan(p)}
              >
                <span className="title">{p.title}</span>
                <span className="faint">Abrir →</span>
              </button>
            ))}
            {plans.length === 0 && <p className="muted">Nenhum plano encontrado na sua conta.</p>}
          </div>
        )}
        <details>
          <summary>O plano não aparece? Cole o link dele</summary>
          <div className="row" style={{ marginTop: 8 }}>
            <input
              className="grow"
              placeholder="https://planner.cloud.microsoft/.../plan/..."
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
            <button className="primary" disabled={!link.trim()} onClick={openByLink}>
              Abrir
            </button>
          </div>
        </details>
      </section>
    </div>
  );
}
