# CID Scrum no Power BI (via Power Automate)

```
Planner ──(fluxo agendado, 3x por dia)──▶ tarefas.json no SharePoint ──(atualização agendada)──▶ Power BI
```

- O **Power Automate** usa o conector do Planner com a sua conta. Não precisa de nenhuma permissão nova da DTI.
- O fluxo salva um arquivo `tarefas.json` numa pasta do SharePoint da equipe. O arquivo tem as tarefas com a descrição (onde ficam `[pts:N]` e `[sprint:N]`), os buckets, os membros do grupo e a configuração das sprints do CID Scrum.
- O **Power BI** lê esse arquivo e monta as tabelas: tarefas, pessoas, sprints e rótulos.

Tempo estimado: 40–60 minutos na primeira vez.

---

## Parte A — Pasta no SharePoint

1. No site do SharePoint da equipe, abra **Documentos** (*Documents*) e crie a pasta **`CID Scrum`**.
2. O arquivo terá as anotações das tarefas. Use um site em que só a equipe tenha acesso.

---

## Parte B — Criar o fluxo

> **Power Automate em inglês?** Os nomes em inglês estão *em itálico, entre parênteses*. Os nomes que **você digita** para as etapas (`Tarefas`, `Relevantes`, `ParaCadaTarefa`…) e as expressões são os mesmos em qualquer idioma: renomear etapas funciona igual no inglês. Os conectores (Planner, SharePoint…) não se renomeiam, e nem precisa.

Em **make.powerautomate.com**: **+ Criar → Fluxo da nuvem agendado** (*+ Create → Scheduled cloud flow*).
- Nome (*Flow name*): `CID Scrum - exportar tarefas`
- Repetir a cada (*Repeat every*): **1 Dia** (*Day*). Clique em **Criar** (*Create*).

Na etapa **Recorrência** (*Recurrence*), abra as opções avançadas (*Show advanced options*):
- **Fuso horário** (*Time zone*): `(UTC-03:00) Brasília`
- **Nestas horas** (*At these hours*): `7`, `12`, `17`
- **Nestes minutos** (*At these minutes*): `0`

### Como colar as expressões
Várias etapas usam **expressões**. Clique no campo, depois no ícone **fx** (ou na aba **Expressão** / *Expression*, no designer antigo), cole o texto e clique em **Adicionar** (*Add*) / **OK**.

**Renomeie cada etapa** exatamente como indicado. As expressões usam esses nomes.
- **Designer novo:** clique na etapa; no painel lateral, clique no título dela e digite o novo nome.
- **Designer antigo:** "…" no canto da etapa → **Renomear** (*Rename*).

### As etapas

| # | Etapa (conector → ação) | Renomear para | O que preencher |
|---|---|---|---|
| 1 | **Planner → Listar tarefas** (*List tasks*) | `Tarefas` | **ID do grupo** (*Group Id*): o grupo do plano. **ID do plano** (*Plan Id*): o plano da equipe (ex.: CID). |
| 2 | **Planner → Listar buckets** (*List buckets*) | `Buckets` | O mesmo grupo e o mesmo plano. |
| 3 | **Grupos do Office 365 → Listar membros do grupo** (*Office 365 Groups → List group members*) | `Membros` | O mesmo grupo (*Group Id*). |
| 4 | **Operação de Dados → Filtrar matriz** (*Data Operation → Filter array*) | `Relevantes` | **De** (*From*): expressão `body('Tarefas')?['value']`. Na condição: lado esquerdo é a expressão do quadro abaixo; operador **é igual a** (*is equal to*); lado direito é a expressão `true`. |
| 5 | **Variáveis → Inicializar variável** (*Variables → Initialize variable*) | (pode manter) | **Nome** (*Name*): `tarefas`. **Tipo** (*Type*): Matriz (*Array*). **Valor** (*Value*): `[]` |
| 6 | **Controle → Aplicar a cada** (*Control → Apply to each*; no designer novo: **Para cada** / *For each*) | `ParaCadaTarefa` | **Selecionar uma saída das etapas anteriores** (*Select an output from previous steps*): expressão `body('Relevantes')` |
| 6a | *(dentro do 6)* **Planner → Obter detalhes da tarefa** (*Get task details*) | `Detalhes` | **ID da tarefa** (*Task Id*): expressão `items('ParaCadaTarefa')?['id']` |
| 6b | *(dentro do 6)* **Variáveis → Acrescentar à variável de matriz** (*Append to array variable*) | (pode manter) | **Nome** (*Name*): `tarefas`. **Valor** (*Value*): expressão `addProperty(items('ParaCadaTarefa'), 'description', body('Detalhes')?['description'])` |
| 7 | **Operação de Dados → Compor** (*Data Operation → Compose*), fora do "Aplicar a cada" | `Montar` | **Entradas** (*Inputs*): expressão do quadro abaixo |
| 8 | **SharePoint → Criar arquivo** (*Create file*) | `Salvar` | **Endereço do site** (*Site Address*): o site da equipe. **Caminho da pasta** (*Folder Path*): `CID Scrum` (escolha pelo ícone de pasta). **Nome do arquivo** (*File Name*): `tarefas.json`. **Conteúdo do arquivo** (*File Content*): expressão `string(outputs('Montar'))` |

