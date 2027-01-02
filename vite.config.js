import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';

// Keep the standalone URL, but give the dashboard a fresh calculator URL
// whenever the form or its script changes. Some caches ignore query strings.
function budgetFrame() {
  let frame;
  const read = file => readFileSync(resolve(import.meta.dirname, 'public', file), 'utf8');
  return {
    name: 'budget-frame',
    apply: 'build',
    buildStart() {
      const script = this.emitFile({type: 'asset', name: 'extra-costs.js', source: read('extra-costs.js')});
      const html = read('chi-phi.html').replace('./extra-costs.js', './' + this.getFileName(script).split('/').pop());
      frame = this.emitFile({type: 'asset', name: 'chi-phi.html', source: html});
    },
    transformIndexHtml(html) {
      return html.replace('data-src="./chi-phi.html"', 'data-src="./' + this.getFileName(frame) + '"');
    },
  };
}

export default defineConfig({
  plugins: [budgetFrame()],
  server: { allowedHosts: ['terminal.local'] },
  build: {
    rollupOptions: {
      input: {
        referee: resolve(import.meta.dirname, 'trongtai.html'),
        main: resolve(import.meta.dirname, 'index.html'),
        roundrobin: resolve(import.meta.dirname, 'roundrobin.html'),
        athletes: resolve(import.meta.dirname, 'athletes.html'),
        arenaAuthorize: resolve(import.meta.dirname, 'arena-authorize.html'),
      },
    },
  },
});
