import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { build, defineConfig, type Plugin } from 'vite';

const walk = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(join(dir, d.name)) : [join(dir, d.name)]));

/** Builds the service worker after everything else, with the finished file list inside it. */
function offline(): Plugin {
  let out = '';
  return {
    name: 'offline-copy',
    apply: 'build',
    configResolved(c) {
      out = resolve(c.root, c.build.outDir);
    },
    async closeBundle() {
      if (!existsSync(join(out, 'index.html'))) return;
      const files = walk(out)
        .map((f) => relative(out, f).replace(/\\/g, '/'))
        .filter((f) => f !== 'index.html' && f !== 'sw.js' && !f.endsWith('.map') && f !== 'og.png');
      const hash = createHash('sha256');
      for (const f of [...files, 'index.html']) hash.update(readFileSync(join(out, f)));
      await build({
        configFile: false,
        logLevel: 'warn',
        define: { __BUILD_ID__: JSON.stringify(hash.digest('hex').slice(0, 12)), __PRECACHE__: JSON.stringify(files.map((f) => `./${f}`)) },
        build: { outDir: out, emptyOutDir: false, copyPublicDir: false, lib: { entry: resolve('src/sw.ts'), formats: ['iife'], name: 'sw', fileName: () => 'sw.js' } },
      });
    },
  };
}

/** Folds the whole app into one HTML file that also opens from a disk. */
function single(): Plugin {
  let out = '';
  return {
    name: 'single-file',
    apply: 'build',
    configResolved(c) {
      out = resolve(c.root, c.build.outDir);
    },
    closeBundle() {
      const page = join(out, 'index.html');
      let html = readFileSync(page, 'utf8');
      const read = (p: string): string => readFileSync(join(out, p.replace(/^\.\//, '')), 'utf8');
      html = html
        .replace(/<link rel="modulepreload"[^>]*>\s*/g, '')
        .replace(/<link rel="(?:manifest|apple-touch-icon)"[^>]*>\s*/g, '')
        .replace(/<meta property="og:image"[^>]*>\s*/g, '')
        .replace(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (_m, p: string) => `<style>${read(p)}</style>`)
        .replace(/<link rel="icon"[^>]*href="([^"]+)"[^>]*>/g, (_m, p: string) => `<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(read(p))}">`);
      let script = '';
      html = html.replace(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g, (_m, p: string) => {
        script = read(p).replace(/<\/script/g, '<\\/script');
        return '';
      });
      html = html.replace('</body>', () => `<script type="module">${script}</script>\n</body>`);
      for (const f of walk(out)) rmSync(f);
      writeFileSync(join(out, 'quarter-turn.html'), html);
    },
  };
}

export default defineConfig(({ mode }) => {
  const one = mode === 'single';
  return {
    base: './',
    plugins: [react(), one ? single() : offline()],
    build: {
      target: 'es2022',
      outDir: one ? 'standalone' : 'dist',
      chunkSizeWarningLimit: 900,
      ...(one ? { assetsInlineLimit: 1e8, cssCodeSplit: false, modulePreload: false, rollupOptions: { output: { codeSplitting: false } } } : {}),
    },
    server: { port: 5173 },
  };
});
