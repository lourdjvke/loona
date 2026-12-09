import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    base: './',
    plugins: [
      {
        name: 'copy-static-vanilla-scripts',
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
