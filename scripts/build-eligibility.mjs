import esbuild from 'esbuild';
import path from 'node:path';

const entry = path.resolve('functions/_shared/eligibility.js');
const outfile = path.resolve('public/assets/js/eligibility-engine.min.js');

const result = await esbuild.build({
  entryPoints: [entry],
  outfile,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2020'],
  minify: true,
  legalComments: 'none',
  metafile: true,
});

const outBytes = Object.values(result.metafile.outputs)[0]?.bytes || 0;
console.log(`Built public/assets/js/eligibility-engine.min.js (${outBytes} bytes)`);
