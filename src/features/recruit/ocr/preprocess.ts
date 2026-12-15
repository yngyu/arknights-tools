export interface DetectedButtonCrop {
  label: string;
  canvas: HTMLCanvasElement;
  previewDataUrl: string;
  box: { x: number; y: number; w: number; h: number };
}

export interface PreparedOcrInputs {
  buttonCrops: DetectedButtonCrop[];
  fallbackCanvas: HTMLCanvasElement;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  area: number;
}

async function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('画像の読み込みに失敗しました'));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Classifies whether a pixel belongs to an Arknights recruitment tag button background:
 * - Unselected button: dark charcoal gray (#252525 - #555555)
 * - Selected button: Arknights cyan-blue (#0098DC)
 */
function isButtonBackgroundPixel(r: number, g: number, b: number): boolean {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const sat = max - min;
  const lum = 0.299 * r + 0.587 * g + 0.114 * b;

  // Dark gray unselected tag button
  if (lum >= 14 && lum <= 115 && sat <= 42) {
    return true;
  }

  // Cyan-blue selected tag button
  if (b >= 115 && b - r >= 40 && g >= 65 && g <= 220) {
    return true;
  }

  return false;
}

/**
 * Detects rectangular tag button regions from an Arknights recruitment screenshot
 * (works on full-screen, windowed, and cropped Snipping Tool images).
 */
function detectButtonRects(img: HTMLImageElement): {
  rects: Rect[];
  workScale: number;
} {
  const origW = img.naturalWidth;
  const origH = img.naturalHeight;
  const maxWorkW = 960;
  const workScale = origW > maxWorkW ? maxWorkW / origW : 1;
  const w = Math.max(1, Math.round(origW * workScale));
  const h = Math.max(1, Math.round(origH * workScale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = w;
  workCanvas.height = h;
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { rects: [], workScale };

  ctx.drawImage(img, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  const mask = new Uint8Array(w * h);
  const lumGrid = new Uint8Array(w * h);

  for (let i = 0, p = 0; p < w * h; i += 4, p += 1) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    lumGrid[p] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    if (isButtonBackgroundPixel(r, g, b)) {
      mask[p] = 1;
    }
  }

  const visited = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const candidates: Rect[] = [];

  const minBoxW = Math.max(28, Math.round(w * 0.045));
  const maxBoxW = Math.round(w * 0.55);
  const minBoxH = Math.max(12, Math.round(h * 0.025));
  const maxBoxH = Math.round(h * 0.45);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const startIdx = y * w + x;
      if (mask[startIdx] === 0 || visited[startIdx] === 1) continue;

      let top = 0;
      stack[top++] = startIdx;
      visited[startIdx] = 1;

      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;
      let count = 0;

      while (top > 0) {
        const idx = stack[--top];
        count += 1;
        const cx = idx % w;
        const cy = (idx - cx) / w;

        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        if (cx > 0) {
          const left = idx - 1;
          if (mask[left] === 1 && visited[left] === 0) {
            visited[left] = 1;
            stack[top++] = left;
          }
        }
        if (cx + 1 < w) {
          const right = idx + 1;
          if (mask[right] === 1 && visited[right] === 0) {
            visited[right] = 1;
            stack[top++] = right;
          }
        }
        if (cy > 0) {
          const up = idx - w;
          if (mask[up] === 1 && visited[up] === 0) {
            visited[up] = 1;
            stack[top++] = up;
          }
        }
        if (cy + 1 < h) {
          const down = idx + w;
          if (mask[down] === 1 && visited[down] === 0) {
            visited[down] = 1;
            stack[top++] = down;
          }
        }
      }

      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      if (bw < minBoxW || bw > maxBoxW || bh < minBoxH || bh > maxBoxH) {
        continue;
      }

      const aspect = bw / bh;
      if (aspect < 1.35 || aspect > 6.2) continue;

      const boxArea = bw * bh;
      const fillRatio = count / boxArea;
      // Dark button with white text inside typically has 55%-97% button-bg fill
      if (fillRatio < 0.5 || fillRatio > 0.995) continue;

      // Verify there are bright foreground text pixels inside the inset region
      const padX = Math.max(2, Math.round(bw * 0.08));
      const padY = Math.max(2, Math.round(bh * 0.14));
      let brightPixels = 0;
      let innerPixels = 0;
      for (let iy = minY + padY; iy <= maxY - padY; iy++) {
        const rowOffset = iy * w;
        for (let ix = minX + padX; ix <= maxX - padX; ix++) {
          innerPixels += 1;
          if (lumGrid[rowOffset + ix] >= 155) {
            brightPixels += 1;
          }
        }
      }
      const brightRatio = brightPixels / Math.max(1, innerPixels);
      if (brightRatio < 0.012 || brightRatio > 0.55) continue;

      candidates.push({
        x: minX,
        y: minY,
        w: bw,
        h: bh,
        area: boxArea,
      });
    }
  }

  if (candidates.length === 0) {
    return { rects: [], workScale };
  }

  // Prefer the cluster of similarly-sized buttons (the 5 recruitment tag buttons
  // all share nearly identical width and height).
  const scored = candidates.map((rect) => {
    let peers = 0;
    for (const other of candidates) {
      if (other === rect) continue;
      const hRatio = Math.min(rect.h, other.h) / Math.max(rect.h, other.h);
      const wRatio = Math.min(rect.w, other.w) / Math.max(rect.w, other.w);
      if (hRatio >= 0.78 && wRatio >= 0.72) {
        peers += 1;
      }
    }
    return { rect, peers };
  });

  const maxPeers = Math.max(...scored.map((s) => s.peers));
  const prioritized =
    maxPeers >= 2
      ? scored
          .filter((s) => s.peers >= Math.max(1, maxPeers - 1))
          .map((s) => s.rect)
      : candidates;

  // Sort in reading order (row-by-row, left-to-right)
  const medianH =
    prioritized.map((r) => r.h).sort((a, b) => a - b)[
      Math.floor(prioritized.length / 2)
    ] || 30;

  prioritized.sort((a, b) => {
    const rowDiff = Math.abs(a.y - b.y);
    if (rowDiff > medianH * 0.6) {
      return a.y - b.y;
    }
    return a.x - b.x;
  });

  // Map back to original image coordinates
  const mapped: Rect[] = prioritized.slice(0, 12).map((r) => ({
    x: Math.round(r.x / workScale),
    y: Math.round(r.y / workScale),
    w: Math.round(r.w / workScale),
    h: Math.round(r.h / workScale),
    area: Math.round(r.area / (workScale * workScale)),
  }));

  return { rects: mapped, workScale };
}

/**
 * Crops a single detected button box from the original image, extracts its bright
 * white text as crisp black text on pure white background with generous padding
 * for Tesseract LSTM `PSM.SINGLE_LINE`.
 */
function renderSingleButtonCanvas(
  img: HTMLImageElement,
  rect: Rect,
): HTMLCanvasElement {
  const insetX = Math.max(2, Math.round(rect.w * 0.05));
  const insetY = Math.max(2, Math.round(rect.h * 0.1));
  const sx = Math.min(img.naturalWidth - 1, rect.x + insetX);
  const sy = Math.min(img.naturalHeight - 1, rect.y + insetY);
  const sw = Math.max(8, Math.min(img.naturalWidth - sx, rect.w - insetX * 2));
  const sh = Math.max(8, Math.min(img.naturalHeight - sy, rect.h - insetY * 2));

  // Normalize text height to ~80px so Tesseract sees ideal glyph stroke thickness
  const targetH = 80;
  const scale = Math.min(4, Math.max(1.2, targetH / sh));
  const innerW = Math.round(sw * scale);
  const innerH = Math.round(sh * scale);
  const pad = 28;

  const canvas = document.createElement('canvas');
  canvas.width = innerW + pad * 2;
  canvas.height = innerH + pad * 2;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Draw cropped button into an offscreen buffer to threshold cleanly before padding
  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = innerW;
  cropCanvas.height = innerH;
  const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
  if (!cropCtx) return canvas;

  cropCtx.imageSmoothingEnabled = true;
  cropCtx.imageSmoothingQuality = 'high';
  cropCtx.drawImage(img, sx, sy, sw, sh, 0, 0, innerW, innerH);

  const imageData = cropCtx.getImageData(0, 0, innerW, innerH);
  const data = imageData.data;

  // Build luminance histogram to adapt to any gamma/brightness/blue selection
  const hist = new Int32Array(256);
  const total = innerW * innerH;
  for (let i = 0; i < data.length; i += 4) {
    const lum = Math.round(
      0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2],
    );
    hist[lum] += 1;
  }

  let acc = 0;
  let bgLum = 50;
  let fgLum = 240;
  for (let l = 0; l < 256; l++) {
    acc += hist[l];
    if (acc >= total * 0.25) {
      bgLum = l;
      break;
    }
  }
  acc = 0;
  for (let l = 255; l >= 0; l--) {
    acc += hist[l];
    if (acc >= total * 0.015) {
      fgLum = l;
      break;
    }
  }

  const span = Math.max(50, fgLum - bgLum);
  const lowCut = bgLum + span * 0.42;
  const highCut = bgLum + span * 0.78;

  // Invert: bright foreground text -> crisp black (0), button background -> pure white (255)
  for (let i = 0; i < data.length; i += 4) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    let out: number;
    if (lum <= lowCut) {
      out = 255;
    } else if (lum >= highCut) {
      out = 0;
    } else {
      const t = (lum - lowCut) / (highCut - lowCut);
      out = Math.round((1 - t) * 255);
    }
    data[i] = out;
    data[i + 1] = out;
    data[i + 2] = out;
    data[i + 3] = 255;
  }

  cropCtx.putImageData(imageData, 0, 0);
  ctx.drawImage(cropCanvas, pad, pad);
  return canvas;
}