**Expressão da condição da etapa 4 (Relevantes).** Mantém as tarefas abertas, as concluídas nos últimos 180 dias e a tarefa de configuração do CID Scrum:

```
or(less(item()?['percentComplete'], 100), greaterOrEquals(coalesce(item()?['completedDateTime'], ''), addDays(utcNow(), -180)), startsWith(item()?['title'], '⚙ Config Sprints'))
```

**Expressão da etapa 7 (Montar):**

```
addProperty(addProperty(addProperty(addProperty(json('{}'), 'geradoEm', utcNow()), 'buckets', body('Buckets')?['value']), 'membros', body('Membros')?['value']), 'tarefas', variables('tarefas'))
```

Salve o fluxo (**Salvar** / *Save*).

> **Por que 180 dias?** Cada tarefa custa duas ações no fluxo, e o seu plano do Microsoft 365 tem um limite diário de ações (na casa de alguns milhares). O histórico das sprints encerradas já está gravado na configuração do CID Scrum, que sempre vai no arquivo. Com plano muito grande, diminua `-180` (por exemplo `-90`) ou rode o fluxo menos vezes.

---

## Parte C — Testar o fluxo

1. **Testar → Manualmente → Testar → Executar fluxo** (*Test → Manually → Test → Run flow*). O "Aplicar a cada" pode levar alguns minutos com muitas tarefas.
2. Todas as etapas devem ficar com ✓ verde.
3. Na pasta `CID Scrum` do SharePoint deve aparecer o `tarefas.json`.

Para testar o Power BI antes de o fluxo estar pronto, envie para essa pasta o arquivo [`exemplo-tarefas.json`](exemplo-tarefas.json) com o nome `tarefas.json`.

---

## Parte D — Power BI: consultas

### D1. Endereço do arquivo
No SharePoint, selecione o `tarefas.json` → **ⓘ Detalhes** (*Details*) → em **Caminho** (*Path*), clique em copiar. Se o endereço tiver espaços, troque cada espaço por `%20`.

Exemplo: `https://tenant.sharepoint.com/sites/CID/Shared%20Documents/CID%20Scrum/tarefas.json`

### D2. Criar as consultas
No **Power BI Desktop**: **Página Inicial → Obter dados → Consulta nula** (*Home → Get data → Blank query*). Na consulta nova, **Editor Avançado** (*Advanced Editor*) → apague tudo → cole o código → **Concluído** (*Done*) → renomeie a consulta (painel da direita, **Nome** / *Name*) **exatamente** como no título.

Repita para cada consulta abaixo, **na ordem**. Na primeira, o Power BI pede credenciais: escolha **Conta organizacional → Entrar** (*Organizational account → Sign in*) com a conta do TCE e **Conectar** (*Connect*).

#### `Fonte`
```powerquery
let
    // Troque pelo endereço copiado no passo D1
    Url = "https://SEU-TENANT.sharepoint.com/sites/SEU-SITE/Shared%20Documents/CID%20Scrum/tarefas.json",
    Fonte = Json.Document(Web.Contents(Url), 65001)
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
// Configuração do CID Scrum (sprints, capacidade), guardada na tarefa "⚙ Config Sprints"
let
    Tarefa = List.First(List.Select(Fonte[tarefas], each Text.StartsWith(Record.FieldOrDefault(_, "title", "") ?? "", "⚙ Config Sprints")), null),
    Texto = if Tarefa = null then null else Record.FieldOrDefault(Tarefa, "description", null),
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
            Desc = Record.FieldOrDefault(t, "description", null),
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
            Pts = fnTag(Record.FieldOrDefault(t, "description", null), "pts")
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
O que cada pessoa entregou nas sprints encerradas, como foi gravado pelo CID Scrum ao concluir cada sprint. Vale mesmo para sprints mais antigas que os 180 dias do fluxo.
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
O conector do Planner não entrega os nomes dos rótulos, só o código de cada um (`category1` a `category25`). Cada código tem uma cor fixa no Planner. **No código abaixo, escreva o nome dos rótulos que vocês usam no terceiro valor da linha** (entre as aspas vazias), guiando-se pela cor (ex.: o "CFIIOPP" laranja/*Orange* e o "MANUT Soluções" ameixa/*Plum*). Para confirmar um código, filtre `TarefaRotulos` por uma tarefa que você sabe que tem o rótulo.
```powerquery
let
    Rotulos = #table(type table [Codigo = text, Cor = text, Rotulo = text], {
        {"category1", "Rosa (Pink)", ""},
        {"category2", "Vermelho (Red)", ""},
        {"category3", "Amarelo (Yellow)", ""},
        {"category4", "Verde (Green)", ""},
        {"category5", "Azul (Blue)", ""},
        {"category6", "Roxo (Purple)", ""},
        {"category7", "Bronze (Bronze)", ""},
        {"category8", "Lima (Lime)", ""},
        {"category9", "Água (Aqua)", ""},
        {"category10", "Cinza (Gray)", ""},
        {"category11", "Prata (Silver)", ""},
        {"category12", "Marrom (Brown)", ""},
        {"category13", "Cranberry (Cranberry)", ""},
        {"category14", "Laranja (Orange)", ""},
        {"category15", "Pêssego (Peach)", ""},
        {"category16", "Calêndula (Marigold)", ""},
        {"category17", "Verde-claro (Light green)", ""},
        {"category18", "Verde-escuro (Dark green)", ""},
        {"category19", "Azul-petróleo (Teal)", ""},
        {"category20", "Azul-claro (Light blue)", ""},
        {"category21", "Azul-escuro (Dark blue)", ""},
        {"category22", "Lavanda (Lavender)", ""},
        {"category23", "Ameixa (Plum)", ""},
        {"category24", "Cinza-claro (Light gray)", ""},
        {"category25", "Cinza-escuro (Dark gray)", ""}
    })
