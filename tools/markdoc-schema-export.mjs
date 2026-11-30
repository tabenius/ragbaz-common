// Write the editor schema as an ESM module for the official Markdoc language
// server / VS Code extension. Usage: node tools/markdoc-schema-export.mjs <out.mjs> [dialect…]
import { writeFile } from 'node:fs/promises';
import { editorSchema, languageServerModule } from '../src/markdoc-language/index.js';

const [out, ...dialects] = process.argv.slice(2);
if (!out) throw new Error('Usage: node tools/markdoc-schema-export.mjs <out.mjs> [dialect…]');
await writeFile(out, languageServerModule(editorSchema(dialects.length ? { dialects } : {})));
console.log(`Wrote ${out}`);
