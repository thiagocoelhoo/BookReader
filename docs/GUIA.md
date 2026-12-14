# BookReader

Na leitura, **Ctrl + +** aproxima o livro e **Ctrl + −** afasta, com transição suave e os mesmos limites do zoom pelo scroll. Também funcionam **Ctrl + =**, as teclas +/− do teclado numérico e **⌘** no macOS. Os atalhos não ampliam a interface e não movem a câmera durante a edição de campos ou com diálogos abertos.

Leitor experimental de PDF, EPUB, CBZ e CBR com Three.js. A interface é um livro 3D sobre uma superfície personalizável, com um botão discreto para abrir os ajustes de ambiente. Inclui um livro de demonstração, sem depender de arquivos externos.

## EPUB

O botão redondo **Tipografia do EPUB**, na barra superior ao lado do layout, aparece somente em EPUBs e abre diretamente a seção **Fontes e página**, expandindo-a e focando a escolha da fonte. Uma busca anterior da sidebar é limpa para mostrar os controles.

No modo página única, o gesto de folhear é vertical: arrastar para cima avança e para baixo retorna, independentemente da metade da página onde o arraste começou. O flick usa a velocidade vertical; inverter ou cancelar o arraste mantém o retorno da mesma folha. O modo duplo continua horizontal. Cliques nas metades esquerda/direita, atalhos de teclado e scroll da câmera permanecem como antes.

Durante a leitura de EPUBs, **Configurações → Fontes e página · EPUB** oferece cinco famílias de fonte do sistema, tamanho de 18–48 px, entrelinhas, espaço após parágrafos, margens laterais/verticais e alinhamento à esquerda, centralizado ou à direita. **Aplicar tipografia** repagina mantendo o trecho aproximado por posição textual; **Padrão** prepara os valores originais para aplicar. A escolha é salva para as próximas aberturas. Fontes indisponíveis usam o fallback da família. Não altera PDFs ou quadrinhos.

Como as marcações são posicionais, cada configuração de tipografia mantém suas próprias anotações: as anteriores não são apagadas nem reposicionadas em conteúdo incorreto, e reaparecem ao retornar à configuração correspondente. O layout padrão usa as chaves de anotações originais. Repaginar reinicia o histórico de desfazer/refazer e a busca; favoritos por número de página podem apontar para outro trecho.

- Suporte inicial a EPUB 2/3 refluível, sem DRM: segue a ordem do spine, pagina texto, títulos, negrito/itálico, listas simples e imagens raster, com capa quando disponível. A paginação própria usa uma página lógica fixa de 1.000 × 1.400, sem mudar ao redimensionar a janela.
- Abre pelo seletor, arraste, importação em lote, biblioteca ou associação de arquivo do desktop. Usa o mesmo livro 3D, materiais, favoritos, posição salva, busca, seleção de texto e anotações.
- O conteúdo é interpretado como XML inerte e desenhado em canvas, nunca executado ou inserido no DOM. Não carrega recursos externos. Texturas seguem o cache existente de 20 páginas; imagens são decodificadas sob demanda e descartadas após a renderização.
- Limitações desta versão: CSS e fontes da editora não são reproduzidos; tabelas são linearizadas; não há navegação por links/sumário, multimídia, scripts ou gráficos SVG autônomos. Wrappers SVG de capa com imagem raster são lidos. Layout fixo e DRM são rejeitados com mensagem. A paginação pode diferir de outros leitores; tipografia complexa/vertical não é reproduzida fielmente.
- Limites: arquivo e conteúdo descompactado de até 256 MB, 30.000 entradas, 8 MB por documento XML, 32 MB/40 milhões de pixels por imagem, 12 milhões de caracteres e 20.000 páginas. Preferências, notas e biblioteca dos formatos anteriores são preservadas.

## Ferramentas de edição e desenho

