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
- **LocalStorage e IndexedDB** — persistência local da biblioteca, arquivos, anotações e preferências.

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

Mais detalhes no [guia do projeto](docs/GUIA.md).
