# Revisão local da Biblioteca

Use Node 24 e as dependências do projeto. Na raiz, execute `node tests/visual/library/preview.mjs` e abra [Minha biblioteca](http://127.0.0.1:47833/pt-BR/library). A porta 47833 precisa estar livre. O servidor Next em desenvolvimento usa apenas loopback. Encerre-o com Ctrl+C antes de iniciar outro Next neste checkout.

O servidor de revisão fornece seis jogos, cinco Outlets, cinco Studios e respostas de API locais. Não há sessão real. Baixar gera um pequeno arquivo de texto de teste. As páginas de cada jogo e as demais áreas do site ficam fora da prévia. Os dados de teste permanecem em `tests/visual/library`.

## Importar jogo

Abra [Importar jogo](http://127.0.0.1:47833/pt-BR/games/import) pelo menu do perfil ou use a [entrada pelo Studio](http://127.0.0.1:47833/pt-BR/studio/casa-amarela/games/import). Cole uma referência no campo único. Trocar de loja é só trocar o link. A detecção ocorre no navegador e o envio depende de confirmação. Só aparecem as lojas permitidas para a conta.

- Steam aceita o App ID `400` ou `https://store.steampowered.com/app/400/`.
- Nintendo eShop aceita links de produtos do Brasil ou dos EUA, como `https://www.nintendo.com/pt-br/store/products/vale/`.
- PlayStation Store aceita links de edições do Brasil ou dos EUA, como `https://store.playstation.com/pt-br/product/UP9000-PPSA21564_00-0000000000000000`.
- Para a itch.io, experimente `https://mare-alta.itch.io/farol`. Confira a prévia, escolha a edição e confirme. Abra **Meus envios do itch.io** para consultar o recibo privado.

A prévia simula a importação e a consulta de andamento. O exemplo da itch.io devolve um projeto fixo e mantém o último recibo em memória. Nenhuma loja é consultada nem há gravação no catálogo. **Ver na loja** abre a página externa se você clicar.

Com o servidor ativo, rode `node tests/visual/library/steam.mjs` e `node tests/visual/library/imports.mjs`. Os testes usam Chrome isolado, bloqueiam origens externas e cobrem 11 larguras, dois idiomas, teclado, toque, movimento reduzido, área de transferência simulada, permissões, links antigos, Studio, envio por loja e revisão da itch.io. Defina `STAGING_EVIDENCE` para salvar capturas. Para testar apenas a detecção, rode `node node_modules/jest/bin/jest.js --runInBand --runTestsByPath tests/unit/lib/game_import.test.ts`.

## Navegação da área de criadores

Abra [Meus Studios](http://127.0.0.1:47833/pt-BR/studio) e alterne com Minhas Outlets. No desktop, o botão à esquerda de **Área de criadores** recolhe a barra lateral. Passe o mouse nos ícones ou use Tab para ler os rótulos. Em larguras menores que 1024 px, use **Mais** na barra inferior. A prévia permite alternar entre as duas listas. Para criação, reivindicações e volta à loja, a verificação cobre os endereços dos links.

Rode `node tests/visual/library/navigation.mjs` com o servidor ativo. A suíte verifica os dois idiomas, 10 larguras, teclado, toque, foco, redução de movimento e fechamento do painel ao mudar para desktop. Para guardar as capturas, defina `STAGING_EVIDENCE` com um diretório exclusivo da navegação. Rode com `--before` antes da mudança e sem a opção depois.

## Meus Studios

Abra [Meus Studios](http://127.0.0.1:47833/pt-BR/studio) pelo link ou pelo menu do perfil. A conta de teste é proprietária de dois Studios e participa de outros três. Os filtros aparecem quando os dois tipos de vínculo estão presentes. O rótulo **Publicador** indica que o Studio também publica jogos de terceiros. A criação e o painel individual ficam fora da prévia.

Com a prévia ativa, rode `node tests/visual/library/studios.mjs`. O teste cobre 11 larguras, português e inglês, filtros por função, toque, teclado, redução de movimento, nomes longos, logo indisponível, falha temporária e redirecionamentos. Para comparar, defina `STAGING_EVIDENCE` e rode o teste com `--before` antes da mudança e sem a opção depois. Use diretórios separados para Studios e Outlets.

## Minhas Outlets

Abra [Minhas Outlets](http://127.0.0.1:47833/pt-BR/store/mine) pelo link ou pelo menu do perfil. Os filtros aparecem quando a conta tem Outlets publicadas e em rascunho. Os links de criação e gestão apontam para as rotas do site, que ficam fora desta prévia.

Rode `node tests/visual/library/outlets.mjs` com a prévia ativa. O teste cobre 11 larguras, português e inglês, teclado, toque, redução de movimento, nomes longos, falha do logo, nova tentativa e redirecionamentos para criação, gestão e login. Para guardar as capturas, defina `STAGING_EVIDENCE`. Use `--before` antes de editar a página e rode novamente sem a opção para comparar.

## Histórico de compras

Abra [Histórico de compras](http://127.0.0.1:47833/pt-BR/library/purchases) ou use o link na Biblioteca. Clique na linha para consultar os detalhes. O título mantém o link para o jogo no site. O teste valida o destino sem sair da prévia.

Com o servidor ativo, rode `node tests/visual/library/purchases.mjs`. A suíte cobre 11 larguras de tela, os dois idiomas, teclado, toque, paginação, estado vazio, recuperação de falhas e cópia do código com uma área de transferência simulada. Para o comparativo, defina `STAGING_EVIDENCE` e use `--before` antes de mudar a página. Depois execute sem essa opção. A suíte de integração `tests/integration/api/v1/user/purchases/get.test.ts` precisa de um banco de testes descartável.

Com o servidor ativo, rode `node tests/visual/library/review.mjs` em outro terminal. O teste usa Chrome em perfil temporário e restringe a rede à origem local. Opcionalmente defina `STAGING_EVIDENCE` com um diretório local para as capturas.

O teste verifica filtros com e sem acentos, ordenação, lista e grade, expansão dos arquivos por teclado e toque, download individual e escolha de plataforma. Também simula uma coleção de 101 itens em duas páginas, uma falha recuperável na consulta de arquivos, um jogo indisponível e uma coleção vazia. A autenticação da página é verificada separadamente por `node node_modules/jest/bin/jest.js --runInBand --runTestsByPath tests/unit/pages/library-auth.test.tsx`.

## Menu de perfil

Em **Editar avatar**, cada conta começa com **Padrão**. Experimente **Arcade** ou **Personagens** antes de salvar. No site, o servidor grava apenas o estilo na conta autenticada e o aplica ao topo, ao menu e às avaliações. A inicial ilustrada usa A a Z e 0 a 9, sem acentos. Os demais símbolos usam os cartuchos ou o astronauta. A prévia da porta 47833 simula uma única conta em memória até reiniciar.

O teste de integração `tests/integration/api/v1/user/avatar.test.ts` verifica a persistência em duas sessões, o isolamento entre contas e as avaliações públicas. Use apenas um banco descartável com as migrations aplicadas. A galeria de demonstração é independente das contas reais.

Rode `node tests/visual/library/avatar.mjs` com a prévia ativa. O teste cobre seleção, cancelamento, salvamento, recarga, isolamento entre duas contas fictícias, teclado, toque, nomes acentuados e bloqueio de armazenamento. Defina `STAGING_EVIDENCE` para obter os prints do editor.

Abra o avatar no topo da Biblioteca. Este ambiente mostra o menu com uma conta fictícia. As outras páginas e a saída de uma conta real ficam fora da prévia. O atalho de aplicativos conectados depende de `NEXT_PUBLIC_MCP_STAGING=1` no processo do servidor.

Rode `node tests/visual/library/profile.mjs` para verificar permissões, teclado, toque, redimensionamento e respostas simuladas de saída. Para comparar uma alteração, capture a versão inicial antes de editar com `node tests/visual/library/profile.mjs --before`. Depois da alteração, rode o comando sem a opção no mesmo diretório de evidências. O comparativo usa capturas de 1440 × 960 e 390 × 844 e inclui um detalhe do canto superior direito no computador.
