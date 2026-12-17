# Passo a passo: criar os fluxos do CID Scrum no Power Automate

Clique a clique, com os nomes **em inglês**, como aparecem no seu Power Automate. São dois fluxos:

| Fluxo | Roda | Gera |
|---|---|---|
| **CID Scrum - situação** | a cada 30 min, das 7h às 19h30 | `situacao.json` |
| **CID Scrum - pontos** | de hora em hora, no minuto 15 | `descricoes.json` |

Detalhes e explicações estão no [guia da fonte de dados](guia-fonte-de-dados.md). Tempo: uns 40 minutos.

---

## Antes de começar (5 min)

1. **CID Scrum:** abra https://lucanaan.github.io/cid-scrum/, vá em **Equipe → Rótulos do plano** e marque quais rótulos são **área demandante**.
2. **SharePoint:** no site da equipe (um site em que só a equipe tenha acesso), abra **Documents** e crie a pasta **`CID Scrum`** (**+ New → Folder**).

### Três regras que valem para todos os passos
- **Renomear uma etapa:** clique na etapa. No painel que abre, clique no **nome dela, no topo do painel**, apague e digite o nome novo. No designer antigo: **…** no canto da etapa → **Rename**.
- **Colar uma expressão:** clique no campo, depois no botão **fx** (*Insert expression*) que aparece ao lado; cole o texto no editor e clique em **Add**. No designer antigo: aba **Expression** → cole → **OK**.
- **Nunca use o conteúdo dinâmico** (o ícone de raio ⚡) nestes fluxos. Use sempre o **fx**. Escolher campos pelo conteúdo dinâmico cria etapas sozinho e quebra o fluxo.

> Renomeie cada etapa **logo depois de criá-la**, antes de seguir. As expressões das etapas seguintes usam esses nomes.

---

## Fluxo 1: CID Scrum - situação

### 1. Criar o fluxo
1. Abra **make.powerautomate.com** e entre com a conta do TCE.
2. No menu à esquerda: **+ Create** → **Scheduled cloud flow**.
3. **Flow name:** `CID Scrum - situação`
4. **Repeat every:** `1` **Day**.
5. Clique em **Create**. Abre o designer, já com a etapa **Recurrence**.

### 2. Horários (etapa Recurrence)
1. Clique na etapa **Recurrence**.
2. Abra **Advanced parameters** (no designer antigo, **Show advanced options**) e preencha:
   - **Time zone:** `(UTC-03:00) Brasilia`
   - **At these hours:** marque de `7` a `19`
   - **At these minutes:** `0,30`

### 3. Listar as tarefas
1. Clique no **+** abaixo da Recurrence → **Add an action**.
2. Pesquise `Planner` e escolha **List tasks**. Se pedir, entre com a sua conta para criar a conexão.
3. **Group Id:** escolha o grupo do plano (o mesmo nome da equipe ou do grupo do Planner).
4. **Plan Id:** escolha o plano da equipe (ex.: CID).
5. **Renomeie** para `Tarefas`.

### 4. Listar os buckets
1. **+** → **Add an action** → `Planner` → **List buckets**.
2. **Group Id** e **Plan Id:** os mesmos do passo 3.
3. **Renomeie** para `Buckets`.

### 5. Listar as pessoas do grupo
1. **+** → **Add an action** → pesquise `Office 365 Groups` → **List group members**.
2. **Group Id:** o mesmo grupo.
3. **Renomeie** para `Membros`.

### 6. Filtrar as tarefas que interessam
1. **+** → **Add an action** → pesquise `Filter array` (é da **Data Operation**).
2. **From:** **fx** → cole → **Add**:
   ```
   body('Tarefas')?['value']
   ```
3. Na condição, **primeira caixa** (*Choose a value*): **fx** → cole → **Add**:
   ```
   or(less(item()?['percentComplete'], 100), greaterOrEquals(coalesce(item()?['completedDateTime'], ''), addDays(utcNow(), -30)), startsWith(item()?['title'], '⚙ Config Sprints'))
   ```
4. **Operador** (a caixa do meio): **is equal to**.
5. **Segunda caixa:** **fx** → digite `true` → **Add**.
6. **Renomeie** para `Relevantes`.

