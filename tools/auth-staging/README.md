# MAN-29 · OAuth do MCP da Manifold em staging

Prova de conceito isolada com Google no Neon Auth, OAuth 2.1 com PKCE e uma única ferramenta, `read_wishlist`. Os jogos e os IDs internos são fictícios. Não há conexão com a loja, com o banco da Manifold ou com o MCP público.

## Reprodução local

Use Node 24. Na pasta `tools/auth-staging` execute os comandos abaixo. O teste do navegador precisa do Google Chrome instalado. O Playwright abre perfis temporários e intercepta toda a rede das páginas desse teste.

```powershell
npm ci
npm test
npm run test:browser
```

### Prévia interativa sem credenciais

Rode `npm run preview` e abra [a simulação no seu computador](http://127.0.0.1:47829/). O seletor no topo mostra 11 telas, incluindo [login](http://127.0.0.1:47829/#login), [consentimento do Codex](http://127.0.0.1:47829/#codex) e [resultado da renovação](http://127.0.0.1:47829/#resultado). As ações são fictícias, inclusive o botão do Google. Esse servidor não carrega o ambiente de autenticação, bloqueia conexões externas na página e não atende rotas da API. Use Ctrl+C para encerrar.

O mesmo código de apresentação atende a simulação e o OAuth de staging. A galeria permite trocar a arte com as setas, o teclado ou um gesto horizontal. O botão de pausa interrompe o movimento ambiente. A preferência de movimento reduzido do sistema desativa as animações. Fontes, ícones e ilustrações são servidos localmente.

### Cliente de staging

Para as verificações que usam a configuração local, defina no arquivo ignorado `.env.local` apenas `STAGING_ISSUER` (URL completa do Auth da branch de testes, sem barra final) e `STAGING_CLIENT_ID` (cliente público existente). Não use segredo de cliente. Não copie configurações de produção.

```powershell
npm run smoke
npm run test:https
Get-NetTCPConnection -State Listen | Where-Object LocalPort -eq 47827
```

Os smoke tests consultam o Neon e os dois documentos CIMD públicos, param antes da escolha de conta e usam a aplicação deste checkout em memória para as duas verificações do MCP. Não precisam do servidor na porta 47827. O teste HTTPS abre apenas `127.0.0.1:47828`, valida a conexão com um certificado efêmero em memória e encerra o processo. Use OpenSSL no PATH ou defina `OPENSSL` com o caminho do executável. No Windows o padrão é o OpenSSL do Git.

Se a porta 47827 estiver livre, rode `npm start`. Se outro processo a estiver usando, preserve-o. Não redirecione o servidor de desenvolvimento para a internet. A origem do cliente local é `http://localhost:47827`, com retorno exato em `/callback`. A configuração compartilhada do Neon aponta para `/login`, `/consent` e `/mcp` nessa origem. O cliente público exige consentimento, CIMD está ligado e DCR desligado.

1. Na página inicial, inicie **Testar OAuth do MCP**. Escolha uma conta Google exclusiva de teste. Recuse primeiro. A página exige `iss`, `state` e `access_denied` sem código.
2. Reinicie na página inicial e autorize. Confira os jogos, retire a permissão e saia do Neon. A retirada vale para o cliente selecionado.
3. Use a segunda conta em um perfil separado e mantenha o mesmo processo. A segunda lista deve ser diferente. Não registre nomes, identificadores nem URLs de retorno.
4. Em **Testar renovação e revogação**, confira a lista antes e depois da renovação e o erro `invalid_grant` ao reutilizar o refresh token revogado. A tela mede duas coisas distintas, o HTTP com o último access token após revogar a renovação e o HTTP após retirar a permissão da aplicação. Apenas uma leitura inicial bem-sucedida permite interpretar essas medições.

## Autorização e integração com a MAN-28

- A beta do [Neon OAuth Provider](https://neon.com/docs/auth/guides/plugins/oauth-provider) oferece escopos fixos. A tentativa com `openid wishlist:read` recebeu `invalid_scope`. A aplicação pede `openid` para identificação e aceita `offline_access` somente no fluxo de renovação. O servidor exige também uma autorização própria de leitura.
- `/permissions` exige a origem exata e um JWT web do Neon verificado. A tela usa o SDK para submeter a consulta assinada. No aceite, verifica o retorno de consentimento antes de registrar `wishlist:read`. Na recusa, retira uma eventual permissão anterior. O MCP nunca aceita o JWT web, um token Google ou o cookie `session_id` como credencial.
- A permissão associa emissor, sujeito, cliente, recurso e modalidade de renovação por 15 minutos. É verificada a cada leitura. Tokens anteriores à concessão são rejeitados pela comparação de `iat` em segundos. A permissão vale para o cliente nessa janela, não para um único código OAuth. Revogar o acesso na aplicação remove a permissão sem depender da expiração do JWT. Renovar o token não prorroga o prazo. Reiniciar o processo apaga todas as contas fictícias e permissões.
- `identity.mjs` exige EdDSA, assinatura pela JWKS configurada, `iat`, `exp`, `sub`, emissor e audiência exatos. Para web, `iss` e `aud` são a origem do Auth, com e-mail verificado e sem bloqueio. Para OAuth, `iss` é a URL completa da branch e a única audiência deve ser o recurso canônico terminado em `/mcp`. Uma segunda audiência, inclusive `userinfo`, bloqueia a leitura. Confirmar o formato efetivo do JWT da beta antes de concluir a compatibilidade.
- Somente após encontrar a permissão do mesmo `sub` verificado, `ownWishlist` consulta a chave `NeonIdentity.issuer_subject` no formato da MAN-28 e usa o ID interno para filtrar `WishlistItem`. O modelo é uma interface de leitura. A implementação neste pacote usa SQLite em memória e não cria a migration da MAN-28. A preparação gera exclusivamente dados sintéticos. Não há vínculo por e-mail, seleção de usuário nos argumentos, checkout, administração ou ferramenta de escrita.
- Consulte o [contrato da OpenAI](https://developers.openai.com/plugins/build/auth) e a [especificação de autorização MCP](https://modelcontextprotocol.io/specification/latest/basic/authorization). O código admite apenas os documentos CIMD estáveis de ChatGPT e Codex com identificação do emissor conforme RFC 9207. As URIs de retorno são conferidas separadamente. O cliente local é o único habilitado no servidor HTTP por padrão.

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
| `MCP_TEST_ISSUER`                         | URL completa de outra branch de Auth isolada                                                                    |
| `MCP_TEST_SUBJECTS_SHA256`                | Dois hashes SHA-256 hexadecimais dos `sub` de teste em UTF-8 separados por vírgula, obtidos em ambiente privado |
| `MCP_TEST_CERT_PATH`, `MCP_TEST_KEY_PATH` | Caminhos privados do certificado PEM e da chave TLS fora do checkout                                            |

Use uma única instância. O serviço escuta apenas em loopback na porta 47828. O ingresso HTTPS dedicado deve verificar TLS e preservar o Host, sem registrar query strings, cookies, corpos ou Authorization. Use `npm run staging -- --check` para validar as rotas localmente no host. Cadastre a origem, as páginas de login e consentimento e o recurso exato apenas na branch isolada. Não mude o Google, o cliente, as cotas ou as URLs da branch compartilhada.

Na conexão privada do ChatGPT e no perfil de teste do Codex, informe a URL HTTPS de `/mcp`. Antes de autorizar, confira cliente, escopos, recurso e callback. Repita recusa, aceite, leitura, troca de conta, renovação, retirada da permissão e desconexão. Interrompa se o cliente pedir outro escopo, emissor, documento CIMD ou audiência. Não publique no diretório.

Consulte [as evidências e pendências](RESULTADOS.md) antes de habilitar qualquer acesso externo.
