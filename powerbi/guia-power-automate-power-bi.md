# CID Scrum no Power BI interno da equipe

Relatório da equipe: pontos, sprints, velocidade, entregas por pessoa e rótulos. Para o relatório dos demandantes, veja o [guia do relatório dos demandantes](guia-relatorio-demandantes.md).

## Antes de começar
Monte a **fonte de dados** seguindo o [guia da fonte de dados](guia-fonte-de-dados.md). São os dois fluxos do Power Automate, que geram `situacao.json` e `descricoes.json` na pasta `CID Scrum` do SharePoint. Este guia lê esses dois arquivos.

Para testar antes de os fluxos estarem prontos, envie para a pasta os arquivos [`exemplo-situacao.json`](exemplo-situacao.json) e [`exemplo-descricoes.json`](exemplo-descricoes.json), renomeados para `situacao.json` e `descricoes.json`.

---

## Parte A — Consultas

### A1. Endereço do site
Os fluxos gravam os arquivos na pasta `CID Scrum` de um site do SharePoint. Você só precisa do endereço do site: é o começo do endereço até o nome do site, com a barra no final.

Exemplo: `https://tcemggovbr.sharepoint.com/sites/CID/`

### A2. Criar as consultas
1. Abra o Power BI Desktop → **Relatório em branco** (*Blank report*).
2. **Página Inicial → Obter dados → Consulta nula** (*Home → Get data → Blank query*). Abre o **Editor do Power Query** (*Power Query Editor*) com uma consulta nova, `Consulta1`.
3. **Página Inicial → Editor Avançado** (*Home → Advanced Editor*) → apague tudo → cole o código da consulta → **Concluído** (*Done*).
4. Renomeie a consulta **exatamente** como no título: no painel **Consultas** (*Queries*), à esquerda, clique duas vezes no nome e digite.
5. Para a próxima, ainda no Editor do Power Query: **Página Inicial → Nova Fonte → Consulta Nula** (*Home → New Source → Blank Query*). Repita os passos 3 e 4.

Faça as consultas **na ordem** abaixo.
- **`Fonte`:** se o seu site for outro, troque o endereço na linha `Site` pelo do passo A1. Aparece uma faixa amarela pedindo credenciais: **Editar Credenciais** (*Edit Credentials*) → **Conta organizacional → Entrar** (*Organizational account → Sign in*) com a conta do TCE → **Conectar** (*Connect*). Se a janela pedir um nível, escolha o primeiro, `https://tcemggovbr.sharepoint.com/`.
- **`fnTag` e `fnData`:** são funções, por isso aparece uma tela com o botão **Invocar** (*Invoke*). Não clique, só renomeie.
- **`Config`:** aparece como uma lista de campos, não como tabela. É assim mesmo.

#### `Fonte`
```powerquery
let
    // Endereço do site do SharePoint (passo A1), com a barra no final
    Site = "https://tcemggovbr.sharepoint.com/sites/CID/",
    Arquivos = SharePoint.Files(Site, [ApiVersion = 15]),
    // Só os arquivos da pasta CID Scrum (o caminho vem com espaços, sem %20)
    NaPasta = Table.SelectRows(Arquivos, each Text.Contains([Folder Path], "/CID Scrum/")),
    Ler = (nome as text) => Json.Document(NaPasta{[Name = nome]}[Content], 65001),
    Situacao = Ler("situacao.json"),
    Lista = Ler("descricoes.json"),
    // Registro id da tarefa -> descrição, para achar os pontos e a sprint de cada tarefa
    Descricoes = Record.FromList(List.Transform(Lista, each Record.FieldOrDefault(_, "description", null)), List.Transform(Lista, each _[id])),
    Fonte = Situacao & [descricoes = Descricoes]
in
    Fonte
```

#### `fnTag`
```powerquery
// Lê uma tag do CID Scrum na descrição. Ex.: fnTag("[pts:5] [sprint:3]", "pts") = 5
(descricao as nullable text, nome as text) as nullable number =>
let
    Texto = if descricao = null then "" else descricao,
    Abre = "[" & nome & ":",
    Valor = if Text.Contains(Texto, Abre) then Text.BetweenDelimiters(Texto, Abre, "]") else null,
    Numero = if Valor = null then null else try Number.FromText(Valor, "en-US") otherwise null
in
    Numero
```

#### `fnData`
```powerquery
// Converte a data/hora da Graph (UTC) para a data no horário de Brasília
(valor as nullable text) as nullable date =>
    if valor = null or valor = "" then null
    else DateTime.Date(DateTimeZone.RemoveZone(DateTimeZone.SwitchZone(DateTimeZone.FromText(valor), -3)))
```

