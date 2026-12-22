# MAN-29 · Evidências de staging

**Em andamento.** O ChatGPT concluiu uma leitura de dados fictícios com autorização real no Neon. A leitura da lista da loja exige nova autorização.

## Piloto de leitura das listas da loja

Na suíte da função passaram oito testes, incluindo os subtestes de integração em PostgreSQL 16 descartável e Chrome offline. A loja, as contas, os tokens e os títulos usados nessa suíte são artificiais.

- O papel de execução não pôde ler diretamente as tabelas da loja nem a tabela de participantes. Uma terceira conta ficou bloqueada mesmo quando configurada por engano no servidor de teste.
- O MCP recusou a audiência antiga, uma autorização com a finalidade anterior e parâmetros para escolher outra conta. A função SQL bloqueou permissão de outro cliente, outra conta, token anterior à autorização, vínculo trocado, conta suspensa, e-mail não verificado e perda de acesso à sessão ou à lista.
- A resposta respeitou a ordem, o limite de 50 títulos e a visibilidade do catálogo. A segunda conta recebeu primeiro uma lista vazia e depois o título recém-adicionado. A revogação da primeira manteve a segunda funcional.
- A página empacotada exibiu o aviso de dados reais. Com o emissor simulado, recusar não criou uma permissão, o bloqueio de elegibilidade interrompeu o fluxo e o aceite enviou a nova finalidade antes do retorno ao cliente.

Esses testes locais não comprovam a leitura de listas reais no ChatGPT ou no Codex.

## Teste real do cliente local em 22 de dezembro de 2026

Com `openid offline_access`, o token inicial e o renovado tinham duas audiências, o MCP e `/oauth2/userinfo` do emissor. O servidor confirmou assinatura, emissor e presença do recurso, mas recusou ambos por exigir audiência exclusiva. As duas tentativas retornaram HTTP 401.

O cliente local passou a pedir apenas `offline_access`. Após consentimento explícito, o MCP respondeu HTTP 200 e registrou a leitura da lista sintética. O verificador continuou exigindo audiência exclusiva e uma permissão de leitura para o mesmo sujeito, recurso e cliente. Duas contas de teste receberam listas sintéticas distintas. A renovação na primeira preservou a lista. Revogar a renovação bloqueou o reuso com `invalid_grant`. O token de acesso ainda permitiu leitura (200) até a retirada da permissão no aplicativo (403). A segunda conta continuou com 200. A recusa posterior retornou `access_denied` sem código, e a segunda conta manteve a leitura.

### Perfil HTTPS dedicado

O perfil separado anuncia e aceita somente `offline_access` para os dois clientes CIMD. Passaram 17 testes locais, 3 testes de navegador com emissor simulado e 4 testes da função. O PostgreSQL 16 descartável confirmou que uma segunda instância observa a revogação, bloqueia a atualização tardia e preserva a outra conta e o outro cliente. Os testes da função usaram configuração sintética local.

Passaram 12 verificações de staging. Pedidos construídos para os dois documentos CIMD chegaram até o login assinado do Neon com o escopo restrito. O Codex CLI 0.179.0 completou a troca simulada e rejeitou a recusa e o emissor divergente sem trocar código. Continua pendente a autorização real dos dois clientes.

### Rota de produção restrita

A função respondeu pela rota de produção no domínio da loja. A descoberta específica do recurso retornou 200. Sem token, o recurso e o gerenciamento de permissões recusaram as chamadas (401). O callback local retornou 404. O teste anônimo não recebeu cookies. O papel de execução não tem acesso a outras tabelas da aplicação e não pode apagar concessões.

A descoberta do provedor confirmou S256, CIMD, identificação do emissor e DCR desligado. Os pedidos construídos de ChatGPT e Codex chegaram à página de login assinada. O CLI real do Codex também chegou até esse ponto. Isso ainda não comprova troca ou leitura por esses clientes. A suíte local com a rota específica passou em cinco testes da função, incluindo o PostgreSQL descartável.

Em seguida, uma conta de teste concluiu o login Google e autorizou a leitura fictícia no ChatGPT pelo MCP personalizado. O escopo concedido foi apenas `offline_access`. A chamada sem argumentos retornou os dois títulos sintéticos esperados e atualizou o último uso. O pedido de login do Codex expirou sem concessão.

## Retomada anterior ao teste real em 22 de dezembro de 2026

Passaram 15 testes locais e 3 no Chrome com provedor simulado. O novo teste controla a ordem de três leituras concorrentes. Depois de um 403, o cliente descarta a lista que chega atrasada, evita nova leitura e tenta revogar também o refresh token recebido durante o bloqueio.

A suíte de staging passou em 9 de 12 verificações na primeira execução e em 12 de 12 na repetição sem alterações. As falhas iniciais ocorreram na descoberta, no redirecionamento Google e no pedido do cliente local. A causa não foi confirmada. Não houve login nem troca de código. O OpenSSL não estava no caminho esperado. As oito rotas HTTPS em loopback passaram com certificado efêmero gerado em memória pelo .NET nessa execução. Continuam pendentes os ensaios com duas contas e os clientes reais descritos abaixo.