### 7. Achar a tarefa de configuração do CID Scrum
1. **+** → **Add an action** → **Filter array** de novo.
2. **From:** **fx** → `body('Tarefas')?['value']` → **Add**.
3. **Primeira caixa:** **fx** → cole → **Add**:
   ```
   contains(item()?['title'], 'Config Sprints (não apague)')
   ```
4. **Operador:** **is equal to**. **Segunda caixa:** **fx** → `true` → **Add**.
5. **Renomeie** para `ConfigTarefa`.

### 8. Criar a variável da configuração
1. **+** → **Add an action** → pesquise `Initialize variable`.
2. **Name:** `config`
3. **Type:** **String**
4. **Value:** deixe vazio.

### 9. Ler a configuração
1. **+** → **Add an action** → pesquise `For each` (no designer antigo, **Apply to each**, em **Control**).
2. **Select an output from previous steps:** **fx** → `body('ConfigTarefa')` → **Add**.
3. **Renomeie** para `ParaCadaConfig`.
4. **Dentro** do For each, clique no **+** que fica dentro dele → **Add an action** → `Planner` → **Get task details**.
   - **Task Id:** **fx** → cole → **Add**:
     ```
     items('ParaCadaConfig')?['id']
     ```
   - **Renomeie** para `DetalhesConfig`.
5. **Ainda dentro** do For each, abaixo do DetalhesConfig: **+** → pesquise `Set variable`.
   - **Name:** `config`
   - **Value:** **fx** → cole → **Add**:
     ```
     body('DetalhesConfig')?['description']
     ```

### 10. Montar o conteúdo do arquivo
1. **Fora** do For each, no **+** que fica **abaixo** dele → **Add an action** → pesquise `Compose`.
2. **Inputs:** **fx** → cole → **Add**:
   ```
   addProperty(addProperty(addProperty(addProperty(addProperty(json('{}'), 'geradoEm', utcNow()), 'buckets', body('Buckets')?['value']), 'membros', body('Membros')?['value']), 'tarefas', body('Relevantes')), 'config', variables('config'))
   ```
3. **Renomeie** para `Montar`.

### 11. Salvar o arquivo no SharePoint
1. **+** → **Add an action** → pesquise `SharePoint` → **Create file**.
2. **Site Address:** escolha o site da equipe.
3. **Folder Path:** clique no ícone de pasta e escolha **Shared Documents → CID Scrum**.
4. **File Name:** `situacao.json`
5. **File Content:** **fx** → cole → **Add**:
   ```
   string(outputs('Montar'))
   ```
6. **Renomeie** para `Salvar`.

### 12. Salvar e testar
1. Clique em **Save** (canto superior direito). Se aparecer erro, veja a etapa marcada em vermelho.
2. **Test** → **Manually** → **Test** → **Run flow** → **Done**.
3. Espere todas as etapas ficarem com ✓ verde.
4. No SharePoint, abra a pasta `CID Scrum`: deve aparecer o **`situacao.json`**. Baixe e abra num bloco de notas para conferir se tem `"tarefas"`, `"buckets"`, `"membros"` com nomes e `"config"` com `"sprints"` e `"labels"`.

---

## Fluxo 2: CID Scrum - pontos

### 1. Criar o fluxo
1. **+ Create** → **Scheduled cloud flow**.
2. **Flow name:** `CID Scrum - pontos`. **Repeat every:** `1` **Day**. **Create**.

### 2. Horários (Recurrence)
- **Time zone:** `(UTC-03:00) Brasilia`
- **At these hours:** de `7` a `19`
- **At these minutes:** `15`. Fica defasado do fluxo 1, para os dois não rodarem juntos.

### 3. Listar as tarefas
1. **+** → **Add an action** → `Planner` → **List tasks**.
2. **Group Id** e **Plan Id:** os mesmos do fluxo 1.
3. **Renomeie** para `Tarefas`.

### 4. Filtrar as que precisam de anotação
1. **+** → **Add an action** → **Filter array**.
2. **From:** **fx** → `body('Tarefas')?['value']` → **Add**.
3. **Primeira caixa:** **fx** → cole → **Add**:
   ```
   or(less(item()?['percentComplete'], 100), greaterOrEquals(coalesce(item()?['completedDateTime'], ''), addDays(utcNow(), -14)), startsWith(item()?['title'], '⚙ Config Sprints'))
   ```