#### `Config`
```powerquery
// Configuração do CID Scrum (sprints, capacidades, rótulos), guardada na tarefa "⚙ Config Sprints (não apague)".
// Vem do situacao.json (campo config); se faltar, da lista de descrições.
let
    DoSituacao = Record.FieldOrDefault(Fonte, "config", null),
    Tarefa = List.First(List.Select(Fonte[tarefas], each Text.Contains(Record.FieldOrDefault(_, "title", "") ?? "", "Config Sprints (não apague)")), null),
    DasDescricoes = if Tarefa = null then null else Record.FieldOrDefault(Fonte[descricoes], Tarefa[id], null),
    Texto = if DoSituacao <> null and DoSituacao <> "" then DoSituacao else DasDescricoes,
    Posicao = if Texto = null then -1 else Text.PositionOf(Texto, "{"),
    Resultado = if Posicao < 0 then [sprints = {}, members = [], defaultCapacity = 8] else Json.Document(Text.Middle(Texto, Posicao))
in
    Resultado
```

#### `Tarefas`
```powerquery
let
    Lista = List.Select(Fonte[tarefas], each not Text.StartsWith(Record.FieldOrDefault(_, "title", "") ?? "", "⚙ Config Sprints")),
    ListaBuckets = Record.FieldOrDefault(Fonte, "buckets", {}),
    NomesBuckets = Record.FromList(List.Transform(ListaBuckets, each _[name]), List.Transform(ListaBuckets, each _[id])),
    Linha = (t as record) as record =>
        let
            Desc = Record.FieldOrDefault(Fonte[descricoes], t[id], null),
            Perc = Record.FieldOrDefault(t, "percentComplete", 0) ?? 0,
            Prio = Record.FieldOrDefault(t, "priority", null),
            BId = Record.FieldOrDefault(t, "bucketId", null)
        in
            [
                TarefaId = t[id],
                Titulo = Record.FieldOrDefault(t, "title", null),
                Bucket = if BId = null then null else Record.FieldOrDefault(NomesBuckets, BId, null),
                Status = if Perc >= 100 then "Concluída" else if Perc > 0 then "Em andamento" else "Não iniciada",
                Prioridade = if Prio = null then null else if Prio <= 1 then "Urgente" else if Prio <= 4 then "Importante" else if Prio <= 7 then "Média" else "Baixa",
                Pontos = fnTag(Desc, "pts"),
                SprintId = fnTag(Desc, "sprint"),
                Criada = fnData(Record.FieldOrDefault(t, "createdDateTime", null)),
                Inicio = fnData(Record.FieldOrDefault(t, "startDateTime", null)),
                DataConclusao = fnData(Record.FieldOrDefault(t, "dueDateTime", null)),
                ConcluidaEm = fnData(Record.FieldOrDefault(t, "completedDateTime", null))
            ],
    Colunas = {"TarefaId", "Titulo", "Bucket", "Status", "Prioridade", "Pontos", "SprintId", "Criada", "Inicio", "DataConclusao", "ConcluidaEm"},
    Tabela = Table.FromRecords(List.Transform(Lista, Linha), Colunas, MissingField.UseNull),
    Tipos = Table.TransformColumnTypes(Tabela, {{"TarefaId", type text}, {"Titulo", type text}, {"Bucket", type text}, {"Status", type text}, {"Prioridade", type text}, {"Pontos", type number}, {"SprintId", Int64.Type}, {"Criada", type date}, {"Inicio", type date}, {"DataConclusao", type date}, {"ConcluidaEm", type date}})
in
    Tipos
```

#### `TarefaResponsaveis`
Uma linha por tarefa e responsável. Com dois responsáveis, os pontos são divididos, como no CID Scrum.
```powerquery
let
    Lista = List.Select(Fonte[tarefas], each not Text.StartsWith(Record.FieldOrDefault(_, "title", "") ?? "", "⚙ Config Sprints")),
    Responsaveis = (t as record) as list =>
        let
            A = Record.FieldOrDefault(t, "assignments", null),
            B = Record.FieldOrDefault(t, "_assignments", null)
        in
            if A is record then Record.FieldNames(A)
            else if B is list then List.RemoveNulls(List.Transform(B, each Record.FieldOrDefault(_, "userId", null)))
            else {},
    Linhas = (t as record) as list =>
        let
            Ids = Responsaveis(t),
            Qtde = List.Count(Ids),
            Pts = fnTag(Record.FieldOrDefault(Fonte[descricoes], t[id], null), "pts")
        in
            List.Transform(Ids, (pessoa) => [TarefaId = t[id], PessoaId = pessoa, PontosDaPessoa = if Pts = null then null else Pts / Qtde]),
    Tabela = Table.FromRecords(List.Combine(List.Transform(Lista, Linhas)), {"TarefaId", "PessoaId", "PontosDaPessoa"}, MissingField.UseNull),
    Tipos = Table.TransformColumnTypes(Tabela, {{"TarefaId", type text}, {"PessoaId", type text}, {"PontosDaPessoa", type number}})
in
    Tipos
```