## Integração com a MAN-28 em 18 de dezembro de 2026

A PR parte da `main` em `75fde9e`, que contém o login Google da MAN-28. O teste aplicou as migrations dessa base em PostgreSQL 16 descartável e leu `NeonIdentity` e `WishlistItem` com o Prisma gerado. Duas contas sintéticas retornaram listas distintas. A desconexão pela conta bloqueou o mesmo token no MCP (403), preservou o outro aplicativo e manteve a leitura da segunda conta (200). O teste usou emissor simulado e dados de teste, sem consultar usuários reais.

Repetimos 14 testes locais, 3 testes no Chrome com provedor simulado, a integração de conta, 12 verificações de descoberta e rejeições e 8 rotas HTTPS em loopback. As duas últimas suítes foram executadas no checkout original, que mantém as credenciais de staging fora do Git. O serviço de staging ainda serve dados sintéticos. Ainda não há autorização de ponta a ponta com ChatGPT ou Codex.

## Ensaio original de 17 de dezembro de 2026

Worktree próprio na base `32de7fa`, Node 24.13.1 e instalação limpa por `npm ci`. O processo anterior em `127.0.0.1:47827` serviu os cinco testes iniciais. Com a porta liberada pelo responsável, o servidor desta branch assumiu a origem registrada. A prévia usou 47829. O perfil HTTPS usou 47828 temporariamente. O Next e o PostgreSQL descartáveis de 47831 e 47832 foram encerrados. Não houve mudança de configuração no Neon, Google, billing, Vercel ou produção.

A inspeção em modo leitura confirmou Managed Better Auth, Google, OAuth habilitado, uma branch, cliente público com consentimento, CIMD habilitado e DCR desligado. A configuração de recursos usa apenas localhost. Compute de 0,25 CU, suspensão após 300 segundos, cotas de 5 CU-h e 1 GB preservadas.

## Local e simulado

| Execução                               | Observação                                                                                                                                                                                                                                 |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Cinco smoke tests antes das alterações | 5/5 no cliente e listener já existentes                                                                                                                                                                                                    |
| `npm test`                             | 14/14 com chaves Ed25519 efêmeras e SQLite isolado. JWT inválido, expirado, sem expiração, emissor divergente, audiência extra ou errada, cliente desconhecido, escopos extras e identidade web no MCP foram recusados.                    |
| Conexões persistentes                  | Leitura permitida após avançar o relógio da aplicação em 901 segundos. Reabrir o arquivo após um dia simulado preservou a conexão. Uma revogação antiga não retirou a nova autorização.                                                    |
| Renovação sob demanda                  | Leituras concorrentes compartilharam uma renovação. A consulta seguinte usou o novo refresh token. HTTP 401 teve uma única repetição. HTTP 403 e `invalid_grant` interromperam a renovação automática.                                     |
| Duas contas                            | Uma conta recebeu Órbita 1 e Farol 1, a outra Órbita 2 e Farol 2. A segunda não herdou a concessão da primeira. A revogação da primeira preservou a segunda. Um ID de usuário fornecido à ferramenta foi rejeitado.                        |
| `npm run test:browser`                 | 3/3 no Chrome com Neon simulado e prévia isolada. SDK e páginas reais, recusa sem troca de código, duas contas, renovação, cancelamento, desconexão e estado vazio após recarregar.                                                        |
| `npm run test:account`                 | 1/1 no Next real com PostgreSQL 16 descartável, vínculo da MAN-28, duas sessões sintéticas, emissor simulado e permissões SQLite compartilhadas com o MCP.                                                                                 |
| Revogação simulada                     | O simulador devolveu `invalid_grant` na reutilização do refresh token. O access token ainda deu HTTP 200 por construção do teste. A remoção da permissão da aplicação deu 403 com o mesmo JWT. Isso não mede o comportamento real do Neon. |
| HTTPS em loopback                      | 8/8 rotas em cada perfil, certificado efêmero e certificado de teste fornecido ao perfil isolado. Login, consentimento e assets responderam 200, callback do cliente de desenvolvimento 404, MCP sem credencial 401 e descoberta 200.      |
| `npm audit --omit=dev`                 | Nenhuma vulnerabilidade reportada na execução.                                                                                                                                                                                             |

TypeScript passou com `tsconfig.build.json`. O ESLint passou nos componentes, na página, no modelo, na API e nos scripts modificados.

## Revogação no app principal

O teste partiu do menu de perfil na biblioteca. Sem sessão a API respondeu 401. Origem incorreta, conexão de outra conta e tentativa de incluir um identificador de usuário no corpo devolveram 403, 404 e 400, respectivamente. Cancelar com Escape preservou o acesso. A confirmação em tela de celular retirou somente o ChatGPT da primeira conta.

