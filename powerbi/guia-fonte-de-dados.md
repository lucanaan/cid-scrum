# Fonte de dados do CID Scrum (Power Automate)

Este guia monta, do zero, os dois fluxos que levam as tarefas do Planner para arquivos no SharePoint. **Para montar clicando passo a passo, use o [passo a passo dos fluxos](passo-a-passo-fluxos.md);** este guia explica o porquê de cada parte. Esses arquivos alimentam os relatórios do Power BI: o **relatório dos demandantes** e o **Power BI interno** da equipe ([guia](guia-power-automate-power-bi.md)).

```
                ┌─ fluxo "Situação" (a cada 30 min) ─▶ situacao.json   ─┐
Planner ────────┤                                                       ├─▶ SharePoint ─▶ Power BI
                └─ fluxo "Pontos" (de hora em hora) ─▶ descricoes.json ─┘
```

**Por que dois fluxos:**
- Listar as tarefas do plano custa **uma ação só**, qualquer que seja o tamanho do plano.
- Ler a **anotação** (descrição) custa **uma ação por tarefa**. É lá que ficam os pontos, a sprint e o texto que os demandantes vão ler.
- Um fluxo só, lendo as anotações a cada execução, ficaria caro e lento. Separados:
  - **Situação** (a cada 30 min, ~12 ações): status, etapa (bucket), responsáveis, datas, rótulos e prioridade das tarefas abertas e das concluídas nos últimos 30 dias, mais a **configuração do CID Scrum** (sprints, capacidades, nomes dos rótulos e áreas demandantes).
  - **Pontos** (de hora em hora): a anotação só das tarefas **abertas** e das **concluídas nos últimos 14 dias**. Como as tarefas ficam em média 10 dias na fila, é bem menos que o plano inteiro.

- O Power Automate usa o conector do Planner com a **sua conta**. Não precisa de nenhuma permissão nova da DTI.
- Tempo estimado: 1 hora na primeira vez.

## O que cada arquivo contém

| Arquivo | Conteúdo | Usado para |
|---|---|---|
| `situacao.json` | `geradoEm` (data e hora da execução); `buckets` (id, nome); `membros` (id, nome, e-mail); `tarefas` (id, título, bucket, status, prioridade, datas, responsáveis, rótulos aplicados); `config` (texto da tarefa "⚙ Config Sprints (não apague)") | situação de cada demanda, área demandante (rótulos), etapa, previsão (data de conclusão), sprints, nomes das pessoas |
| `descricoes.json` | lista de `{ id, description }` das abertas e das concluídas nos últimos 14 dias | anotações (para os demandantes) e as marcações `[pts:N] [sprint:N]` (para o relatório interno) |

**Antes de criar os fluxos, no CID Scrum:**
1. Abra o app. Ele copia sozinho os **nomes dos rótulos** do plano para a configuração.
2. Na aba **Equipe → Rótulos do plano**, marque quais rótulos são **área demandante** (ex.: "CFIIOPP").

Essas informações viajam dentro do campo `config` do `situacao.json`; não há tabela para manter no Power BI.

---

## Parte A — Pasta no SharePoint

1. No site do SharePoint da equipe, abra **Documentos** (*Documents*) e crie a pasta **`CID Scrum`**.
2. O arquivo terá as anotações das tarefas. Use um site em que só a equipe tenha acesso.

---

## Parte B — Criar os fluxos

> **Power Automate em inglês?** Os nomes em inglês estão *em itálico, entre parênteses*. Os nomes que **você digita** para as etapas (`Tarefas`, `Relevantes`, `ParaCadaTarefa`…) e as expressões são os mesmos em qualquer idioma: renomear etapas funciona igual no inglês. Os conectores (Planner, SharePoint…) não se renomeiam, e nem precisa.

### Como colar as expressões
Várias etapas usam **expressões**. Clique no campo, depois no ícone **fx** (ou na aba **Expressão** / *Expression*, no designer antigo), cole o texto e clique em **Adicionar** (*Add*) / **OK**.

**Renomeie cada etapa** exatamente como indicado. As expressões usam esses nomes.
- **Designer novo:** clique na etapa; no painel lateral, clique no título dela e digite o novo nome.
- **Designer antigo:** "…" no canto da etapa → **Renomear** (*Rename*).