- As ferramentas são uma lista flutuante de botões redondos, sem card, fundo ou borda envolvendo o conjunto. Ficam expandidas por padrão, respeitando a escolha salva de recolhimento; somente o botão principal ou o pequeno **×** ao final da lista recolhem a barra. Clicar na página, trocar ferramenta, usar Esc ou virar uma folha não recolhe a barra. A configuração geral ainda pode desabilitar as ferramentas.
- Somente as opções avançadas usam um popup separado da toolbar: clicar no próprio botão da ferramenta a ativa e abre seus ajustes; clicar novamente no mesmo botão recolhe o popup, mantendo a ferramenta ativa. O pincel oferece tamanho, textura, opacidade e suavidade; a borracha, tamanho; as demais marcações, cor personalizada. O popup também fecha pelo seu próprio **×**, Esc ou clique fora, sem recolher os botões. Não existe um botão de ajustes separado nem um card envolvendo a toolbar.
- **Desenhar (L)** oferece tamanho, cor personalizada, opacidade, texturas **Liso / Lápis / Giz** e suavidade das bordas. **Borracha (E)** tem tamanho independente e apaga partes dos desenhos, sem apagar o documento, os comentários, sublinhados ou marca-textos.
- No modo pincel, o cursor sobre a página é um círculo sem preenchimento; durante o traço com o botão primário pressionado, recebe a cor selecionada e volta a ficar vazio ao soltar. A borracha mantém o círculo vazio. O diâmetro acompanha tamanho do pincel/borracha, zoom e projeção da página; o cursor personalizado desaparece fora da página, sobre os controles e durante a navegação. Os tamanhos em px são relativos a uma página lógica de 1.400 px de altura, não ao zoom da tela.
- **Ctrl+Z / ⌘Z** desfaz e **Ctrl+Y / ⌘Y** ou **Ctrl+Shift+Z / ⌘Shift+Z** refaz. Há também botões e integração ao menu Editar no Electron. Em campos de texto, permanece o histórico nativo de digitação. O histórico de anotações guarda até 20 operações por livro na sessão; editar após desfazer limpa o refazer. Desenhos, apagamentos e ajustes do pincel são persistidos, mantendo compatibilidade com os desenhos antigos.

## Executar

```sh
npm install
npm run dev
```

Abra o endereço exibido pelo Vite. Para gerar a versão estática: `npm run build`. Os arquivos ficam em `dist/`.

## Aplicativo Electron

A versão desktop usa a mesma interface e funcionalidades da versão web, sem precisar de navegador ou servidor externo. A versão web continua disponível.

```sh
npm install
npm run desktop:start
```

- `npm run desktop:start`: compila a interface e abre o aplicativo.
- `npm run desktop:dev`: abre Electron com Vite e atualização automática, em `127.0.0.1:5175`. Não é necessário iniciar `npm run dev` separadamente.
- `npm run desktop:pack`: gera a pasta executável em `release/`, sem instalador.
- `npm run desktop:dist`: gera AppImage no Linux, instalador NSIS no Windows ou DMG no macOS, conforme o sistema usado para compilar. Gere e assine os pacotes de Windows/macOS nos respectivos sistemas antes de distribuí-los; a configuração não inclui certificados.

No Linux, execute `release/BookReader-1.0.0.AppImage` ou `release/linux-unpacked/bookreader`. AppImage pode exigir FUSE; onde ele não estiver disponível, use a pasta executável ou `--appimage-extract-and-run`. Não desative o sandbox do Electron para contornar problemas de instalação.

O identificador da janela Linux continua `app.livo.Reader` e o `desktopName`/lançador continua `app.livo.Reader.desktop`, preservando a associação da janela e os favoritos existentes no GNOME. O nome visível é **BookReader** e o ícone `bookreader` apresenta somente o símbolo de página dobrada, em traço escuro sobre fundo creme, sem título ou slogan. O perfil antigo `Entre páginas`, o ID de instalação e os nomes internos de armazenamento permanecem intencionalmente estáveis: a mudança de nome não exige reimportar livros e não apaga anotações ou progresso.

O menu **☰ → Arquivo → Abrir livro** e **Ctrl+O / ⌘O** usam o seletor do sistema. A barra de título é desenhada pelo app, com botões para minimizar, maximizar/restaurar e fechar; a área restante permite arrastar a janela. No macOS o menu do sistema também permanece disponível. A integração de associação de arquivos depende da instalação/registro do aplicativo no sistema; o AppImage sozinho não se registra automaticamente. Também é possível passar o caminho de um livro ao executável. Apenas uma instância é aberta; novos arquivos são enviados à janela existente.

A janela Electron não usa a moldura do servidor (`frame: false`). Os cantos normais têm raio de 12 px, com fundo transparente e recorte do conteúdo; ao maximizar ou entrar em tela cheia, ficam retos. Em tela cheia a barra própria é ocultada; **F11** no Linux/Windows alterna esse modo. O recorte nativo, a sombra e o redimensionamento pelas bordas dependem do compositor/sistema, especialmente no Linux/Wayland. A área 3D, a seleção por mouse e os controles dos post-its levam em conta a altura da barra, sem deslocar os pontos de seleção. A versão web não exibe a decoração desktop.

Biblioteca, favoritos, anotações e aparência são locais ao perfil do Electron (pasta de dados do aplicativo), separados do navegador. Os dados web não são migrados automaticamente: reabra os arquivos para adicioná-los ao desktop. Não há upload nem serviço remoto. Atualizações devem manter o mesmo identificador e nome do aplicativo para reutilizar o perfil.

