/**
 * Build only: serves `maplibre-gl/dist/maplibre-gl-worker.mjs?url` from a copy whose script
 * loading is disabled. MapLibre's worker can load extra scripts (right-to-left text plugin,
 * `importScriptInWorkers`) with a dynamic `import()` of a URL or `eval`; Appartri never asks for
 * it, and Mozilla's add-on validator flags those calls ("Unsafe call to import"). The calls now
 * reject. The build fails if MapLibre's code changes shape, so an update is checked again.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const ID = 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
const REFUSE = 'Promise.reject(Error("Appartri: no script loading in the map worker"))';

export function patchWorker(code) {
  let imports = 0;
  let evals = 0;
  const patched = code
    .replace(/await import\(\s*\/\* @vite-ignore \*\/\s*\w+\)/g, () => (imports++, `await ${REFUSE}`))
    .replace(/globalThis\.eval\(\w+\)/g, () => (evals++, `await ${REFUSE}`));
  if (imports !== 2 || evals !== 1) throw new Error(`maplibre worker: expected 2 imports and 1 eval, found ${imports} and ${evals}`);
  return patched;
}

export function maplibreWorker() {
  const require = createRequire(import.meta.url);
  return {
    name: 'appartri-maplibre-worker',
    apply: 'build',
    enforce: 'pre',
    resolveId(id) {
      return id === ID ? `\0${ID}` : null;
    },
    load(id) {
      if (id !== `\0${ID}`) return null;
      const source = patchWorker(readFileSync(require.resolve('maplibre-gl/dist/maplibre-gl-worker.mjs'), 'utf8'));
      const ref = this.emitFile({ type: 'asset', name: 'maplibre-gl-worker.mjs', source });
      return `export default import.meta.ROLLUP_FILE_URL_${ref};`;
    },
  };
}
