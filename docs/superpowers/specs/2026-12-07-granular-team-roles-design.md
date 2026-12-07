# Tipos de usuário granulares (baixa só no QR)

## Objetivo

O admin da empresa cria tipos de usuário com permissões por caixinha e atribui no membro. O caso que abre a feature: um operador de pátio que **só dá baixa** e **só pela tela de Scan**.

## Escopo

App SaaS público `next-qr-code-invetory-management`, branch `develop`.

Entra:

- papéis de fábrica Admin / Operador / Visualizador (comportamento atual preservado)
- tipos custom **na empresa**, travados (editou o molde, muda todo mundo nele)
- caixinhas no Operador (desmarcar na pessoa)
- flag **só QR**: menu e rotas viram Scan; câmera + código digitado; stepper de quantidade; confirmar baixa
- API recusa entrada/cadastro/ajuste/transferência quando o acesso efetivo não tem a permissão

Fora:

- forks white-label (Rodz, Extintores, Engenharia, Cyrela, Plaza)
- mudar billing, super_admin ou papéis globais em `users.role`
- seed automático do tipo “Baixa no QR” no banco (é um atalho na UI ao criar tipo)
- forçar que a baixa tenha vindo de uma câmera (pistola/teclado no campo de código vale)
- transação `count`
- custom type com `team:update` / `team:delete` (continuam só Admin)

## Decisões fechadas

| Tema | Decisão |
| --- | --- |
| Modelo | Tipos na **empresa** (opção A) |
| Custom | Molde **travado** (opção B): sem override no membro |
| Operador | Molde de fábrica com escrita ligada; admin **pode desmarcar** caixinhas na pessoa |
| Só QR | Tela única de Scan; URL e API das outras telas recusam |
| Depois do bip | Stepper de quantidade, começa em 1, máximo = estoque atual |
| Time sem `companyId` | Só os três papéis de fábrica; UI de tipos some |
| Operadores atuais | Continuam cheios até alguém trocar o tipo ou desmarcar caixinha |

## Papéis de fábrica

Resolução de acesso efetivo, nesta ordem:

1. **Admin** — todas as permissões de time ligadas, `qrOnly = false`. Sem caixinhas na pessoa.
2. **Visualizador** — nenhuma permissão de escrita, `qrOnly = false`.
3. **Operador** — todas as permissões de escrita ligadas, `qrOnly = false`, **menos** as chaves `false` (e `qr_only: true`) em `permission_overrides` do membro.
4. **Custom** (`role = custom` + `custom_role_id`) — exatamente as permissões e o `qr_only` do tipo na empresa. Ignora `permission_overrides`.

Último admin do time não pode virar operador, visualizador nem custom.

## Caixinhas (permissões de time)

| Chave | Admin | Operador (default) | Visualizador | Custom |
| --- | --- | --- | --- | --- |
| `item:write` | sim | sim | não | caixinha |
| `item:delete` | sim | sim | não | caixinha |
| `location:write` | sim | sim | não | caixinha |
| `location:delete` | sim | sim | não | caixinha |
| `stock:in` | sim | sim | não | caixinha |
| `stock:out` | sim | sim | não | caixinha |
| `stock:move` | sim | sim | não | caixinha |
| `stock:adjust` | sim | sim | não | caixinha |
| `transaction:delete` | sim | sim | não | caixinha |
| `qr_only` (modo, não permissão de escrita) | não | default não; override pode ligar | não | caixinha |
| `team:update` / `team:delete` | sim | não | não | nunca |

`stock:write` some. `createTeamStockTransaction` pede a chave do `transactionType` (`stock_in` → `stock:in`, `stock_out` → `stock:out`, `move` → `stock:move`, `adjust` → `stock:adjust`).

Atalho na UI ao criar tipo: chip **Baixa no QR** preenche nome + `stock:out` + `qr_only`. O admin pode mudar o nome e as caixas antes de salvar.

Ao salvar, `qr_only = true` exige `stock:out`. Entrada / ajuste / transferência pelo Scan ficam fora desta entrega; o Scan em modo só-QR só dispara `stock_out`.

## Dados

Tabela nova `company_roles`:

- `id`, `company_id` (FK companies), `name` (único por empresa, 2–40 chars depois do trim)
- `permissions` TEXT JSON: array das chaves de escrita (sem `team:*`)
- `qr_only` INTEGER 0/1
- `created_at`, `updated_at`

`team_members` ganha:

- `custom_role_id` INTEGER NULL (aponta para `company_roles`)
- `permission_overrides` TEXT JSON NULL

Invariantes:

- `role IN ('admin','operator','viewer','custom')`
- `role = 'custom'` ⇔ `custom_role_id IS NOT NULL`
- `role != 'custom'` ⇔ `custom_role_id IS NULL`
- `permission_overrides` só vale para `role = 'operator'`; ao sair de operador, zera
- não apaga `company_roles` se algum membro ativo aponta para o id (`COMPANY_ROLE_IN_USE`)
- JSON de permissão no save descarta `team:update` / `team:delete` se vierem no payload

Mudar o tipo (nome, caixinhas, `qr_only`) não copia nada para o membro: a resolução lê o tipo na hora.

## API / serviços

