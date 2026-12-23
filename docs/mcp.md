# MCP da Manifold

A API da loja oferece um servidor MCP sem estado em `/api/v1/mcp` por Streamable HTTP. A raiz de produção é `https://www.manifoldpowered.com`. A descoberta fica em `/.well-known/oauth-protected-resource/api/v1/mcp`. O adaptador não usa conexão própria com o banco e não recebe uma identidade escolhida pelo cliente.

## Contrato

| Ferramenta      | Acesso                                   | Entrada e saída                                                                                                                                                           |
| --------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search_games`  | Público                                  | Lista sem termo ou filtra por `q`. Aceita `page`, `limit` até 50 e `locale`. Mesma operação de `GET /api/v1/games`, com preço, moeda, paginação e visibilidade da loja.   |
| `read_wishlist` | OAuth e consentimento da conta vinculada | Lê títulos públicos da própria lista. Aceita `limit` até 50 e `cursor` devolvido pela página anterior. A mesma operação serve `GET /api/v1/user/wishlist` com sessão web. |

Inicialização, descoberta e listagem das ferramentas são anônimas. A API sempre executa a busca como visitante. Ao tentar ler a lista sem credencial válida, o cliente recebe o desafio em `_meta["mcp/www_authenticate"]`. A recusa não remove outras conexões. O MCP ignora o cookie da loja. Chamadas privadas não podem usar tokens de sessão web ou escolher um titular.

## Como uma ferramenta chega à API

O plugin é outra interface da loja. ChatGPT e Codex enviam operações MCP à própria API da Manifold. O adaptador traduz o protocolo e chama a mesma função que atende o site dentro do processo do Next.js. O plugin não tem credenciais do banco. O adaptador não executa SQL, não importa Prisma e não faz uma segunda requisição HTTP à própria aplicação.

| Caminho                                           | Identidade e autorização                                                                                                                   | Operação compartilhada                                                                                                                           |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Site · `GET /api/v1/games` e MCP · `search_games` | No MCP, descarte cookies e o cabeçalho de autorização. Injete o visitante com `controller.injectAnonymousUser` e exija `read:public_game`. | [`publicCatalog`](../infra/catalog.ts) aplica visibilidade, região, moeda e preços. A ferramenta devolve apenas os campos de catálogo previstos. |
| Site · `GET /api/v1/user/wishlist`                | A [rota REST](../pages/api/v1/user/wishlist.ts) exige sessão da loja e `read:wishlist`.                                                    | [`wishlist.listOwn`](../models/wishlist.ts) valida a conta, restringe linhas e cursor ao titular e seleciona títulos de jogos públicos.          |
| MCP · `read_wishlist`                             | A API valida o token delegado, resolve o vínculo e executa a leitura com [`withPermission`](../models/mcp-grants.ts).                      | A mesma `wishlist.listOwn` recebe o usuário resolvido pela API. A ferramenta só aceita `limit` e `cursor`.                                       |

### O que acontece ao conectar

1. O [endpoint MCP](../pages/api/v1/mcp/index.ts) valida a requisição e limita o tráfego. O [adaptador](../infra/mcp.ts) cria um servidor por requisição. `initialize` e `tools/list` funcionam sem login. A declaração `securitySchemes` orienta o cliente. O servidor verifica o acesso ao executar a ferramenta.
2. Sem um token delegado válido, a chamada privada retorna `isError` com o desafio de autenticação e os metadados do recurso. Um HTTP 200 pode conter uma recusa MCP. Nunca represente uma recusa por uma lista vazia. Uma lista vazia é uma leitura autorizada sem títulos visíveis.
3. O cliente inicia o OAuth com o Neon. A [política do navegador](../lib/mcp-policy.ts) limita os clientes, o recurso, PKCE e o retorno. O Neon verifica a transação assinada. A [página da Manifold](../pages/mcp/%5Bstep%5D.tsx) verifica o destino, o emissor, o estado e o resultado antes de registrar o aceite. A recusa não cria uma permissão. O retorno final pertence ao cliente. O código de autorização e o verificador PKCE nunca entram na API de permissões.
4. O [endpoint de consentimento](../pages/api/v1/mcp/consent.ts) usa um JWT **web** para localizar o vínculo da loja e preparar uma autorização pendente. O aplicativo troca o código no Neon e apresenta o token **delegado** ao MCP. O [verificador](../infra/mcp-auth.ts) usa as chaves do emissor configurado. A origem web e a URL do emissor OAuth têm papéis distintos. O servidor resolve a conta pelo par `(webIssuer, sub)`, sem procurar por e-mail nem criar uma conta.
5. A primeira leitura exige uma autorização compatível dentro de cinco minutos. O vínculo inclui conta, identidade, sessão, cliente, recurso e finalidade. A modalidade de renovação também deve coincidir. A API confere o acesso antes e depois da leitura e só entrega os títulos se a atualização condicional da permissão tiver sucesso. Uma revogação ou perda de permissão impede a próxima leitura mesmo com token válido. O cliente mantém os próprios tokens de renovação.

### Como planejar o próximo card

- **Defina o contrato.** Registre a rota REST, a operação compartilhada, quem pode agir, quais recursos pode atingir, quais campos podem sair e quais efeitos são possíveis. Se faltar uma operação, implemente-a primeiro na API. Uma permissão aplicada apenas pelo middleware REST precisa de proteção equivalente na entrada MCP ou na operação compartilhada.
- **Declare o acesso por ferramenta.** Valide os argumentos com um esquema estrito, rejeite campos extras, limite a paginação e filtre a saída. Um identificador de jogo pode escolher o recurso. Um identificador enviado pelo plugin nunca escolhe quem age. Preserve o catálogo se o usuário recusar o login.
- **Separe as finalidades.** Hoje `withPermission` e `canList` são específicos da leitura da wishlist. `offline_access` permite solicitar renovação. Não concede uma operação da loja. Para ampliar o acesso, defina a feature em [authorization.ts](../models/authorization.ts), o vínculo de consentimento, a explicação ao usuário e a revogação. Uma permissão antiga não pode ganhar poderes novos automaticamente.
- **Exemplo de escrita futura.** Adicionar um jogo exigiria a autorização da API para `create:wishlist`, aceite de escrita e um jogo elegível. A leitura atual não autoriza essa mudança. Confira a autorização no momento da gravação, trate repetições sem duplicar efeitos, preserve os eventos de domínio e ajuste os indicadores de leitura, idempotência e risco. Verificar a permissão só depois da gravação seria tarde demais.
- **Teste os dois canais.** Compare a saída visível no site e no plugin para a mesma conta. Use duas contas com listas distintas. Tente trocar o titular, o cursor, o cliente, a audiência e o tipo de token. Teste revogação durante a leitura, perda de feature, recusa e renovação. Diferencie evidência simulada de uma autorização real. Registre resultados sanitizados, sem títulos pessoais.

## Identidade e permissão

- O endereço público do Neon Auth vem de `NEXT_PUBLIC_NEON_AUTH_URL`. Configure o recurso canônico completo, as páginas `/mcp/login` e `/mcp/consent`, a origem confiável e os documentos de cliente de ChatGPT e Codex. Mantenha o registro dinâmico desativado. Use a origem de produção ou, no teste, a URL estável da branch Vercel e um emissor de testes.
- Use código de autorização, PKCE S256 e um único parâmetro `resource`. O cliente pode solicitar `offline_access` para renovação. O servidor rejeita audiência adicional, inclusive `userinfo`. Não use `openid` neste fluxo. A permissão de leitura é uma decisão explícita da aplicação.
- O SDK do Neon envia a transação assinada ao provedor. A página confere o retorno antes de registrar a intenção. O endpoint de consentimento exige origem, token web verificado e vínculo da identidade. Uma intenção só inicia a leitura com token OAuth assinado para o mesmo sujeito, aplicativo, recurso, modalidade de renovação e sessão do Neon em até cinco minutos.
- A API verifica o vínculo por emissor web e sujeito e recarrega as permissões antes e depois da consulta. A conta precisa de `create:session` e `read:wishlist`. Um vínculo ausente exige concluir o login Google na loja. A API não cria vínculos por e-mail neste fluxo.
- A conta gerencia as conexões em `/account/connections`. A revogação da Manifold bloqueia o acesso mesmo com token renovado da sessão antiga. Nova conexão precisa de nova sessão e aceite. Não importe permissões de demonstração. Preserve os registros de revogação.
- As respostas são privadas e sem armazenamento em cache. O limite de tráfego é por instância. Não grave consultas de login, códigos, tokens, cookies, identificadores de usuários, títulos privados ou dados de sessão nos registros de operação.

## Cadastro do plugin e tela de conclusão

Use o endereço HTTPS completo do recurso MCP da API no cadastro. No ChatGPT, selecione OAuth ou acesso sem autenticação para que o catálogo funcione antes de conectar a conta. Confira o documento de metadados do cliente (CIMD), o recurso e os escopos. O nome, a descrição e o ícone do cadastro não concedem permissões. Use o [ícone oficial com margem transparente](assets/manifold-plugin.png). O símbolo ocupa 200 dos 250 pixels em cada eixo.

A Manifold exibe o login e o consentimento. O aceite registra uma intenção, mas ainda falta ao cliente receber o retorno e trocar o código. No ChatGPT, o destino é o [retorno registrado do aplicativo](https://developers.openai.com/plugins/build/auth). No Codex, a [página de retorno local](https://github.com/openai/codex/blob/main/codex-rs/rmcp-client/src/perform_oauth_login.rs) pertence ao cliente. Preserve esses destinos e a validação do estado. Nunca interponha uma página da loja para receber o código ou sugira fechar a janela antes do retorno.

As artes de [desktop](assets/mcp-confirmation-desktop.webp) e [celular](assets/mcp-confirmation-mobile.webp) são referências para um cliente que controle a própria tela e possa confirmar a conclusão. Não representam uma alteração nas telas dos clientes externos.

## Validação e troca de versão

1. Execute os [testes locais](../tools/auth-staging/README.md) e confira os checks do commit. Antes da publicação, confronte o histórico de migrações aplicado com o checkout. A compilação de produção executa as migrações pendentes. A prévia não executa migrações automaticamente.
2. Verifique em HTTPS isolado a descoberta, o catálogo anônimo, o login sob demanda, a recusa e o aceite no ChatGPT e no Codex. Compare a lista com a loja para duas contas de teste. Confirme leitura após renovação, bloqueio imediato após desconectar e nova conexão sem recuperar a autorização antiga.
3. Registre em local privado a versão anterior, o recurso e as páginas do emissor. Publique a rota nova, valide a busca sem autenticação, então altere o recurso e as páginas do provedor. Repita a matriz de leitura, isolamento e revogação em produção antes de desativar a demonstração. A publicação em diretório é um processo independente.
4. Em falha, defina `MCP_DISABLE_PRIVATE=1` e publique novamente para retirar a leitura privada. O catálogo e a revogação devem continuar disponíveis. Se necessário, restaure a versão anterior e a configuração anterior do emissor. Não reverta a migração aditiva nem reative permissões revogadas.

Referências de integração incluem [Neon OAuth](https://neon.com/docs/auth/guides/plugins/oauth-provider), [autorização no MCP](https://modelcontextprotocol.io/specification/latest/basic/authorization) e [autenticação de ferramentas da OpenAI](https://developers.openai.com/plugins/build/auth).