`desktop/main.cjs` gerencia janela, protocolo local, menus e abertura de arquivos. `desktop/preload.cjs` expõe somente os comandos necessários: a interface não recebe acesso ao Node, filesystem ou IPC arbitrário. A janela usa sandbox e isolamento de contexto; páginas e janelas externas são bloqueadas. O build é servido por um protocolo local seguro para manter workers, WASM e armazenamento funcionando sem depender de `file://`. A exceção de avaliação dinâmica exigida pelo UnRAR se restringe ao worker de quadrinhos.

As dependências de execução não apresentaram vulnerabilidades no audit. As ferramentas de empacotamento têm avisos transitivos de segurança; isso não foi contornado forçando versões principais incompatíveis. Mantenha Electron e o empacotador atualizados e gere pacotes apenas a partir de código/arquivos confiáveis.

## Interação

A biblioteca anima somente os itens (livros e pastas) ao entrar, navegar pelos cartões/breadcrumbs ou mudar a ordenação: surgem 18 px de baixo para cima, aumentando a opacidade durante 300 ms, com um pequeno escalonamento. Título, busca, breadcrumbs, controles e botão de importar permanecem imóveis e sem fade. As capas 3D acompanham a posição e a opacidade de cada item. Apenas itens visíveis são animados; navegar rapidamente cancela a animação anterior, sem enfileirar mudanças de pasta. Com movimento reduzido, as transições são imediatas. A busca continua respondendo sem animação por tecla.

- **Visualização:** o botão de layout na barra superior alterna entre **Duas páginas** e **Página única**. A mesma opção está nas configurações da leitura, e a escolha fica salva. Página única mostra uma face centralizada, com enquadramento próprio e avanço/recuo de uma página por vez; clique na metade direita para avançar e na esquerda para voltar, ou use os mesmos atalhos e gestos. A página seguinte já fica imóvel por baixo, como em um bloco de folhas. Somente a atual se curva acentuadamente e é arrancada para cima, em uma transição de aproximadamente 1,65 s. O fade-out acompanha toda a retirada, de opacidade total no início até zero no final. A seguinte não entra de cima nem ganha fade-in. Ao cancelar ou inverter um arraste, a mesma folha volta sobre a página de baixo. O movimento acompanha o alto da tela mesmo ao girar a câmera ou mudar o zoom, e leva consigo desenhos e marcações. Com movimento reduzido, fica apenas um fade curto sobre a próxima página. Saltos por número, busca e favoritos vão diretamente à página escolhida. Alternar o layout preserva a página, os arquivos em memória, as anotações e seu histórico; o modo duplo conserva as viradas de folhas sobrepostas originais.

- Ao **voltar** no modo página única, a retirada é reproduzida ao contrário: a página anterior desce de cima, desenrola e recupera a opacidade sobre a página atual. A translação da folha em Y/Z é mais suave, sem alterar a intensidade da curvatura nem o fade. Arrastes cancelados percorrem o mesmo movimento de volta.
- Arraste um PDF, EPUB, CBZ ou CBR para a janela ou use **Ctrl+O / ⌘O** para abri-lo.
- Clique na página direita para avançar; na esquerda para voltar.
- Arraste uma folha horizontalmente ou deslize no celular: a página acompanha o gesto em tempo real e pode ficar suspensa enquanto você segura. Solte depois da metade do percurso para completar a virada; antes disso, ela volta ao lugar, a menos que o gesto tenha impulso. Um arraste rápido na direção da virada lança a folha mesmo antes da metade; parar por um instante elimina esse impulso. Arrastar de volta permite desfazer o gesto, e **Esc** cancela.
- Use **← / →**, **Page Up / Page Down** ou **Espaço** (Shift+Espaço volta).
- Cada toque inicia imediatamente uma folha independente, sem esperar a anterior terminar. Duas teclas pressionadas com 200 ms de intervalo produzem duas viradas sobrepostas com essa defasagem. As folhas já iniciadas não mudam de velocidade ao receber outro comando.
- Segure a tecla por mais de 350 ms para iniciar uma nova folha a cada 240 ms. Soltar ou **Esc** interrompe novos disparos; todas as folhas já em movimento terminam normalmente. Um comando oposto sobre a mesma folha reverte o movimento sem salto de posição.
- Use **G** (ou **Ctrl+G / ⌘G**) para abrir “Ir para a página”. Digite o número e pressione **Enter**: as folhas viram em sequência sobreposta, com até oito viradas simultâneas. Distâncias maiores levam mais tempo, mas não alocam todas as folhas de uma vez. Esc interrompe novos disparos; as folhas já iniciadas terminam. A capa é a página 1. Reabrir um livro da biblioteca restaura a posição diretamente.
- **Scroll** desloca a câmera verticalmente, sem mudar o ângulo nem o zoom. **Shift + scroll** desloca horizontalmente. Trackpads também podem usar seu gesto horizontal normal.
- **Ctrl + scroll** (ou **⌘ + scroll**) aproxima ou afasta o livro, com zoom suave entre 0,08× e 5× da distância inicial. A câmera ajusta seu plano distante para não cortar o livro ao afastar.
- **Botão do meio (scroll pressionado) + arraste** desloca a câmera e o alvo juntos, sem alterar ângulo ou zoom.
- **W/S** deslocam a câmera para cima/baixo e **A/D** para esquerda/direita, nos eixos da tela, sem alterar o ângulo. A velocidade acompanha o zoom e o movimento diagonal não é mais rápido.

