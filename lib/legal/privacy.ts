import type { LegalDocument } from "components/legal/LegalPage";

export const privacy: LegalDocument = {
  "pt-BR": {
    title: "Política de Privacidade",
    summary:
      "Saiba quais dados o Manifold usa, o que uma Outlet pode ver e como pedir acesso, correção ou exclusão.",
    sections: [
      {
        id: "overview",
        title: "Quem trata seus dados",
        paragraphs: [
          "O Manifold decide como tratar os dados das contas, da biblioteca e da operação do catálogo. Os dados de identificação do controlador e o contato para pedidos de privacidade estão ao final desta página. Esta política cobre o site, o Manifold Desktop, a CLI e as APIs do Manifold.",
          "Você pode consultar o catálogo público sem entrar. A plataforma recebe dados que você fornece, informações do seu dispositivo e, conforme suas escolhas, dados de provedores de login e de fontes públicas de jogos. Lojas externas e jogos que operam serviços próprios têm políticas próprias.",
        ],
      },
      {
        id: "account",
        title: "Conta e acesso",
        paragraphs: [
          "Usamos nome de usuário, e-mail, identificador interno, permissões e registros de ativação e sessão para criar a conta, autenticar você e proteger o acesso. Os códigos de e-mail são temporários. Guardamos os códigos e as senhas de contas que usam senha em forma de hash para validação.",
          "Sem os dados necessários para confirmar a conta, não conseguimos liberar funções privadas. O Desktop e a CLI podem guardar a sessão no gerenciador de credenciais do sistema. O Desktop mantém arquivos instalados e informações de versões no dispositivo.",
        ],
      },
      {
        id: "google",
        title: "Entrar com Google",
        paragraphs: [
          "O login com Google é opcional. Se você escolher essa opção, o Google fornece ao Neon Auth, nosso serviço de autenticação, um identificador, e-mail, confirmação do e-mail e informações básicas do perfil, que podem incluir nome e foto. As permissões solicitadas são openid, email e profile. Não pedimos acesso ao Gmail, aos contatos ou ao Drive.",
          "O Neon Auth processa e armazena dados de identidade e sessão. O Manifold verifica o token de identidade emitido pelo Neon, usa o e-mail verificado e guarda a associação entre o emissor, o identificador no Neon e a conta interna. Para vincular uma conta existente, exigimos também um código enviado por e-mail.",
          "Usamos os dados recebidos do Google para autenticar, vincular e proteger a conta. Não vendemos esses dados nem os usamos para publicidade. O vínculo é mantido enquanto necessário para esse acesso. Você pode revogar a autorização no Google e pedir ao Manifold a desvinculação e a exclusão dos dados associados. Revogar no Google não encerra a conta Manifold nem apaga automaticamente os registros já armazenados.",
        ],
        link: {
          label: "Gerenciar conexões na Conta Google",
          href: "https://myaccount.google.com/connections",
        },
      },
      {
        id: "activity",
        title: "Biblioteca e publicações",
        paragraphs: [
          "Guardamos jogos da biblioteca, lista de desejos, Outlets seguidas, datas, preços de referência, moedas e origem das aquisições para oferecer sua coleção e seu histórico. Ao solicitar um download, verificamos a conta, o jogo, a versão e o arquivo autorizado. O dispositivo pode informar sistema e arquitetura para escolher uma versão compatível.",
          "Avaliações e recomendações publicadas podem mostrar seu nome de usuário e a data. Ao publicar uma Outlet, sua marca, imagens, seleções, notas e links podem aparecer em páginas públicas e na vitrine do login. Evite incluir dados pessoais de terceiros.",
          "Para estúdios e criadores, tratamos membros, permissões, edições, arquivos, links de origem, solicitações de importação, declarações de titularidade, decisões de moderação e configurações de repasse, quando fornecidas. Esses registros permitem administrar as equipes, conferir direitos e responder a contestações.",
        ],
      },
      {
        id: "cookies",
        title: "Cookies e armazenamento",
        paragraphs: [
          "Os cookies essenciais permitem entrar, manter a sessão e lembrar suas preferências. A medição opcional fica desligada até você aceitar. O cookie manifold_consent guarda sua escolha por até 180 dias neste navegador. Fechar o aviso sem escolher mantém as métricas desligadas. Você pode mudar de ideia aqui ou no rodapé. Retirar a permissão interrompe as próximas medições e não apaga automaticamente dados já coletados.",
          "O cookie session_id mantém sua sessão por até 30 dias a partir da criação ou renovação. O cookie NEXT_LOCALE lembra o idioma por até um ano. O navegador pode guardar rascunhos de Outlets, a última vitrine exibida e dados temporários para validar o retorno do Google.",
          "Quando a medição interna de visitas está habilitada, o cookie manifold_event_context identifica o navegador por até 90 dias. Uma visita expira após 30 minutos de inatividade ou 24 horas no total. Ao entrar, ações anteriores da visita ativa podem ser associadas à conta.",
          "Você pode apagar dados locais e bloquear cookies nas configurações do navegador. Isso pode encerrar sua sessão, remover rascunhos ou interromper o login. A limpeza do navegador não apaga os dados da conta nos servidores.",
        ],
      },
      {
        id: "analytics",
        title: "Medição e segurança",
        paragraphs: [
          "Recebemos dados técnicos como IP, país aproximado, horário, navegador e páginas solicitadas. Usamos o país para sugerir idioma, moeda e ofertas regionais. Registros de acesso, tentativas de autenticação e ações administrativas ajudam a identificar falhas e limitar abusos.",
          "Se você aceitar as métricas, usamos Vercel Analytics para entender a navegação e as etapas de criação de Outlets. No site de produção, o Google Analytics pode usar cookies e identificadores para medir visualizações, origem das visitas e campanhas. A configuração do site desativa os sinais do Google e a personalização de anúncios. Esse recurso é separado do login com Google.",
          "Quando habilitados, eventos próprios registram visualizações, cliques para lojas externas, jogos adicionados à lista de desejos e Outlets seguidas. Eles podem incluir identificadores da visita, conta, jogo, seleção e Outlet. Usamos esses dados para entender quais recomendações geram interesse e melhorar o catálogo.",
        ],
        link: {
          label: "Opção de desativação do Google Analytics",
          href: "https://tools.google.com/dlpage/gaoptout",
        },
      },
      {
        id: "sharing",
        title: "Quem recebe informações",
        paragraphs: [
          "Outlets podem ver métricas de cliques e, nas aquisições atribuídas a elas, o jogo, data, valor, moeda e um código que distingue pessoas dentro daquela Outlet. Com ele, a equipe pode reconhecer aquisições repetidas. O relatório não inclui e-mail nem identificador interno da conta. Estúdios veem registros dos próprios jogos sem o código do jogador.",
          "Usamos a Vercel para entregar o site, o Neon para banco de dados e autenticação e fornecedores de e-mail, análise e armazenamento para entregar mensagens, medir o uso e disponibilizar arquivos. Equipes autorizadas podem acessar dados para suporte e segurança. Podemos fornecer dados necessários para cumprir uma obrigação legal, atender ordem válida ou defender direitos.",
          "Ao carregar imagens ou vídeos externos, como os do YouTube, seu navegador pode enviar IP e dados técnicos ao servidor de origem. Ao abrir uma loja externa, ela pode receber parâmetros de indicação ou afiliação. O destino aplica sua própria política.",
        ],
      },
      {
        id: "basis",
        title: "Bases legais e transferências",
        paragraphs: [
          "Usamos os dados necessários para atender seus pedidos e executar os serviços da conta, biblioteca e publicação. Obrigações legais podem exigir a guarda de registros. A defesa de direitos pode exigir preservar evidências. Para segurança, prevenção de abuso e melhoria do serviço, podemos usar o legítimo interesse quando necessário e compatível com seus direitos e expectativas. Quando o tratamento depender de consentimento, você pode retirá-lo.",
          "A infraestrutura do Neon usada pelo Manifold fica nos Estados Unidos. Dados de conta, autenticação e uso podem ser processados fora do Brasil para hospedar, proteger e operar os serviços. Outros provedores também podem operar em diferentes países. Você pode solicitar detalhes sobre os destinatários, os países, a duração e as garantias aplicáveis à transferência pelo contato abaixo.",
        ],
      },
      {
        id: "retention",
        title: "Prazos e proteção",
        paragraphs: [
          "Mantemos os dados necessários para a conta, a biblioteca e as publicações enquanto você usa esses recursos. Um código de login por e-mail vale por até dez minutos. O prazo padrão para limpeza dos eventos internos de uso é de 90 dias, com processamento em lotes. Esses prazos não se aplicam a todo o histórico da conta.",
          "Após o encerramento, alguns registros podem ser mantidos para cumprir a lei, preservar direitos, investigar abuso ou respeitar licenças. Cópias de segurança podem permanecer até sua substituição. Encerrada a finalidade e sem razão legal para conservação, os dados devem ser excluídos ou anonimizados.",
          "Usamos controles de permissão, verificação de sessão e links temporários de download. Se suspeitar de um incidente, avise a equipe pelo contato abaixo.",
        ],
      },
      {
        id: "families",
        title: "Crianças e adolescentes",
        paragraphs: [
          "O melhor interesse de crianças e adolescentes deve orientar o uso de seus dados. Responsáveis podem solicitar informações, correção, remoção de conteúdo e exclusão de dados. Se você é menor de idade, peça ajuda a um responsável antes de criar a conta ou publicar algo que identifique você.",
          "Se suspeitar de uso inadequado de dados de menores, envie o link e uma breve descrição. Evite compartilhar documentos ou imagens da criança. Podemos precisar verificar a representação legal para proteger a família.",
        ],
      },
      {
        id: "rights",
        title: "Seus direitos e pedidos",
        paragraphs: [
          "Você pode solicitar confirmação de tratamento, acesso, correção, portabilidade conforme a regulamentação e informações sobre compartilhamento. Pode pedir anonimização, bloqueio ou exclusão de dados excessivos, desnecessários ou tratados irregularmente, além da eliminação dos dados tratados com consentimento, observadas as exceções legais.",
          "Você pode perguntar sobre as consequências de negar consentimento, revogá-lo, contestar tratamento em desacordo com a lei e pedir revisão de decisões exclusivamente automatizadas que afetem seus interesses. Para excluir a conta, desvincular o Google ou exercer um direito, descreva o pedido por e-mail. Poderemos solicitar o mínimo necessário para confirmar sua identidade.",
          "Você pode procurar a Agência Nacional de Proteção de Dados (ANPD) e órgãos de defesa do consumidor. Indicaremos a data das revisões, comunicaremos mudanças relevantes e pediremos nova autorização antes de usar dados do Google para uma finalidade nova.",
        ],
        link: {
          label: "Acessar a ANPD",
          href: "https://www.gov.br/anpd/pt-br",
        },
      },
    ],
  },
  en: {
    title: "Privacy Policy",
    summary:
      "Learn what data Manifold uses, what an Outlet can see and how to request access, corrections or deletion.",
    sections: [
      {
        id: "overview",
        title: "Who handles your data",
        paragraphs: [
          "Manifold determines how personal data is processed for accounts, libraries and catalog operations. The controller’s details and privacy contact appear at the end of this page. This policy covers the website, Manifold Desktop, the CLI and Manifold APIs.",
          "You can browse the public catalog without signing in. We receive what you provide, technical information from your device and, depending on your choices, information from sign-in providers and public game listings. External stores and games running their own services have their own policies.",
        ],
      },
      {
        id: "account",
        title: "Account and access",
        paragraphs: [
          "We use your username, email, internal ID, permissions, activation and session records to create your account, sign you in and protect access. Email codes are temporary. We store hashes to verify codes and passwords for accounts that use passwords.",
          "Without the details needed to verify your account we cannot provide private features. Desktop and the CLI can save a session in your system credential store. Desktop keeps installed files and version information on your device.",
        ],
      },
      {
        id: "google",
        title: "Sign in with Google",
        paragraphs: [
          "Google sign-in is optional. If you choose it, Google provides Neon Auth, our authentication service, with an identifier, email address, email verification status and basic profile information that may include your name and picture. The requested scopes are openid, email and profile. We do not request access to Gmail, contacts or Drive.",
          "Neon Auth processes and stores identity and session data. Manifold verifies the token issued by Neon, uses your verified email and stores a link between the issuer, the Neon identifier and your internal account. Linking an existing account also requires an email code.",
          "We use Google data to authenticate, link and protect your account. We do not sell it or use it for advertising. We keep the link as long as needed for this access. You can revoke access at Google and ask Manifold to unlink the account and delete associated data. Revoking access at Google does not close your Manifold account or automatically erase stored records.",
        ],
        link: {
          label: "Manage Google Account connections",
          href: "https://myaccount.google.com/connections",
        },
      },
      {
        id: "activity",
        title: "Library and publishing",
        paragraphs: [
          "We store games in your library, wishlist entries, followed Outlets, dates, reference prices, currencies and referral information to provide your collection and history. When you request a download we check the account, game, release and authorized file. Your device may supply its operating system and architecture to select a compatible version.",
          "Public reviews and recommendations may display your username and the date. Publishing an Outlet can make its brand, images, selections, ratings and links visible on public pages and the sign-in showcase. Avoid including other people’s personal information.",
          "For studios and creators we process membership, permissions, edits, files, source links, import requests, rights statements, moderation decisions and payout settings if provided. These records help manage teams, check rights and address disputes.",
        ],
      },
      {
        id: "cookies",
        title: "Cookies and local storage",
        paragraphs: [
          "Essential cookies let you sign in, stay signed in and save preferences. Optional analytics are off until you opt in. The manifold_consent cookie remembers your choice for up to 180 days in this browser. Closing the notice without choosing leaves analytics off. Change your choice here or in the footer. Withdrawal stops future measurement and does not automatically erase data already collected.",
          "The session_id cookie keeps you signed in for up to 30 days from creation or renewal. NEXT_LOCALE remembers your language for up to one year. Your browser may store Outlet drafts, the most recent sign-in showcase and temporary information to validate your return from Google.",
          "When internal visit measurement is enabled, the manifold_event_context cookie identifies the browser for up to 90 days. A visit expires after 30 minutes of inactivity or 24 hours in total. When you sign in, earlier actions from the active visit may be linked to your account.",
          "You can clear local data and block cookies in your browser settings. Doing so may sign you out, remove drafts or prevent sign-in. Clearing browser data does not delete account records on our servers.",
        ],
      },
      {
        id: "analytics",
        title: "Measurement and security",
        paragraphs: [
          "We receive technical details such as IP address, approximate country, time, browser and requested pages. We use country to suggest language, currency and regional offers. Access logs, sign-in attempts and administrative actions help identify errors and limit abuse.",
          "If you allow analytics, we use Vercel Analytics to understand navigation and Outlet creation steps. On the production site, Google Analytics may use cookies and identifiers to measure page views, visit sources and campaigns. Our site configuration disables Google signals and ad personalization. This feature operates separately from Google sign-in.",
          "When enabled, our own events record views, outbound store clicks, wishlist additions and Outlet follows. They may include visit, account, game, selection and Outlet identifiers. We use this information to understand which recommendations generate interest and improve the catalog.",
        ],
        link: {
          label: "Google Analytics opt-out option",
          href: "https://tools.google.com/dlpage/gaoptout",
        },
      },
      {
        id: "sharing",
        title: "Who receives information",
        paragraphs: [
          "Outlets can view click metrics and, for acquisitions attributed to them, the game, date, amount, currency and a code that distinguishes people within that Outlet. This lets the team recognize repeat acquisitions. The report excludes your email and internal account ID. Studios see records for their own games without that player code.",
          "We use Vercel to deliver the site, Neon for database and authentication services, and email, analytics and storage providers to deliver messages, measure usage and serve files. Authorized teams may access data for support and security. We may provide necessary data to meet a legal duty, respond to a valid order or defend rights.",
          "When external images or videos such as YouTube embeds load, your browser may send your IP and device details to the host. When you open another store it may receive referral or affiliate parameters. That destination’s privacy policy applies.",
        ],
      },
      {
        id: "basis",
        title: "Legal bases and transfers",
        paragraphs: [
          "We process information needed to fulfill your requests and provide account, library and publishing services. Legal obligations may require recordkeeping. Defending rights can require preserving evidence. For security, abuse prevention and service improvement we may rely on legitimate interests when necessary and compatible with your rights and expectations. Where processing relies on consent you may withdraw it.",
          "The Neon infrastructure used by Manifold is in the United States. Account, authentication and usage data may be processed outside Brazil to host, protect and operate the service. Other providers may also operate in different countries. You can ask us about recipients, countries, duration and applicable transfer safeguards using the contact below.",
        ],
      },
      {
        id: "retention",
        title: "Retention and protection",
        paragraphs: [
          "We keep information needed for your account, library and publications while you use those features. Email sign-in codes are valid for up to ten minutes. The default cleanup threshold for internal usage events is 90 days, with processing in batches. These periods do not apply to your entire account history.",
          "After closure, some records may be kept to meet legal obligations, protect rights, investigate abuse or honor licenses. Backup copies may remain until replaced. Once the purpose ends and there is no legal reason to retain data, it should be deleted or anonymized.",
          "We use permission checks, session verification and time-limited download links. If you suspect an incident, tell us using the contact below.",
        ],
      },
      {
        id: "families",
        title: "Children and teens",
        paragraphs: [
          "The best interests of children and teens must guide how their data is handled. Parents and guardians may request information, corrections, content removal and deletion. If you are a minor, ask a parent or guardian for help before opening an account or posting identifying details.",
          "If you suspect misuse of a minor’s data, send the link and a brief description. Avoid sharing the child’s documents or images. We may need to verify guardianship to protect the family.",
        ],
      },
      {
        id: "rights",
        title: "Your rights and requests",
        paragraphs: [
          "You can request confirmation of processing, access, corrections, portability subject to regulation and information about sharing. You may request anonymization, restriction or deletion of excessive, unnecessary or unlawfully processed information and deletion of data processed with consent, subject to legal exceptions.",
          "You may ask about the consequences of refusing consent, withdraw it, object to processing that violates the law and request review of solely automated decisions affecting your interests. To delete your account, unlink Google or exercise a right, describe your request by email. We may ask for the minimum information needed to verify your identity.",
          "You may contact Brazil’s data protection authority (ANPD) and consumer protection bodies. We will date revisions, communicate material changes and request new permission before using Google data for a new purpose.",
        ],
        link: {
          label: "Visit the ANPD",
          href: "https://www.gov.br/anpd/pt-br",
        },
      },
    ],
  },
};
