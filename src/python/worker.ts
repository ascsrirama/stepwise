/// <reference lib="webworker" />
// Runs Pyodide off the main thread so a slow or looping algorithm can't freeze the page.
import type { WorkerRequest, WorkerResponse } from './runner';

const PYODIDE_URL = 'https://cdn.jsdelivr.net/pyodide/v314.0.7/full/';

interface Pyodide {
  runPython(code: string): unknown;
  FS: { mkdirTree(path: string): void; writeFile(path: string, data: string): void };
  globals: { get(name: string): (...args: string[]) => string };
}

let describe: (name: string) => string;
let record: (name: string, input: string) => string;

const reply = (message: WorkerResponse) => self.postMessage(message);

self.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  if (data.type === 'init') {
    try {
      const { loadPyodide } = await import(/* @vite-ignore */ `${PYODIDE_URL}pyodide.mjs`);
      const pyodide: Pyodide = await loadPyodide({ indexURL: PYODIDE_URL });

      pyodide.FS.mkdirTree('/lib');
      pyodide.FS.mkdirTree('/algorithms');
      pyodide.FS.writeFile('/lib/tracker.py', data.tracker);
      for (const [name, source] of Object.entries(data.files)) {
        pyodide.FS.writeFile(`/algorithms/${name}.py`, source);
      }
      pyodide.runPython(`
import sys
sys.path[:0] = ["/lib", "/algorithms"]
from tracker import describe, record
`);
      describe = pyodide.globals.get('describe');
      record = pyodide.globals.get('record');

      const algorithms = [];
      const errors = [];
      for (const name of Object.keys(data.files).sort()) {
        try {
          algorithms.push(JSON.parse(describe(name)));
        } catch (err) {
          errors.push({ file: `${name}.py`, message: pythonMessage(err) });
        }
      }
      reply({ type: 'ready', algorithms, errors });
    } catch (err) {
      reply({ type: 'failed', message: `Couldn't start Python: ${pythonMessage(err)}` });
    }
  } else if (data.type === 'run') {
    try {
      const result = JSON.parse(record(data.name, JSON.stringify(data.input)));
      reply({ type: 'result', id: data.id, ...result });
    } catch (err) {
      reply({ type: 'result', id: data.id, error: pythonMessage(err) });
    }
  }
};

/** Python errors carry a full traceback; the last line or two is what matters. */
function pythonMessage(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err);
  return text.trim().split('\n').slice(-2).join('\n');
}