#### `Pessoas`
```powerquery
let
    Membros = Table.FromRecords(Record.FieldOrDefault(Fonte, "membros", {}), {"id", "displayName", "mail"}, MissingField.UseNull),
    Renomeada = Table.RenameColumns(Membros, {{"id", "PessoaId"}, {"displayName", "Pessoa"}, {"mail", "Email"}}),
    Padrao = Record.FieldOrDefault(Config, "defaultCapacity", 8),
    Capacidades = Record.FieldOrDefault(Config, "members", []),
    ComCapacidade = Table.AddColumn(Renomeada, "Capacidade", each Record.FieldOrDefault(Record.FieldOrDefault(Capacidades, [PessoaId], []), "capacity", Padrao), type number),
    ComParticipa = Table.AddColumn(ComCapacidade, "Participa", each Record.FieldOrDefault(Record.FieldOrDefault(Capacidades, [PessoaId], []), "active", true), type logical),
    Tipos = Table.TransformColumnTypes(ComParticipa, {{"PessoaId", type text}, {"Pessoa", type text}, {"Email", type text}})
in
    Tipos
```

#### `Sprints`
```powerquery
let
    Lista = Record.FieldOrDefault(Config, "sprints", {}),
    Tabela = Table.FromRecords(Lista, {"id", "name", "start", "end", "goal", "status", "committed", "result"}, MissingField.UseNull),
    ComEntregue = Table.AddColumn(Tabela, "Entregue", each if [result] = null then null else Record.FieldOrDefault([result], "delivered", null), type nullable number),
    ComSituacao = Table.AddColumn(ComEntregue, "Situação", each if [status] = "active" then "Ativa" else if [status] = "closed" then "Encerrada" else "Planejada", type text),
    SemColunas = Table.RemoveColumns(ComSituacao, {"result", "status"}),
    Renomeada = Table.RenameColumns(SemColunas, {{"id", "SprintId"}, {"name", "Sprint"}, {"start", "Inicio"}, {"end", "Fim"}, {"goal", "Objetivo"}, {"committed", "Comprometido"}}),
    Tipos = Table.TransformColumnTypes(Renomeada, {{"SprintId", Int64.Type}, {"Sprint", type text}, {"Inicio", type date}, {"Fim", type date}, {"Objetivo", type text}, {"Comprometido", type number}}, "en-US")
in
    Tipos
```

#### `EntregasHistorico`
O que cada pessoa entregou nas sprints encerradas, como foi gravado pelo CID Scrum ao concluir cada sprint. Vale mesmo para sprints mais antigas que os 30 dias do fluxo "Situação".
```powerquery
let
    ListaSprints = Record.FieldOrDefault(Config, "sprints", {}),
    Encerradas = List.Select(ListaSprints, each Record.FieldOrDefault(_, "status", "") = "closed" and Record.FieldOrDefault(_, "result", null) <> null),
    Linhas = (s as record) as list =>
        let
            Por = Record.FieldOrDefault(s[result], "perPerson", []),
            Ids = List.Select(Record.FieldNames(Por), (p) => p <> "")
        in
            List.Transform(Ids, (p) => [SprintId = s[id], PessoaId = p, PontosEntregues = Record.Field(Por, p)]),
    Tabela = Table.FromRecords(List.Combine(List.Transform(Encerradas, Linhas)), {"SprintId", "PessoaId", "PontosEntregues"}, MissingField.UseNull),
    Tipos = Table.TransformColumnTypes(Tabela, {{"SprintId", Int64.Type}, {"PessoaId", type text}, {"PontosEntregues", type number}})
in
    Tipos
```