### B1. Fluxo "Situação" (a cada 30 minutos)

Em **make.powerautomate.com**: **+ Criar → Fluxo da nuvem agendado** (*+ Create → Scheduled cloud flow*).
- Nome (*Flow name*): `CID Scrum - situação`
- Repetir a cada (*Repeat every*): **1 Dia** (*Day*). Clique em **Criar** (*Create*).

Na etapa **Recorrência** (*Recurrence*), abra as opções avançadas (*Show advanced options*):
- **Fuso horário** (*Time zone*): `(UTC-03:00) Brasília`
- **Nestas horas** (*At these hours*): `7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19`
- **Nestes minutos** (*At these minutes*): `0, 30`

| # | Etapa (conector → ação) | Renomear para | O que preencher |
|---|---|---|---|
| 1 | **Planner → Listar tarefas** (*List tasks*) | `Tarefas` | **ID do grupo** (*Group Id*): o grupo do plano. **ID do plano** (*Plan Id*): o plano da equipe (ex.: CID). |
| 2 | **Planner → Listar buckets** (*List buckets*) | `Buckets` | O mesmo grupo e o mesmo plano. |
| 3 | **Grupos do Office 365 → Listar membros do grupo** (*Office 365 Groups → List group members*) | `Membros` | O mesmo grupo (*Group Id*). |
| 4 | **Operação de Dados → Filtrar matriz** (*Data Operation → Filter array*) | `Relevantes` | **De** (*From*): expressão `body('Tarefas')?['value']`. Na condição: lado esquerdo é a **expressão "Relevantes"** abaixo; operador **é igual a** (*is equal to*); lado direito é a expressão `true`. |
| 5 | **Operação de Dados → Filtrar matriz** (*Data Operation → Filter array*) | `ConfigTarefa` | **De** (*From*): expressão `body('Tarefas')?['value']`. Condição: lado esquerdo é a expressão `contains(item()?['title'], 'Config Sprints (não apague)')`; operador **é igual a** (*is equal to*); lado direito é a expressão `true`. |
| 6 | **Variáveis → Inicializar variável** (*Variables → Initialize variable*) | (pode manter) | **Nome** (*Name*): `config`. **Tipo** (*Type*): Cadeia de caracteres (*String*). **Valor** (*Value*): deixe vazio. |
| 7 | **Controle → Aplicar a cada** (*Control → Apply to each*; no designer novo: **Para cada** / *For each*) | `ParaCadaConfig` | **Selecionar uma saída das etapas anteriores** (*Select an output from previous steps*): expressão `body('ConfigTarefa')` |
| 7a | *(dentro do 7)* **Planner → Obter detalhes da tarefa** (*Get task details*) | `DetalhesConfig` | **ID da tarefa** (*Task Id*): expressão `items('ParaCadaConfig')?['id']` |
| 7b | *(dentro do 7)* **Variáveis → Definir variável** (*Set variable*) | (pode manter) | **Nome** (*Name*): `config`. **Valor** (*Value*): expressão `body('DetalhesConfig')?['description']` |
| 8 | **Operação de Dados → Compor** (*Data Operation → Compose*), fora do "Aplicar a cada" | `Montar` | **Entradas** (*Inputs*): **expressão "Montar"** abaixo |
| 9 | **SharePoint → Criar arquivo** (*Create file*) | `Salvar` | **Endereço do site** (*Site Address*): o site da equipe. **Caminho da pasta** (*Folder Path*): `CID Scrum` (escolha pelo ícone de pasta). **Nome do arquivo** (*File Name*): `situacao.json`. **Conteúdo do arquivo** (*File Content*): expressão `string(outputs('Montar'))` |

**Expressão "Relevantes"** (tarefas abertas, concluídas nos últimos 30 dias e a configuração do CID Scrum):
```
or(less(item()?['percentComplete'], 100), greaterOrEquals(coalesce(item()?['completedDateTime'], ''), addDays(utcNow(), -30)), startsWith(item()?['title'], '⚙ Config Sprints'))
```

> **Janela das concluídas:** o Planner sempre entrega a lista inteira ao fluxo (o conector não filtra na origem). O filtro deixa no arquivo só as abertas e as concluídas no último mês, o que deixa o arquivo e a atualização do Power BI mais leves. Para mudar a janela, troque o `30` em `-30` pelo número de dias que quiser, **no mínimo 14**: o fluxo "Pontos" lê as concluídas dos últimos 14 dias, e elas precisam existir no arquivo da situação.

