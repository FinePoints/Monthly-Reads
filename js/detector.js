(function () {
  window.WrapUp = window.WrapUp || {};

  function sortReadingOrder(slots) {
    if (slots.length <= 1) return slots;
    const avgH = slots.reduce((sum, s) => sum + s.h, 0) / slots.length;
    const rowTolerance = avgH * 0.45;
    return slots.slice().sort((a, b) => {
      if (Math.abs(a.y - b.y) > rowTolerance) return a.y - b.y;
      return a.x - b.x;
    });
  }

  function colorDist(r1, g1, b1, r2, g2, b2) {
    const dr = r1 - r2;
    const dg = g1 - g2;
    const db = b1 - b2;
    return Math.sqrt(dr * dr + dg * dg + db * db);
  }

  function filterConsistentBoxes(boxes) {
    if (boxes.length <= 2) return boxes;
    // Remove boxes that heavily overlap a larger/cleaner box
    const sorted = boxes.slice().sort((a, b) => b.area - a.area);
    const nonOverlapping = [];
    for (const box of sorted) {
      const overlaps = nonOverlapping.some((other) => {
        const ix = Math.max(0, Math.min(box.x + box.w, other.x + other.w) - Math.max(box.x, other.x));
        const iy = Math.max(0, Math.min(box.y + box.h, other.y + other.h) - Math.max(box.y, other.y));
        const inter = ix * iy;
        return inter > Math.min(box.area, other.area) * 0.35;
      });
      if (!overlaps) nonOverlapping.push(box);
    }

    if (nonOverlapping.length <= 2) return nonOverlapping;

    // Prefer the largest cluster of boxes with similar dimensions (typical of cover grids)
    let bestCluster = nonOverlapping;
    let bestCount = 0;
    for (const ref of nonOverlapping) {
      const cluster = nonOverlapping.filter(
        (b) =>
          Math.abs(b.w - ref.w) / ref.w <= 0.32 &&
          Math.abs(b.h - ref.h) / ref.h <= 0.32
      );
      if (cluster.length > bestCount) {
        bestCount = cluster.length;
        bestCluster = cluster;
      }
    }
    return bestCount >= 2 ? bestCluster : nonOverlapping;
  }

  function normalizeClusterSizes(boxes) {
    if (boxes.length < 2) return boxes;
    const ws = boxes.map((b) => b.w).sort((a, b) => a - b);
    const hs = boxes.map((b) => b.h).sort((a, b) => a - b);
    const medW = ws[Math.floor(ws.length / 2)];
    const medH = hs[Math.floor(hs.length / 2)];
    return boxes.map((b) => {
      // Only snap boxes that are already close to the median size
      if (Math.abs(b.w - medW) / medW <= 0.18 && Math.abs(b.h - medH) / medH <= 0.18) {
        const cx = b.x + b.w / 2;
        const cy = b.y + b.h / 2;
        return {
          x: Math.max(0, Math.min(1 - medW, cx - medW / 2)),
          y: Math.max(0, Math.min(1 - medH, cy - medH / 2)),
          w: medW,
          h: medH,
          area: medW * medH,
        };
      }
      return b;
    });
  }

  function extractConnectedRects(mask, W, H, options = {}) {
    const minArea = W * H * (options.minAreaRatio || 0.014);
    const maxArea = W * H * (options.maxAreaRatio || 0.42);
    const minRect = options.minRectangularity || 0.74;
    const colorData = options.colorData || null;
    const maxColorDiff = options.maxColorDiff || 24;
    const visited = new Uint8Array(W * H);
    const queue = new Int32Array(W * H);
    const boxes = [];

    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const idx = y * W + x;
        if (!mask[idx] || visited[idx]) continue;

        const seedP = idx * 4;
        const sR = colorData ? colorData[seedP] : 0;
        const sG = colorData ? colorData[seedP + 1] : 0;
        const sB = colorData ? colorData[seedP + 2] : 0;

        let head = 0;
        let tail = 0;
        queue[tail++] = idx;
        visited[idx] = 1;

        let minX = x, maxX = x, minY = y, maxY = y;
        let count = 0;
        let touchesBorder = false;

        const canJoin = (n) => {
          if (!mask[n] || visited[n]) return false;
          if (!colorData) return true;
          const np = n * 4;
          return colorDist(colorData[np], colorData[np + 1], colorData[np + 2], sR, sG, sB) <= maxColorDiff;
        };

        while (head < tail) {
          const cur = queue[head++];
          const cx = cur % W;
          const cy = (cur - cx) / W;
          count++;
          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;
          if (cx === 0 || cx === W - 1 || cy === 0 || cy === H - 1) {
            touchesBorder = true;
          }

          // 4-neighbors
          if (cx > 0) {
            const n = cur - 1;
            if (canJoin(n)) { visited[n] = 1; queue[tail++] = n; }
          }
          if (cx < W - 1) {
            const n = cur + 1;
            if (canJoin(n)) { visited[n] = 1; queue[tail++] = n; }
          }
          if (cy > 0) {
            const n = cur - W;
            if (canJoin(n)) { visited[n] = 1; queue[tail++] = n; }
          }
          if (cy < H - 1) {
            const n = cur + W;
            if (canJoin(n)) { visited[n] = 1; queue[tail++] = n; }
          }
        }

        if (touchesBorder && !options.allowBorderTouch) continue;
        const bw = maxX - minX + 1;
        const bh = maxY - minY + 1;
        const bboxArea = bw * bh;
        if (bboxArea < minArea || bboxArea > maxArea) continue;

        const rectangularity = count / bboxArea;
        if (rectangularity < minRect) continue;

        const aspect = bw / bh;
        if (aspect < 0.42 || aspect > 1.38) continue;

        boxes.push({
          x: minX / W,
          y: minY / H,
          w: bw / W,
          h: bh / H,
          area: bboxArea / (W * H),
        });
      }
    }

    return sortReadingOrder(normalizeClusterSizes(filterConsistentBoxes(boxes)));
  }

  function estimateBackgroundColor(data, W, H) {
    // Sample outer perimeter pixels and take median RGB
    const rs = [], gs = [], bs = [];
    const step = Math.max(1, Math.floor(Math.min(W, H) / 40));
    for (let x = 0; x < W; x += step) {
      for (const y of [2, H - 3]) {
        const p = (y * W + x) * 4;
        if (data[p + 3] > 200) {
          rs.push(data[p]); gs.push(data[p + 1]); bs.push(data[p + 2]);
        }
      }
    }
    for (let y = 0; y < H; y += step) {
      for (const x of [2, W - 3]) {
        const p = (y * W + x) * 4;
        if (data[p + 3] > 200) {
          rs.push(data[p]); gs.push(data[p + 1]); bs.push(data[p + 2]);
        }
      }
    }
    if (!rs.length) return [0, 0, 0];
    rs.sort((a, b) => a - b);
    gs.sort((a, b) => a - b);
    bs.sort((a, b) => a - b);
    const mid = Math.floor(rs.length / 2);
    return [rs[mid], gs[mid], bs[mid]];
  }

  function computeEdgeMap(data, W, H, threshold = 28) {
    const edges = new Uint8Array(W * H);
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const p = (y * W + x) * 4;
        const pR = p + 4;
        const pD = p + W * 4;
        const d1 = Math.abs(data[p] - data[pR]) + Math.abs(data[p + 1] - data[pR + 1]) + Math.abs(data[p + 2] - data[pR + 2]);
        const d2 = Math.abs(data[p] - data[pD]) + Math.abs(data[p + 1] - data[pD + 1]) + Math.abs(data[p + 2] - data[pD + 2]);
        if (d1 > threshold || d2 > threshold) {
          edges[y * W + x] = 1;
        }
      }
    }
    return edges;
  }

  function buildGridSlots(bounds, cols, rows, coverShape, gapRatio = 0.024) {
    const gapX = gapRatio;
    const gapY = gapRatio * (bounds.aspect ? 1 / bounds.aspect : 0.65);
    const availW = bounds.w - gapX * (cols - 1);
    const availH = bounds.h - gapY * (rows - 1);
    const imgAspect = bounds.imgAspect || (9 / 16);
    const targetRatio = coverShape === 'square' ? 1 : 2 / 3;

    // Work in pixel-equivalent units (width=1, height=1/imgAspect)
    const maxCellW = availW / cols;
    const maxCellH = availH / rows;
    const maxCellHInW = maxCellH / imgAspect;

    let cellW = maxCellW;
    let cellHInW = cellW / targetRatio;
    if (cellHInW > maxCellHInW) {
      cellHInW = maxCellHInW;
      cellW = cellHInW * targetRatio;
    }
    const cellH = cellHInW * imgAspect;

    const totalW = cellW * cols + gapX * (cols - 1);
    const totalH = cellH * rows + gapY * (rows - 1);
    const startX = bounds.x + (bounds.w - totalW) / 2;
    const startY = bounds.y + (bounds.h - totalH) / 2;

    const slots = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        slots.push({
          x: startX + c * (cellW + gapX),
          y: startY + r * (cellH + gapY),
          w: cellW,
          h: cellH,
        });
      }
    }
    return slots;
  }

  /**
   * Analyzes an uploaded template HTMLImageElement and detects cover slot rectangles.
   * Returns { mode, label, drawBehind, slots: [{x,y,w,h}] } in normalized [0..1] coordinates.
   */
  function expandBoxToCoverEdge(box, W, H, bleedPx = 1.5) {
    const bx = bleedPx / W;
    const by = bleedPx / H;
    const x = Math.max(0, box.x - bx);
    const y = Math.max(0, box.y - by);
    const w = Math.min(1 - x, box.w + bx * 2);
    const h = Math.min(1 - y, box.h + by * 2);
    return { x, y, w, h, area: w * h };
  }

  function detectTemplateSlots(img, options = {}) {
    const cols = options.cols || 3;
    const rows = options.rows || 3;
    const coverShape = options.coverShape || 'book';

    const maxDim = 480;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const W = Math.max(40, Math.round(img.naturalWidth * scale));
    const H = Math.max(40, Math.round(img.naturalHeight * scale));

    const off = document.createElement('canvas');
    off.width = W;
    off.height = H;
    const ctx = off.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, W, H);
    const { data } = ctx.getImageData(0, 0, W, H);

    // PASS 1: Transparent cutout rectangles (PNG templates)
    const alphaMask = new Uint8Array(W * H);
    let transparentCount = 0;
    for (let i = 0; i < W * H; i++) {
      if (data[i * 4 + 3] < 120) {
        alphaMask[i] = 1;
        transparentCount++;
      }
    }
    if (transparentCount > W * H * 0.03) {
      const transparentSlots = extractConnectedRects(alphaMask, W, H, {
        minRectangularity: 0.72,
      });
      if (transparentSlots.length >= 2) {
        return {
          mode: 'transparent',
          label: `Auto-detected ${transparentSlots.length} transparent cutouts`,
          drawBehind: true,
          slots: transparentSlots
            .map((b) => expandBoxToCoverEdge(b, W, H, 1.5))
            .map(({ x, y, w, h }) => ({ x, y, w, h })),
        };
      }
    }

    // PASS 2: Solid / uniform placeholder boxes distinct from background
    const [bgR, bgG, bgB] = estimateBackgroundColor(data, W, H);
    const boxMask = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) {
      const p = i * 4;
      if (data[p + 3] < 180) continue;
      if (colorDist(data[p], data[p + 1], data[p + 2], bgR, bgG, bgB) > 26) {
        boxMask[i] = 1;
      }
    }
    const solidSlots = extractConnectedRects(boxMask, W, H, {
      minRectangularity: 0.82,
      colorData: data,
      maxColorDiff: 32,
    });
    if (solidSlots.length >= 2) {
      return {
        mode: 'boxes',
        label: `Auto-detected ${solidSlots.length} placeholder boxes`,
        drawBehind: false,
        slots: solidSlots
          .map((b) => expandBoxToCoverEdge(b, W, H, 2.2))
          .map(({ x, y, w, h }) => ({ x, y, w, h })),
      };
    }

    // PASS 3: Thin outlined rectangles on uniform background
    const edges = computeEdgeMap(data, W, H, 26);
    // Flood-fill non-edge pixels from outer border; remaining enclosed non-edge rectangles are boxes!
    const nonEdge = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) nonEdge[i] = edges[i] ? 0 : 1;

    // Dilate edges by 1px so 1px thin borders reliably seal boxes
    const sealed = new Uint8Array(nonEdge);
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (edges[i]) {
          sealed[i] = 0;
          sealed[i - 1] = 0;
          sealed[i + 1] = 0;
          sealed[i - W] = 0;
          sealed[i + W] = 0;
        }
      }
    }

    const outlinedSlots = extractConnectedRects(sealed, W, H, {
      minRectangularity: 0.8,
      maxAreaRatio: 0.3,
    });
    if (outlinedSlots.length >= 2) {
      return {
        mode: 'outlined',
        label: `Auto-detected ${outlinedSlots.length} framed slots`,
        drawBehind: false,
        slots: outlinedSlots.map(({ x, y, w, h }) => ({ x, y, w, h })),
      };
    }

    // PASS 4: Open-frame fallback — fit cols x rows grid neatly inside the open center area
    const imgAspect = img.naturalWidth / img.naturalHeight;
    const defaultBounds = {
      x: 0.08,
      y: 0.19,
      w: 0.84,
      h: 0.69,
      imgAspect,
    };
    const gridSlots = buildGridSlots(defaultBounds, cols, rows, coverShape);
    return {
      mode: 'grid',
      label: `Fitted ${cols}×${rows} grid — toggle "Adjust Slots" to fine-tune`,
      drawBehind: false,
      slots: gridSlots,
    };
  }

  window.WrapUp.detectTemplateSlots = detectTemplateSlots;
  window.WrapUp.buildGridSlots = buildGridSlots;
})();
