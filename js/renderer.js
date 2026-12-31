(function () {
  window.WrapUp = window.WrapUp || {};

  // Deterministic pseudo-random generator for consistent starfields per render
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function drawStar(ctx, cx, cy, outerR, innerR, points, fill) {
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < points * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const angle = (Math.PI / points) * i - Math.PI / 2;
      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.restore();
  }

  function drawCrescentMedallion(ctx, cx, cy, radius, accent, bg, flipX, rotateDeg) {
    ctx.save();
    ctx.translate(cx, cy);

    // Outer thin circle ring
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(1.5, radius * 0.032);
    ctx.stroke();

    // Subtle dark inner backing so frame lines don't cut through
    ctx.beginPath();
    ctx.arc(0, 0, radius - 1.5, 0, Math.PI * 2);
    ctx.fillStyle = bg;
    ctx.fill();

    // Apply orientation for crescent
    ctx.save();
    if (flipX) ctx.scale(-1, 1);
    if (rotateDeg) ctx.rotate((rotateDeg * Math.PI) / 180);

    // Gold gradient for moon
    const grad = ctx.createLinearGradient(-radius, -radius, radius, radius);
    grad.addColorStop(0, '#f0dfb4');
    grad.addColorStop(0.5, accent);
    grad.addColorStop(1, '#9e8550');

    const moonR = radius * 0.86;
    ctx.beginPath();
    ctx.arc(0, 0, moonR, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();

    // Carve out inner circle to create crescent
    ctx.beginPath();
    ctx.arc(moonR * 0.34, 0, moonR * 0.72, 0, Math.PI * 2);
    ctx.fillStyle = bg;
    ctx.fill();

    // 8-point starburst inside the crescent hollow
    drawStar(ctx, moonR * 0.24, 0, moonR * 0.24, moonR * 0.06, 8, accent);

    ctx.restore();
    ctx.restore();
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function drawCelestialFrame(ctx, W, H, frame, colors) {
    const { x, y, w, h } = frame;
    const inset = Math.round(W * 0.013);
    const accent = colors.accent;
    const bg = colors.bg;

    ctx.save();
    ctx.strokeStyle = accent;

    // Outer border with small notch at top center
    ctx.lineWidth = Math.max(2, W * 0.0024);
    ctx.strokeRect(x, y, w, h);

    // Inner double border
    ctx.lineWidth = Math.max(1.4, W * 0.0016);
    ctx.strokeRect(x + inset, y + inset, w - inset * 2, h - inset * 2);

    // Top-center and bottom-center geometric dip accent
    const notchW = W * 0.04;
    const notchH = inset * 1.6;
    ctx.fillStyle = bg;
    ctx.fillRect(W / 2 - notchW / 2, y - 3, notchW, inset + 6);
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(W / 2 - notchW / 2, y);
    ctx.lineTo(W / 2 - notchW / 2, y + notchH);
    ctx.moveTo(W / 2 + notchW / 2, y);
    ctx.lineTo(W / 2 + notchW / 2, y + notchH);
    ctx.stroke();

    // Diagonal corner brackets
    const diag = Math.round(W * 0.24);
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = Math.max(1.2, W * 0.0015);
    const corners = [
      [x + inset, y + inset + diag, x + inset + diag, y + inset],
      [x + w - inset - diag, y + inset, x + w - inset, y + inset + diag],
      [x + inset, y + h - inset - diag, x + inset + diag, y + h - inset],
      [x + w - inset - diag, y + h - inset, x + w - inset, y + h - inset - diag],
    ];
    corners.forEach(([x1, y1, x2, y2]) => {
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    });
    ctx.globalAlpha = 1;

    // Corner starfield speckles
    const rand = mulberry32(4219);
    const cornerBoxes = [
      { cx: x + inset + 20, cy: y + inset + 20, rw: diag * 0.9, rh: diag * 0.9 },
      { cx: x + w - inset - diag * 0.9 - 20, cy: y + inset + 20, rw: diag * 0.9, rh: diag * 0.9 },
      { cx: x + inset + 20, cy: y + h - inset - diag * 0.75, rw: diag * 0.9, rh: diag * 0.7 },
      { cx: x + w - inset - diag * 0.9 - 20, cy: y + h - inset - diag * 0.75, rw: diag * 0.9, rh: diag * 0.7 },
    ];
    cornerBoxes.forEach((box) => {
      for (let i = 0; i < 18; i++) {
        const sx = box.cx + rand() * box.rw;
        const sy = box.cy + rand() * box.rh;
        const sr = (1.5 + rand() * 3.5) * (W / 1080);
        ctx.globalAlpha = 0.35 + rand() * 0.6;
        if (i % 4 === 0) {
          drawStar(ctx, sx, sy, sr * 2.4, sr * 0.65, 4, accent);
        } else {
          ctx.beginPath();
          ctx.arc(sx, sy, sr, 0, Math.PI * 2);
          ctx.fillStyle = accent;
          ctx.fill();
        }
      }
    });
    ctx.globalAlpha = 1;

    // Four crescent moon medallions
    const moonR = Math.round(W * 0.068);
    const mxOff = Math.round(W * 0.145);
    const myTop = y + Math.round(H * 0.078);
    const myBot = y + h - Math.round(H * 0.062);

    drawCrescentMedallion(ctx, x + mxOff, myTop, moonR, accent, bg, false, -18);
    drawCrescentMedallion(ctx, x + w - mxOff, myTop, moonR, accent, bg, true, -18);
    drawCrescentMedallion(ctx, x + mxOff, myBot, moonR * 0.88, accent, bg, false, 65);
    drawCrescentMedallion(ctx, x + w - mxOff, myBot, moonR * 0.88, accent, bg, true, 65);

    ctx.restore();
  }

  function drawTarotFrame(ctx, W, H, frame, colors) {
    const { x, y, w, h } = frame;
    const inset = Math.round(W * 0.018);
    const accent = colors.accent;

    ctx.save();
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(2, W * 0.0024);
    drawRoundedRect(ctx, x, y, w, h, 28);
    ctx.stroke();

    ctx.lineWidth = Math.max(1.2, W * 0.0014);
    drawRoundedRect(ctx, x + inset, y + inset, w - inset * 2, h - inset * 2, 20);
    ctx.stroke();

    // Subtle starry background dots across top & bottom margins
    const rand = mulberry32(9911);
    for (let i = 0; i < 42; i++) {
      const sx = x + 36 + rand() * (w - 72);
      const isTop = i < 24;
      const sy = isTop
        ? y + 32 + rand() * (H * 0.14)
        : y + h - 32 - rand() * (H * 0.1);
      const r = (1.5 + rand() * 3) * (W / 1080);
      ctx.globalAlpha = 0.25 + rand() * 0.55;
      if (i % 5 === 0) {
        drawStar(ctx, sx, sy, r * 2.8, r * 0.6, 4, accent);
      } else {
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fillStyle = accent;
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;

    // Corner diamond ornaments
    const d = Math.round(W * 0.018);
    const pts = [
      [x + inset + 26, y + inset + 26],
      [x + w - inset - 26, y + inset + 26],
      [x + inset + 26, y + h - inset - 26],
      [x + w - inset - 26, y + h - inset - 26],
    ];
    pts.forEach(([px, py]) => {
      drawStar(ctx, px, py, d, d * 0.28, 4, accent);
    });

    ctx.restore();
  }

  function drawBotanicalFrame(ctx, W, H, frame, colors) {
    const { x, y, w, h } = frame;
    const inset = Math.round(W * 0.016);
    const accent = colors.accent;

    ctx.save();
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(2, W * 0.002);
    drawRoundedRect(ctx, x, y, w, h, 24);
    ctx.stroke();

    ctx.globalAlpha = 0.45;
    ctx.lineWidth = Math.max(1.2, W * 0.0012);
    drawRoundedRect(ctx, x + inset, y + inset, w - inset * 2, h - inset * 2, 16);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Delicate botanical leaves in 4 corners
    const leafPositions = [
      { cx: x + 54, cy: y + 54, rot: 0.7 },
      { cx: x + w - 54, cy: y + 54, rot: 2.4 },
      { cx: x + 54, cy: y + h - 54, rot: -0.7 },
      { cx: x + w - 54, cy: y + h - 54, rot: -2.4 },
    ];
    leafPositions.forEach(({ cx, cy, rot }) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.strokeStyle = accent;
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 2;
      // Stem
      ctx.beginPath();
      ctx.moveTo(-26, 0);
      ctx.quadraticCurveTo(0, -10, 26, 0);
      ctx.stroke();
      // Leaves
      [-14, 0, 14].forEach((lx, idx) => {
        ctx.beginPath();
        ctx.ellipse(lx, -10, 10 - idx, 5, -0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.beginPath();
        ctx.ellipse(lx, 10, 10 - idx, 5, 0.4, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();
    });
    ctx.restore();
  }

  function drawClassicFrame(ctx, W, H, frame, colors) {
    const { x, y, w, h } = frame;
    const inset = Math.round(W * 0.014);
    const accent = colors.accent;
    const cLen = Math.round(W * 0.045);

    ctx.save();
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(2, W * 0.0022);
    ctx.strokeRect(x, y, w, h);

    ctx.globalAlpha = 0.5;
    ctx.lineWidth = Math.max(1.2, W * 0.0014);
    ctx.strokeRect(x + inset, y + inset, w - inset * 2, h - inset * 2);
    ctx.globalAlpha = 1;

    // Corner L-brackets
    ctx.lineWidth = Math.max(3, W * 0.0034);
    const corners = [
      [x + inset + 8, y + inset + 8, 1, 1],
      [x + w - inset - 8, y + inset + 8, -1, 1],
      [x + inset + 8, y + h - inset - 8, 1, -1],
      [x + w - inset - 8, y + h - inset - 8, -1, -1],
    ];
    corners.forEach(([cx, cy, dx, dy]) => {
      ctx.beginPath();
      ctx.moveTo(cx, cy + dy * cLen);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + dx * cLen, cy);
      ctx.stroke();
    });
    ctx.restore();
  }

  function drawSparklesFrame(ctx, W, H, frame, colors) {
    const { x, y, w, h } = frame;
    const accent = colors.accent;

    ctx.save();
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = Math.max(2, W * 0.002);
    drawRoundedRect(ctx, x, y, w, h, 34);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Sparkles around header & corners
    const sparklePts = [
      [x + 68, y + 68, 18],
      [x + 104, y + 48, 10],
      [x + w - 68, y + 68, 18],
      [x + w - 104, y + 48, 10],
      [x + 68, y + h - 68, 16],
      [x + w - 68, y + h - 68, 16],
    ];
    sparklePts.forEach(([sx, sy, sr]) => {
      drawStar(ctx, sx, sy, sr * (W / 1080), sr * 0.28 * (W / 1080), 4, accent);
    });
    ctx.restore();
  }

  function drawMinimalFrame(ctx, W, H, frame, colors) {
    const { x, y, w, h } = frame;
    ctx.save();
    ctx.strokeStyle = colors.accent;
    ctx.globalAlpha = 0.2;
    ctx.lineWidth = Math.max(1.5, W * 0.0015);
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  function drawCoverImage(ctx, img, x, y, w, h, radius) {
    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, radius);
    ctx.clip();

    const imgRatio = img.naturalWidth / img.naturalHeight;
    const boxRatio = w / h;
    let drawW, drawH, drawX, drawY;
    if (imgRatio > boxRatio) {
      drawH = h;
      drawW = h * imgRatio;
      drawX = x - (drawW - w) / 2;
      drawY = y;
    } else {
      drawW = w;
      drawH = w / imgRatio;
      drawX = x;
      drawY = y - (drawH - h) / 2;
    }
    ctx.drawImage(img, drawX, drawY, drawW, drawH);
    ctx.restore();
  }

  function drawRatingBadge(ctx, rating, x, y, w, h, accent) {
    if (!rating || rating <= 0) return;
    ctx.save();
    const badgeH = Math.max(24, Math.round(h * 0.1));
    const fontSize = Math.round(badgeH * 0.62);
    const fullStars = Math.floor(rating);
    const hasHalf = rating - fullStars >= 0.5;
    const label = '★'.repeat(fullStars) + (hasHalf ? '½' : '');

    ctx.font = `700 ${fontSize}px "DM Sans", sans-serif`;
    const textW = ctx.measureText(label).width;
    const padX = Math.round(badgeH * 0.45);
    const pillW = Math.min(w - 16, textW + padX * 2);
    const pillX = x + (w - pillW) / 2;
    const pillY = y + h - badgeH - Math.round(h * 0.04);

    ctx.fillStyle = 'rgba(10, 10, 14, 0.82)';
    drawRoundedRect(ctx, pillX, pillY, pillW, badgeH, badgeH / 2);
    ctx.fill();

    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#f8d56b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, pillX + pillW / 2, pillY + badgeH / 2 + 1);
    ctx.restore();
  }

  /**
   * Computes layout geometry for both rendering and interactive hit-testing on the canvas.
   */
  function computeLayout(state) {
    // Custom uploaded template mode
    if (state.customTemplate && state.customTemplate.image) {
      const tpl = state.customTemplate;
      const natW = tpl.width || 1080;
      const natH = tpl.height || 1920;
      // Scale to crisp export resolution (max side 1920px, min side at least 1080px if upscaling small templates)
      const maxSide = Math.max(natW, natH);
      let scale = 1;
      if (maxSide > 1920) scale = 1920 / maxSide;
      else if (maxSide < 1200) scale = 1200 / maxSide;
      const W = Math.round(natW * scale);
      const H = Math.round(natH * scale);

      const frame = { x: 0, y: 0, w: W, h: H };
      const headerHeight = Math.round(H * 0.16);
      const creditHeight = Math.round(H * 0.08);
      const slots = (tpl.slots || []).map((s, index) => ({
        index,
        x: s.x * W,
        y: s.y * H,
        w: s.w * W,
        h: s.h * H,
      }));
      return { W, H, frame, headerHeight, creditHeight, gridArea: frame, slots, isCustom: true };
    }

    const ratio = window.WrapUp.ASPECT_RATIOS[state.aspectRatio] || window.WrapUp.ASPECT_RATIOS.story;
    const W = ratio.width;
    const H = ratio.height;

    const marginX = Math.round(W * 0.044);
    const marginTop = Math.round(H * 0.028);
    const hasFooter = Boolean(state.footer && state.footer.trim());
    const marginBottom = hasFooter ? Math.round(H * 0.052) : Math.round(H * 0.028);

    const frame = {
      x: marginX,
      y: marginTop,
      w: W - marginX * 2,
      h: H - marginTop - marginBottom,
    };

    const headerHeight = Math.round(
      H * (state.aspectRatio === 'square' ? 0.175 : state.aspectRatio === 'portrait' ? 0.165 : 0.165)
    );
    const hasCredit = Boolean(state.credit && state.credit.trim());
    const creditHeight = hasCredit
      ? Math.round(H * (state.aspectRatio === 'square' ? 0.085 : 0.095))
      : Math.round(H * 0.055);

    const innerPadX = Math.round(W * 0.044);
    const gridArea = {
      x: frame.x + innerPadX,
      y: frame.y + headerHeight,
      w: frame.w - innerPadX * 2,
      h: frame.h - headerHeight - creditHeight,
    };

    const cols = Math.max(1, Math.min(6, state.cols || 3));
    const rows = Math.max(1, Math.min(6, state.rows || 3));
    const gap = Math.round((state.gap != null ? state.gap : 26) * (W / 1080));

    // Desired cover aspect ratio (width / height)
    const coverRatio = state.coverShape === 'square' ? 1 : 2 / 3;

    const maxCellW = (gridArea.w - gap * (cols - 1)) / cols;
    const maxCellH = (gridArea.h - gap * (rows - 1)) / rows;

    let cellW = maxCellW;
    let cellH = cellW / coverRatio;
    if (cellH > maxCellH) {
      cellH = maxCellH;
      cellW = cellH * coverRatio;
    }

    const totalGridW = cellW * cols + gap * (cols - 1);
    const totalGridH = cellH * rows + gap * (rows - 1);
    const startX = gridArea.x + (gridArea.w - totalGridW) / 2;
    const startY = gridArea.y + (gridArea.h - totalGridH) / 2;

    const slots = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        slots.push({
          index: r * cols + c,
          x: startX + c * (cellW + gap),
          y: startY + r * (cellH + gap),
          w: cellW,
          h: cellH,
        });
      }
    }

    return { W, H, frame, headerHeight, creditHeight, gridArea, slots };
  }

  /**
   * Renders the full wrap-up graphic onto the provided canvas.
   * @param {HTMLCanvasElement} canvas
   * @param {object} state
   * @param {Map<string, HTMLImageElement>} imageCache
   * @param {{ showPlaceholders?: boolean, selectedIndex?: number }} options
   */
  function renderWrapUp(canvas, state, imageCache, options = {}) {
    const theme = window.WrapUp.THEMES[state.theme] || window.WrapUp.THEMES.celestialNoir;
    const fonts = window.WrapUp.FONT_PAIRINGS[state.fontPairing || theme.fontPairing] || window.WrapUp.FONT_PAIRINGS.celestial;
    const layout = computeLayout(state);
    const { W, H, frame, slots } = layout;

    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }

    const ctx = canvas.getContext('2d');
    const colors = {
      bg: state.customBg || theme.bg,
      bgSecondary: theme.bgSecondary,
      accent: state.customAccent || theme.accent,
      text: state.customText || theme.text,
      subtext: state.customText ? state.customText : theme.subtext,
      slotBg: theme.slotBg,
      slotBorder: theme.slotBorder,
    };

    // Custom Template Rendering Path
    if (layout.isCustom && state.customTemplate) {
      const tpl = state.customTemplate;
      const tplImg = imageCache.get(tpl.image);
      const scaleFactor = W / 1080;
      const cornerR = Math.round((state.cornerRadius != null ? state.cornerRadius : 4) * scaleFactor);
      const items = state.items || [];

      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = state.customBg || '#0b0b0f';
      ctx.fillRect(0, 0, W, H);

      const drawSlotsLayer = (onlyCovers) => {
        slots.forEach((slot) => {
          const item = items[slot.index];
          const img = item && item.image ? imageCache.get(item.image) : null;

          ctx.save();
          if (img && img.complete && img.naturalWidth > 0) {
            drawCoverImage(ctx, img, slot.x, slot.y, slot.w, slot.h, cornerR);
            if (!onlyCovers && state.showRatings && item.rating > 0) {
              drawRatingBadge(ctx, item.rating, slot.x, slot.y, slot.w, slot.h, colors.accent);
            }
          } else if (!onlyCovers && options.showPlaceholders) {
            drawRoundedRect(ctx, slot.x, slot.y, slot.w, slot.h, cornerR);
            ctx.fillStyle = 'rgba(15, 17, 23, 0.55)';
            ctx.fill();
            ctx.setLineDash([8 * scaleFactor, 8 * scaleFactor]);
            ctx.strokeStyle = colors.accent;
            ctx.globalAlpha = 0.85;
            ctx.lineWidth = 2.5 * scaleFactor;
            ctx.stroke();
            ctx.setLineDash([]);

            ctx.fillStyle = '#ffffff';
            ctx.font = `600 ${Math.round(40 * scaleFactor)}px "DM Sans", sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('+', slot.x + slot.w / 2, slot.y + slot.h / 2 - 12 * scaleFactor);
            ctx.font = `600 ${Math.round(18 * scaleFactor)}px "DM Sans", sans-serif`;
            ctx.fillText(`Slot ${slot.index + 1}`, slot.x + slot.w / 2, slot.y + slot.h / 2 + 22 * scaleFactor);
          }

          if (!onlyCovers && options.showPlaceholders && options.adjustMode) {
            drawRoundedRect(ctx, slot.x, slot.y, slot.w, slot.h, cornerR);
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 3 * scaleFactor;
            ctx.stroke();
          }

          if (!onlyCovers && options.showPlaceholders && options.selectedIndex === slot.index) {
            ctx.strokeStyle = '#60a5fa';
            ctx.lineWidth = 5 * scaleFactor;
            drawRoundedRect(ctx, slot.x - 3, slot.y - 3, slot.w + 6, slot.h + 6, cornerR + 3);
            ctx.stroke();
          }
          ctx.restore();
        });
      };

      if (tpl.drawBehind) {
        drawSlotsLayer(true);
        if (tplImg && tplImg.complete && tplImg.naturalWidth > 0) {
          ctx.drawImage(tplImg, 0, 0, W, H);
        }
        // Draw ratings & editor indicators on top of PNG overlay
        slots.forEach((slot) => {
          const item = items[slot.index];
          ctx.save();
          if (item && item.image && state.showRatings && item.rating > 0) {
            drawRatingBadge(ctx, item.rating, slot.x, slot.y, slot.w, slot.h, colors.accent);
          } else if ((!item || !item.image) && options.showPlaceholders) {
            drawRoundedRect(ctx, slot.x, slot.y, slot.w, slot.h, cornerR);
            ctx.setLineDash([8 * scaleFactor, 8 * scaleFactor]);
            ctx.strokeStyle = colors.accent;
            ctx.lineWidth = 2.5 * scaleFactor;
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#ffffff';
            ctx.font = `600 ${Math.round(36 * scaleFactor)}px "DM Sans", sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(`+${slot.index + 1}`, slot.x + slot.w / 2, slot.y + slot.h / 2);
          }
          if (options.showPlaceholders && options.adjustMode) {
            drawRoundedRect(ctx, slot.x, slot.y, slot.w, slot.h, cornerR);
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 3 * scaleFactor;
            ctx.stroke();
          }
          if (options.showPlaceholders && options.selectedIndex === slot.index) {
            ctx.strokeStyle = '#60a5fa';
            ctx.lineWidth = 5 * scaleFactor;
            drawRoundedRect(ctx, slot.x - 3, slot.y - 3, slot.w + 6, slot.h + 6, cornerR + 3);
            ctx.stroke();
          }
          ctx.restore();
        });
      } else {
        if (tplImg && tplImg.complete && tplImg.naturalWidth > 0) {
          ctx.drawImage(tplImg, 0, 0, W, H);
        }
        drawSlotsLayer(false);
      }

      // Optional text overlay on custom template
      if (tpl.showTextOverlay) {
        const titleSize = Math.round(104 * fonts.titleScale * scaleFactor);
        const subSize = Math.round(32 * scaleFactor);
        ctx.save();
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (state.title && state.title.trim()) {
          ctx.fillStyle = colors.text;
          ctx.font = `${fonts.titleWeight} ${titleSize}px ${fonts.title}`;
          ctx.fillText(state.title.trim(), W / 2, H * 0.08, W * 0.75);
        }
        if (state.subtitle && state.subtitle.trim()) {
          ctx.fillStyle = colors.subtext;
          ctx.font = `600 ${subSize}px ${fonts.subtitle}`;
          drawSpacedText(ctx, state.subtitle.trim().toUpperCase(), W / 2, H * 0.135, Math.round(4 * scaleFactor));
        }
        ctx.restore();
      }

      return layout;
    }

    // 1. Background
    if (theme.bgType === 'gradient' && !state.customBg) {
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, colors.bg);
      grad.addColorStop(1, colors.bgSecondary);
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = colors.bg;
    }
    ctx.fillRect(0, 0, W, H);

    // 2. Frame & Ornaments
    switch (theme.frameStyle) {
      case 'celestial':
        drawCelestialFrame(ctx, W, H, frame, colors);
        break;
      case 'tarot':
        drawTarotFrame(ctx, W, H, frame, colors);
        break;
      case 'botanical':
        drawBotanicalFrame(ctx, W, H, frame, colors);
        break;
      case 'classic':
        drawClassicFrame(ctx, W, H, frame, colors);
        break;
      case 'sparkles':
        drawSparklesFrame(ctx, W, H, frame, colors);
        break;
      default:
        drawMinimalFrame(ctx, W, H, frame, colors);
        break;
    }

    // 3. Header Title & Subtitle
    const scaleFactor = W / 1080;
    const titleBase = state.aspectRatio === 'square' ? 86 : 112;
    const titleSize = Math.round(titleBase * fonts.titleScale * scaleFactor);
    const subSize = Math.round((state.aspectRatio === 'square' ? 28 : 34) * scaleFactor);

    const titleY = frame.y + layout.headerHeight * 0.44;
    const subY = frame.y + layout.headerHeight * 0.78;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (state.title && state.title.trim()) {
      ctx.fillStyle = colors.text;
      ctx.font = `${fonts.titleWeight} ${titleSize}px ${fonts.title}`;
      ctx.fillText(state.title.trim(), W / 2, titleY, frame.w * 0.62);
    }

    if (state.subtitle && state.subtitle.trim()) {
      ctx.fillStyle = colors.subtext;
      ctx.font = `600 ${subSize}px ${fonts.subtitle}`;
      const text = state.subtitle.trim().toUpperCase();
      // Slight letter spacing via spaced drawing
      drawSpacedText(ctx, text, W / 2, subY, Math.round(5 * scaleFactor));
    }
    ctx.restore();

    // 4. Book Cover Grid
    const cornerR = Math.round((state.cornerRadius != null ? state.cornerRadius : 6) * scaleFactor);
    const items = state.items || [];

    slots.forEach((slot) => {
      const item = items[slot.index];
      const img = item && item.image ? imageCache.get(item.image) : null;

      ctx.save();
      if (img && img.complete && img.naturalWidth > 0) {
        // Subtle shadow behind cover
        ctx.shadowColor = 'rgba(0, 0, 0, 0.42)';
        ctx.shadowBlur = 18 * scaleFactor;
        ctx.shadowOffsetY = 8 * scaleFactor;
        drawRoundedRect(ctx, slot.x, slot.y, slot.w, slot.h, cornerR);
        ctx.fillStyle = colors.slotBg;
        ctx.fill();
        ctx.shadowColor = 'transparent';

        drawCoverImage(ctx, img, slot.x, slot.y, slot.w, slot.h, cornerR);

        // Crisp subtle border around cover
        ctx.strokeStyle = colors.slotBorder;
        ctx.lineWidth = 1.5;
        drawRoundedRect(ctx, slot.x, slot.y, slot.w, slot.h, cornerR);
        ctx.stroke();

        // Optional rating badge
        if (state.showRatings && item.rating > 0) {
          drawRatingBadge(ctx, item.rating, slot.x, slot.y, slot.w, slot.h, colors.accent);
        }
      } else if (options.showPlaceholders) {
        // Empty slot placeholder (only shown in interactive editor, omitted on clean export if empty)
        drawRoundedRect(ctx, slot.x, slot.y, slot.w, slot.h, cornerR);
        ctx.fillStyle = colors.slotBg;
        ctx.globalAlpha = 0.65;
        ctx.fill();
        ctx.globalAlpha = 1;

        ctx.setLineDash([8 * scaleFactor, 8 * scaleFactor]);
        ctx.strokeStyle = colors.accent;
        ctx.globalAlpha = 0.45;
        ctx.lineWidth = 2 * scaleFactor;
        ctx.stroke();
        ctx.setLineDash([]);

        // Plus icon & slot number
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = colors.text;
        ctx.font = `500 ${Math.round(44 * scaleFactor)}px "DM Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('+', slot.x + slot.w / 2, slot.y + slot.h / 2 - 14 * scaleFactor);
        ctx.font = `500 ${Math.round(20 * scaleFactor)}px "DM Sans", sans-serif`;
        ctx.fillText(`Slot ${slot.index + 1}`, slot.x + slot.w / 2, slot.y + slot.h / 2 + 24 * scaleFactor);
        ctx.globalAlpha = 1;
      }

      // Editor selection ring (never shown during export)
      if (options.showPlaceholders && options.selectedIndex === slot.index) {
        ctx.strokeStyle = '#60a5fa';
        ctx.lineWidth = 5 * scaleFactor;
        drawRoundedRect(ctx, slot.x - 3, slot.y - 3, slot.w + 6, slot.h + 6, cornerR + 3);
        ctx.stroke();
      }
      ctx.restore();
    });

    // 5. Credit handle inside bottom of frame
    if (state.credit && state.credit.trim()) {
      ctx.save();
      ctx.fillStyle = colors.subtext;
      ctx.globalAlpha = 0.88;
      const creditSize = Math.round((state.aspectRatio === 'square' ? 22 : 26) * scaleFactor);
      ctx.font = `600 ${creditSize}px ${fonts.subtitle}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const creditY = frame.y + frame.h - layout.creditHeight * 0.5;
      drawSpacedText(ctx, state.credit.trim().toUpperCase(), W / 2, creditY, Math.round(3 * scaleFactor));
      ctx.restore();
    }

    // 6. Footer below outer frame
    if (state.footer && state.footer.trim()) {
      ctx.save();
      ctx.fillStyle = colors.text;
      const footerSize = Math.round((state.aspectRatio === 'square' ? 32 : 42) * scaleFactor);
      ctx.font = `700 ${footerSize}px ${fonts.footer}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const footerY = frame.y + frame.h + (H - (frame.y + frame.h)) * 0.54;
      drawSpacedText(ctx, state.footer.trim().toUpperCase(), W / 2, footerY, Math.round(4 * scaleFactor));
      ctx.restore();
    }

    return layout;
  }

  function drawSpacedText(ctx, text, cx, cy, spacing) {
    if (!spacing) {
      ctx.fillText(text, cx, cy);
      return;
    }
    const chars = Array.from(text);
    const widths = chars.map((ch) => ctx.measureText(ch).width);
    const totalW = widths.reduce((a, b) => a + b, 0) + spacing * Math.max(0, chars.length - 1);
    let x = cx - totalW / 2;
    ctx.textAlign = 'left';
    chars.forEach((ch, i) => {
      ctx.fillText(ch, x, cy);
      x += widths[i] + spacing;
    });
  }

  window.WrapUp.computeLayout = computeLayout;
  window.WrapUp.renderWrapUp = renderWrapUp;
})();