**Expressão "Montar":**
```
addProperty(addProperty(addProperty(addProperty(addProperty(json('{}'), 'geradoEm', utcNow()), 'buckets', body('Buckets')?['value']), 'membros', body('Membros')?['value']), 'tarefas', body('Relevantes')), 'config', variables('config'))
```

> **Cópia de segurança das sprints.** As etapas 5 a 7 guardam no `situacao.json` o texto da tarefa "⚙ Config Sprints", com todas as sprints, capacidades e resultados. Como o SharePoint mantém o **histórico de versões** do arquivo, há uma cópia a cada 30 minutos. Se as sprints sumirem do app, baixe uma versão de antes do problema (**…** → **Histórico de versões** / *Version history*) e importe no CID Scrum, em **Equipe → Recuperar configuração → Importar um backup**. Confira se a biblioteca de documentos está com o controle de versão ligado; ele vem ligado por padrão.

Salve (**Salvar** / *Save*).

### B2. Fluxo "Pontos" (de hora em hora)

Crie outro **Fluxo da nuvem agendado** (*Scheduled cloud flow*):
- Nome (*Flow name*): `CID Scrum - pontos`
- Repetir a cada (*Repeat every*): **1 Dia** (*Day*).

Na **Recorrência** (*Recurrence*), opções avançadas (*Show advanced options*):
- **Fuso horário** (*Time zone*): `(UTC-03:00) Brasília`
- **Nestas horas** (*At these hours*): `7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19`
- **Nestes minutos** (*At these minutes*): `15`. Fica defasado do fluxo "Situação", para os dois não rodarem juntos.

| # | Etapa (conector → ação) | Renomear para | O que preencher |
|---|---|---|---|
| 1 | **Planner → Listar tarefas** (*List tasks*) | `Tarefas` | O mesmo grupo e o mesmo plano do fluxo B1. |
| 2 | **Operação de Dados → Filtrar matriz** (*Data Operation → Filter array*) | `Ativas` | **De** (*From*): expressão `body('Tarefas')?['value']`. Na condição: lado esquerdo é a **expressão "Ativas"** abaixo; operador **é igual a** (*is equal to*); lado direito é a expressão `true`. |
| 3 | **Variáveis → Inicializar variável** (*Variables → Initialize variable*) | (pode manter) | **Nome** (*Name*): `descricoes`. **Tipo** (*Type*): Matriz (*Array*). **Valor** (*Value*): `[]` |
| 4 | **Controle → Aplicar a cada** (*Control → Apply to each*; no designer novo: **Para cada** / *For each*) | `ParaCadaTarefa` | **Selecionar uma saída das etapas anteriores** (*Select an output from previous steps*): expressão `body('Ativas')` |
| 4a | *(dentro do 4)* **Planner → Obter detalhes da tarefa** (*Get task details*) | `Detalhes` | **ID da tarefa** (*Task Id*): expressão `items('ParaCadaTarefa')?['id']` |
| 4b | *(dentro do 4)* **Variáveis → Acrescentar à variável de matriz** (*Append to array variable*) | (pode manter) | **Nome** (*Name*): `descricoes`. **Valor** (*Value*): **expressão "Item"** abaixo |
| 5 | **SharePoint → Criar arquivo** (*Create file*), fora do "Aplicar a cada" | `Salvar` | Mesmo site e pasta do B1. **Nome do arquivo** (*File Name*): `descricoes.json`. **Conteúdo do arquivo** (*File Content*): expressão `string(variables('descricoes'))` |

**Expressão "Ativas"** (abertas, concluídas nos últimos 14 dias e a configuração do CID Scrum):
```
or(less(item()?['percentComplete'], 100), greaterOrEquals(coalesce(item()?['completedDateTime'], ''), addDays(utcNow(), -14)), startsWith(item()?['title'], '⚙ Config Sprints'))
```

**Expressão "Item":**
```
addProperty(addProperty(json('{}'), 'id', items('ParaCadaTarefa')?['id']), 'description', body('Detalhes')?['description'])
```

Salve (**Salvar** / *Save*).

