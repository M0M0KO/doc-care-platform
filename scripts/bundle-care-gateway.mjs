// Produce a single self-contained editor entry point, excluding local files and secrets.
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'vite';

const path = process.argv[2];
if (!path) throw new Error('Supply a destination outside the repository for the temporary source.');
const { output } = await build({
  configFile: false,
  envDir: false,
  publicDir: false,
  logLevel: 'silent',
  build: {
    write: false,
    target: 'es2022',
    minify: false,
    rolldownOptions: {
      input: resolve('supabase/functions/care-ask/index.ts'),
      external: (id) => id.startsWith('npm:'),
      output: { format: 'es' },
    },
  },
});
if (output.length !== 1 || output[0].type !== 'chunk' || !output[0].code.includes('Deno.serve('))
  throw new Error('Unexpected gateway build');
await writeFile(path, output[0].code, 'utf8');
