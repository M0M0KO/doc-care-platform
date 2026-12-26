// Compile each entry independently so a double click works with no server and no network.
import { build } from 'vite';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const outputDir = resolve(root, 'offline');

async function bundle(page) {
  const result = await build({
    root,
    configFile: false,
    base: './',
    publicDir: false,
    logLevel: 'warn',
    build: {
      write: false,
      target: 'es2022',
      modulePreload: false,
      assetsInlineLimit: () => true,
      cssMinify: false,
      rolldownOptions: { input: resolve(root, page) },
    },
  });
  const { output } = Array.isArray(result) ? result[0] : result;
  const html = output.find((file) => file.fileName === page);
  const scripts = output.filter((file) => file.type === 'chunk');
  const styles = output.filter((file) => file.fileName.endsWith('.css'));
  if (
    !html ||
    scripts.length !== 1 ||
    scripts[0].imports.length ||
    scripts[0].dynamicImports.length ||
    styles.length !== 1 ||
    output.length !== 3
  ) {
    throw new Error(
      'Unexpected offline dependencies: ' + output.map((file) => file.fileName).join(', '),
    );
  }
  const script = scripts[0].code.replace(/<\/script/gi, '<\\/script');
  const style = String(styles[0].source).replace(/<\/style/gi, '<\\/style');
  const pageHtml = String(html.source)
    .replace(/[ \t]*<script [^>]*src="[^"]+\.js"[^>]*><\/script>/, '')
    .replace(/<link [^>]*href="[^"]+\.css"[^>]*>/, () => '<style>' + style + '</style>')
    .replace('</body>', () => '<script type="module">' + script + '</script></body>');
  if (
    !pageHtml.includes(script) ||
    !pageHtml.includes(style) ||
    !pageHtml.includes('data:image/webp;base64,')
  ) {
    throw new Error('Failed to inline offline assets: ' + page);
  }
  return pageHtml;
}

const pages = ['index.html', 'try.html'];
const html = await Promise.all(pages.map(bundle));
await mkdir(outputDir, { recursive: true });
for (const [i, filename] of pages.entries()) {
  await writeFile(resolve(outputDir, filename), html[i]);
  console.log('offline/' + filename, Buffer.byteLength(html[i]), 'bytes');
}
