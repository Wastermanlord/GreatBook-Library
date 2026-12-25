import { defineConfig } from 'vite';
import path from 'node:path';
import fs from 'node:fs';

const appRoot = path.resolve(__dirname, 'app');
const htmlInputs = Object.fromEntries(
  fs.readdirSync(appRoot)
    .filter((file) => file.endsWith('.html'))
    .map((file) => [file.replace(/\.html$/, ''), path.resolve(appRoot, file)])
);

function copyStaticAssets() {
  return {
    name: 'copy-static-assets',
    closeBundle() {
      const outDir = path.resolve(__dirname, 'dist');
      for (const entry of ['content', 'poster', 'capitulos', 'sw.js', 'manifest.json', 'robots.txt', 'sitemap.xml', 'logo.png']) {
        const src = path.resolve(appRoot, entry);
        const dest = path.resolve(outDir, entry);
        if (fs.existsSync(src)) {
          fs.cpSync(src, dest, { recursive: true });
        }
      }
    },
  };
}

export default defineConfig({
  root: appRoot,
  publicDir: false,
  plugins: [copyStaticAssets()],
  server: {
    port: 1420,
    strictPort: true,
    host: 'localhost',
  },
  build: {
    outDir: path.resolve(__dirname, 'dist'),
    emptyOutDir: true,
    rollupOptions: {
      input: htmlInputs,
    },
  },
});
