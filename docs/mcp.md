# MCP da Manifold

A API da loja oferece um servidor MCP sem estado em `/api/v1/mcp` por Streamable HTTP. A raiz de produção é `https://www.manifoldpowered.com`. A descoberta fica em `/.well-known/oauth-protected-resource/api/v1/mcp`. O adaptador não usa conexão própria com o banco e não recebe uma identidade escolhida pelo cliente.

## Contrato

| Ferramenta      | Acesso                                   | Entrada e saída                                                                                                                                                           |
| --------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search_games`  | Público                                  | Lista sem termo ou filtra por `q`. Aceita `page`, `limit` até 50 e `locale`. Mesma operação de `GET /api/v1/games`, com preço, moeda, paginação e visibilidade da loja.   |
| `read_wishlist` | OAuth e consentimento da conta vinculada | Lê títulos públicos da própria lista. Aceita `limit` até 50 e `cursor` devolvido pela página anterior. A mesma operação serve `GET /api/v1/user/wishlist` com sessão web. |

Inicialização, descoberta e listagem das ferramentas são anônimas. A API sempre executa a busca como visitante. Ao tentar ler a lista sem credencial válida, o cliente recebe o desafio em `_meta["mcp/www_authenticate"]`. A recusa não remove outras conexões. O MCP ignora o cookie da loja. Chamadas privadas não podem usar tokens de sessão web ou escolher um titular.

## Identidade e permissão

- O endereço público do Neon Auth vem de `NEXT_PUBLIC_NEON_AUTH_URL`. Configure o recurso canônico completo, as páginas `/mcp/login` e `/mcp/consent`, a origem confiável e os documentos de cliente de ChatGPT e Codex. Mantenha o registro dinâmico desativado. Use a origem de produção ou, no teste, a URL estável da branch Vercel e um emissor de testes.
- Use código de autorização, PKCE S256 e um único parâmetro `resource`. O cliente pode solicitar `offline_access` para renovação. O servidor rejeita audiência adicional, inclusive `userinfo`. Não use `openid` neste fluxo. A permissão de leitura é uma decisão explícita da aplicação.
- O SDK do Neon envia a transação assinada ao provedor. A página confere o retorno antes de registrar a intenção. O endpoint de consentimento exige origem, token web verificado e vínculo da identidade. Uma intenção só inicia a leitura com token OAuth assinado para o mesmo sujeito, aplicativo, recurso, modalidade de renovação e sessão do Neon em até cinco minutos.
- A API verifica o vínculo por emissor web e sujeito e recarrega as permissões antes e depois da consulta. A conta precisa de `create:session` e `read:wishlist`. Um vínculo ausente exige concluir o login Google na loja. A API não cria vínculos por e-mail neste fluxo.
- A conta gerencia as conexões em `/account/connections`. A revogação da Manifold bloqueia o acesso mesmo com token renovado da sessão antiga. Nova conexão precisa de nova sessão e aceite. Não importe permissões de demonstração. Preserve os registros de revogação.
- As respostas são privadas e sem armazenamento em cache. O limite de tráfego é por instância. Não grave consultas de login, códigos, tokens, cookies, identificadores de usuários, títulos privados ou dados de sessão nos registros de operação.

## Validação e troca de versão

1. Execute os [testes locais](../tools/auth-staging/README.md) e confira os checks do commit. Antes da publicação, confronte o histórico de migrações aplicado com o checkout. A compilação de produção executa as migrações pendentes. A prévia não executa migrações automaticamente.
2. Verifique em HTTPS isolado a descoberta, o catálogo anônimo, o login sob demanda, a recusa e o aceite no ChatGPT e no Codex. Compare a lista com a loja para duas contas de teste. Confirme leitura após renovação, bloqueio imediato após desconectar e nova conexão sem recuperar a autorização antiga.
3. Registre em local privado a versão anterior, o recurso e as páginas do emissor. Publique a rota nova, valide a busca sem autenticação, então altere o recurso e as páginas do provedor. Repita a matriz de leitura, isolamento e revogação em produção antes de desativar a demonstração. A publicação em diretório é um processo independente.
4. Em falha, defina `MCP_DISABLE_PRIVATE=1` e publique novamente para retirar a leitura privada. O catálogo e a revogação devem continuar disponíveis. Se necessário, restaure a versão anterior e a configuração anterior do emissor. Não reverta a migração aditiva nem reative permissões revogadas.

Referências de integração incluem [Neon OAuth](https://neon.com/docs/auth/guides/plugins/oauth-provider), [autorização no MCP](https://modelcontextprotocol.io/specification/latest/basic/authorization) e [autenticação de ferramentas da OpenAI](https://developers.openai.com/plugins/build/auth).