O MCP respondeu 403 tanto com o token que antes lia a lista quanto com outro emitido pelo simulador depois da revogação. Codex na mesma conta e ChatGPT na segunda mantiveram HTTP 200. Ao recarregar e desconectar o último aplicativo, a tela mostrou o estado vazio. O teste comprova o bloqueio local da leitura enquanto não houver novo consentimento. O estado de tokens no provedor é independente.

## Interface responsiva

A prévia usa a porta local 47829, sem credenciais. A suíte do navegador verifica o login social simulado com a consulta OAuth assinada de teste, o consentimento, a lista e a revogação. A prévia reutiliza os componentes dessas telas com ações isoladas.

Na revisão da página de conta, a lista e a renovação ficaram visíveis sem expandir cartões. A suíte confere o foco inicial em Cancelar e o retorno ao aplicativo certo após o cancelamento. No app Next, a prova incluiu abrir a ajuda por teclado, cancelar com Escape, recarregar em 390 × 844, abrir a confirmação por toque e verificar que ela termina na borda inferior da tela. Os estados com dois, um e nenhum aplicativo foram capturados com sessões sintéticas.

Foram verificadas 12 telas em nove dimensões de 320 × 640 a 1440 × 900. Os testes conferem largura da página, posição do seletor da simulação, abertura dos detalhes, teclado, troca de ilustração, pausa e movimento reduzido. As capturas opcionais de `npm run test:browser` e `npm run test:account` são gravadas quando `STAGING_EVIDENCE` indica um diretório privado fora do repositório. Todos os dados dessas capturas são fictícios.

## Neon de staging

`npm run smoke` passou em 12/12 verificações. Duas exercitam o MCP deste checkout em memória. As outras consultam o emissor de staging e os metadados públicos.

- Os dois documentos de descoberta confirmaram emissor, JWKS, autorização, token, revogação, S256, RFC 9207, CIMD e ausência de DCR. O fluxo Google chegou ao redirecionamento para a seleção de conta.
- A beta anunciou `openid`, `profile`, `email` e `offline_access`. A tentativa de incluir `wishlist:read` retornou `invalid_scope`. PKCE ausente ou `plain` retornou `invalid_request`. Outro recurso retornou `invalid_target`. A falta de `resource` chegou ao login e foi bloqueada pela política local.
- Os registros anteriores na [MAN-29](https://linear.app/manifoldpowered/issue/MAN-29) incluem aprovação, recusa, renovação e revogação reais com o cliente local original. Essa execução não repetiu essas etapas com uma conta Google na versão nova.

## Clientes

| Cliente                               | Teste realizado                                                                                                                                                                                | Limite da evidência                                  |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| ChatGPT                               | Documento público, identificador e callback conferidos. O pedido construído com esse CIMD chegou ao login assinado do Neon.                                                                    | Nenhuma conexão criada dentro do ChatGPT.            |
| Codex CLI 0.118.0                     | Login real iniciado pelo binário instalado no PATH.                                                                                                                                            | Parou ao tentar DCR.                                 |
| Codex CLI 0.178.0-alpha.5 do Desktop  | Com CIMD explícito e descoberta automática, o Neon aceitou o pedido gerado pelo CLI até o login. O CLI adicionou `offline_access`. O recurso manual duplicou o parâmetro, rejeitado na página. | Sem aprovação humana nem troca real com o Neon.      |
| Mesmo CLI com provedor local fictício | O POST de token enviou uma única vez o mesmo recurso do authorize, código, verificador S256, cliente público e callback corretos. Recusa e emissor divergente terminaram sem POST de token.    | O emissor e a resposta de autorização são simulados. |

## Pendências antes de qualquer expansão

1. Validar o novo recurso com as duas contas de teste após consentimento para a leitura da loja. Conferir os escopos pedidos antes do aceite.
2. Repetir em cada cliente real a comparação do sujeito web com o delegado e da audiência exclusiva, inclusive após renovação. A inclusão de `userinfo` com `openid offline_access` foi observada no cliente local. O verificador rejeita audiências adicionais.
3. Confirmar recusa, aprovação, leitura exclusiva, renovação, retirada da permissão e desconexão em cada cliente real. Medir um access token válido imediatamente após revogar o refresh token e antes da retirada na aplicação.
4. Manter a instância de staging com dados sintéticos até validar a correspondência de identidades reais e a política de implantação. O servidor local usa SQLite. A função usa permissões por cliente e sujeito no PostgreSQL. Verificar persistência no host e separação de famílias de tokens após nova autorização antes de ampliar o uso.

Referências de protocolo no [Neon OAuth Provider](https://neon.com/docs/auth/guides/plugins/oauth-provider), na [autenticação da OpenAI](https://developers.openai.com/plugins/build/auth) e na [especificação MCP](https://modelcontextprotocol.io/specification/latest/basic/authorization).