#### `TarefaRotulos`
```powerquery
let
    Lista = List.Select(Fonte[tarefas], each not Text.StartsWith(Record.FieldOrDefault(_, "title", "") ?? "", "⚙ Config Sprints")),
    Linhas = (t as record) as list =>
        let
            R = Record.FieldOrDefault(t, "appliedCategories", null),
            Codigos = if R is record then List.Select(Record.FieldNames(R), (c) => Record.Field(R, c) = true) else {}
        in
            List.Transform(Codigos, (c) => [TarefaId = t[id], Codigo = c]),
    Tabela = Table.FromRecords(List.Combine(List.Transform(Lista, Linhas)), {"TarefaId", "Codigo"}, MissingField.UseNull),
    Tipos = Table.TransformColumnTypes(Tabela, {{"TarefaId", type text}, {"Codigo", type text}})
in
    Tipos
```

#### `Rotulos`
Os nomes dos rótulos e quais são **área demandante** vêm do CID Scrum (aba **Equipe → Rótulos do plano**), dentro da configuração. Não há nada para digitar aqui.
```powerquery
let
    Nomes = Record.FieldOrDefault(Config, "labels", []),
    Areas = Record.FieldOrDefault(Config, "areaLabels", {}),
    Cores = {"Rosa (Pink)", "Vermelho (Red)", "Amarelo (Yellow)", "Verde (Green)", "Azul (Blue)", "Roxo (Purple)", "Bronze (Bronze)", "Lima (Lime)", "Água (Aqua)", "Cinza (Gray)", "Prata (Silver)", "Marrom (Brown)", "Cranberry (Cranberry)", "Laranja (Orange)", "Pêssego (Peach)", "Calêndula (Marigold)", "Verde-claro (Light green)", "Verde-escuro (Dark green)", "Azul-petróleo (Teal)", "Azul-claro (Light blue)", "Azul-escuro (Dark blue)", "Lavanda (Lavender)", "Ameixa (Plum)", "Cinza-claro (Light gray)", "Cinza-escuro (Dark gray)"},
    Linhas = List.Transform({1..25}, (n) => [
        Codigo = "category" & Text.From(n),
        Cor = Cores{n - 1},
        Rotulo = Record.FieldOrDefault(Nomes, "category" & Text.From(n), null),
        AreaDemandante = List.Contains(Areas, "category" & Text.From(n))
    ]),
    Tabela = Table.FromRecords(Linhas, {"Codigo", "Cor", "Rotulo", "AreaDemandante"}),
    Tipos = Table.TransformColumnTypes(Tabela, {{"Codigo", type text}, {"Cor", type text}, {"Rotulo", type text}, {"AreaDemandante", type logical}})
in
    Tipos
```

### A3. Desligar o carregamento das consultas auxiliares
`Fonte` e `Config` são dados intermediários, e `fnTag` e `fnData` são funções. Clique com o botão direito em `Fonte` e em `Config` → desmarque **Habilitar carga** (*Enable load*). Depois: **Fechar e Aplicar** (*Close & Apply*).

---

## Parte B — Relacionamentos e medidas

### Relacionamentos
Em **Exibição de modelo** (*Model view*), confira ou crie (arrastando a coluna de uma tabela para a outra):

| De (lado "1") | Para (lado "vários") | Direção do filtro (*Cross filter direction*) |
|---|---|---|
| `Sprints[SprintId]` | `Tarefas[SprintId]` | Única |
| `Tarefas[TarefaId]` | `TarefaResponsaveis[TarefaId]` | **Ambas** |
| `Pessoas[PessoaId]` | `TarefaResponsaveis[PessoaId]` | Única |
| `Tarefas[TarefaId]` | `TarefaRotulos[TarefaId]` | **Ambas** |
| `Rotulos[Codigo]` | `TarefaRotulos[Codigo]` | Única |
| `Sprints[SprintId]` | `EntregasHistorico[SprintId]` | Única |
| `Pessoas[PessoaId]` | `EntregasHistorico[PessoaId]` | Única |

"Ambas" (*Both*) permite filtrar as tarefas por pessoa e por rótulo. "Única" é *Single*.

### Medidas
Na tabela `Tarefas`: **Nova medida** (*New measure*) e cole uma por vez.

