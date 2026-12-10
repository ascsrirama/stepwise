import type { AlgorithmInfo, Graph, Maze, Step } from '../playback';
import trackerSource from './tracker.py?raw';

// Messages between the page and the worker.
export type WorkerRequest =
  | { type: 'init'; tracker: string; files: Record<string, string> }
  | { type: 'run'; id: number; name: string; input: number[] | Maze | Graph };

interface FileError {
  file: string;
  message: string;
}

interface RunResult {
  steps?: Step[];
  warning?: string | null;
  error?: string;
}

export type WorkerResponse =
  | { type: 'ready'; algorithms: AlgorithmInfo[]; errors: FileError[] }
  | { type: 'failed'; message: string }
  | ({ type: 'result'; id: number } & RunResult);

/** Every .py file in src/algorithms becomes an algorithm, keyed by its file name. */
const files = Object.fromEntries(
  Object.entries(import.meta.glob<string>('../algorithms/*.py', { query: '?raw', import: 'default', eager: true })).map(
    ([path, source]) => [path.split('/').pop()!.replace(/\.py$/, ''), source],
  ),
);

/** How long one algorithm may run before we assume it's stuck. */
const TIMEOUT_MS = 10_000;

interface Ready {
  algorithms: AlgorithmInfo[];
  errors: FileError[];
}

interface Pending {
  resolve(result: RunResult): void;
  reject(error: Error): void;
  timer: number;
}

/** Runs the Python algorithms in a Web Worker and hands back their recorded steps. */
export class PythonRunner {
  ready!: Promise<Ready>;
  private worker!: Worker;
  private readonly pending = new Map<number, Pending>();
  private nextId = 0;

  constructor() {
    this.start();
  }

  async run(name: string, input: number[] | Maze | Graph): Promise<{ steps: Step[]; warning: string | null }> {
    await this.ready;
    const id = this.nextId++;
    const result = await new Promise<RunResult>((resolve, reject) => {
      const timer = window.setTimeout(() => {
        // The only way to stop runaway Python is to throw the worker away and start a new one.
        this.pending.delete(id);
        this.worker.terminate();
        this.failAll(new Error('Stopped by the restart.'));
        this.start();
        reject(new Error(`sort() ran for over ${TIMEOUT_MS / 1000}s and was stopped. Is there an infinite loop?`));
      }, TIMEOUT_MS);
      this.pending.set(id, { resolve, reject, timer });
      this.send({ type: 'run', id, name, input });
    });
    if (result.error) throw new Error(result.error);
    return { steps: result.steps ?? [], warning: result.warning ?? null };
  }

  private start(): void {
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    this.ready = new Promise((resolve, reject) => {
      this.worker.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if (data.type === 'ready') resolve({ algorithms: data.algorithms, errors: data.errors });
        else if (data.type === 'failed') reject(new Error(data.message));
        else this.settle(data.id, data);
      };
      this.worker.onerror = (e) => reject(new Error(e.message || 'Python worker crashed.'));
    });
    this.send({ type: 'init', tracker: trackerSource, files });
  }

  private settle(id: number, result: RunResult): void {
    const pending = this.pending.get(id);
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending.delete(id);
    pending.resolve(result);
  }

  private failAll(error: Error): void {
    for (const { reject, timer } of this.pending.values()) {
      clearTimeout(timer);
      reject(error);
    }
    this.pending.clear();
  }

  private send(message: WorkerRequest): void {
    this.worker.postMessage(message);
  }
}
