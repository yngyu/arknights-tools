import { optimizeBasePattern } from './optimizer.ts';
import { buildOperatorCatalog } from './skillCatalog.ts';
import type {
  BaseLayoutId,
  BaseOperator,
  BaseOptimizerOptions,
  PatternOptimizationResult,
  ShiftScheduleId,
} from './types.ts';

export interface WorkerRequestMessage {
  jobId: number;
  layout: BaseLayoutId;
  schedule: ShiftScheduleId;
  operators: BaseOperator[];
  ownedIds: string[];
  options: BaseOptimizerOptions;
  timeBudgetMs?: number;
  iterationsPerSeed?: number;
}

export type WorkerResponseMessage =
  | {
      type: 'progress';
      jobId: number;
      layout: BaseLayoutId;
      schedule: ShiftScheduleId;
      progress: number;
    }
  | {
      type: 'result';
      jobId: number;
      result: PatternOptimizationResult;
    }
  | {
      type: 'error';
      jobId: number;
      layout: BaseLayoutId;
      schedule: ShiftScheduleId;
      message: string;
    };

self.onmessage = (event: MessageEvent<WorkerRequestMessage>) => {
  const {
    jobId,
    layout,
    schedule,
    operators,
    ownedIds,
    options,
    timeBudgetMs,
    iterationsPerSeed,
  } = event.data;

  try {
    const catalog = buildOperatorCatalog(operators);
    const ownedSet = new Set(ownedIds);
    const result = optimizeBasePattern({
      layout,
      schedule,
      catalog,
      ownedIds: ownedSet,
      options,
      timeBudgetMs,
      iterationsPerSeed,
      onProgress: (progress) => {
        const msg: WorkerResponseMessage = {
          type: 'progress',
          jobId,
          layout,
          schedule,
          progress,
        };
        self.postMessage(msg);
      },
    });
    const doneMsg: WorkerResponseMessage = {
      type: 'result',
      jobId,
      result,
    };
    self.postMessage(doneMsg);
  } catch (err) {
    const errMsg: WorkerResponseMessage = {
      type: 'error',
      jobId,
      layout,
      schedule,
      message: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(errMsg);
  }
};