/**
 * Fallback full-image preprocessor: extracts ONLY bright text pixels that sit
 * inside/adjacent to dark-gray or cyan-blue button pixels, ignoring light-gray
 * panel backgrounds completely.
 */
function renderWhiteOnDarkFallback(img: HTMLImageElement): HTMLCanvasElement {
  const origW = img.naturalWidth;
  const origH = img.naturalHeight;

  let scale = 1;
  if (origW < 1000) {
    scale = Math.min(2.5, 1100 / origW);
  } else if (origW > 1800) {
    scale = 1800 / origW;
  }

  const w = Math.max(1, Math.round(origW * scale));
  const h = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return canvas;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);

  const imageData = ctx.getImageData(0, 0, w, h);
  const data = imageData.data;

  const isDarkBg = new Uint8Array(w * h);
  const lumArr = new Uint8Array(w * h);

  for (let i = 0, p = 0; p < w * h; i += 4, p += 1) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    lumArr[p] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    if (isButtonBackgroundPixel(r, g, b)) {
      isDarkBg[p] = 1;
    }
  }

  // Dilate dark button mask using a fast 2-pass separable box filter (radius ~14px)
  // so every white glyph stroke sitting inside a dark/blue button is covered,
  // while light-gray panel background remains uncovered.
  const radius = Math.max(8, Math.round(14 * scale));
  const horiz = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let count = 0;
    for (let x = 0; x < Math.min(w, radius); x++) count += isDarkBg[row + x];
    for (let x = 0; x < w; x++) {
      if (x + radius < w) count += isDarkBg[row + x + radius];
      if (x - radius - 1 >= 0) count -= isDarkBg[row + x - radius - 1];
      if (count > 0) horiz[row + x] = 1;
    }
  }

  const nearDark = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) {
    let count = 0;
    for (let y = 0; y < Math.min(h, radius); y++) count += horiz[y * w + x];
    for (let y = 0; y < h; y++) {
      if (y + radius < h) count += horiz[(y + radius) * w + x];
      if (y - radius - 1 >= 0) count -= horiz[(y - radius - 1) * w + x];
      if (count > 0) nearDark[y * w + x] = 1;
    }
  }

  for (let i = 0, p = 0; p < w * h; i += 4, p += 1) {
    const lum = lumArr[p];
    let out = 255;
    if (nearDark[p] === 1 && lum >= 145) {
      out = lum >= 200 ? 0 : Math.round(((200 - lum) / 55) * 255);
    }
    data[i] = out;
    data[i + 1] = out;
    data[i + 2] = out;
    data[i + 3] = 255;
  }

  ctx.putImageData(imageData, 0, 0);
  return canvas;
}

/**
 * Prepares both individual detected tag-button crops (primary, fast & accurate)
 * and a white-on-dark full-image fallback canvas.
 */
export async function prepareOcrInputs(blob: Blob): Promise<PreparedOcrInputs> {
  const img = await loadImageFromBlob(blob);
  const { rects } = detectButtonRects(img);

  const buttonCrops: DetectedButtonCrop[] = rects.map((rect, idx) => {
    const canvas = renderSingleButtonCanvas(img, rect);
    return {
      label: `box-${idx + 1}`,
      canvas,
      previewDataUrl: canvas.toDataURL('image/png'),
      box: { x: rect.x, y: rect.y, w: rect.w, h: rect.h },
    };
  });

  const fallbackCanvas = renderWhiteOnDarkFallback(img);

  return {
    buttonCrops,
    fallbackCanvas,
  };
}
