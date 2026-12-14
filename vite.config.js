import { defineConfig } from 'vite';
import { cp, readFile } from 'node:fs/promises';
import { readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const directories = ['cmaps', 'standard_fonts', 'wasm', 'iccs'];
const pdfRoot = resolve(root, 'node_modules/pdfjs-dist');

// PDF.js fetches these by their original filenames, not Vite's hashed URLs.
// Serve locally in development and copy the same resources into the build.
export default defineConfig({
  worker: { format: 'es' },
  plugins: [{
    name: 'local-pdfjs-resources',
    configureServer(server) {
      const assets = new Map(directories.flatMap(dir => readdirSync(resolve(pdfRoot, dir)).map(name => [`${dir}/${name}`, resolve(pdfRoot, dir, name)])));
      const prefix = `${server.config.base}pdfjs/`;
      server.middlewares.use((req, res, next) => {
        const pathname = new URL(req.url, 'http://localhost').pathname;
        if (!pathname.startsWith(prefix) || !['GET', 'HEAD'].includes(req.method)) return next();
        const file = assets.get(pathname.slice(prefix.length));
        if (!file) { res.statusCode = 404; res.end(); return; }
        readFile(file).then(data => {
          res.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream');
          res.end(req.method === 'HEAD' ? undefined : data);
        }).catch(next);
      });
    },
    async writeBundle() {
      await Promise.all(directories.map(dir => cp(resolve(pdfRoot, dir), resolve(this.environment.config.build.outDir, 'pdfjs', dir), { recursive: true })));
    },
  }],
});
