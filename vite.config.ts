import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

function rewritePublicAssetPaths(value: string): string {
  return value
    .replaceAll('./public/assets/', './assets/')
    .replaceAll('/public/assets/', '/assets/');
}

function rewriteBuiltAssetReferences(directory: string): void {
  if (!fs.existsSync(directory)) return;

  for (const entry of fs.readdirSync(directory, {withFileTypes: true})) {
    const entryPath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      rewriteBuiltAssetReferences(entryPath);
      continue;
    }

    if (!/\\.(html|js|css|json|svg|webmanifest)$/i.test(entry.name)) continue;

    const source = fs.readFileSync(entryPath, 'utf8');
    const rewritten = rewritePublicAssetPaths(source);
    if (rewritten !== source) {
      fs.writeFileSync(entryPath, rewritten, 'utf8');
    }
  }
}

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      {
        name: 'fix-public-assets-url-prefix',
        configureServer(server) {
          server.middlewares.use((req, _res, next) => {
            if (req.url?.startsWith('/public/assets/')) {
              req.url = req.url.replace('/public/assets/', '/assets/');
            }
            next();
          });
        },
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          if (!fs.existsSync(distDir)) {
            return;
          }
          const jsSrc = path.resolve(__dirname, 'js');
          const jsDist = path.resolve(distDir, 'js');
          if (fs.existsSync(jsSrc)) {
            fs.cpSync(jsSrc, jsDist, {recursive: true, force: true});
          }
          for (const scriptName of ['app.js', 'browse.js', 'play.js']) {
            const srcFile = path.resolve(__dirname, scriptName);
            const destFile = path.resolve(distDir, scriptName);
            if (fs.existsSync(srcFile)) {
              fs.copyFileSync(srcFile, destFile);
            }
          }

          // Vite serves files from public/ at the site root, without the
          // "public" segment. Normalize references in every emitted page/script.
          rewriteBuiltAssetReferences(distDir);
        },
      },
    ],
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          profiles: path.resolve(__dirname, 'profiles.html'),
          browse: path.resolve(__dirname, 'browse.html'),
          play: path.resolve(__dirname, 'play.html'),
        },
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
