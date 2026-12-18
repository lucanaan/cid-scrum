# Relatório "Demandas da CID" no Power BI (para os demandantes)

Relatório para as áreas que pedem trabalho à CID acompanharem as próprias demandas: em que etapa estão, quem está cuidando, a previsão e as anotações. Todo o TCE vê tudo, com filtro por área, e o acesso é por um **App** do Power BI.

**O demandante vê:** etapa (coluna do Planner), status, prioridade, responsáveis, sprint, previsão e anotações de cada cartão. Também vê os totais por área e etapa e quantas demandas foram concluídas por semana.

**O demandante não vê:**
- pontos, capacidade e velocidade;
- as tags `[pts:N]` e `[sprint:N]`;
- o que estiver nas anotações a partir de uma linha com `[interno]`;
- a pasta do SharePoint com os arquivos.

> **Uma linha = um cartão do Planner.** Uma demanda (código) pode ter mais de um cartão: partes da mesma demanda ou repetições de uma tarefa recorrente.

## Antes de começar
1. A **fonte de dados** precisa estar rodando: os dois fluxos do [guia da fonte de dados](guia-fonte-de-dados.md) geram `situacao.json` e `descricoes.json` na pasta `CID Scrum` do SharePoint.
2. **Áreas demandantes** marcadas no CID Scrum: aba **Equipe → Rótulos do plano**, coluna **Área demandante**. Cartão sem rótulo de área aparece como **"Sem área"**.
3. **Power BI Desktop** atualizado, entrando com a conta do TCE.
4. Baixe o tema [`tema-cid.json`](tema-cid.json). No GitHub, abra o arquivo e clique em **Download raw file** (ícone de seta para baixo).

### Como as anotações aparecem
A coluna **Anotações** é a descrição do cartão, com quatro mudanças:
- as tags do CID Scrum (`[pts:5] [sprint:3]`) somem;
- os asteriscos de negrito (`**`) somem;
- linhas em branco repetidas viram uma só;
- **a partir da primeira linha que contém `[interno]`, nada aparece**, nem essa linha. Maiúsculas e minúsculas tanto faz.

Então, para registrar algo só para a equipe, escreva no fim da descrição:

```text
Ajuste do filtro feito; falta a homologação pela área.
Previsão: próxima sprint.
[interno]
Fornecedor ainda não respondeu; não divulgar prazo.
```

O demandante vê só as duas primeiras linhas. O **título** do cartão sempre aparece inteiro.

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

Faça as consultas **na ordem** abaixo: `Fonte`, `fnData`, `Config`, `Pessoas`, `Demandas` e `Atualizacao`.
- **`Fonte`:** se o seu site for outro, troque o endereço na linha `Site` pelo do passo A1. Aparece uma faixa amarela pedindo credenciais: **Editar Credenciais** (*Edit Credentials*) → **Conta organizacional → Entrar** (*Organizational account → Sign in*) com a conta do TCE → **Conectar** (*Connect*). Se a janela pedir um nível, escolha o primeiro, `https://tcemggovbr.sharepoint.com/`.
- **`fnData`:** é uma função, por isso aparece uma tela com o botão **Invocar** (*Invoke*). Não clique, só renomeie.
- **`Config` e `Pessoas`:** aparecem como uma lista de campos, não como tabela. É assim mesmo.

#### `Fonte`
Lê os dois arquivos da pasta.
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
    // Registro id da tarefa -> descrição
    Descricoes = Record.FromList(List.Transform(Lista, each Record.FieldOrDefault(_, "description", null)), List.Transform(Lista, each _[id])),
    Fonte = Situacao & [descricoes = Descricoes]
in
    Fonte
```

#### `fnData`
```powerquery
// Converte a data/hora da Graph (UTC) para a data no horário de Brasília
(valor as nullable text) as nullable date =>
    if valor = null or valor = "" then null
    else DateTime.Date(DateTimeZone.RemoveZone(DateTimeZone.SwitchZone(DateTimeZone.FromText(valor), -3)))
```

#### `Config`
Configuração do CID Scrum: sprints e rótulos.
```powerquery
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

#### `Pessoas`
Nome de cada pessoa do grupo do plano, pelo id. É uma consulta auxiliar.
```powerquery
let
    Membros = Record.FieldOrDefault(Fonte, "membros", {}),
    Nomes = Record.FromList(List.Transform(Membros, each Record.FieldOrDefault(_, "displayName", null) ?? "Sem nome"), List.Transform(Membros, each _[id]))
in
    Nomes
```

