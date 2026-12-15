import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import { MAX_INPUT_TAGS } from '../constants.ts';
import type { RecruitTag } from '../types.ts';
import { extractTagsFromOcrText, matchSingleTagBox } from './matchTags.ts';
import { prepareOcrInputs } from './preprocess.ts';

export interface OcrProgress {
  stage: 'loading-engine' | 'preprocessing' | 'recognizing' | 'done';
  progress: number; // 0..1
  message: string;
}

export interface OcrBoxDebug {
  label: string;
  previewDataUrl: string;
  rawText: string;
  matchedTag: RecruitTag | null;
}

export interface OcrResult {
  tags: RecruitTag[];
  rawText: string;
  boxes: OcrBoxDebug[];
  durationMs: number;
}

let workerPromise: Promise<Worker> | null = null;
let progressListener: ((p: OcrProgress) => void) | null = null;
let ocrQueue: Promise<unknown> = Promise.resolve();

async function getOcrWorker(): Promise<Worker> {
  if (!workerPromise) {
    // Use `jpn` alone (4.0.0_best_int): already handles uppercase ASCII ("COST")
    // while avoiding `eng` interfering with short 2-kanji Japanese tags.
    workerPromise = createWorker('jpn', OEM.LSTM_ONLY, {
      logger: (info) => {
        if (!progressListener) return;
        if (
          info.status === 'loading language traineddata' ||
          info.status === 'loading tesseract core' ||
          info.status === 'initializing api'
        ) {
          progressListener({
            stage: 'loading-engine',
            progress: info.progress,
            message: 'OCR エンジンを準備中（初回のみ数秒かかります）...',
          });
        }
      },
    }).catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

/**
 * Extracts Arknights recruitment tags from an image File/Blob completely
 * client-side:
 * 1. Detects dark-gray / cyan-blue recruitment tag buttons and runs
 *    `PSM.SINGLE_LINE` on each isolated, white-on-black-inverted crop.
 * 2. If fewer than 5 tags were found, runs a white-on-dark full-image fallback
 *    with `PSM.SPARSE_TEXT`.
 */
export function extractRecruitTagsFromImage(
  imageBlob: Blob,
  onProgress?: (progress: OcrProgress) => void,
): Promise<OcrResult> {
  const job = ocrQueue.then(() =>
    runExtractRecruitTagsFromImage(imageBlob, onProgress),
  );
  // Keep queue alive even if a job rejects
  ocrQueue = job.catch(() => undefined);
  return job;
}

async function runExtractRecruitTagsFromImage(
  imageBlob: Blob,
  onProgress?: (progress: OcrProgress) => void,
): Promise<OcrResult> {
  const startedAt = performance.now();
  progressListener = onProgress ?? null;

  try {
    onProgress?.({
      stage: 'preprocessing',
      progress: 0.1,
      message: 'タグボタン領域を検出・前処理中...',
    });

    const [inputs, worker] = await Promise.all([
      prepareOcrInputs(imageBlob),
      getOcrWorker(),
    ]);

    const mergedTags: RecruitTag[] = [];
    const seen = new Set<RecruitTag>();
    const rawTextParts: string[] = [];
    const boxes: OcrBoxDebug[] = [];

    // Stage 1: Isolated single-line OCR on each detected tag button
    if (inputs.buttonCrops.length > 0) {
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_LINE,
      });

      const totalBoxes = inputs.buttonCrops.length;
      for (let i = 0; i < totalBoxes; i++) {
        const crop = inputs.buttonCrops[i];
        onProgress?.({
          stage: 'recognizing',
          progress: 0.2 + (0.65 * (i + 1)) / totalBoxes,
          message: `タグボタンを解析中... (${i + 1}/${totalBoxes})`,
        });

        const {
          data: { text },
        } = await worker.recognize(crop.canvas);

        const cleaned = text.trim();
        const matched = matchSingleTagBox(cleaned);

        boxes.push({
          label: crop.label,
          previewDataUrl: crop.previewDataUrl,
          rawText: cleaned,
          matchedTag: matched,
        });

        rawTextParts.push(
          `[${crop.label}] "${cleaned}" -> ${matched ?? '(一致なし)'}`,
        );

        if (
          matched &&
          !seen.has(matched) &&
          mergedTags.length < MAX_INPUT_TAGS
        ) {
          seen.add(matched);
          mergedTags.push(matched);
        }

        if (mergedTags.length >= MAX_INPUT_TAGS) {
          break;
        }
      }
    }

    // Stage 2: White-on-dark full-image fallback if < 5 tags detected
    if (mergedTags.length < MAX_INPUT_TAGS) {
      onProgress?.({
        stage: 'recognizing',
        progress: 0.9,
        message: '全体フォールバック解析中...',
      });

      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
      });

      const {
        data: { text },
      } = await worker.recognize(inputs.fallbackCanvas);

      rawTextParts.push(`[fallback:sparse]\n${text.trim()}`);
      const fallbackTags = extractTagsFromOcrText(text);
      for (const tag of fallbackTags) {
        if (!seen.has(tag) && mergedTags.length < MAX_INPUT_TAGS) {
          seen.add(tag);
          mergedTags.push(tag);
        }
      }
    }

    onProgress?.({
      stage: 'done',
      progress: 1,
      message: '解析完了',
    });

    return {
      tags: mergedTags,
      rawText: rawTextParts.join('\n'),
      boxes,
      durationMs: Math.round(performance.now() - startedAt),
    };
  } finally {
    progressListener = null;
  }
}