O deslocamento por mouse, scroll e teclado é limitado pela área projetada do livro: mantém pelo menos 25% dela na área útil de leitura. Com zoom tão próximo que o livro não cabe, usa 25% da área útil como referência. O limite acompanha órbita, zoom, redimensionamento e espaço reservado às sidebars, sem limitar as animações das folhas.
- **Botão direito + arraste** ou **Shift + arraste** mudam apenas o ângulo ao redor do alvo atual. O alcance é maior (cerca de ±66° lateralmente e 5–64° a partir da vista superior), mas continua sem permitir ir por baixo da mesa. **R** restaura ângulo, deslocamento e zoom.
- Abra o painel pelo botão no canto superior direito ou por **P**; feche com **Esc**. Ajuste a cor do fundo, a cor da iluminação e a intensidade da luz (25–200%). Os ajustes de ambiente ficam salvos neste navegador; a câmera não é persistida.

Os controles do painel não acionam os atalhos de navegação enquanto têm foco. Há botões separados para centralizar a câmera e restaurar as cores e a luz.

As configurações acompanham o contexto: na biblioteca aparecem somente fundo, restauração do fundo e demonstração. Na leitura também aparecem navegação por página, mesa, papel, luz, anotações, câmera e diagnóstico. Restaurar o fundo na home não altera materiais ou iluminação da leitura. Controles de textura da mesa aparecem somente quando a textura está habilitada.

As configurações usam uma **sidebar à direita**, sem balão, cantos arredondados ou margem externa: ocupa toda a altura útil abaixo da barra de título. Em janelas maiores que 720 px, reserva uma faixa de até 360 px e reenquadra o livro e a biblioteca na área restante; em telas menores, sobrepõe essa faixa sem comprimir a leitura. A busca e o cabeçalho ficam fixos, com rolagem independente das seções.

Botões da leitura, sidebar, diálogos e popups acompanham a cor do fundo escolhido, com texto, ícones e bordas de contraste adaptativo. Botões ativos usam as cores invertidas, preservando a distinção da ferramenta selecionada. Cores de marcações e da paleta não são alteradas pelo tema. As barras de rolagem verticais e horizontais usam um estilo compartilhado: trilho transparente, puxador fino e arredondado, com realce ao passar o mouse ou arrastar e contraste contextual. Navegadores sem os pseudo-elementos do Chromium usam o estilo fino padrão; o modo de alto contraste preserva as cores do sistema.

No aplicativo desktop, durante a leitura, **Transparência da janela → Fundo transparente** permite ver o que está atrás da janela. **Opacidade do fundo** controla a mesa, sua sombra e o fundo da barra de título, sem alterar os materiais do livro, as anotações ou os controles. A borda decorativa fica invisível; título, botões e arraste da janela continuam funcionando. Em 0%, a mesa desaparece, mas a textura escolhida é preservada. A preferência é salva; por padrão, o fundo continua opaco. A biblioteca mantém seu próprio fundo e decoração opacos. A transparência depende do suporte do compositor e do driver gráfico, especialmente no Linux/Wayland; não torna a janela clicável através do fundo.

Cada seção é expansível/recolhível e guarda seu estado localmente; também existem **Expandir seções / Recolher seções**. A busca filtra por títulos, opções e palavras-chave, ignorando acentos e maiúsculas, e abre as seções correspondentes. Limpar a busca restaura a expansão anterior; a busca não salva suas expansões automáticas. Apenas seções pertinentes à tela atual são pesquisadas. **Ctrl+F / ⌘F** dentro da sidebar foca a busca; **Esc** primeiro limpa a busca e depois recolhe a sidebar. A busca textual do livro e a sidebar de configurações não ficam abertas simultaneamente.

As cores de fundo, iluminação e papel usam um seletor interno, sem o diálogo nativo do navegador: área de saturação/brilho, matiz, campos HEX/RGB, paleta e cores recentes. A prévia é imediata; **Aplicar** ou clicar fora mantém a cor, e **Cancelar / Esc** restaura a cor anterior sem fechar o restante das configurações. Setas ajustam a área de cor e Shift aumenta o passo; os atalhos do livro não são acionados dentro do seletor.

