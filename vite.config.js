import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig(({mode}) => {
  const ios = mode === 'ios';
  return {
    server: { allowedHosts: ['terminal.local'] },
    plugins: ios ? [{
      name: 'giaipantry-iphone',
      transformIndexHtml: {
        order: 'pre',
        handler(html, {filename}) {
          // Retain the web entry points and service worker on the public site only.
          html = html.replace('lang="vi"', 'lang="vi" data-iphone')
            .replace(/initial-scale=1(?:\.0)?/, 'initial-scale=1,viewport-fit=cover')
            .replace(/<script[^>]+src="\/pwa.js"><\/script>/, '');
          if (!/(index|athletes)\.html$/.test(filename)) return html;
          return html.replace('</head>', '<script type="module" src="/ios-client/entry.js"></script></head>');
        },
      },
    }] : [],
    build: {
      ...(ios ? {target: 'safari16'} : {}),
      rollupOptions: {
        input: {
          main: resolve(import.meta.dirname, 'index.html'),
          roundrobin: resolve(import.meta.dirname, 'roundrobin.html'),
          athletes: resolve(import.meta.dirname, 'athletes.html'),
          ...(!ios ? {arenaAuthorize: resolve(import.meta.dirname, 'arena-authorize.html')} : {}),
        },
      },
    },
  };
});
