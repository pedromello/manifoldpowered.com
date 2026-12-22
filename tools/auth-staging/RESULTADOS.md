# MAN-29 · Evidências de validação

## API da loja

O teste de integração local passou, incluindo recusa, aceite, paginação, isolamento, revogação durante a leitura e reconexão. Os 20 testes do simulador também passaram. O servidor em `/api/v1/mcp` tem testes locais em Next.js, PostgreSQL descartável e Chrome com emissor simulado. Consulte o resultado no job MCP OAuth da revisão correspondente. A matriz em HTTPS real deve ser registrada separadamente. Uma leitura de demonstração não comprova que uma lista da loja foi acessada.

## Histórico do simulador e da demonstração

Os resultados abaixo se referem ao protótipo anterior. A implementação atual não usa a função de demonstração nem importa as permissões concedidas a ela.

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