## Mesa e material das páginas

- Nas configurações (**P**), **Textura da mesa** ativa/desativa uma superfície de madeira, linho, papel ou imagem personalizada. Selecionar uma textura também a ativa; desativar restaura a cor de fundo compartilhada com a biblioteca. A textura é aplicada apenas à mesa da leitura, não à biblioteca.
- **Carregar imagem** aceita PNG, JPEG e WebP até 25 MB e 40 milhões de pixels. A cópia usada pelo app é reduzida para no máximo 2.048 pixels na borda maior e salva localmente no IndexedDB; o arquivo original não é alterado. Imagens transparentes são compostas sobre um fundo claro. A escala controla o tamanho físico da repetição, preservando a proporção da imagem. A imagem personalizada pode ser removida; se o armazenamento falhar, ela funciona somente na sessão.
- **Material das páginas** oferece superfície lisa, papel fino, fibras ou papel reciclado. **Tonalidade**, **Brilho** e **Relevo do papel** ajustam a cor, a rugosidade e a intensidade da textura. Uma imagem procedural em tons de cinza é aplicada em multiply suave, e um normal map derivado do mesmo relevo varia a iluminação e os reflexos, sem substituir as imagens do PDF/quadrinho, marcações ou desenhos. O controle de relevo regula ambas as camadas; a opção lisa desativa as duas. A iluminação e o ângulo da câmera afetam sua aparência.
- A luminância da imagem original da página também modula o material: tinta escura tem reflexos mais fracos e maior rugosidade que o papel claro. Esse cálculo acontece no shader, antes da tonalidade e do multiply, sem criar mapas por página ou rasterizar novamente o documento. O comportamento também funciona no papel liso e acompanha as trocas assíncronas de textura das páginas.
- **Influência no especular** e **Influência na rugosidade** controlam independentemente essa modulação de 0 a 100%, com prévia imediata e persistência. Em 0% a imagem deixa de afetar o respectivo componente, sem desligar o brilho base ou o normal map do papel. Os padrões de 70% e 45% preservam o efeito anterior; **Restaurar papel** também restaura esses controles.
- A configuração vale para o miolo; **Aplicar também às capas** inclui capa e contracapa. As texturas de relevo são pequenas e compartilhadas entre as folhas, inclusive as malhas reutilizadas, sem rasterizar o documento novamente. Preferências ficam salvas entre sessões.
- **Restaurar papel** redefine apenas o material das páginas. **Restaurar aparência** também redefine fundo, luz e mesa, desativando a textura da mesa sem apagar a imagem personalizada guardada.

## Busca, marcações e comentários

