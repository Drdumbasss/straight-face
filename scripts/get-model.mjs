// scripts/get-model.mjs — checks that the speech model is in models/ and fetches it (about 76 MB) if it is missing.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
process.env.STT_MODELS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'models');
const { load } = await import('../electron/stt-child.mjs');
console.log('Checking the voice model (downloads about 76 MB only if it is missing)…');
await load();
console.log(`Voice model ready in ${process.env.STT_MODELS}`);
process.exit(0);
