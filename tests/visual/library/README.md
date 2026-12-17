# Revisão local da Biblioteca

Use Node 24 e as dependências do projeto. Na raiz, execute `node tests/visual/library/preview.mjs` e abra [Minha biblioteca](http://127.0.0.1:47833/pt-BR/library). A porta 47833 precisa estar livre. O servidor Next em desenvolvimento usa apenas loopback. Encerre-o com Ctrl+C antes de iniciar outro Next neste checkout.

A página é a mesma de `pages/library/index.tsx`. O servidor de revisão fornece seis jogos, capas ilustrativas e respostas de API locais. Não há sessão real. Baixar gera um pequeno arquivo de texto de teste. A navegação externa à Biblioteca, inclusive o histórico de compras, fica fora da prévia. Os dados de teste permanecem em `tests/visual/library`.

Com o servidor ativo, rode `node tests/visual/library/review.mjs` em outro terminal. O teste usa Chrome em perfil temporário e restringe a rede à origem local. Opcionalmente defina `STAGING_EVIDENCE` com um diretório local para as capturas.

O teste verifica filtros com e sem acentos, ordenação, lista e grade, expansão dos arquivos por teclado e toque, download individual e escolha de plataforma. Também simula uma coleção de 101 itens em duas páginas, uma falha recuperável na consulta de arquivos, um jogo indisponível e uma coleção vazia. A autenticação da página é verificada separadamente por `node node_modules/jest/bin/jest.js --runInBand --runTestsByPath tests/unit/pages/library-auth.test.tsx`.
