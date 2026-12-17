import { describe, expect, it } from 'vitest';
import { backupDay, configKind, readConfig, richness, serializeBackup, serializeConfig, emptyConfig } from './appConfig';

describe('readConfig', () => {
  it('lê a configuração gravada pelo app', () => {
    const cfg = { ...emptyConfig(), sprints: [{ id: 1 } as never] };
    const r = readConfig(serializeConfig(cfg));
    expect(r.status).toBe('ok');
    expect(r.config.sprints).toHaveLength(1);
  });

  it('diferencia vazia de danificada', () => {
    expect(readConfig('').status).toBe('empty');
    expect(readConfig(null).status).toBe('empty');
    expect(readConfig('Configuração usada pelo app de sprints. {"version":1,"sprints":[').status).toBe('corrupt');
    expect(readConfig('alguém apagou o JSON e escreveu isto').status).toBe('corrupt');
    expect(readConfig('texto [1,2]').status).toBe('corrupt');
  });

  it('a configuração vazia criada pelo app é "ok" mas sem dados', () => {
    const r = readConfig('Configuração usada pelo app de sprints. Não edite à mão.\n{"version":1,"sprints":[],"members":{},"defaultCapacity":8}');
    expect(r.status).toBe('ok');
    expect(richness(r.config)).toBe(0);
  });
});

describe('configKind', () => {
  it('reconhece o título mesmo com emoji, acento ou caixa diferentes', () => {
    expect(configKind('⚙ Config Sprints (não apague)')).toBe('config');
    expect(configKind('⚙\uFE0F Config Sprints (não apague)')).toBe('config');
    expect(configKind('config sprints')).toBe('config');
    expect(configKind('⚙ Config Sprints – cópia de segurança (não apague)')).toBe('backup');
    expect(configKind('⚙ Config Sprints – duplicada (pode apagar)')).toBe('duplicate');
    expect(configKind('CID261022 Criação de filtro')).toBeNull();
  });
});

describe('cópia de segurança', () => {
  it('grava e lê o dia no cabeçalho', () => {
    const text = serializeBackup(emptyConfig(), '2026-12-17');
    expect(backupDay(text)).toBe('2026-12-17');
    expect(readConfig(text).status).toBe('ok');
  });
});

describe('rótulos do plano', () => {
  it('guarda só os rótulos com nome, em ordem', async () => {
    const { labelNames, sameLabels } = await import('./appConfig');
    const names = labelNames({ category14: ' CFIIOPP ', category2: '', category5: 'GEINF', category23: null });
    expect(names).toEqual({ category5: 'GEINF', category14: 'CFIIOPP' });
    expect(Object.keys(names)).toEqual(['category5', 'category14']);
    expect(sameLabels(names, { category5: 'GEINF', category14: 'CFIIOPP' })).toBe(true);
    expect(sameLabels(names, undefined)).toBe(false);
    expect(sameLabels({}, undefined)).toBe(true);
  });
});