4. **Operador:** **is equal to**. **Segunda caixa:** **fx** → `true` → **Add**.
5. **Renomeie** para `Ativas`.

### 5. Criar a lista de anotações
1. **+** → **Add an action** → **Initialize variable**.
2. **Name:** `descricoes`
3. **Type:** **Array**
4. **Value:** `[]`

### 6. Ler a anotação de cada tarefa
1. **+** → **Add an action** → **For each** (**Apply to each**).
2. **Select an output from previous steps:** **fx** → `body('Ativas')` → **Add**.
3. **Renomeie** para `ParaCadaTarefa`.
4. **Dentro** do For each: **+** → `Planner` → **Get task details**.
   - **Task Id:** **fx** → cole → **Add**:
     ```
     items('ParaCadaTarefa')?['id']
     ```
   - **Renomeie** para `Detalhes`.
5. **Ainda dentro**, abaixo do Detalhes: **+** → pesquise `Append to array variable`.
   - **Name:** `descricoes`
   - **Value:** **fx** → cole → **Add**:
     ```
     addProperty(addProperty(json('{}'), 'id', items('ParaCadaTarefa')?['id']), 'description', body('Detalhes')?['description'])
     ```

### 7. Salvar o arquivo
1. **Fora** do For each, no **+** abaixo dele → **SharePoint** → **Create file**.
2. **Site Address** e **Folder Path:** os mesmos do fluxo 1 (**Shared Documents → CID Scrum**).
3. **File Name:** `descricoes.json`
4. **File Content:** **fx** → cole → **Add**:
   ```
   string(variables('descricoes'))
   ```
5. **Renomeie** para `Salvar`.

### 8. Salvar e testar
1. **Save** → **Test** → **Manually** → **Test** → **Run flow**. Esse pode levar alguns minutos.
2. Todas as etapas com ✓ verde. Na pasta deve aparecer o **`descricoes.json`**.
3. **Anote o seu N:** clique no **For each** da execução e veja quantas repetições ele fez. Com até ~150, os dois fluxos cabem no limite diário de ações rodando de hora em hora; acima de ~200, veja a tabela de custo no [guia](guia-fonte-de-dados.md#quantas-ações-isso-gasta).

---

## Depois dos dois testes

1. **Ligar:** fluxos novos já nascem ligados. Confira em **My flows** se os dois estão **On**.
2. **Coproprietário:** em **My flows**, clique no nome do fluxo → no quadro **Owners**, **Edit** → adicione alguém da equipe. Faça nos dois.
3. Me avise que os dois arquivos estão saindo: o próximo passo é o relatório dos demandantes.

## Se algo der errado

| O que aparece | O que fazer |
|---|---|
| Ao salvar: "*The template language expression … is not valid*" ou "*references an action that does not exist*" | Uma etapa citada na expressão está com outro nome. Confira se você renomeou exatamente como no passo (`Tarefas`, `Relevantes`, `ConfigTarefa`, `ParaCadaConfig`, `DetalhesConfig`, `Montar`, `Ativas`, `ParaCadaTarefa`, `Detalhes`). |
| Apareceu um **For each** que você não criou | Você escolheu um campo pelo conteúdo dinâmico (⚡). Apague o For each extra e refaça o campo pelo **fx**. |
| **Create file** dá erro dizendo que o arquivo já existe | Troque a etapa por **SharePoint → Update file**, escolha o arquivo na pasta e use o mesmo **File Content**. |
| **List group members** dá erro de permissão | No fluxo 1, apague o passo 5 e, na expressão do passo 10, troque `body('Membros')?['value']` por `json('[]')`. Os relatórios mostram os responsáveis sem nome. |
| `"config":""` no `situacao.json` | A tarefa "⚙ Config Sprints (não apague)" não foi encontrada. Abra o CID Scrum e confira se as sprints estão lá. |
| Qualquer outra etapa vermelha | Clique nela na execução, copie a mensagem de erro e me mande junto com o nome da etapa. |
