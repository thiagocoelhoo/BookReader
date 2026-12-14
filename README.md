# BookReader · vibecoded

> **Aviso:** este projeto foi desenvolvido por *vibe coding*, com código gerado por inteligência artificial. A versão atual **não passou por revisão de código** e deve ser considerada experimental. Pode conter bugs, vulnerabilidades e falhas de persistência de dados. Use por sua conta e risco e mantenha backups dos seus arquivos e anotações.

Leitor de PDF, EPUB, CBZ e CBR com uma interface de livro 3D, disponível na web e como aplicativo desktop. O projeto combina uma experiência de leitura interativa com organização de biblioteca e ferramentas de anotação.

## Tecnologias

- **JavaScript, HTML e CSS** — interface e lógica da aplicação.
- **Three.js / WebGL** — livro 3D, animações e materiais.
- **PDF.js** — leitura e renderização de PDFs.
- **zip.js e node-unrar-js** — extração de EPUBs e arquivos de quadrinhos.
- **Electron** — aplicativo desktop.
- **Vite e electron-builder** — desenvolvimento, build e empacotamento.
- **Filesystem e JSON no desktop; LocalStorage e IndexedDB na web** — persistência local de arquivos, anotações e preferências.

## Principais funcionalidades

- Leitura em página única ou dupla, com animações de folhas e controle de câmera e zoom.
- Biblioteca com pastas, busca, ordenação, importação em lote, favoritos e progresso salvo.
- Busca e seleção de texto em documentos compatíveis.
- Destaques, sublinhados, comentários em post-its 3D e desenho com pincel e borracha.
- Ajustes de fonte, tamanho, espaçamento e margens para EPUBs refluíveis sem DRM.
- Personalização de fundo, mesa, papel e iluminação, além de transparência da janela desktop quando suportada.

## Executar

```bash
npm install
npm run dev
```

Para desenvolver a versão desktop: `npm run desktop:dev`.

Os dados desktop ficam em **`~/.bookreader/`**, na pasta pessoal do usuário:

```text
~/.bookreader/
├── biblioteca/          # Livros como arquivos e pastas reais
├── anotacoes/           # Um JSON por documento/layout
├── biblioteca.json     # Organização, favoritos e progresso
├── configuracoes.json  # Preferências
├── lixeira/            # Cópias removidas pelo aplicativo
├── backups/            # Perfil antigo preservado após a migração
└── perfil/             # Dados internos do Electron
```

Livros e anotações antigos são migrados sem apagar o armazenamento original. A biblioteca reconhece automaticamente livros e pastas adicionados, movidos ou renomeados pelo explorador. Arquivos removidos ficam marcados como indisponíveis, preservando progresso e anotações; ao recolocá-los, o vínculo é recuperado. Para backup, feche o app e copie a pasta inteira. A versão web continua usando o armazenamento do navegador.

Mais detalhes no [guia do projeto](docs/GUIA.md).