- **F / Ctrl+F / ⌘F** abre a sidebar de pesquisa, com o mesmo acabamento do menu flutuante de ambiente. A busca ignora maiúsculas, acentos e ligaduras usuais. Todas as ocorrências das páginas abertas ficam destacadas na folha 3D; o resultado ativo usa uma cor mais forte. A lista global tem limite de 300 resultados, mas o destaque nas páginas abertas não depende desse limite. Buscas podem ser canceladas; até 20 páginas de texto ficam em cache.
- O livro de demonstração também tem texto pesquisável. PDFs digitalizados e CBZ/CBR não têm busca textual sem OCR, que não é realizado por este app.
- As ferramentas de edição ficam sempre visíveis por padrão. **U** seleciona sublinhado, **H** marca-texto e **N** comentário. Em PDFs com texto, arraste do início ao fim do trecho: a prévia acompanha as linhas também ao comentar. Em páginas sem texto, as marcações continuam por área. A posição dos caracteres é estimada pelos blocos e métricas de fonte; não é uma camada tipográfica nativa do navegador. Escolha a cor nas bolinhas coloridas; a selecionada tem um contorno e é lembrada entre sessões.
- **L / Desenhar** ativa desenho livre sobre PDF ou quadrinhos, sem depender de texto. O traço acompanha o cursor e fica salvo por página, na mesma camada 3D das demais marcações. Cada gesto é uma alteração que pode ser desfeita; pontos fora da página não são ligados por uma linha ao retornar. Traços longos são simplificados para limitar armazenamento e custo de desenho.
- **Ler / Esc** retorna ao gesto de virar páginas. Durante seleção ou desenho o cursor não é preso por Pointer Lock; botão direito e do meio continuam controlando a câmera.
- Comentários também ficam habilitados por padrão. Apenas nas **configurações** é possível desmarcar “Mostrar comentários” ou “Mostrar ferramentas de edição”; as preferências ficam salvas. Ocultar ferramentas retorna à leitura e esconde os botões de edição dos post-its, sem apagar marcações ou desenhos. Não há botões gerais de alternância nem atalho C.
- Os post-its aparecem ao lado das páginas expostas. Ao começar uma virada, os papéis se curvam, descolam e saem pelo topo da tela; depois da virada, os novos entram de cima e assentam. Movimento reduzido usa uma breve transição de opacidade. Botões circulares de editar e excluir acompanham cada post-it; não aparecem no texto do livro. São exibidos três cartões por vez, com setas para consultar os demais. Traços de desenho não geram um post-it por gesto.
- Com os comentários habilitados, passar o cursor sobre um trecho comentado mostra um popover. Ele não interfere no arraste e desaparece durante seleção, virada ou deslocamento da câmera. Não há botões de edição sobre o texto.
- **T** ativa seleção textual: arraste do início ao fim do trecho, seguindo a ordem de leitura extraída do PDF. O trecho fica destacado e aparece em um pequeno painel para copiar, sublinhar, destacar ou comentar. A localização de caracteres é aproximada a partir dos blocos de texto do PDF, não uma camada DOM nativa; não há OCR.
- **+ Comentário da página** adiciona uma nota sem selecionar texto. A caixa de comentário aceita até 4.000 caracteres e pode ser salva com o botão ou **Ctrl+Enter**. **Desfazer** restaura até 20 alterações da sessão.
- As marcações são camadas leves sobre a malha da folha e acompanham sua curvatura, frente e verso, sem rasterizar novamente o PDF. Não alteram o arquivo original.
- Anotações são salvas no `localStorage` deste navegador, isoladas por um identificador de amostras do conteúdo do arquivo (no máximo 320 KB lidos para identificação, sem depender do nome). Reabrir o mesmo arquivo, inclusive renomeado, restaura as anotações. Identificação por amostras não é um hash integral de arquivos grandes; mudanças fora das amostras podem não ser detectadas. Limpar os dados do site remove as notas; não há sincronização nem incorporação/exportação para o PDF. Se o armazenamento estiver bloqueado ou sem espaço, o app avisa e mantém as notas somente na sessão.

Durante o arraste com mouse (folha, deslocamento ou rotação), o site solicita **Pointer Lock**: o cursor do sistema fica oculto e um cursor virtual reaparece na extremidade oposta ao cruzar uma borda da janela. O movimento acumulado continua sem saltos. Soltar o botão, pressionar **Esc**, sair da aba ou perder o foco libera a captura. Isso não teleporta o cursor real do sistema — páginas web não têm essa permissão. Se o navegador negar a captura ou não oferecer a API, o arraste normal continua funcionando; em telas de toque não há captura do cursor.

## Biblioteca e inspeção

