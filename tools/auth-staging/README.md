# MAN-29 · OAuth do MCP da Manifold em staging

Prova de conceito isolada com Google no Neon Auth, OAuth 2.1 com PKCE e uma única ferramenta, `read_wishlist`. O ambiente local e os perfis de demonstração usam jogos e IDs fictícios. A área de conta da loja pode listar e remover permissões em um ambiente de teste explícito. O perfil opcional de leitura da loja tem uma lista restrita de participantes e um recurso separado. O MCP público permanece independente.

## Reprodução local

Use Node 24. Na pasta `tools/auth-staging` execute os comandos abaixo. O teste do navegador precisa do Google Chrome instalado. O Playwright abre perfis temporários e intercepta toda a rede das páginas desse teste.

```powershell
npm ci
npm test
npm run test:browser
```

### Prévia interativa sem credenciais

Rode `npm run preview` e abra [a simulação no seu computador](http://127.0.0.1:47829/). O seletor no topo mostra 12 telas, incluindo [login](http://127.0.0.1:47829/#login), [consentimento do Codex](http://127.0.0.1:47829/#codex), [aplicativos conectados](http://127.0.0.1:47829/#aplicativos) e [conta sem conexões](http://127.0.0.1:47829/#vazio). Abra os detalhes, cancele a desconexão e depois confirme. Recarregar a página restaura as conexões fictícias. Esse servidor não carrega o ambiente de autenticação, bloqueia conexões externas na página e não atende rotas da API. Use Ctrl+C para encerrar.

O mesmo código de apresentação atende a simulação e o OAuth de staging. A galeria permite trocar a arte com as setas, o teclado ou um gesto horizontal. O botão de pausa interrompe o movimento ambiente. A preferência de movimento reduzido do sistema desativa as animações. Fontes, ícones e ilustrações são servidos localmente.

### Cliente de staging

Para as verificações que usam a configuração local, defina no arquivo ignorado `.env.local` apenas `STAGING_ISSUER` (URL completa do Auth da branch de testes, sem barra final) e `STAGING_CLIENT_ID` (cliente público existente). Não use segredo de cliente. Não copie configurações de produção.

```powershell
npm run smoke
npm run test:https
Get-NetTCPConnection -State Listen | Where-Object LocalPort -eq 47827
```

Os smoke tests consultam o Neon e os dois documentos CIMD públicos, param antes da escolha de conta e usam a aplicação deste checkout em memória para as duas verificações do MCP. Não precisam do servidor na porta 47827. O teste HTTPS abre apenas `127.0.0.1:47828`, valida a conexão com um certificado efêmero em memória e encerra o processo. Use OpenSSL no PATH ou defina `OPENSSL` com o caminho do executável. No Windows o padrão é o OpenSSL do Git.

Se a porta 47827 estiver livre, rode `npm start`. Para o teste humano, abra [o cliente local](http://localhost:47827/) e escolha **Testar renovação e revogação**. Use uma conta Google de teste e confirme a permissão de leitura. Registre apenas se houve leitura, se o reuso retornou `invalid_grant` e o HTTP da leitura com o access token após revogar a renovação. Retire também a conexão em **Aplicativos conectados**. Repita com uma segunda conta de teste em um perfil separado. Nunca compartilhe identificadores, URLs de retorno ou tokens. Se outro processo a estiver usando, preserve-o. Não redirecione o servidor de desenvolvimento para a internet. A origem do cliente local é `http://localhost:47827`, com retorno exato em `/callback`. A configuração compartilhada do Neon aponta para `/login`, `/consent` e `/mcp` nessa origem. O cliente público exige consentimento, CIMD está ligado e DCR desligado.

1. Na página inicial, inicie **Testar OAuth do MCP**. Escolha uma conta Google exclusiva de teste. Recuse primeiro. A página exige `iss`, `state` e `access_denied` sem código.
2. Reinicie na página inicial e autorize. Confira os jogos e clique em **Consultar novamente**. Em outra aba do mesmo perfil, abra [Aplicativos conectados](http://localhost:47827/account/connections), desconecte o cliente e consulte novamente na primeira aba. Espere HTTP 403 com um token ainda válido. A retirada vale para o cliente selecionado. Sair do Neon é uma ação separada.
3. Use a segunda conta em um perfil separado e mantenha o mesmo processo. A segunda lista deve ser diferente. Não registre nomes, identificadores nem URLs de retorno.
4. Em **Testar renovação e revogação**, confira a lista antes e depois da renovação e o erro `invalid_grant` ao reutilizar o refresh token revogado. A tela mede duas coisas distintas, o HTTP com o último access token após revogar a renovação e o HTTP após retirar a permissão da aplicação. Apenas uma leitura inicial bem-sucedida permite interpretar essas medições.

## Autorização e integração com a MAN-28

- A beta do [Neon OAuth Provider](https://neon.com/docs/auth/guides/plugins/oauth-provider) oferece escopos fixos. A tentativa com `openid wishlist:read` recebeu `invalid_scope`. O cliente local pede apenas `offline_access` para renovação. No teste local com `openid offline_access`, o token incluiu `userinfo` como segunda audiência e a leitura foi bloqueada. O login Google continua na sessão web separada. O servidor local com `STAGING_CIMD=1` mantém `openid` e renovação opcional. O perfil HTTPS dedicado exige apenas `offline_access` nos dois clientes e continua exigindo a permissão explícita de leitura. Para clientes que só pedem `openid`, a tela omite a renovação. O servidor exige sempre uma autorização própria de leitura.
- `/permissions` exige a origem exata e um JWT web do Neon verificado. A tela usa o SDK para submeter a consulta assinada. No aceite, verifica o retorno de consentimento antes de registrar `wishlist:read`. A recusa mantém as conexões anteriores. O MCP nunca aceita o JWT web, um token Google ou o cookie `session_id` como credencial.
- A permissão fica ativa até a desconexão e é verificada a cada leitura por emissor, sujeito, cliente, recurso e modalidade de renovação. A revogação invalida imediatamente o acesso do aplicativo ao recurso, inclusive com tokens ainda válidos ou renovados. Cada reautorização substitui o identificador da conexão. A comparação de `iat` tem resolução de segundos. Uma nova emissão no mesmo segundo da revogação pode exigir nova tentativa. A autorização cobre o cliente inteiro. Não individualiza dispositivos ou famílias de refresh tokens.
- O cliente local guarda os tokens apenas na memória da aba. Ao consultar perto da expiração, ou após um 401, usa o refresh token atual e guarda o novo par. Um 403 interrompe o uso e o cliente tenta revogar a renovação no Neon. Fechar a aba descarta o par. A permissão continua visível até ser retirada. Cada cliente externo gerencia a própria renovação. A Manifold não possui o refresh token de clientes terceiros e não promete invalidar seus tokens no Neon. Expiração ou revogação pelo provedor pode exigir outra autorização.
- A instância de staging grava apenas dados sintéticos, chaves derivadas por SHA-256 e metadados das conexões em `.state/grants.sqlite` ou no caminho absoluto de `MCP_GRANTS_DB`. Mantenha o arquivo privado, persistente e acessível apenas aos processos do teste. Nunca o publique. Testes unitários usam bancos isolados.
- `identity.mjs` exige EdDSA, assinatura pela JWKS configurada, `iat`, `exp`, `sub`, emissor e audiência exatos. Para web, `iss` e `aud` são a origem do Auth, com e-mail verificado e sem bloqueio. Para OAuth, `iss` é a URL completa da branch e a única audiência deve ser o recurso canônico terminado em `/mcp`. Uma segunda audiência, inclusive `userinfo`, bloqueia a leitura. Confira a audiência tanto na emissão quanto na renovação antes de concluir a compatibilidade de cada cliente.
- Somente após encontrar a permissão do mesmo `sub` verificado, `ownWishlist` consulta a chave `NeonIdentity.issuer_subject` no formato da MAN-28 e usa o ID interno para filtrar `WishlistItem`. O adaptador sintético SQLite não cria a migration da MAN-28. Não há vínculo por e-mail, seleção de usuário nos argumentos, checkout, administração ou ferramenta de escrita.
- Consulte o [contrato da OpenAI](https://developers.openai.com/plugins/build/auth) e a [especificação de autorização MCP](https://modelcontextprotocol.io/specification/latest/basic/authorization). O código admite apenas os documentos CIMD estáveis de ChatGPT e Codex com identificação do emissor conforme RFC 9207. As URIs de retorno são conferidas separadamente. O cliente local é o único habilitado no servidor HTTP por padrão.

## Área logada da Manifold

O menu de perfil na loja e na biblioteca abre **Aplicativos conectados** em `/account/connections`. A página e a API ficam desativadas por padrão e bloqueadas em produção na Vercel. A API `/api/v1/user/connections` exige a sessão web da loja. GET lista conexões pelo vínculo de `neon_identities` da MAN-28. DELETE exige a origem da loja, JSON e apenas o UUID da conexão. O aplicativo não cria permissões por essa API.

A lista exibe a última leitura bem-sucedida como **Último acesso**. Uma tentativa bloqueada ou a simples renovação do token não altera esse horário. A interface usa a mesma fonte local no Next e no protótipo. O arquivo latino da Manrope veio do pacote `@fontsource-variable/manrope` 5.3.2, com licença em `public/fonts/manrope/OFL.txt`.

Para reutilizar o padrão em outras páginas de conta, use `Account.module.css` para o cabeçalho, as ações, os avisos e o estado vazio. Use `ConfirmAction` apenas para ações que exigem confirmação. O diálogo recebe textos da página e se abre na base da tela em celulares. A prop opcional `accountPage` do layout da loja recebe a entrada de navegação atual. A aparência das demais páginas é preservada.

Para testar o app principal use um PostgreSQL 16 descartável e exclusivo em `127.0.0.1:47832`, banco `man29_test`, usuário `postgres` e senha aleatória local. Use duas sessões de terminal com o mesmo ambiente privado. Na raiz, instale as dependências com `npm ci --ignore-scripts`, rode `npm run prisma:generate` e configure o ambiente abaixo antes de migrar.

| Variável                                                                                                         | Valor de teste                                                                                           |
| ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `POSTGRES_HOST`, `POSTGRES_MIGRATION_HOST`, `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Apenas o PostgreSQL descartável descrito acima. Use a mesma porta para as migrations.                    |
| `NEXT_PUBLIC_MCP_STAGING`                                                                                        | `1`                                                                                                      |
| `MCP_ACCOUNT_ORIGIN`                                                                                             | `http://127.0.0.1:47831`                                                                                 |
| `STAGING_ISSUER`                                                                                                 | `https://ep-example.neonauth.us-east-1.aws.neon.tech/db/auth` (fictício, definido em `account.test.mjs`) |
| `MCP_GRANTS_DB`                                                                                                  | Caminho absoluto de `tools/auth-staging/.state/integration.sqlite`. Crie o diretório antes.              |

1. Confira o destino local. Rode `npx --no-install prisma migrate deploy` no banco descartável. A migration `20261217140000_add_neon_identities` da MAN-28 já faz parte do repositório.
2. Inicie `node node_modules/next/dist/bin/next dev --webpack --hostname 127.0.0.1 --port 47831` na raiz.
3. No segundo terminal, em `tools/auth-staging`, defina `$env:RUN_MAN29_ACCOUNT_TEST="1"` e execute `npm run test:account`. Sem essa opção o teste fica desativado. Ele cria duas contas, sessões, identidades e listas fictícias no PostgreSQL. O MCP do teste lê as listas pelo cliente Prisma da loja. O emissor usa chaves efêmeras. O Chrome bloqueia tráfego externo e o Next e o MCP compartilham apenas o arquivo de permissões. O teste remove os dados criados ao terminar. Encerre o Next e descarte o banco ao terminar.

Para integrar a área logada ao MCP de staging no mesmo host, use em ambos o mesmo arquivo privado de concessões, a mesma URL completa do emissor e o mesmo recurso. O banco de teste da loja precisa dos vínculos da MAN-28. Não reutilize a configuração fictícia acima com contas reais.

## Codex

O script usa um perfil temporário, nunca imprime a URL de login e descarta o perfil ao terminar. O primeiro comando do script sem cenário usa um MCP disponível na porta 47827 e verifica apenas o início da autorização. Os três cenários seguintes usam um servidor OAuth fictício em loopback, sem login real. O CLI deve oferecer `--no-browser` e `--oauth-client-registration cimd`.

```powershell
$exe = Join-Path (Get-AppxPackage -Name OpenAI.Codex).InstallLocation 'app/resources/codex.exe'
node codex-probe.mjs $exe
node codex-probe.mjs $exe --simulate
node codex-probe.mjs $exe --deny
node codex-probe.mjs $exe --wrong-issuer
```

Use descoberta automática do recurso. No CLI 0.178.0-alpha.5, definir também `oauth_resource` produziu duas ocorrências na autorização. A página rejeita parâmetros duplicados. O [cliente nativo do Codex](https://github.com/openai/codex/blob/main/codex-rs/rmcp-client/src/oauth_client_registration.rs) usa um callback de loopback com porta efêmera. O CLI 0.118.0 tentou DCR e parou. Mantenha DCR desligado.

Para um ensaio interativo local com Codex e o servidor deste checkout, habilite `STAGING_CIMD=1` apenas no processo de `npm start`. Em um perfil de teste do Codex, configure um servidor HTTP apontando para `http://localhost:47827/mcp` e use login CIMD com escopo `openid`. O CLI testado também pede `offline_access`. A autorização deve ser feita pela pessoa responsável pela conta.

## HTTPS dedicado

`npm run https` é um ensaio local de TLS. O Neon compartilhado não está registrado para essa origem. Não usar túnel, expor o servidor HTTP de desenvolvimento ou reaproveitar o projeto da loja.

O perfil `npm run staging` é separado. Ele não carrega `.env.local`, não oferece `/callback` de teste e só aceita os dois clientes CIMD e dois sujeitos de teste predefinidos. Para usá-lo em um host de staging isolado, forneça as variáveis pelo gerenciador de segredos do ambiente.

| Variável                                  | Valor esperado                                                                                                  |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `MCP_TEST_ORIGIN`                         | Origem HTTPS canônica do host dedicado, sem caminho nem barra final                                             |
| `MCP_TEST_ISSUER`                         | URL completa do emissor de Auth reservado para o teste                                                          |
| `MCP_TEST_SUBJECTS_SHA256`                | Dois hashes SHA-256 hexadecimais dos `sub` de teste em UTF-8 separados por vírgula, obtidos em ambiente privado |
| `MCP_TEST_CERT_PATH`, `MCP_TEST_KEY_PATH` | Caminhos privados do certificado PEM e da chave TLS fora do checkout                                            |

Use uma única instância. O serviço escuta apenas em loopback na porta 47828. O ingresso HTTPS dedicado deve verificar TLS e preservar o Host, sem registrar query strings, cookies, corpos ou Authorization. Use `npm run staging -- --check` para validar as rotas localmente no host. Antes de configurar a origem, guarde em local privado o estado anterior do emissor. O provedor usa um único par de páginas de login e consentimento. Mudar essas URLs afeta o ensaio em loopback. Use um emissor reservado para o ensaio e confirme as URLs, o recurso canônico, CIMD ligado e DCR desligado. Preserve o Google e as cotas.

### Função HTTPS com permissões persistentes

A alternativa para várias instâncias usa Node 24, uma função com `fetch` e um esquema PostgreSQL exclusivo. Em `tools/auth-staging`, depois da instalação local pelo lockfile, rode os comandos abaixo.

```powershell
npm ci --prefix hosted --ignore-scripts --no-audit --no-fund
node hosted/build.mjs
node hosted/build.mjs --route
node hosted/build.mjs --wishlist
node --test hosted/hosted.test.mjs
```

Os testes de integração da função exigem PostgreSQL 16 descartável em `127.0.0.1:47833`, banco novo `man29_disposable`, usuário `postgres` e senha temporária em `MAN29_DISPOSABLE_PG_PASSWORD`. Sem essa variável os testes que dependem do banco são pulados. Descarte o banco após cada execução.

- O pacote contém apenas `api/index.mjs`, `public/robots.txt`, `vercel.json` e `package.json` dentro de `.state/host-dist/`. Publique somente esses quatro arquivos no projeto próprio do plugin. Exclua o restante de `.state`, os arquivos de ambiente e os de TLS.
- Aplique `hosted/schema.sql` uma vez no banco de testes `neondb`. O usuário da função `man29_mcp_runtime` precisa de uso do esquema e de SELECT, INSERT e UPDATE em `man29_mcp.grants`. Nunca use uma conexão de administrador. Configure a URI PostgreSQL em `MCP_GRANTS_URL` no gerenciador de segredos, junto das três primeiras variáveis da tabela acima. O provedor do host termina TLS.
- Mantenha fixa a ordem dos dois hashes para identificar as listas sintéticas. A função verifica o sujeito do token web e do token delegado antes de consultar permissões. A falta de configuração retorna 503. O host recusa o callback local. Não registre dados de autorização em logs.
- Para conferir HTTPS e o início da autorização sem login, forneça apenas `MCP_TEST_ORIGIN` e `MCP_TEST_ISSUER` ao processo de diagnóstico e execute `node check-dedicated.mjs` e `node codex-probe.mjs $exe --dedicated`. Os cenários com `--simulate`, `--deny` e `--wrong-issuer` usam um emissor fictício.
- A [documentação da OpenAI](https://developers.openai.com/plugins/build/auth) informa que o ChatGPT pode pedir os escopos OIDC anunciados pelo provedor. O perfil dedicado recusa esses pedidos. Verifique os escopos reais antes do consentimento e a audiência após a troca.
- Para desativar, interrompa o acesso da função, restaure os valores anteriores no emissor e retire apenas a origem adicionada para o teste. Preserve outras origens e recursos.

### Rota específica em um projeto existente

A opção `--route` gera apenas `.state/route-dist/index.mjs` com a interface e os arquivos estáticos otimizados pelo Chrome offline. Para rodar a função em Node 24, envie apenas esse arquivo na raiz do ZIP. Nunca envie a pasta de estado. Configure `MCP_TEST_ROUTE=/api/mcp`, a origem canônica, o emissor de produção, `MCP_INGRESS_HOST` com o nome exato do host da função e um ou dois hashes de sujeitos previamente verificados. Cada posição corresponde a uma lista fictícia. Nenhuma identidade ausente é autorizada automaticamente.

O perfil da rota usa o banco `production` com o esquema separado de `hosted/schema.sql`. O usuário de execução deve ter apenas uso do esquema e SELECT, INSERT e UPDATE na tabela de concessões. Não herde o acesso do proprietário do banco. A URI de conexão e os hashes ficam em segredos da função. A falta de configuração bloqueia o serviço.

Na Vercel, restrinja a regra ao host canônico, à rota `/api/mcp`, aos seus arquivos e páginas conhecidos e a `/.well-known/oauth-protected-resource/api/mcp`. Preserve o caminho, remova Cookie antes de encaminhar e Set-Cookie antes de responder. Não use um redirecionamento global. Configure login e consentimento relativos ao prefixo da rota, com o recurso na própria rota. A área de permissões fica em `/api/mcp/account/connections`. Para testar a descoberta configure também `MCP_TEST_ROUTE` no diagnóstico. Para interromper o ensaio, retire a regra específica e desative o recurso de OAuth mantendo as demais configurações do provedor.

Na conexão privada do ChatGPT e no perfil de teste do Codex, informe a URL HTTPS do recurso correspondente ao perfil. Antes de autorizar, confira cliente, escopos, recurso e callback. Repita recusa, aceite, leitura, troca de conta, renovação, retirada da permissão e desconexão. Interrompa se o cliente pedir outro escopo, emissor, documento CIMD ou audiência. Não publique no diretório.

### Piloto de leitura das listas da loja

O perfil `--wishlist` usa o recurso `/api/mcp/wishlist`. A página exibe a finalidade e pede um novo consentimento. A rota sintética retorna 410 sem redirecionar. O verificador exige a nova audiência e a aplicação separa as concessões por finalidade, emissor, recurso, sujeito e cliente. Cada pedido de leitura consulta a lista atual da própria conta. A resposta contém até 50 títulos públicos por ordem de inclusão, do mais recente para o mais antigo. A conta elegível sem jogos visíveis recebe uma lista vazia. Uma identidade indisponível ou uma permissão inválida bloqueia a leitura.

1. Com aprovação do responsável pelo ambiente, aplique `hosted/wishlist.sql` em uma transação no esquema já instalado. O papel da função precisa apenas de EXECUTE na nova função SQL, além das permissões anteriores. Verifique a ausência de acesso direto às tabelas da loja e à tabela de participantes. Confira os privilégios de PUBLIC e os privilégios padrão do banco antes de habilitar a rota.
2. Para cada conta de teste já verificada, execute `hosted/enroll.sql` como proprietário com parâmetros privados. Vincule a posição (1 ou 2), o SHA-256 hexadecimal do sujeito de produção, a origem do emissor web, a URL completa do emissor delegado e o recurso canônico. Exija uma linha retornada para cada posição. A consulta exige vínculo prévio com a loja e fixa o identificador interno por hash. Não associe contas pelo e-mail. Uma posição ocupada não pode ser substituída pelo script. O usuário da função não pode cadastrar participantes.
3. Compile com `node hosted/build.mjs --wishlist` e use somente `.state/wishlist-dist/index.mjs`. Configure `MCP_TEST_ROUTE=/api/mcp/wishlist` e apenas os hashes dos participantes cadastrados. A interface de login, consentimento e permissões continua sob `/api/mcp`. Acrescente somente o novo recurso e `/.well-known/oauth-protected-resource/api/mcp/wishlist` às rotas permitidas com a mesma remoção de cookies. Configure o novo recurso no emissor e no cliente privado. Confira o desafio anônimo e a descoberta antes de conectar.
4. Peça autorização explícita no cliente de teste com `offline_access`. Verifique os dois acessos, a recusa e a revogação independente em `/api/mcp/account/connections`. Registre apenas resultados agregados. Para suspender as leituras, retire EXECUTE do papel restrito e desabilite a rota do recurso. Para voltar ao perfil sintético, restaure em conjunto o pacote, o recurso e as configurações desse perfil. Não migre permissões entre perfis.

Consulte [as evidências e pendências](RESULTADOS.md) antes de habilitar qualquer acesso externo.
