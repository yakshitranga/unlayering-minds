import fs from 'fs';
import path from 'path';
import {defineConfig, transformWithEsbuild, type Plugin} from 'vite';

const SUBPAGE_FOLDERS = [
  'about',
  'services',
  'how-it-works',
  'contact',
  'book',
  'terms',
  'privacy',
  'refund',
];

function cleanFolderRedirectPlugin(): Plugin {
  return {
    name: 'clean-folder-redirect',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url || '/';
        const [pathname, search] = rawUrl.split('?');
        if (pathname && pathname.startsWith('/') && !pathname.endsWith('/') && !path.extname(pathname)) {
          const folderName = pathname.slice(1);
          if (SUBPAGE_FOLDERS.includes(folderName)) {
            const safeSearch = search ? `?${search.replace(/[\r\n]/g, '')}` : '';
            res.statusCode = 302;
            res.setHeader('Location', `/${folderName}/${safeSearch}`);
            res.end();
            return;
          }
        }
        next();
      });
    },
  };
}

async function copyAndMinifyStaticAssets(rootDir: string, distDir: string): Promise<void> {
  const staticDirs = ['css', 'js', 'images'];
  for (const dir of staticDirs) {
    const srcDir = path.resolve(rootDir, dir);
    const destDir = path.resolve(distDir, dir);
    if (!fs.existsSync(srcDir)) continue;
    fs.mkdirSync(destDir, {recursive: true});

    if (dir === 'images') {
      fs.cpSync(srcDir, destDir, {recursive: true, force: true});
      continue;
    }

    const entries = fs.readdirSync(srcDir, {withFileTypes: true});
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      const srcFile = path.resolve(srcDir, entry.name);
      const destFile = path.resolve(destDir, entry.name);
      const ext = path.extname(entry.name).toLowerCase();

      if (ext === '.css' || ext === '.js') {
        const raw = fs.readFileSync(srcFile, 'utf8');
        const loader = ext === '.css' ? 'css' : 'js';
        const result = await transformWithEsbuild(raw, entry.name, {
          loader,
          minify: true,
        });
        fs.writeFileSync(destFile, result.code, 'utf8');
      } else {
        fs.cpSync(srcFile, destFile, {force: true});
      }
    }
  }
}

export default defineConfig(() => {
  const htmlInputs: Record<string, string> = {
    main: path.resolve(__dirname, 'index.html'),
  };
  for (const folder of SUBPAGE_FOLDERS) {
    htmlInputs[folder] = path.resolve(__dirname, folder, 'index.html');
  }

  return {
    plugins: [
      cleanFolderRedirectPlugin(),
      {
        name: 'copy-static-site-assets',
        apply: 'build',
        async closeBundle(error?: Error): Promise<void> {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          await copyAndMinifyStaticAssets(__dirname, distDir);
        },
      },
    ],
    build: {
      assetsInlineLimit: 0,
      rollupOptions: {
        input: htmlInputs,
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
