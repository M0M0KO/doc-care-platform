// Both distributions have self-contained entries. Only Pages enables the hosted assistant.
import { build } from 'vite';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

function protectPage(html, script) {
  // Hash the exact escaped module after the HTML parser's newline normalization.
  const digest = createHash('sha256').update(script.replace(/\r\n?/g, '\n')).digest('base64');
  const policy = [
    "default-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "script-src 'sha256-" + digest + "'",
    "style-src 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' data: blob:",
    "worker-src blob:",
    "connect-src 'self' https://uizilyuvkdossgfalyiv.supabase.co",
  ].join('; ');
  const start = /<head>\s*<meta charset="utf-8">/i;
  if (!start.test(html)) throw new Error('Expected UTF-8 charset first in the document head');
  return html.replace(start, '$&\n  <meta http-equiv="Content-Security-Policy" content="' + policy + '">');
}

export async function bundle(page, hosted = false) {
  const result = await build({
    root,
    configFile: false,
    envDir: false,
    define: { 'import.meta.env.CARE_HOSTED_TRIAL': JSON.stringify(hosted) },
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
  return hosted ? protectPage(pageHtml, script) : pageHtml;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const hosted = process.argv.includes('--pages');
  const check = process.argv.includes('--check');
  const folder = hosted ? 'docs' : 'offline';
  const outputDir = resolve(root, folder);
  const pages = ['index.html', 'try.html'];
  const html = await Promise.all(pages.map((page) => bundle(page, hosted)));
  if (!check) await mkdir(outputDir, { recursive: true });
  for (const [i, filename] of pages.entries()) {
    const path = resolve(outputDir, filename);
    if (check) {
      if ((await readFile(path, 'utf8')) !== html[i]) throw new Error('Stale build: ' + path);
    } else {
      await writeFile(path, html[i]);
    }
    console.log(folder + '/' + filename, Buffer.byteLength(html[i]), 'bytes');
  }
}