#### `Demandas`
Uma linha por cartão. As tarefas de configuração do CID Scrum ficam de fora.
```powerquery
let
    Hoje = DateTime.Date(DateTimeZone.RemoveZone(DateTimeZone.SwitchZone(DateTimeZone.UtcNow(), -3))),
    Lista = List.Select(Fonte[tarefas], each not Text.Contains(Record.FieldOrDefault(_, "title", "") ?? "", "Config Sprints")),

    // Etapas = buckets, na ordem das colunas do Planner (orderHint do maior para o menor)
    Buckets = List.Sort(Record.FieldOrDefault(Fonte, "buckets", {}), (a, b) => Comparer.Ordinal(b[orderHint], a[orderHint])),
    NomeEtapa = Record.FromList(List.Transform(Buckets, each _[name]), List.Transform(Buckets, each _[id])),
    OrdemEtapa = Record.FromList({1..List.Count(Buckets)}, List.Transform(Buckets, each _[id])),

    // Rótulos: nomes e áreas demandantes, marcados no CID Scrum (aba Equipe)
    NomeRotulo = Record.FieldOrDefault(Config, "labels", []),
    Areas = Record.FieldOrDefault(Config, "areaLabels", {}),

    // Sprints da configuração, pelo número
    ListaSprints = Record.FieldOrDefault(Config, "sprints", {}),
    Sprints = Record.FromList(ListaSprints, List.Transform(ListaSprints, each Text.From(_[id]))),

    Digitos = {"0", "1", "2", "3", "4", "5", "6", "7", "8", "9"},
    // Valor de uma tag do CID Scrum. Ex.: Tag("[pts:5] [sprint:3]", "sprint") = "3"
    Tag = (texto as text, nome as text) as nullable text =>
        if Text.Contains(texto, "[" & nome & ":") then Text.Trim(Text.BetweenDelimiters(texto, "[" & nome & ":", "]")) else null,
    // Tira todas as ocorrências de uma tag
    SemTag = (texto as text, nome as text) as text =>
        let
            Partes = Text.Split(texto, "[" & nome & ":")
        in
            Text.Combine({List.First(Partes)} & List.Transform(List.Skip(Partes, 1), each Text.AfterDelimiter(_, "]"))),
    // Anotações para o demandante: sem tags, sem ** e sem nada a partir da linha com [interno]
    Anotacoes = (descricao as nullable text) as nullable text =>
        let
            Texto = Text.Replace(Text.Replace(descricao ?? "", "#(cr)#(lf)", "#(lf)"), "#(cr)", "#(lf)"),
            SemTags = SemTag(SemTag(Texto, "pts"), "sprint"),
            Linhas = List.Transform(Text.Split(SemTags, "#(lf)"), each Text.TrimEnd(Text.Replace(_, "**", ""))),
            Corte = List.PositionOf(List.Transform(Linhas, each Text.Contains(Text.Lower(_), "[interno]")), true),
            Visiveis = if Corte >= 0 then List.FirstN(Linhas, Corte) else Linhas,
            // No máximo uma linha em branco seguida
            Compactas = List.Accumulate(Visiveis, {}, (feitas, linha) =>
                if Text.Trim(linha) = "" then (if List.IsEmpty(feitas) or List.Last(feitas) = "" then feitas else feitas & {""})
                else feitas & {linha}),
            Final = Text.Trim(Text.Combine(Compactas, "#(lf)"))
        in
            if Final = "" then null else Final,

    Linha = (t as record) as record =>
        let
            Titulo = Text.Trim(Record.FieldOrDefault(t, "title", "") ?? ""),
            Primeira = Text.BeforeDelimiter(Titulo, " "),
            TemCodigo = Text.Contains(Primeira, "_") and Text.Length(Text.Select(Primeira, Digitos)) >= 6,
            R = Record.FieldOrDefault(t, "appliedCategories", null),
            Rotulos = if R is record then List.Select(Record.FieldNames(R), (c) => Record.Field(R, c) = true) else {},
            NomesArea = List.Sort(List.Transform(List.Select(Rotulos, (c) => List.Contains(Areas, c)), (c) => Record.FieldOrDefault(NomeRotulo, c, c))),
            NomesTipo = List.Sort(List.RemoveNulls(List.Transform(List.Select(Rotulos, (c) => not List.Contains(Areas, c)), (c) => Record.FieldOrDefault(NomeRotulo, c, null)))),
            BId = Record.FieldOrDefault(t, "bucketId", "") ?? "",
            Perc = Record.FieldOrDefault(t, "percentComplete", 0) ?? 0,
            Prio = Record.FieldOrDefault(t, "priority", null),
            A = Record.FieldOrDefault(t, "assignments", null),
            B = Record.FieldOrDefault(t, "_assignments", null),
            Ids = if A is record then Record.FieldNames(A) else if B is list then List.RemoveNulls(List.Transform(B, each Record.FieldOrDefault(_, "userId", null))) else {},
            Nomes = List.Sort(List.Distinct(List.Transform(Ids, (p) => Record.FieldOrDefault(Pessoas, p, "Fora da equipe atual")))),
            Desc = Record.FieldOrDefault(Fonte[descricoes], t[id], null),
            NumSprint = if Desc = null then null else Tag(Desc, "sprint"),
            S = if NumSprint = null then null else Record.FieldOrDefault(Sprints, NumSprint, null),
            DiaMes = (d) => try Date.ToText(Date.FromText(Text.Start(d, 10)), "dd/MM") otherwise "?",
            SituacaoSprint = if S = null then "" else Record.FieldOrDefault(S, "status", ""),
            Criada = fnData(Record.FieldOrDefault(t, "createdDateTime", null)),
            Concluida = if Perc >= 100 then fnData(Record.FieldOrDefault(t, "completedDateTime", null)) else null
        in
            [
                TarefaId = t[id],
                Demanda = Titulo,
                #"Código" = if TemCodigo then Primeira else "Sem código",
                #"Título" = if TemCodigo then Text.Trim(Text.AfterDelimiter(Titulo, " ")) else Titulo,
                #"Área" = if List.IsEmpty(NomesArea) then "Sem área" else Text.Combine(NomesArea, ", "),
                Tipo = if List.IsEmpty(NomesTipo) then null else Text.Combine(NomesTipo, ", "),
                Etapa = Record.FieldOrDefault(NomeEtapa, BId, null),
                EtapaOrdem = Record.FieldOrDefault(OrdemEtapa, BId, null),
                Status = if Perc >= 100 then "Concluída" else if Perc > 0 then "Em andamento" else "Não iniciada",
                StatusOrdem = if Perc >= 100 then 3 else if Perc > 0 then 2 else 1,
                Prioridade = if Prio = null then null else if Prio <= 1 then "Urgente" else if Prio <= 4 then "Importante" else if Prio <= 7 then "Média" else "Baixa",
                PrioridadeOrdem = if Prio = null then null else if Prio <= 1 then 1 else if Prio <= 4 then 2 else if Prio <= 7 then 3 else 4,
                #"Responsáveis" = if List.IsEmpty(Nomes) then "Sem responsável" else Text.Combine(Nomes, ", "),
                Sprint = if S = null then null else (Record.FieldOrDefault(S, "name", null) ?? ("Sprint " & NumSprint)) & " (" & DiaMes(Record.FieldOrDefault(S, "start", "")) & " a " & DiaMes(Record.FieldOrDefault(S, "end", "")) & ")",
                #"Situação da sprint" = if S = null then "Sem sprint" else if SituacaoSprint = "active" then "Atual" else if SituacaoSprint = "closed" then "Encerrada" else "Planejada",
                #"Previsão" = fnData(Record.FieldOrDefault(t, "dueDateTime", null)),
                #"Criada em" = Criada,
                #"Concluída em" = Concluida,
                #"Semana da conclusão" = if Concluida = null then null else Date.StartOfWeek(Concluida, Day.Monday),
                #"Dias em aberto" = if Perc < 100 and Criada <> null then Duration.Days(Hoje - Criada) else null,
                #"Dias até concluir" = if Concluida <> null and Criada <> null then Duration.Days(Concluida - Criada) else null,
                #"Anotações" = Anotacoes(Desc),
                CorStatus = if Perc >= 100 then "#d4f1da" else if Perc > 0 then "#d9ebfa" else "#ecebe7",
                CorPrioridade = if Prio = null then null else if Prio <= 1 then "#b42323" else if Prio <= 4 then "#8a5a00" else null
            ],

    Colunas = {"TarefaId", "Demanda", "Código", "Título", "Área", "Tipo", "Etapa", "EtapaOrdem", "Status", "StatusOrdem", "Prioridade", "PrioridadeOrdem", "Responsáveis", "Sprint", "Situação da sprint", "Previsão", "Criada em", "Concluída em", "Semana da conclusão", "Dias em aberto", "Dias até concluir", "Anotações", "CorStatus", "CorPrioridade"},
    Tabela = Table.FromRecords(List.Transform(Lista, Linha), Colunas, MissingField.UseNull),
    Tipos = Table.TransformColumnTypes(Tabela, {{"TarefaId", type text}, {"Demanda", type text}, {"Código", type text}, {"Título", type text}, {"Área", type text}, {"Tipo", type text}, {"Etapa", type text}, {"EtapaOrdem", Int64.Type}, {"Status", type text}, {"StatusOrdem", Int64.Type}, {"Prioridade", type text}, {"PrioridadeOrdem", Int64.Type}, {"Responsáveis", type text}, {"Sprint", type text}, {"Situação da sprint", type text}, {"Previsão", type date}, {"Criada em", type date}, {"Concluída em", type date}, {"Semana da conclusão", type date}, {"Dias em aberto", Int64.Type}, {"Dias até concluir", Int64.Type}, {"Anotações", type text}, {"CorStatus", type text}, {"CorPrioridade", type text}})
in
    Tipos
```