- A tela inicial mostra os últimos arquivos abertos como livros 3D com capa, lombada e miolo, mais posição de leitura e favoritos. Um único canvas WebGL desenha apenas as capas visíveis; botões HTML mantêm navegação por teclado. Sem um segundo contexto WebGL disponível, são usadas imagens. Biblioteca e leitura compartilham a cor de fundo configurada. O botão de biblioteca retorna à galeria; a demonstração continua disponível.
- A barra de busca da biblioteca filtra os livros por nome enquanto você digita, ignorando maiúsculas e acentos. **Ctrl+F / ⌘F** na home foca essa busca; na leitura, abre a busca no texto do livro. O cartão “+” continua disponível durante a filtragem.
- **Ordenar por** oferece leitura recente, nome A–Z/Z–A (com ordem numérica natural), importação recente/antiga, progresso maior/menor, quantidade de páginas maior/menor e quantidade de favoritos. **Pastas primeiro** mantém ou não as pastas antes dos livros. Ambas as escolhas são lembradas e também valem para subpastas e resultados de busca. A troca de ordem reutiliza os cartões e as texturas 3D.
- Para pastas, leitura recente, progresso, páginas e favoritos são calculados a partir dos livros de todas as suas subpastas; a ordem por data usa a criação da própria pasta. A data de importação é registrada separadamente da última leitura para novos livros. Em livros antigos, usa-se como referência a data que já estava disponível no histórico, sem inventar uma data de importação original.
- **Nova pasta** cria uma pasta virtual no local aberto. Pastas aparecem em 3D, com aba e frente que se abre levemente ao passar o mouse. Clique para entrar; o caminho acima da grade permite voltar à biblioteca ou a qualquer pasta anterior. Subpastas são suportadas e a última pasta aberta é lembrada.
- O botão de mover ao lado do título permite escolher a pasta de um livro. Também é possível arrastar sua capa para uma pasta ou para um dos níveis do caminho. Pastas podem ser renomeadas, movidas ou removidas pelos próprios controles; não é permitido mover uma pasta para dentro dela mesma ou de suas descendentes.
- Novos livros entram na pasta aberta. Reabrir um livro que já existe mantém sua pasta, posição de leitura, favoritos e anotações. A busca considera nomes de livros e pastas no local atual e suas subpastas; na raiz, pesquisa toda a biblioteca, mostrando o caminho dos resultados.
- **Importar livros / Ctrl+O / ⌘O** permite selecionar vários PDFs, CBZs e CBRs de uma vez. Na home, mesmo um único arquivo é importado sem sair da biblioteca; durante a leitura, selecionar apenas um arquivo continua abrindo-o. Seleções múltiplas importam o lote na biblioteca, sem abrir os livros um por um.
- Também é possível arrastar vários arquivos diretamente sobre a biblioteca, sobre uma pasta 3D ou sobre um nível do caminho. O destino é capturado ao iniciar o lote; navegar durante a importação não muda esse destino. Se a pasta for removida antes de processar um arquivo, ele será colocado na raiz.
- A importação processa um arquivo por vez, indexa suas páginas e gera a capa, aguarda a cópia no armazenamento e libera o leitor antes do próximo arquivo. Um painel mostra progresso, erros e resumo. **Cancelar lote** termina o arquivo atual e ignora os restantes daquele lote; arquivos já importados são preservados. Outros lotes recebidos ficam em uma fila separada.
- Livros já cadastrados não são duplicados nem mudam de pasta/progresso/favoritos/anotações. Se sua cópia local estiver faltando, importar novamente restaura o arquivo. Formatos incompatíveis são ignorados; erros em um arquivo não interrompem os demais. No Electron, lotes são repassados como referências locais e lidos sequencialmente, sem enviar todos os arquivos de uma vez pelo IPC.
- Remover uma pasta exige confirmação e apenas move seus livros e subpastas para o nível acima. Nada é apagado do arquivo original, das cópias dos livros, dos favoritos ou das anotações. Se duas subpastas ficarem com o mesmo nome, a movida recebe um sufixo numérico. Pastas são organização interna do app, não diretórios criados no disco.
- O histórico antigo é migrado para metadados com pastas, sem recarregar nem copiar os arquivos novamente. Livros antigos começam na raiz; a chave de metadados anterior só é removida depois de salvar a nova biblioteca com sucesso.
- Arquivos ficam no IndexedDB; histórico, progresso e favoritos ficam no `localStorage`. Nada é enviado a um servidor. Falta de quota ou bloqueio de armazenamento pode exigir selecionar o arquivo novamente. Cada livro tem um botão **Remover**, com confirmação: remove histórico, favoritos e cópia guardada, preservando anotações e o arquivo original. Limpar os dados do site remove tudo.
- O ícone de favorito permite marcar a página aberta; em uma dupla, mostra uma opção para cada página. **B** alterna o favorito da primeira página exposta. Os favoritos na biblioteca reabrem o livro na posição correspondente.
- **F2** mostra/oculta o cartão de desenvolvedor: FPS, draw calls, triângulos, folhas ativas/visíveis, malhas na reserva, viradas e recursos GPU. Wireframe está disponível nesse cartão e nas configurações.
- Cada face usa 40 × 8 segmentos: **640 triângulos e 369 vértices**; uma folha usa dois meshes (**1.280 triângulos**), mais camadas de marcação quando presentes. Folhas ocultas não são desenhadas; somente capas, folhas expostas e em movimento são visíveis. Vizinhas permanecem preparadas em um pool reutilizável. O contador do renderer também inclui mesa, miolo, notas e camadas; no modo wireframe o desenho usa linhas.

A primeira página é a capa. O verso da capa fica em branco; as demais páginas são distribuídas em folhas frente e verso. Uma contracapa neutra encerra o livro. As proporções do livro seguem a primeira página; PDFs com tamanhos mistos são ajustados ao mesmo formato. PDFs protegidos por senha precisam ser desbloqueados antes de abrir.

## Quadrinhos CBZ / CBR

