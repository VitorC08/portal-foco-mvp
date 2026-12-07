# Estrutura do MVP

| Arquivo | Responsabilidade |
| --- | --- |
| app/page.tsx | Tela de login, verificação da sessão e logout. |
| app/dashboard.tsx | Painel e seleção dos operadores autorizados. |
| app/api/session/route.ts | Login, consulta da sessão e revogação no logout. |
| lib/auth.ts | Configuração de acesso, cookies assinados, autorização e reserva dos limites. |
| lib/password.ts | Hash e verificação de senhas com scrypt. |
| worker/security.ts | Durable Object que serializa e persiste as operações de segurança. |
| lib/security-state.ts | Regras de frequência, concorrência e sessões. |
| app/api/incidents/route.ts | Histórico e teste de conexão, com autorização, paginação e limites. |
| app/api/daily-summary/route.ts | Consulta das evidências do dia: candidatos filtrados por responsável e apontamentos próprios; consulta ampliada opcional para transferidos. |
| lib/daily-summary.ts | Datas em Brasília, validação de autoria/data e agrupamento das evidências. |
| components/daily-summary.tsx | Data independente, geração explícita e apresentação do resumo com fontes e estados de erro/vazio. |
| app/api/time-registrations/route.ts | Apontamentos autorizados em períodos de até 366 dias. |
| lib/topdesk-server.ts | Configuração Topdesk, UUIDs e chamadas externas com prazo e cancelamento. |
| lib/http.ts | Respostas sem cache, cabeçalhos de segurança e limite de leitura dos corpos. |
| lib/csv.ts | Proteção das células exportadas contra fórmulas. |
| lib/hours.ts | Agrupamento em Brasília e soma dos segundos registrados. |
| hooks/use-api.ts | Ciclo de consultas do navegador, cancelamento e expiração da sessão. |
| hooks/use-theme.ts | Preferência de tema do navegador. |
| scripts/setup-auth.mjs | Configuração interativa das contas sem salvar senhas em texto puro. |
| scripts/check-security.mjs | Bloqueio de execução com versões vulneráveis ou lockfile divergente. |
| scripts/check-staged-files.mjs | Inspeção de arquivos e segredos no índice Git. |
| .githooks/pre-commit | Verificações obrigatórias quando o hook está habilitado. |
| tests/ | Testes de segurança com segredos fictícios, sem rede ou Topdesk real. |
| wrangler.jsonc | Worker, binding e migração do Durable Object. |

O cliente envia o operador desejado. O servidor autentica a sessão, confere a permissão, reserva os limites compartilhados e resolve o UUID no mapa Topdesk. Somente depois disso consulta o serviço. Cookies assinados não bastam: a sessão também precisa continuar ativa no armazenamento do Durable Object.