in
    Rotulos
```

### D3. Desligar o carregamento das consultas auxiliares
`Fonte` e `Config` são dados intermediários, e `fnTag` e `fnData` são funções. Clique com o botão direito em `Fonte` e em `Config` → desmarque **Habilitar carga** (*Enable load*). Depois: **Fechar e Aplicar** (*Close & Apply*).

---

## Parte E — Relacionamentos e medidas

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
VAR Encerradas = FILTER ( Sprints, Sprints[Situação] = "Encerrada" )
RETURN DIVIDE ( SUMX ( Encerradas, Sprints[Entregue] ), SUMX ( Encerradas, Sprints[Comprometido] ) )
```
```dax
Entregue por pessoa = CALCULATE ( SUM ( TarefaResponsaveis[PontosDaPessoa] ), Tarefas[Status] = "Concluída" )
```

Ideias de visuais:
- **Colunas** por `Sprints[Sprint]` com `Sprints[Comprometido]` e `[Entregue na sprint]`.
- **Barras** por `Pessoas[Pessoa]` com `[Entregue por pessoa]`.
- **Matriz** de `Tarefas[Bucket]` × `Tarefas[Status]`.
- **Segmentação** por `Rotulos[Rotulo]` para ver as demandas por área solicitante.

---

## Parte F — Publicar e atualizar sozinho

1. **Publicar** (*Home → Publish*) → escolha o workspace.
2. No **Power BI Service**, no workspace, abra o **modelo semântico** (*semantic model*) → **Configurações** (*Settings*).
3. **Credenciais da fonte de dados → Editar credenciais → OAuth2 → Entrar** (*Data source credentials → Edit credentials → OAuth2 → Sign in*) com a conta do TCE.
4. **Atualizar → Configurar uma agenda de atualização** (*Refresh → Configure a refresh schedule*): ative, fuso **(UTC-03:00) Brasília**, horários **07:30**, **12:30** e **17:30** (meia hora depois do fluxo).

---

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| Etapa **Criar arquivo** dá erro de arquivo já existente | Troque por **SharePoint → Atualizar arquivo** (*Update file*), escolhendo o `tarefas.json` da pasta, com o mesmo conteúdo `string(outputs('Montar'))`. |
| Faltam tarefas no arquivo | Nas **Configurações** (*Settings*) da etapa `Tarefas`, se existir a opção **Paginação** (*Pagination*), ative com limite `5000`. |
| Fluxo passa do limite diário de ações | Diminua os dias na etapa 4 (`-180` → `-90`) ou rode menos vezes por dia. |
| **Listar membros do grupo** dá erro | Apague a etapa 3 e, na expressão da etapa 7, troque `body('Membros')?['value']` por `json('[]')`. No Power BI, a tabela `Pessoas` ficará vazia e os responsáveis aparecerão só pelo código. |
| Power BI: "Acesso ao recurso é proibido" (*Access to the resource is forbidden*) | Em **Configurações da fonte de dados** (*Data source settings*), apague a permissão e entre de novo com **Conta organizacional** (*Organizational account*). |
| Coluna de pessoas vazia em `TarefaResponsaveis` | Abra o `tarefas.json` e veja como vêm os responsáveis numa tarefa. Me mande um trecho, sem as anotações, que eu ajusto a consulta. |

**Dono do fluxo:** o fluxo roda com as suas conexões. Em **Detalhes do fluxo → Proprietários** (*Details → Owners*), adicione alguém da equipe como coproprietário, para ele não parar quando você estiver ausente.