> **Por que 14 dias?** A sprint dura 2 semanas. As concluídas na sprint atual precisam dos pontos para o "entregue" e o burndown; as de sprints encerradas já estão resumidas na configuração do CID Scrum.

### Quantas ações isso gasta
O plano do Microsoft 365 tem um limite de ações do Power Automate por dia, por pessoa: algo em torno de **6.000**. O fluxo "Situação" gasta ~12 ações por execução, ~310 por dia. O fluxo "Pontos" gasta **2 ações por tarefa** (N = abertas + concluídas nos últimos 14 dias):

| N | Ações por dia (os dois fluxos) | Frequência do "Pontos" |
|---|---|---|
| até ~60 | até ~2.000 | de hora em hora (como acima) |
| ~150 | ~4.300 | de hora em hora |
| acima de ~200 | passaria do limite | a cada 2 horas: **Nestas horas** `7, 9, 11, 13, 15, 17, 19` |

**Para saber o seu N:** depois de um teste, abra a execução do fluxo "Pontos" e veja quantas repetições o "Aplicar a cada" (*Apply to each*) fez.

---

## Parte C — Testar os fluxos

1. Em cada fluxo: **Testar → Manualmente → Testar → Executar fluxo** (*Test → Manually → Test → Run flow*). O "Pontos" pode levar alguns minutos.
2. Todas as etapas devem ficar com ✓ verde.
3. Na pasta `CID Scrum` do SharePoint devem aparecer `situacao.json` e `descricoes.json`.

Para testar o Power BI antes dos fluxos estarem prontos, envie para essa pasta os arquivos de exemplo [`exemplo-situacao.json`](exemplo-situacao.json) e [`exemplo-descricoes.json`](exemplo-descricoes.json), renomeados para `situacao.json` e `descricoes.json`.

---

## Parte D — Manutenção

- **Dono dos fluxos:** os fluxos rodam com as suas conexões. Em cada um, abra **Detalhes do fluxo → Proprietários** (*Details → Owners*) e adicione alguém da equipe como coproprietário, para não pararem quando você estiver ausente.
- **Avisos de falha:** o Power Automate manda e-mail ao dono quando um fluxo falha várias vezes. Se chegar, abra o **Histórico de execuções** (*Run history*) e veja a etapa em vermelho.
- **Cópia de segurança:** o `situacao.json` guarda a configuração do CID Scrum a cada 30 minutos, e o SharePoint mantém o **histórico de versões**. Se as sprints sumirem do app, baixe uma versão anterior e importe em **Equipe → Recuperar configuração → Importar um backup**.
- **Rótulo novo no Planner:** abra o CID Scrum uma vez para ele copiar o nome, e marque na aba Equipe se é área demandante.
- **Anotações por mais tempo para os demandantes:** hoje elas aparecem até 14 dias depois da conclusão. Para 30 dias, troque `-14` por `-30` na expressão "Ativas". Isso aumenta o N da tabela de custo: confira se cabe ou rode o "Pontos" a cada 2 horas.

---

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| Etapa **Criar arquivo** dá erro de arquivo já existente | Troque por **SharePoint → Atualizar arquivo** (*Update file*), escolhendo o arquivo da pasta (`situacao.json` ou `descricoes.json`), com o mesmo conteúdo da etapa original. |
| Faltam tarefas nos arquivos | Nas **Configurações** (*Settings*) da etapa `Tarefas` (nos dois fluxos), se existir a opção **Paginação** (*Pagination*), ative com limite `5000`. |
| Fluxos passam do limite diário de ações | Rode o fluxo "Pontos" a cada 2 horas (tabela "Quantas ações isso gasta"). O "Situação" quase não gasta. |
| **Listar membros do grupo** dá erro | No fluxo "Situação", apague a etapa 3 e, na expressão "Montar", troque `body('Membros')?['value']` por `json('[]')`. No Power BI, a tabela `Pessoas` ficará vazia e os responsáveis aparecerão só pelo código. |
| Erro numa expressão: "*The template language expression … cannot be evaluated*" | Confira se a etapa citada na expressão tem exatamente o nome do guia (por exemplo, `Tarefas`, `Relevantes`, `ParaCadaTarefa`). |
| `config` vazio no `situacao.json` | A tarefa "⚙ Config Sprints (não apague)" não foi encontrada. Abra o CID Scrum: se ele pedir recuperação, siga a tela de recuperação. |
