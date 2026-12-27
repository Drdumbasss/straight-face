// scripts/start.mjs — builds, then launches Electron.
// Some editors' terminals set ELECTRON_RUN_AS_NODE, which makes Electron start as plain Node
// and crash. Removing it here means `npm start` works from any terminal.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
await import('./build.mjs');
const electron = createRequire(import.meta.url)('electron'); // path to the Electron binary
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electron, ['.', ...process.argv.slice(2)], { stdio: 'inherit', env });
child.on('exit', (code) => process.exit(code ?? 0));
