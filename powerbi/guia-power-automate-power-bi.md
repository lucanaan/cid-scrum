# CID Scrum no Power BI (via Power Automate)

```
                ┌─ fluxo "Situação" (a cada 30 min) ─▶ situacao.json   ─┐
Planner ────────┤                                                       ├─▶ SharePoint ─▶ Power BI
                └─ fluxo "Pontos" (de hora em hora) ─▶ descricoes.json ─┘
```

- O **Power Automate** usa o conector do Planner com a sua conta. Não precisa de nenhuma permissão nova da DTI.
- **Dois fluxos**, para atualizar com frequência gastando pouco:
  - **Situação** (a cada 30 min): status, bucket, responsáveis, datas, rótulos e prioridade de todas as tarefas abertas e das concluídas nos últimos 30 dias, mais uma **cópia da configuração das sprints** do CID Scrum. Lista tudo de uma vez, sem buscar tarefa por tarefa: ~12 ações por execução.
  - **Pontos** (de hora em hora): a descrição (onde ficam `[pts:N]` e `[sprint:N]`) só das tarefas **abertas** e das **concluídas nos últimos 14 dias**, mais a configuração do CID Scrum. Como as tarefas ficam em média 10 dias na fila, isso é bem menos que o plano inteiro.
- O histórico das sprints encerradas (comprometido, entregue, pontos por pessoa) já fica gravado na configuração do CID Scrum. Por isso os pontos das tarefas antigas não precisam ser lidos de novo.
- O **Power BI** lê os dois arquivos e monta as tabelas: tarefas, pessoas, sprints e rótulos.

Tempo estimado: 1 hora na primeira vez.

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

Para testar o Power BI antes dos fluxos estarem prontos, envie para essa pasta os arquivos [`exemplo-situacao.json`](exemplo-situacao.json) e [`exemplo-descricoes.json`](exemplo-descricoes.json), renomeados para `situacao.json` e `descricoes.json`.

---

## Parte D — Power BI: consultas

### D1. Endereço da pasta
No SharePoint, selecione o `situacao.json` → **ⓘ Detalhes** (*Details*) → em **Caminho** (*Path*), clique em copiar. **Apague o nome do arquivo do final, mantendo a última barra `/`.** Se o endereço tiver espaços, troque cada espaço por `%20`.

Exemplo: `https://tenant.sharepoint.com/sites/CID/Shared%20Documents/CID%20Scrum/`

### D2. Criar as consultas
No **Power BI Desktop**: **Página Inicial → Obter dados → Consulta nula** (*Home → Get data → Blank query*). Na consulta nova, **Editor Avançado** (*Advanced Editor*) → apague tudo → cole o código → **Concluído** (*Done*) → renomeie a consulta (painel da direita, **Nome** / *Name*) **exatamente** como no título.

Repita para cada consulta abaixo, **na ordem**. Na primeira, o Power BI pede credenciais: escolha **Conta organizacional → Entrar** (*Organizational account → Sign in*) com a conta do TCE e **Conectar** (*Connect*).

#### `Fonte`
```powerquery
let
    // Troque pelo endereço da pasta copiado no passo D1 (com a barra no final)
    Pasta = "https://SEU-TENANT.sharepoint.com/sites/SEU-SITE/Shared%20Documents/CID%20Scrum/",
    Situacao = Json.Document(Web.Contents(Pasta, [RelativePath = "situacao.json"]), 65001),
    Lista = Json.Document(Web.Contents(Pasta, [RelativePath = "descricoes.json"]), 65001),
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
// Configuração do CID Scrum (sprints, capacidade), guardada na tarefa "⚙ Config Sprints"
let
    Tarefa = List.First(List.Select(Fonte[tarefas], each Text.StartsWith(Record.FieldOrDefault(_, "title", "") ?? "", "⚙ Config Sprints")), null),
    Texto = if Tarefa = null then null else Record.FieldOrDefault(Fonte[descricoes], Tarefa[id], null),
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

## Parte F — Publicar e atualizar sozinho

1. **Publicar** (*Home → Publish*) → escolha o workspace.
2. No **Power BI Service**, no workspace, abra o **modelo semântico** (*semantic model*) → **Configurações** (*Settings*).
3. **Credenciais da fonte de dados → Editar credenciais → OAuth2 → Entrar** (*Data source credentials → Edit credentials → OAuth2 → Sign in*) com a conta do TCE.
4. **Atualizar → Configurar uma agenda de atualização** (*Refresh → Configure a refresh schedule*): ative, fuso **(UTC-03:00) Brasília** e adicione os **8 horários** que a licença Pro permite, espalhados no expediente: **08:00, 09:30, 11:00, 12:30, 14:00, 15:30, 17:00 e 18:30**.
5. Precisa ver algo mais recente entre esses horários? No modelo semântico, clique em **Atualizar agora** (*Refresh now*). A atualização manual não entra no limite de 8 por dia, e os arquivos já estarão com no máximo 30 min (situação) e 1 h (pontos) de atraso.

---

## Problemas comuns

| Sintoma | O que fazer |
|---|---|
| Etapa **Criar arquivo** dá erro de arquivo já existente | Troque por **SharePoint → Atualizar arquivo** (*Update file*), escolhendo o arquivo da pasta (`situacao.json` ou `descricoes.json`), com o mesmo conteúdo da etapa original. |
| Tarefa nova aparece **sem pontos** | Normal até a próxima execução do fluxo "Pontos" (até 1 h). |
| Concluídas há mais de 14 dias aparecem **sem pontos** | Esperado: use as medidas de sprints encerradas (Parte E). |
| Faltam tarefas nos arquivos | Nas **Configurações** (*Settings*) da etapa `Tarefas` (nos dois fluxos), se existir a opção **Paginação** (*Pagination*), ative com limite `5000`. |
| Fluxos passam do limite diário de ações | Rode o fluxo "Pontos" a cada 2 horas (tabela "Quantas ações isso gasta"). O "Situação" quase não gasta. |
| **Listar membros do grupo** dá erro | No fluxo "Situação", apague a etapa 3 e, na expressão "Montar", troque `body('Membros')?['value']` por `json('[]')`. No Power BI, a tabela `Pessoas` ficará vazia e os responsáveis aparecerão só pelo código. |
| Power BI: "Acesso ao recurso é proibido" (*Access to the resource is forbidden*) | Em **Configurações da fonte de dados** (*Data source settings*), apague a permissão e entre de novo com **Conta organizacional** (*Organizational account*). |
| Coluna de pessoas vazia em `TarefaResponsaveis` | Abra o `situacao.json` e veja como vêm os responsáveis numa tarefa. Me mande um trecho, sem as anotações, que eu ajusto a consulta. |

**Dono dos fluxos:** os fluxos rodam com as suas conexões. Em cada um, **Detalhes do fluxo → Proprietários** (*Details → Owners*), adicione alguém da equipe como coproprietário, para não pararem quando você estiver ausente.
