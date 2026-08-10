const path = require('node:path');
const esbuild = require('esbuild');

async function build() {
  await Promise.all([
    esbuild.build({
      entryPoints: {
        controller: path.join(__dirname, '../src/renderer/controller.js'),
        audience: path.join(__dirname, '../src/renderer/audience.js'),
      },
      outdir: path.join(__dirname, '../.build/renderer'),
      bundle: true,
      platform: 'browser',
      format: 'iife',
      target: 'chrome132',
      logLevel: 'warning',
    }),
    esbuild.build({
      entryPoints: {
        controller: path.join(__dirname, '../src/preload/controller-entry.js'),
        audience: path.join(__dirname, '../src/preload/audience-entry.js'),
      },
      outdir: path.join(__dirname, '../.build/preload'),
      bundle: true,
      platform: 'node',
      format: 'cjs',
      target: 'node22',
      external: ['electron'],
      logLevel: 'warning',
    }),
  ]);
}

build().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