- CBZ usa ZIP; CBR usa RAR, decodificado com UnRAR/WASM. Os descompactadores são carregados apenas ao abrir quadrinhos, sem enviar o arquivo a servidores.
- Imagens JPEG, PNG, WebP, GIF, BMP e AVIF são ordenadas naturalmente pelo caminho/nome (`1`, `2`, `10`). Arquivos de metadados, pastas ocultas, `__MACOSX` e formatos não rasterizados, como SVG, são ignorados. O suporte a cada formato de imagem depende do navegador; GIF usa um quadro estático.
- Toda imagem com largura maior que a altura gera duas páginas consecutivas: metade esquerda e metade direita, inclusive se for a primeira imagem. Imagens quadradas ou verticais não são divididas. Colunas ímpares são preservadas; não são inseridas páginas em branco para alinhar spreads. A primeira página resultante é a capa, e **G** conta as páginas já divididas.
- As imagens mantêm sua proporção, com margens quando necessário para caber no formato do livro. JPEGs com orientação EXIF são considerados na detecção de páginas largas.
- Uma etapa inicial em worker indexa as dimensões das imagens para calcular a divisão e a contagem correta. Isso pode exigir descompactar cada imagem uma vez, mas não mantém todas as imagens decodificadas. Na leitura, extração, decodificação e redimensionamento ficam no worker; o cache adaptativo de até 20 páginas também se aplica aos quadrinhos.
- CBR sólidos podem exigir percorrer arquivos anteriores ao buscar uma página; RAR mantém o arquivo comprimido em memória. Arquivos com senha e RAR de vários volumes precisam ser convertidos/desbloqueados antes de abrir. Para proteção de memória, há limites de 20.000 imagens, 128 MB por imagem descompactada e 80 milhões de pixels por imagem. O leitor requer suporte a workers, OffscreenCanvas e ImageBitmap.

Os PDFs são processados localmente no navegador, sem envio a servidores. O cache mantém **no máximo 20 páginas próximas**, não o documento inteiro. As prévias usam 256 pixels na borda maior; folhas em movimento usam até 512 pixels. Depois de uma pausa, apenas as faces expostas ganham resolução de 768, 1.280 ou 2.048 pixels conforme o tamanho na tela, o zoom e a densidade de pixels. Ao sair da vista, versões pesadas são descartadas em favor de prévias.

Há uma rasterização por vez, com prioridade para páginas expostas, cancelamento de tarefas obsoletas e pausas entre lotes de operadores. Iniciar outra virada cancela upgrades de alta resolução ainda pendentes. A transferência de texturas para a GPU é limitada a uma por frame; uploads grandes esperam o fim das viradas. A imagem anterior permanece disponível até a substituta ser aplicada. Os recursos internos da página no PDF.js são limpos após rasterizar, e canvases descartados também liberam seus pixels, não somente a memória da GPU.

As malhas são pré-alocadas e reutilizadas. Frente e verso compartilham posições e normais; a curvatura é calculada uma vez por coluna, sem recalcular normais triangulares em duplicidade. As sombras só são refeitas quando a geometria muda. Contadores incrementais evitam percorrer todas as folhas do documento a cada frame. Requer WebGL e um navegador moderno. A preferência de movimento reduzido encurta a animação. Esses limites reduzem custo e memória, mas PDFs com imagens individuais enormes ou operadores complexos ainda dependem da capacidade do navegador.

Os mapas de caracteres, fontes padrão, perfis de cor e decodificadores WASM do PDF.js são servidos pelo próprio site (sem CDN). O plugin em `vite.config.js` disponibiliza esses recursos em desenvolvimento e os copia para `dist/pdfjs/` na compilação. Isso dá suporte, por exemplo, a fontes não instaladas no sistema e imagens JPEG 2000/JBIG2. A decodificação evita APIs experimentais de imagens que variam entre navegadores. PDFs inválidos ou protegidos por senha ainda podem exigir uma cópia corrigida/desbloqueada; a mensagem de erro preserva o motivo da falha.

## Implementação

As folhas usam malhas subdivididas com um arco cilíndrico contínuo que conserva a largura do papel, sem dobra em S nem torção transversal artificial. Uma curvatura de repouso mantém o miolo arqueado quando o livro está aberto e se desfaz ao fechar as capas. A capa gira como uma superfície rígida. Iluminação, sombras dinâmicas, espessura do miolo e enquadramento progressivo completam a cena. O arraste controla diretamente o progresso da virada com um percurso mais longo; ao soltar, uma interpolação suave completa ou desfaz o movimento. A virada automática dura 2,1 segundos, e o assentamento após arrastar dura de 0,4 a 1,8 segundos, conforme o percurso restante (mais curto com movimento reduzido).

Ao voltar, a curvatura é espelhada horizontalmente, em vez de apenas reproduzir a mesma deformação ao contrário. A espessura visual total do miolo é limitada a 0,08 unidade (altura da folha: 3,8), evitando um desnível exagerado em PDFs extensos. Cada folha em movimento tem malha, relógio e fase próprios. O início usa o horário do evento de entrada, preservando a defasagem entre toques mesmo com frames lentos. As camadas também se separam na direção normal à folha, evitando a coincidência das superfícies no meio de viradas simultâneas.

`npm test` verifica a geometria e os estados extremos da animação.

Para testar abertura de PDF/CBZ/CBR, divisão de imagens e navegação no Chromium:

```sh
npx playwright install chromium
npm run test:e2e
```
