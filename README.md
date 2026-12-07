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


## Resumo do dia

Abra **Resumo do dia**, selecione um operador autorizado e a data (inicialmente ontem, no calendário de Brasília) e clique em **Gerar resumo**. A abrangência padrão **Meus chamados e apontamentos** restringe a descoberta de chamados ao UUID do responsável selecionado. **Consulta ampliada** também procura ações em chamados transferidos sem apontamento de tempo e pode atingir os limites de volume. Essa data é independente dos filtros de período das demais telas. O resultado apresenta a data, o número de chamados distintos, as categorias e os textos registrados com o número de cada chamado. A geração é extrativa, sem serviço de IA ou chave adicional: o portal organiza os registros, sem inferir ações ou resultados a partir do assunto do chamado.

A rota autenticada `GET /api/daily-summary?user=...&date=AAAA-MM-DD&scope=operator` (`scope=all` para consulta ampliada) usa:

- `/tas/api/incidents/timeregistrations`: `id`, `operator.id`, `parent.id`, `entryDate`, `notes` e `timeSpent` (segundos, inclusive ajustes negativos). O filtro FIQL exige o UUID do operador e `entryDate >= início do dia` e `< início do dia seguinte`. `creationDate` não substitui a data do apontamento: um lançamento retroativo pertence ao dia informado em `entryDate`.
- `/tas/api/incidents`: `id`, `number`, `briefDescription` e `category`. A descrição breve identifica o contexto e não comprova uma atividade. Para descobrir chamados com ações, busca candidatos com `operator.id == UUID autorizado` e `modificationDate >= início do dia`, incluindo arquivados/parciais (`all=true`). O filtro do operador é enviado ao Topdesk antes da paginação e da aplicação do limite; o cliente não escolhe um UUID arbitrário. Na consulta ampliada (`scope=all`), omite apenas o filtro de responsável atual. Não há limite superior em `modificationDate`, pois uma atualização posterior não deve ocultar uma ação anterior.
- `/tas/api/incidents/id/{id}/actions`: `id`, `operator.id`, `entryDate`, `plainText` e, se necessário, `memoText`. Todas as páginas são verificadas; somente ações com UUID do operador selecionado e `entryDate` dentro do dia entram no resultado. Ser responsável atual não comprova atuação: ações de outros autores e registros sem autoria/data comprováveis são excluídos. Os textos são tratados como texto, sem renderizar HTML.
- `/tas/api/incidents/id/{id}`: recupera o contexto de chamados encontrados por apontamentos que não estejam na lista de candidatos, inclusive quando reatribuídos ou modificados fora do recorte de descoberta.

O fuso IANA `America/Sao_Paulo` determina os limites enviados à API e a conferência local de cada registro, inclusive em datas históricas com horário de verão. Datas de criação/finalização/fechamento do chamado nunca comprovam atuação. Um chamado só entra na contagem com ação ou apontamento válido daquele usuário no dia; registros repetidos são deduplicados por tipo e ID. As categorias agrupam assuntos semelhantes, sem atribuir a todos uma ação comum não registrada. Na abrangência padrão, chamados reatribuídos são encontrados pelos apontamentos do usuário; ações isoladas em chamados reatribuídos sem apontamento podem ficar fora do recorte. Essa cobertura é informada na tela, e a consulta ampliada mantém a descoberta anterior para esses casos.

Se houver somente tempo apontado ou ação sem texto, a evidência continua visível, acompanhada da indicação de que não há descrição suficiente para afirmar o que foi feito. Apontamentos sem vínculo válido são informados como desconsiderados. Dias sem evidência têm estado vazio explícito. A cobertura é limitada aos registros que a conta da API pode ler; a conta precisa de acesso aos chamados e às ações, inclusive às anotações internas pertinentes.

A consulta mantém a autenticação, a autorização por operador, os limites compartilhados, o cancelamento e as respostas sem cache do portal. Há até 4 leituras de ações simultâneas, prazo global de 45 segundos, limite de 1.000 candidatos, 10.000 apontamentos (10 páginas) e 10.000 ações por chamado, com limite de 2 MiB por resposta. Volumes maiores, paginação inválida, falhas ou permissões insuficientes retornam erro explícito, sem apresentar um resumo parcial como completo. Consultas de datas antigas em ambientes com muitos chamados podem atingir esses limites.

Contrato conferido na [especificação oficial Incident Management 4.2.10 do Topdesk](https://developers.topdesk.com/swagger/incident_specification_4.2.10.yaml). Os testes automatizados usam respostas fictícias e cobrem autoria, fronteiras do dia, horário de verão, reatribuição, ausência de texto, paginação, falhas e controle de acesso. A compatibilidade e a abrangência das permissões precisam também ser conferidas com o ambiente real.


### Causa do limite de 1.000 candidatos e correção

A implementação inicial enviava somente `modificationDate=ge=início_do_dia` para descobrir candidatos. Isso abrangia chamados de todos os responsáveis acessíveis à conta da API, incluindo alterações posteriores ao dia selecionado e chamados arquivados/parciais. O limite de 1.000 era aplicado antes de ler as ações e conferir sua autoria, interrompendo o fluxo antes da consulta de apontamentos. Portanto, a mensagem não significava que o usuário havia atendido 1.000 chamados naquele dia; significava que a busca global de candidatos estava ampla demais.

O padrão agora envia `operator.id=='UUID_AUTORIZADO';modificationDate=ge=INÍCIO_DO_DIA`. Os apontamentos continuam com o próprio filtro de UUID e o intervalo fechado/aberto do dia. O limite não foi aumentado: ele continua protegendo o serviço e os erros explicam qual abrangência o atingiu. Não se adicionou limite superior à última modificação do chamado, porque isso excluiria chamados trabalhados no dia e novamente alterados depois. O filtro estrito do dia permanece em `entryDate` de cada ação/apontamento.

`operator.id` no chamado é o responsável atual, não um índice histórico de autores de ações. Por isso a abrangência é explícita; a opção ampliada continua disponível para procurar ações sem apontamento em chamados de outros responsáveis. Cobertura histórica completa com alto volume exige uma fonte/indexação própria das ações ou uma API que filtre diretamente o histórico por autor e data, sem depender da varredura de chamados.