Camadas: `app` → `services` → `lib/db` → `db`. Autorização de escrita de tipo: `team:update` no time de onde o admin abriu as configurações, e o time tem que pertencer à empresa do tipo.

- `GET/POST /api/teams/:id/company-roles`
- `PATCH/DELETE /api/teams/:id/company-roles/:roleId`
- criar/atualizar membro aceita `{ role: "admin"|"operator"|"viewer" }` **ou** `{ role: "custom", customRoleId: number }`
- operador: `{ role: "operator", permissionOverrides?: { "stock:in": false, "qr_only": true } }`
- listagem de membros devolve `role`, `customRoleId`, `customRoleName`, `permissionOverrides`, `qrOnly`, `permissions` efetivas
- time sem empresa: POST de tipo → 400 `COMPANY_REQUIRED`

`authorizeTeamPermission` passa a usar o acesso efetivo, não a matriz fixa admin/operator/viewer.

Códigos novos: `COMPANY_REQUIRED`, `COMPANY_ROLE_NOT_FOUND`, `COMPANY_ROLE_IN_USE`, `COMPANY_ROLE_NAME_TAKEN`.

## UI

### Configurações → Usuários e permissões

Bloco **Tipos de usuário** (só se o time tem empresa):

- lista: Admin, Operador, Visualizador (fábrica, não apaga, não edita) + customs (editar / apagar)
- Novo tipo: nome, chip “Baixa no QR”, caixinhas, salvar
- editar custom: as mesmas caixinhas; aviso de que vale para todo mundo no tipo

Dropdown do membro: fábrica + nomes dos customs. Se Operador, mostra caixinhas editáveis. Se custom, caixinhas só leitura.

Modal de adicionar usuário: o mesmo dropdown (incluindo customs da empresa).

### Só QR

`TeamLayout` recebe o acesso efetivo. Se `qrOnly`:

- menu: só Scan (mais trocar time e sair, que já estão fora da lista)
- qualquer `/teams/:id/*` que não seja `/scan` redireciona para `/teams/:id/scan`

Scan nesse modo:

1. câmera ou campo de código (pistola)
2. item único: card com nome, estoque, local
3. vários códigos: lista para escolher um
4. stepper 1…estoque atual
5. Confirmar baixa → `stock_out` pelo serviço já existente
6. toast de sucesso; câmera pronta de novo

Sem estoque, item não encontrado ou sem `stock:out`: não baixa, mensagem clara.

Admin/operador sem `qrOnly` no Scan: comportamento atual (consulta). Não ganham stepper nesta entrega.

## Arquitetura

Unidades:

- `src/lib/team-permissions.ts` — tipos, defaults de fábrica, `resolveEffectiveTeamAccess` (puro, testável sem DB)
- `src/lib/permissions.ts` — carrega membro + tipo e chama o resolver; `authorizeTeamPermission`
- `src/lib/db/company-roles.ts` + `src/lib/services/company-roles.ts` — CRUD do molde
- `src/lib/db/team-members.ts` + `src/lib/services/users.ts` — assignment + overrides
- `src/app/teams/[id]/layout.tsx` — carrega acesso, fornece contexto, gate `qrOnly`
- `TeamLayout` — filtra menu
- `ScanPageClient` — modo baixa quando `qrOnly && permissions inclui stock:out`
- `CompanyRolesPanel` — UI dos tipos, fora do `SettingsPageClient` (já grande)

## Erros

| Caso | Resultado |
| --- | --- |
| Operador sem `stock:in` posta entrada | 403 `INSUFFICIENT_PERMISSIONS` |
| Custom só-QR abre `/stock-in` | redirect `/scan` |
| Custom só-QR posta `stock_in` na API | 403 |
| Apagar tipo em uso | 409 `COMPANY_ROLE_IN_USE` |
| Nome duplicado na empresa | 409 `COMPANY_ROLE_NAME_TAKEN` |
| Time sem empresa cria tipo | 400 `COMPANY_REQUIRED` |
| `qr_only` sem `stock:out` | 400 `VALIDATION_ERROR` |
| Stepper > estoque | 400 já existente de quantidade |
| Último admin → custom | 400 `LAST_ADMIN_CANNOT_BE_REMOVED` |

## Testes

Comando: `npm test`. Vitest + `@faker-js/faker` nos dados.

Mínimo:

- resolver puro: admin / viewer / operator default / operator com override / custom travado (override do membro ignorado) / mudar o molde muda o efetivo
- `stock_out` ok e `stock_in` 403 no custom “Baixa no QR”
- CRUD de tipo na empresa; nome duplicado; delete em uso; time sem empresa
- assignment `custom` + último admin
- Scan: stepper, confirma baixa, recusa quantidade 0 e acima do estoque
- TeamLayout: `qrOnly` só mostra Scan
- operador atual sem override continua com `stock:in` e `stock:out`

## Riscos

- `SettingsPageClient` e `permissions.ts` não podem virar god file: painel e resolver saem em módulos novos
- SQLite: `clearTestDb` precisa apagar `company_roles` antes de `companies`
- `getActiveTeamMemberRole` hoje devolve só a string; quem compara `=== "admin"` continua válido; quem assume que operator = `stock:write` passa pelo resolver
- i18n en / pt-BR / fr juntos, senão o tipo `Translations` quebra