O que tem em cada coluna:

| Coluna | O que é |
|---|---|
| `Demanda` | Título completo do cartão, como no Planner |
| `Código` | Começo do título (ex.: `CID261021_093000`). "Sem código" se o título não começar com um código |
| `Título` | Título sem o código |
| `Área` | Rótulos marcados como área demandante. "Sem área" se não tiver nenhum |
| `Tipo` | Os outros rótulos que têm nome (ex.: DEV Soluções) |
| `Etapa` | Coluna (bucket) do Planner, na ordem do quadro |
| `Status` | Não iniciada, Em andamento ou Concluída, pelo progresso do cartão |
| `Prioridade` | Urgente, Importante, Média ou Baixa |
| `Responsáveis` | Nomes de quem está atribuído. "Sem responsável" ou "Fora da equipe atual" (quem não é mais membro do grupo do plano) |
| `Sprint` | Ex.: "Sprint 3 (14/12 a 18/12)" |
| `Situação da sprint` | Atual, Encerrada, Planejada ou Sem sprint |
| `Previsão` | Data de conclusão do cartão. No CID Scrum, é o fim da sprint |
| `Criada em`, `Concluída em` | Datas no horário de Brasília |
| `Semana da conclusão` | Segunda-feira da semana em que o cartão foi concluído |
| `Dias em aberto` | Abertas: dias desde a criação, contados no dia da atualização |
| `Dias até concluir` | Concluídas: dias da criação à conclusão |
| `Anotações` | Descrição limpa (veja [Como as anotações aparecem](#como-as-anotações-aparecem)) |
| `TarefaId`, `EtapaOrdem`, `StatusOrdem`, `PrioridadeOrdem`, `CorStatus`, `CorPrioridade` | Colunas técnicas, para ordenar e colorir. Ficam ocultas (passo C5) |

#### `Atualizacao`
Quando o fluxo "Situação" gerou os dados, no horário de Brasília.
```powerquery
let
    Gerado = Record.FieldOrDefault(Fonte, "geradoEm", null),
    Quando = if Gerado = null then null else DateTimeZone.RemoveZone(DateTimeZone.SwitchZone(DateTimeZone.FromText(Gerado), -3)),
    Tabela = #table(type table [#"Gerado em" = nullable datetime], {{Quando}})
in
    Tabela
```

### A3. Desligar o carregamento das consultas auxiliares
Clique com o botão direito em `Fonte`, `Config` e `Pessoas` → desmarque **Habilitar carga** (*Enable load*). `fnData` é uma função e não carrega. Depois: **Fechar e Aplicar** (*Close & Apply*).

No painel **Dados** (*Data*) devem ficar só duas tabelas: `Demandas` (uma linha por cartão aberto ou concluído nos últimos 30 dias) e `Atualizacao` (uma linha).

---

## Parte B — Modelo

### B1. Desligar a data/hora automática
**Arquivo → Opções e configurações → Opções → ARQUIVO ATUAL → Carregamento de Dados** → desmarque **Data/hora automática** (*File → Options and settings → Options → CURRENT FILE → Data Load → Auto date/time*). Assim as datas aparecem como datas, sem a hierarquia Ano/Trimestre/Mês.

### B2. Ordem e formato das colunas
Na **Exibição de tabela** (*Table view*), tabela `Demandas`. Clique na coluna e use **Ferramentas de coluna** (*Column tools*):

| Coluna | **Classificar por coluna** (*Sort by column*) | **Formato** (*Format*) |
|---|---|---|
| `Etapa` | `EtapaOrdem` | |
| `Status` | `StatusOrdem` | |
| `Prioridade` | `PrioridadeOrdem` | |
| `Previsão`, `Criada em`, `Concluída em` | | `dd/MM/yyyy` |
| `Semana da conclusão` | | `dd/MM` |

Com isso, filtros, tabelas e gráficos mostram as etapas na ordem do quadro do Planner, e o status vai de "Não iniciada" a "Concluída".

### B3. Medidas
Na tabela `Demandas`: **Nova medida** (*New measure*) e cole uma por vez.

```dax
Cartões = COUNTROWS ( Demandas )
```
```dax
Em aberto = CALCULATE ( [Cartões], Demandas[Status] <> "Concluída" )
```
```dax
Em andamento = CALCULATE ( [Cartões], Demandas[Status] = "Em andamento" )
```
```dax
Concluídas (30 dias) = CALCULATE ( [Cartões], Demandas[Status] = "Concluída" )
```
```dax
Na sprint atual = CALCULATE ( [Cartões], Demandas[Situação da sprint] = "Atual", REMOVEFILTERS ( Demandas[Status] ) )
```
```dax
Tempo médio de atendimento (dias) =
VAR Media = CALCULATE ( AVERAGE ( Demandas[Dias até concluir] ), REMOVEFILTERS ( Demandas[Status] ) )
RETURN IF ( ISBLANK ( Media ), BLANK (), ROUND ( Media, 0 ) )
```
```dax
Atualizado em = "Dados de " & FORMAT ( MAX ( Atualizacao[Gerado em] ), "dd/mm/yyyy hh:nn" )
```

> Os cartões de totais **seguem** os filtros de área, etapa, prioridade e busca. O filtro de **status** eles ignoram: cada total já define o seu status. Assim, "Concluídas (30 dias)" continua aparecendo quando a tabela mostra só as abertas.

### B4. Tema da CID
**Exibição → Temas → Procurar temas** (*View → Themes → Browse for themes*) → escolha o `tema-cid.json`. Ele traz:
- as cores dos gráficos, iguais às do CID Scrum;
- o fundo azul-claro das páginas;
- os visuais em cartões brancos com borda arredondada;
- os números dos cartões em azul-marinho.

---

## Parte C — Páginas

A página padrão tem 1280 × 720. Para posicionar um visual com precisão: selecione o visual → **Formatar visual → Geral → Propriedades → Tamanho / Posição** (*Format visual → General → Properties → Size / Position*). As tabelas de posição abaixo são sugestões.

### C1. Página "Demandas"
Renomeie a primeira página para **Demandas** (clique duplo na aba, embaixo).

```text
┌───────────────────────────────────────────────────────────────────┐
│ Demandas da CID                               Dados de 18/12 15:21 │
│ [Área ▾]   [Etapa ▾]   [Status ▾]   [Prioridade ▾]   [Buscar ▾]    │
│ Em aberto  Em andamento  Na sprint atual  Concluídas  Tempo médio  │
│ ┌───────────────────────────────────────────────────────────────┐ │
│ │ Demanda │ Área │ Etapa │ Status │ Prioridade │ Responsáveis …  │ │
│ └───────────────────────────────────────────────────────────────┘ │
│ [Ver detalhes da demanda]   Dica: clique numa linha e no botão     │
└───────────────────────────────────────────────────────────────────┘
```

| Visual | X | Y | Largura | Altura |
|---|---|---|---|---|
| Título (caixa de texto) | 16 | 8 | 600 | 44 |
| "Dados de…" (cartão) | 904 | 8 | 360 | 44 |
| 5 segmentações | 16, 268, 520, 772, 1024 | 60 | 240 | 56 |
| 5 cartões de totais | 16, 268, 520, 772, 1024 | 124 | 240 | 80 |
| Tabela | 16 | 216 | 1248 | 448 |
| Botão "Ver detalhes" | 16 | 672 | 260 | 40 |
| Dica (caixa de texto) | 288 | 672 | 976 | 40 |

1. **Título:** **Inserir → Caixa de texto** (*Insert → Text box*): "Demandas da CID", tamanho 20, negrito, cor `#1b4f8f`.
2. **Dados de…:** visual **Cartão** (*Card*) com a medida `Atualizado em`.
   - Em **Formatar visual**, deixe o valor com tamanho 12 e cor `#52514e`.
   - Desligue o **Rótulo da categoria** (*Category label*).
3. **Segmentações** (*Slicer*), uma para cada campo: `Área`, `Etapa`, `Status`, `Prioridade` e `Demanda` (esta é a busca). Em cada uma:
   - **Formatar visual → Visual → Configurações da segmentação → Opções → Estilo: Suspenso** (*Slicer settings → Options → Style: Dropdown*).
   - Em **Seleção** (*Selection*), desligue **Seleção múltipla com CTRL** (*Multi-select with CTRL*) e ligue **Mostrar opção "Selecionar tudo"** (*Show "Select all" option*).
   - Na de `Demanda`: no **…** do visual → **Pesquisar** (*Search*). O demandante digita o código ou uma palavra do título e marca a demanda. Troque o título do visual para "Buscar demanda".
   - Na de `Status`: marque **Não iniciada** e **Em andamento**. Ao publicar, fica assim por padrão: a tabela abre só com as abertas.
4. **Cartões de totais:** um **Cartão** para cada medida: `Em aberto`, `Em andamento`, `Na sprint atual`, `Concluídas (30 dias)` e `Tempo médio de atendimento (dias)`.
   - Se o seu Power BI tiver o **Cartão (novo)** (*Card (new)*), dá para pôr as cinco medidas num visual só.
5. **Tabela** (*Table*), nesta ordem: `Demanda`, `Área`, `Etapa`, `Status`, `Prioridade`, `Responsáveis`, `Sprint`, `Previsão` e `Criada em`.
   - **Formatar visual → Visual → Valores → Quebra de texto: Ativado** (*Values → Text wrap: On*). Faça o mesmo em **Cabeçalhos de coluna** (*Column headers*).
   - Alargue a coluna `Demanda` arrastando a borda do cabeçalho (uns 380 px).
   - **Cor do status:** no campo `Status` (painel **Visualizações**, em **Colunas**), clique na seta ▾ → **Formatação condicional → Cor da tela de fundo** (*Conditional formatting → Background color*). Escolha **Estilo de formatação: Valor do campo**, **Em que campo devemos basear isso?: `CorStatus`** e **Resumo: Primeiro** (*Format style: Field value*, *What field should we base this on?*, *Summarization: First*).
   - **Cor da prioridade:** no campo `Prioridade` → **Formatação condicional → Cor da fonte** (*Font color*) → **Valor do campo** → `CorPrioridade`, **Primeiro**. Urgente fica vermelho e Importante, âmbar.
   - Clique no cabeçalho **Etapa** para a tabela começar ordenada pela etapa.
6. **Botão de detalhes:** faça a página do passo C2 primeiro e volte aqui.
   - **Inserir → Botões → Em branco** (*Insert → Buttons → Blank*).
   - Em **Formatar botão → Ação** (*Format button → Action*), ligue a ação e escolha **Tipo: Detalhamento** e **Destino: Detalhe da demanda** (*Type: Drill through*, *Destination*).
   - Em **Estilo → Texto** (*Style → Text*), escreva "Ver detalhes da demanda".
   - Com **Aplicar configurações a: Desabilitado** (*Apply settings to: Disabled*), escreva no texto "Selecione uma demanda na tabela".
7. **Dica** (caixa de texto, tamanho 10, cor `#52514e`): "Clique numa linha e depois em Ver detalhes da demanda. Ou clique com o botão direito na linha → Detalhar → Detalhe da demanda."

### C2. Página "Detalhe da demanda"
Página de **detalhamento** (*drillthrough*). Mostra o cartão escolhido com as anotações. Se a tarefa for recorrente, mostra também as repetições dela.

1. **Nova página** (o **+** nas abas) → renomeie para **Detalhe da demanda**.
2. Com nada selecionado na página, procure **Detalhamento** (*Drill through*) no painel **Visualizações** (*Visualizations*), embaixo.
   - Arraste o campo `Demanda` para **Adicionar campos de detalhamento aqui** (*Add drill-through fields here*).
   - **Desative** **Manter todos os filtros** (*Keep all filters*). Assim, o detalhe mostra o cartão inteiro, mesmo que a tabela de origem esteja filtrada.
   - O Power BI coloca sozinho o botão **Voltar** (seta) no canto de cima.
3. Monte os visuais:

| Visual | X | Y | Largura | Altura |
|---|---|---|---|---|
| Botão Voltar (já existe) | 16 | 12 | 40 | 40 |
| Cartão `Demanda` | 68 | 8 | 1196 | 56 |
| Cartões `Código`, `Área`, `Tipo` | 16, 436, 856 | 72 | 408 | 64 |
| Tabela "Situação" | 16 | 148 | 1248 | 180 |
| Tabela "Anotações" | 16 | 340 | 1248 | 372 |

   - **Cartão `Demanda`:**
     - valor com tamanho 16 e **Quebra automática de texto** (*Word wrap*) ligada;
     - rótulo da categoria desligado.
   - **Cartões `Código`, `Área` e `Tipo`:**
     - um cartão para cada campo;
     - valor com tamanho 14;
     - no painel **Visualizações**, clique duas vezes no campo e troque "Primeiro Código" por "Código" (o mesmo para Área e Tipo).
   - **Tabela "Situação":**
     - campos `Etapa`, `Status`, `Prioridade`, `Responsáveis`, `Sprint`, `Previsão`, `Criada em` e `Concluída em`;
     - as mesmas cores de status e prioridade do passo C1.5.
   - **Tabela "Anotações":**
     - campos `Criada em` e `Anotações`;
     - **Valores → Quebra de texto** ligada;
     - alargue a coluna `Anotações` até quase o fim da tabela.
4. Teste: volte à página **Demandas**, clique numa linha e em **Ver detalhes da demanda**.

### C3. Página "Visão geral"
1. **Nova página** → renomeie para **Visão geral**.
2. Na página **Demandas**, selecione o título, o cartão "Dados de…" e a segmentação de `Área` (Ctrl + clique) → **Ctrl+C**. Na **Visão geral**, **Ctrl+V**. Quando o Power BI perguntar se quer sincronizar a segmentação, escolha **Sincronizar** (*Sync*). Assim, a área escolhida numa página vale na outra.
3. Monte os visuais:

| Visual | X | Y | Largura | Altura |
|---|---|---|---|---|
| Título e "Dados de…" | como na página Demandas | | | |
| Segmentação `Área` | 16 | 60 | 300 | 80 |
| Cartões `Em aberto`, `Concluídas (30 dias)`, `Tempo médio de atendimento (dias)` | 328, 640, 952 | 60 | 300, 300, 312 | 80 |
| Barras: em aberto por área | 16 | 152 | 616 | 260 |
| Barras: em aberto por etapa | 648 | 152 | 616 | 260 |
| Matriz área × etapa | 16 | 424 | 800 | 288 |
| Colunas: concluídas por semana | 828 | 424 | 436 | 288 |

   - **Em aberto por área:**
     - visual **Gráfico de barras clusterizado** (*Clustered bar chart*), com **Eixo Y: `Área`** e **Eixo X: `Em aberto`**;
     - no **…** do visual → **Classificar eixo → Em aberto** e **Decrescente** (*Sort axis*, *Sort descending*);
     - ligue os **Rótulos de dados** (*Data labels*).
   - **Em aberto por etapa:**
     - mesmo visual, com **Eixo Y: `Etapa`** e **Eixo X: `Em aberto`**;
     - **Classificar eixo → Etapa** e **Crescente** (segue a ordem do quadro);
     - rótulos de dados ligados.
   - **Matriz área × etapa:**
     - visual **Matriz** (*Matrix*), com **Linhas: `Área`**, **Colunas: `Etapa`** e **Valores: `Em aberto`**;
     - no campo `Em aberto` → **Formatação condicional → Cor da tela de fundo** → **Estilo de formatação: Gradiente** (*Gradient*);
     - mínimo `#e2eefb` e máximo `#5aa6e6`. Quanto mais escuro, mais cartões abertos naquela área e etapa.
   - **Concluídas por semana:**
     - visual **Gráfico de colunas clusterizado** (*Clustered column chart*), com **Eixo X: `Semana da conclusão`** e **Eixo Y: `Concluídas (30 dias)`**;
     - em **Formatar visual → Eixo X → Tipo: Categórico** (*X-axis → Type: Categorical*);
     - rótulos de dados ligados;
     - título: "Concluídas por semana (início da semana)".
4. Cada gráfico tem uma cor só. É de propósito: a cor não carrega informação, quem informa é o tamanho da barra. Quem precisar dos números em lista usa **… → Mostrar como uma tabela** (*Show as a table*).

### C4. Ordem das páginas
Arraste as abas para ficar: **Demandas**, **Visão geral**, **Detalhe da demanda**. Clique com o botão direito em **Detalhe da demanda** → **Ocultar página** (*Hide page*). Ela continua funcionando pelo detalhamento.

### C5. Esconder as colunas técnicas
No painel **Dados**, clique com o botão direito em cada coluna → **Ocultar no modo de exibição de relatório** (*Hide in report view*): `TarefaId`, `EtapaOrdem`, `StatusOrdem`, `PrioridadeOrdem`, `CorStatus` e `CorPrioridade`. Faça isso **depois** da formatação condicional.

### C6. Conferir antes de publicar
- O total do cartão **Em aberto**, sem filtros, é igual ao número de cartões abertos no Planner (sem contar a tarefa de configuração).
- Escolha uma demanda com `[interno]` na descrição e confira no detalhe que o trecho interno não aparece.
- As etapas aparecem na ordem do quadro do Planner.
- Salve como **Demandas da CID.pbix**.

---

## Parte D — Publicar e distribuir

### D1. Workspace próprio
No Power BI (app.powerbi.com): **Workspaces → + Novo workspace** (*New workspace*) → nome **CID – Demandas** → **Aplicar** (*Apply*).

Em **Gerenciar acesso** (*Manage access*), ponha só a equipe da CID: você como **Administrador** e mais alguém como **Membro**, para não depender de uma pessoa. **Os demandantes não entram no workspace.** Eles usam o App (passo D4).

### D2. Publicar
No Power BI Desktop: **Página Inicial → Publicar** (*Home → Publish*) → **CID – Demandas**.

### D3. Credenciais e atualização automática
No workspace, abra o **modelo semântico** "Demandas da CID" (*semantic model*) → **Configurações** (*Settings*):
1. **Credenciais da fonte de dados → Editar credenciais** (*Data source credentials → Edit credentials*):
   - **Método de autenticação: OAuth2**;
   - **Nível de privacidade: Organizacional** (*Organizational*);
   - **Entrar** (*Sign in*) com a conta do TCE.
2. **Atualizar → Configurar uma agenda de atualização** (*Refresh → Configure a refresh schedule*):
   - ative a agenda;
   - fuso **(UTC-03:00) Brasília**;
   - os **8 horários** da licença Pro: **08:00, 09:30, 11:00, 12:30, 14:00, 15:30, 17:00 e 18:30**;
   - marque o envio de **notificações de falha** para o proprietário.
3. Precisa mostrar algo antes do próximo horário? **Atualizar agora** (*Refresh now*). A atualização manual não conta no limite de 8.

### D4. Criar o App
No workspace: **Criar aplicativo** (*Create app*).

1. **Configuração** (*Setup*):
   - nome **Demandas da CID**;
   - descrição: "Acompanhe as demandas enviadas à CID: etapa, responsáveis, previsão e anotações.";
   - cor do tema `#1b4f8f`;
   - em **Informações de contato** (*Contact information*), indique você ou a equipe.
2. **Conteúdo** (*Content*): **Adicionar conteúdo** (*Add content*) → o relatório **Demandas da CID**.
3. **Público** (*Audience*): ligue **Toda a organização** (*Entire organization*).
   - Se essa opção estiver bloqueada, a DTI restringiu. Peça o nome do grupo com todos os servidores e adicione esse grupo, ou os grupos das áreas.
   - Em **Configurações avançadas** (*Advanced*), deixe **desmarcadas** as opções de criar conteúdo com o modelo semântico e de compartilhá-lo (*Allow users to build content… / share…*).
4. **Publicar aplicativo** (*Publish app*) → **Copiar link** (*Copy link*). Mande o link aos demandantes por e-mail ou Teams.

### D5. Quando mudar o relatório
Dados novos chegam sozinhos (passo D3), sem fazer nada no App. Mudou o **relatório** no Desktop (visual, página, consulta)?
1. **Publicar** de novo e **Substituir** (*Replace*).
2. No workspace, **Atualizar aplicativo** (*Update app*). Sem isso, os demandantes continuam vendo a versão anterior.

### D6. Opcional: Teams e SharePoint
- **Teams:** no canal, **+ (Adicionar uma guia)** → **Power BI** → escolha o relatório do App **Demandas da CID**.
- **SharePoint:**
  1. No relatório publicado, **Arquivo → Inserir relatório → SharePoint Online** (*File → Embed report → SharePoint Online*) → copie o link.
  2. Na página do site da CID, **+ → Power BI** → cole o link.
  3. Quem abrir a página precisa estar no público do App.

### Segurança
- **Nunca** use **Publicar na Web** (*Publish to web*): o relatório ficaria aberto para a internet.
- A pasta `CID Scrum` do SharePoint continua só da equipe. O App mostra os dados sem dar acesso aos arquivos.
- Tudo o que estiver **antes** da linha `[interno]` é visto por todo o TCE, assim como os títulos dos cartões.

---

## Parte E — Dia a dia

| Situação | O que fazer |
|---|---|
| Área nova pedindo trabalho | Crie o rótulo no Planner. No CID Scrum, **Equipe → Rótulos do plano**, marque **Área demandante**. Aparece no relatório depois do próximo fluxo "Situação" (até 30 min) e da próxima atualização. |
| Cartão em "Sem área" | Aplique o rótulo da área no cartão, no Planner. |
| Texto que o demandante não deve ver | Na descrição, ponha uma linha com `[interno]` antes do texto. |
| Etapa nova ou renomeada no Planner | Nada a fazer: entra sozinha, na ordem do quadro. |
| Responsável "Fora da equipe atual" | A pessoa atribuída não é membro do grupo do plano (por exemplo, saiu da equipe). Reatribua o cartão ou adicione a pessoa ao grupo. |
| Não quer mostrar uma etapa (ex.: Tarefas Recorrentes) | No painel **Filtros** (*Filters*), arraste `Etapa` para **Filtros em todas as páginas** (*Filters on all pages*) e desmarque a etapa. Depois, **Publicar** e **Atualizar aplicativo**. |
| Você vai ficar fora por muito tempo | Outra pessoa da equipe abre o modelo semântico → **Configurações → Assumir** (*Take over*) e entra de novo nas credenciais (passo D3). |

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| Etapas na ordem inversa do quadro | Na consulta `Demandas`, troque `Comparer.Ordinal(b[orderHint], a[orderHint])` por `Comparer.Ordinal(a[orderHint], b[orderHint])`. |
| Erro ao **Classificar por coluna** (*Sort by column*): "mais de um valor" | Há duas colunas (buckets) com o mesmo nome no Planner. Renomeie uma delas. |
| Cartão concluído sumiu do relatório | Esperado depois de 30 dias da conclusão: o fluxo "Situação" só traz as concluídas no último mês. |
| Concluída sem anotações | Esperado depois de 14 dias da conclusão: o fluxo "Pontos" só lê as descrições desse período. |
| "Sem código" | O título do cartão não começa com o código da demanda. Corrija o título no Planner. |
| O mesmo código em cartões de assuntos diferentes | Provavelmente um cartão foi copiado sem trocar o código. Corrija o título no Planner. O detalhe é por título, então os cartões não se misturam. |
| Demandante não consegue abrir | Confira se ele está no público do App (passo D4) e se recebeu o link do **App**, não o do workspace. |
| "Dados de…" com data antiga | Veja o histórico de execuções do fluxo "Situação" no Power Automate e o **Histórico de atualizações** (*Refresh history*) do modelo semântico. |
| Atualização falha por credencial | Refaça o passo D3.1. |
| No Desktop: "Acesso ao recurso é proibido" (*Access to the resource is forbidden*) | **Arquivo → Opções e configurações → Configurações da fonte de dados** (*Data source settings*): apague a permissão e entre de novo com **Conta organizacional**. |
| "Não foi possível autenticar com as credenciais fornecidas" | **Arquivo → Opções e configurações → Configurações da fonte de dados** (*Data source settings*) → **Permissões globais**: limpe as permissões de `tcemggovbr.sharepoint.com`. Depois **Editar Credenciais → Conta organizacional → Entrar como um usuário diferente**, com a conta do TCE. |
| "A chave não correspondia a nenhuma linha na tabela" (*The key didn't match any rows*) | A consulta `Fonte` não achou o arquivo na pasta. Confira se a pasta se chama `CID Scrum` e se o filtro está com espaço, não `%20`. Para ver os caminhos, clique na etapa `Arquivos` da `Fonte` e olhe a coluna **Folder Path**. |

Problemas nos fluxos (arquivo, paginação, limite de ações) estão no [guia da fonte de dados](guia-fonte-de-dados.md#problemas-comuns).
