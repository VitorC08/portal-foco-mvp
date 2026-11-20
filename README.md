# Portal Foco · MVP

Painel de chamados e apontamentos do Topdesk com login, sessão e permissões por operador. As consultas são de leitura; a credencial Topdesk fica somente no servidor.

## Rodar localmente

1. Use Node.js 22.15 ou superior e abra esta pasta no terminal.
2. Copie `.dev.vars.example` para `.dev.vars` e preencha as quatro variáveis Topdesk. Se já possui `.dev.vars`, preserve seu conteúdo.
3. Execute `npm run security:update` para instalar as versões corrigidas, atualizar o lockfile e executar auditoria, testes, tipos e build. Este comando exige acesso a `registry.npmjs.org`. Em instalações seguintes, use `npm ci --include=dev`.
4. Execute `npm run security:setup` em um terminal interativo. Escolha um login, os operadores permitidos e uma senha de 15 a 256 caracteres. A senha não aparece no terminal e somente seu hash scrypt é salvo. O comando preserva as credenciais Topdesk e permite acrescentar ou atualizar contas.
5. Execute `npm run dev` e abra **exatamente** `http://127.0.0.1:5173`. Entre com a conta criada. O painel mostra somente os operadores autorizados para essa conta.

O servidor continua restrito a `127.0.0.1`. `localhost` e outra porta são origens diferentes: caso altere o endereço, atualize também `PORTAL_ORIGIN`. Reinicie depois de alterar as variáveis.

**Estado desta revisão:** as versões corrigidas estão declaradas em `package.json`, mas sua instalação e a atualização do lockfile ficaram pendentes neste ambiente por falha de DNS do npm. `npm run dev`, `npm run build` e `npm start` bloqueiam a execução enquanto as versões instaladas e o lockfile não corresponderem às versões de segurança. Execute o passo 3 antes de preparar o commit final.

| Variável | Configuração |
| --- | --- |
| TOPDESK_BASE_URL | Origem HTTPS do ambiente Topdesk. |
| TOPDESK_API_USER | Conta com permissão de leitura da API. |
| TOPDESK_API_TOKEN | Senha de aplicativo da conta da API. |
| TOPDESK_OPERATOR_MAP | JSON relacionando logins de operadores a UUIDs reais. |
| PORTAL_USERS | JSON das contas do portal, com `passwordHash` e lista `operators`; gerado pelo comando de configuração. |
| PORTAL_SESSION_SECRET | Segredo aleatório de pelo menos 32 bytes, em hexadecimal; gerado pelo comando. |
| PORTAL_ORIGIN | Origem exata do portal, sem barra final. HTTP somente para loopback; HTTPS obrigatório para outros endereços. |

Não reutilize a senha Topdesk como senha do portal. Alterar a senha ou a lista de operadores invalida as sessões anteriores daquela conta. Remover uma conta revoga seu acesso. Alterar `PORTAL_SESSION_SECRET` invalida todas as sessões. A sessão dura oito horas; o botão **Sair** a revoga no servidor, incluindo cópias do cookie.

## Proteções e limites

As duas APIs exigem sessão e verificam a autorização do operador antes de consultar o Topdesk. Os cookies são `HttpOnly` e `SameSite=Strict`; em HTTPS usam `Secure` e prefixo `__Host-`. Login e logout verificam a origem para bloquear requisições de outros sites. Falta de configuração ou indisponibilidade do controle de acesso bloqueia as consultas.

O binding `PORTAL_SECURITY` usa um Durable Object com armazenamento persistente para compartilhar sessões, contadores e limites entre instâncias. Sua configuração e migração estão em `wrangler.jsonc`. Não há fallback para contadores em memória.

| Limite | Valor |
| --- | --- |
| Tentativas de login | 5 por conta / 15 minutos; 30 globais / 15 minutos |
| Logins simultâneos | 1 por conta; 2 globais |
| Sessões ativas | 5 por conta |
| Consultas | 30 por conta / minuto; 120 globais / minuto |
| Consultas simultâneas | 3 por conta; 8 globais |
| Prazo total de consulta | 45 segundos; cada chamada externa tem até 10 segundos |
| Apontamentos | Até 366 dias, 10 páginas e 10.000 registros |
| Histórico de chamados | Até 10.000 registros, com no máximo 11 chamadas para detectar excesso |
| Corpo de resposta Topdesk | Até 2 MiB por página |

A resposta ao exceder frequência ou concorrência é HTTP 429, com `Retry-After`. Excesso de páginas/registros retorna erro sem apresentar totais parciais. O cancelamento recebido interrompe as chamadas externas. A exportação CSV neutraliza prefixos de fórmulas, controles iniciais e variantes de caracteres.

## Preparar o commit

`.dev.vars`, `dev.vars`, arquivos de chaves, logs, backups e dados locais do runtime são ignorados. O arquivo de exemplo contém somente valores fictícios. Nunca coloque segredos em `public/`: arquivos dessa pasta são públicos por definição.

Em um repositório Git inicializado, habilite o hook versionado:

```bash
npm run security:hooks
```

Esse comando configura `core.hooksPath` para `.githooks`; se o projeto já usa outros hooks, integre as verificações ao fluxo existente. Antes de cada commit, o hook confere os arquivos efetivamente preparados no índice, as versões de segurança, a auditoria npm, os testes e os tipos. Ele bloqueia nomes sensíveis, chaves privadas, hashes de senhas e cópias dos segredos locais conhecidos, sem imprimir os valores. A detecção é uma barreira adicional e não reconhece todo formato possível de credencial.

```bash
npm run security:files
npm run security:check
npm audit --audit-level=moderate
npm test
npm run typecheck
npm run lint
npm run build
```

Esta cópia não apresentou metadados Git funcionais durante a revisão; o índice, o histórico e a ativação efetiva do hook precisam ser conferidos no repositório de destino. Um `.gitignore` não remove segredos de commits antigos. Se um token tiver sido versionado, revogue-o e trate o histórico antes de publicar.

## Antes de hospedar

Use o runtime Cloudflare Workers com o Durable Object configurado. Configure as variáveis acima como segredos do ambiente, com `PORTAL_ORIGIN` apontando para a origem HTTPS definitiva. Não publique `.dev.vars` nem use o servidor de desenvolvimento como hospedagem. Teste login, logout, autorização negativa e respostas 429 na implantação de teste antes de liberar o acesso.

A validação desta alteração usa dados fictícios e não consulta o Topdesk real. O build completo e o teste de navegador precisam ser concluídos após instalar as dependências corrigidas.

## Usar o painel

- Selecione um operador entre os autorizados para sua conta.
- Em **Visão geral**, escolha o período, a referência de criação/finalização e o agrupamento. O total anual independe do intervalo do gráfico.
- Em **Chamados**, pesquise, filtre e exporte o recorte em CSV. Os chamados pertencem ao responsável atual; a API não comprova quem fez o fechamento.
- Em **Apontamentos**, cada lançamento entra no dia de `entryDate`, no horário de Brasília. Ajustes negativos reduzem o total.
- **Sincronizar Topdesk** atualiza os dados. Falhas de conexão ou de permissão aparecem no painel, sem substituir o histórico por dados fictícios.

O mapa dos arquivos está em [GUIA-CODIGO.md](GUIA-CODIGO.md).