```dax
Pontos = SUM ( Tarefas[Pontos] )
```
```dax
Pontos entregues = CALCULATE ( [Pontos], Tarefas[Status] = "Concluída" )
```
```dax
Entregue na sprint =
VAR Gravado = SUM ( Sprints[Entregue] )
RETURN IF ( NOT ISBLANK ( Gravado ), Gravado, [Pontos entregues] )
```
```dax
Velocidade média =
VAR Encerradas = FILTER ( ALL ( Sprints ), Sprints[Situação] = "Encerrada" )
VAR Ultimas = TOPN ( 3, Encerradas, Sprints[Fim], DESC )
RETURN AVERAGEX ( Ultimas, Sprints[Entregue] )
```
```dax
Taxa de entrega =
VAR Encerradas = FILTER ( Sprints, Sprints[Situação] = "Encerrada" && NOT ISBLANK ( Sprints[Comprometido] ) )
RETURN DIVIDE ( SUMX ( Encerradas, Sprints[Entregue] ), SUMX ( Encerradas, Sprints[Comprometido] ) )
```
> Sprints reconstruídas pela recuperação do CID Scrum ficam com **Comprometido em branco** (o valor original se perdeu). A medida acima as deixa de fora para a taxa não passar de 100%.
```dax
Entregue por pessoa = CALCULATE ( SUM ( TarefaResponsaveis[PontosDaPessoa] ), Tarefas[Status] = "Concluída" )
```
```dax
Entregue por pessoa (sprints encerradas) = SUM ( EntregasHistorico[PontosEntregues] )
```

> **Pontos e sprint** aparecem nas tarefas abertas e nas concluídas nos últimos 14 dias, as que o fluxo "Pontos" lê. Para sprints encerradas, use `Sprints[Entregue]`, `[Entregue na sprint]` e `[Entregue por pessoa (sprints encerradas)]`, que vêm do resumo gravado pelo CID Scrum ao concluir cada sprint.

Ideias de visuais:
- **Colunas** por `Sprints[Sprint]` com `Sprints[Comprometido]` e `[Entregue na sprint]`.
- **Barras** por `Pessoas[Pessoa]` com `[Entregue por pessoa]`.
- **Matriz** de `Tarefas[Bucket]` × `Tarefas[Status]`.
- **Segmentação** por `Rotulos[Rotulo]` para ver as demandas por área solicitante.

---

## Parte C — Publicar e atualizar sozinho

1. **Publicar** (*Home → Publish*) → escolha o workspace.
2. No **Power BI Service**, no workspace, abra o **modelo semântico** (*semantic model*) → **Configurações** (*Settings*).
3. **Credenciais da fonte de dados → Editar credenciais → OAuth2 → Entrar** (*Data source credentials → Edit credentials → OAuth2 → Sign in*) com a conta do TCE.
4. **Atualizar → Configurar uma agenda de atualização** (*Refresh → Configure a refresh schedule*): ative, fuso **(UTC-03:00) Brasília** e adicione os **8 horários** que a licença Pro permite, espalhados no expediente: **08:00, 09:30, 11:00, 12:30, 14:00, 15:30, 17:00 e 18:30**.
5. Precisa ver algo mais recente entre esses horários? No modelo semântico, clique em **Atualizar agora** (*Refresh now*). A atualização manual não entra no limite de 8 por dia, e os arquivos já estarão com no máximo 30 min (situação) e 1 h (pontos) de atraso.

---

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| Tarefa nova aparece **sem pontos** | Normal até a próxima execução do fluxo "Pontos" (até 1 h). |
| Concluídas há mais de 14 dias aparecem **sem pontos** | Esperado: use as medidas de sprints encerradas (Parte B). |
| Power BI: "Acesso ao recurso é proibido" (*Access to the resource is forbidden*) | Em **Configurações da fonte de dados** (*Data source settings*), apague a permissão e entre de novo com **Conta organizacional** (*Organizational account*). |
| "Não foi possível autenticar com as credenciais fornecidas" | **Arquivo → Opções e configurações → Configurações da fonte de dados** (*Data source settings*) → **Permissões globais**: limpe as permissões de `tcemggovbr.sharepoint.com`. Depois **Editar Credenciais → Conta organizacional → Entrar como um usuário diferente**, com a conta do TCE. |
| "A chave não correspondia a nenhuma linha na tabela" (*The key didn't match any rows*) | A consulta `Fonte` não achou o arquivo na pasta. Confira se a pasta se chama `CID Scrum` e se o filtro está com espaço, não `%20`. Para ver os caminhos, clique na etapa `Arquivos` da `Fonte` e olhe a coluna **Folder Path**. |
| Coluna de pessoas vazia em `TarefaResponsaveis` | Abra o `situacao.json` e veja como vêm os responsáveis numa tarefa. Me mande um trecho, sem as anotações, que eu ajusto a consulta. |

Problemas nos fluxos (arquivo, paginação, limite de ações) estão no [guia da fonte de dados](guia-fonte-de-dados.md#problemas-comuns).
