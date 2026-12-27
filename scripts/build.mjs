// scripts/build.mjs — bundles the page script and the preload script with esbuild.
import { build } from 'esbuild';
await build({ entryPoints: ['src/renderer/app.js'], bundle: true, outfile: 'dist/app.js', platform: 'browser',
  format: 'iife', target: 'chrome120', logLevel: 'warning', loader: { '.woff2': 'file' } });
await build({ entryPoints: ['src/renderer/styles.css'], bundle: true, outfile: 'dist/styles.css', logLevel: 'warning',
  loader: { '.woff2': 'file', '.woff': 'file' }, assetNames: 'fonts/[name]' });
await build({ entryPoints: ['electron/preload.cjs'], bundle: true, outfile: 'dist/preload.cjs', platform: 'node',
  format: 'cjs', external: ['electron'], logLevel: 'warning' });
console.log('built dist/');
