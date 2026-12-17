// Histórico local (neste navegador) das últimas versões da configuração de cada plano.
// É uma rede de segurança extra: a cópia oficial continua no Planner.
import { richness, type AppConfig } from './appConfig';

export interface HistoryEntry {
  at: string; // ISO
  config: AppConfig;
}

const MAX = 20;
const key = (planId: string) => `cid-scrum-config-historico:${planId}`;

export function readHistory(planId: string): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(key(planId));
    const list = raw ? (JSON.parse(raw) as HistoryEntry[]) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Guarda uma versão com dados, se for diferente da última guardada. */
export function pushHistory(planId: string, config: AppConfig, at: string = new Date().toISOString()): void {
  if (richness(config) === 0) return;
  try {
    const list = readHistory(planId);
    if (list.length && JSON.stringify(list[0].config) === JSON.stringify(config)) return;
    list.unshift({ at, config });
    localStorage.setItem(key(planId), JSON.stringify(list.slice(0, MAX)));
  } catch {
    /* sem localStorage: ignora */
  }
}
