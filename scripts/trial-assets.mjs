import { build } from 'vite';
import { fileURLToPath } from 'node:url';
import { resolve, extname } from 'node:path';

// Build only the local entry points. Never expose the project tree or load dotenv files into Vite.
const root = fileURLToPath(new URL('../', import.meta.url));
const types = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.webp': 'image/webp',
};
const { output } = await build({
  root,
  configFile: false,
  envDir: false,
  publicDir: false,
  logLevel: 'silent',
  define: { 'import.meta.env.CARE_LOCAL_TRIAL': 'true' },
  build: {
    write: false,
    target: 'es2022',
    modulePreload: false,
    cssMinify: false,
    rolldownOptions: {
      input: [
        resolve(root, 'index.html'),
        resolve(root, 'try.html'),
        resolve(root, 'scripts/agent-trial/index.html'),
      ],
    },
  },
});
export const assets = new Map();
for (const file of output) {
  const name = file.fileName;
  if (name === 'try.html') {
    assets.set('/try.html', ['text/html', file.source]);
    continue;
  }
  const route =
    name === 'index.html'
      ? '/platform/'
      : name === 'scripts/agent-trial/index.html'
        ? '/'
        : name.startsWith('assets/')
          ? '/' + name
          : null;
  const type = types[extname(name)];
  if (route && type) assets.set(route, [type, file.type === 'chunk' ? file.code : file.source]);
}
