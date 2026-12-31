(function () {
  window.WrapUp = window.WrapUp || {};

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

  function drawCoverImage(ctx, img, x, y, w, h, radius) {
    ctx.save();
    if (radius > 0) {
      drawRoundedRect(ctx, x, y, w, h, radius);
      ctx.clip();
    } else {
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
    }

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

  function drawRatingBadge(ctx, rating, x, y, w, h) {
    if (!rating || rating <= 0) return;
    ctx.save();
    const badgeH = Math.max(24, Math.round(h * 0.11));
    const fontSize = Math.round(badgeH * 0.62);
    const fullStars = Math.floor(rating);
    const hasHalf = rating - fullStars >= 0.5;
    const label = '★'.repeat(fullStars) + (hasHalf ? '½' : '');

    ctx.font = `700 ${fontSize}px "DM Sans", sans-serif`;
    const textW = ctx.measureText(label).width;
    const padX = Math.round(badgeH * 0.45);
    const pillW = Math.min(w - 12, textW + padX * 2);
    const pillX = x + (w - pillW) / 2;
    const pillY = y + h - badgeH - Math.round(h * 0.04);

    ctx.fillStyle = 'rgba(10, 10, 14, 0.82)';
    drawRoundedRect(ctx, pillX, pillY, pillW, badgeH, badgeH / 2);
    ctx.fill();

    ctx.strokeStyle = '#d4be8a';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#f8d56b';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, pillX + pillW / 2, pillY + badgeH / 2 + 1);
    ctx.restore();
  }

  function computeLayout(state) {
    const tpl = state.customTemplate;
    if (!tpl || !tpl.image) return null;

    const natW = tpl.width || 1080;
    const natH = tpl.height || 1920;
    const maxSide = Math.max(natW, natH);
    let scale = 1;
    if (maxSide > 1920) scale = 1920 / maxSide;
    else if (maxSide < 1200) scale = 1200 / maxSide;
    const W = Math.round(natW * scale);
    const H = Math.round(natH * scale);

    const slots = (tpl.slots || []).map((s, index) => ({
      index,
      x: s.x * W,
      y: s.y * H,
      w: s.w * W,
      h: s.h * H,
    }));

    return { W, H, slots };
  }

  function renderWrapUp(canvas, state, imageCache, options = {}) {
    const layout = computeLayout(state);
    if (!layout) return null;

    const { W, H, slots } = layout;
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }

    const ctx = canvas.getContext('2d');
    const tpl = state.customTemplate;
    const tplImg = imageCache.get(tpl.image);
    const scaleFactor = W / 1080;
    const cornerR = Math.round((state.cornerRadius != null ? state.cornerRadius : 0) * scaleFactor);
    const items = state.items || [];

    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0b0b0f';
    ctx.fillRect(0, 0, W, H);

    const drawPlaceholder = (slot) => {
      ctx.save();
      drawRoundedRect(ctx, slot.x, slot.y, slot.w, slot.h, cornerR);
      ctx.fillStyle = 'rgba(15, 17, 23, 0.52)';
      ctx.fill();
      ctx.setLineDash([8 * scaleFactor, 8 * scaleFactor]);
      ctx.strokeStyle = '#d4be8a';
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 2.5 * scaleFactor;
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#ffffff';
      ctx.font = `600 ${Math.round(36 * scaleFactor)}px "DM Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('+', slot.x + slot.w / 2, slot.y + slot.h / 2 - 12 * scaleFactor);
      ctx.font = `600 ${Math.round(18 * scaleFactor)}px "DM Sans", sans-serif`;
      ctx.fillText(`Slot ${slot.index + 1}`, slot.x + slot.w / 2, slot.y + slot.h / 2 + 20 * scaleFactor);
      ctx.restore();
    };

    const drawOverlays = (slot) => {
      if (!options.showPlaceholders) return;
      ctx.save();
      if (options.adjustMode) {
        drawRoundedRect(ctx, slot.x, slot.y, slot.w, slot.h, cornerR);
        ctx.strokeStyle = '#fbbf24';
        ctx.lineWidth = 3 * scaleFactor;
        ctx.stroke();
      }
      if (options.selectedIndex === slot.index) {
        ctx.strokeStyle = '#60a5fa';
        ctx.lineWidth = 5 * scaleFactor;
        drawRoundedRect(ctx, slot.x - 3, slot.y - 3, slot.w + 6, slot.h + 6, cornerR + 3);
        ctx.stroke();
      }
      ctx.restore();
    };

    if (tpl.drawBehind) {
      // Covers behind PNG template
      slots.forEach((slot) => {
        const item = items[slot.index];
        const img = item && item.image ? imageCache.get(item.image) : null;
        if (img && img.complete && img.naturalWidth > 0) {
          drawCoverImage(ctx, img, slot.x, slot.y, slot.w, slot.h, cornerR);
        }
      });
      if (tplImg && tplImg.complete && tplImg.naturalWidth > 0) {
        ctx.drawImage(tplImg, 0, 0, W, H);
      }
      slots.forEach((slot) => {
        const item = items[slot.index];
        if (item && item.image && state.showRatings && item.rating > 0) {
          drawRatingBadge(ctx, item.rating, slot.x, slot.y, slot.w, slot.h);
        } else if ((!item || !item.image) && options.showPlaceholders) {
          drawPlaceholder(slot);
        }
        drawOverlays(slot);
      });
    } else {
      // Template as background, covers on top
      if (tplImg && tplImg.complete && tplImg.naturalWidth > 0) {
        ctx.drawImage(tplImg, 0, 0, W, H);
      }
      slots.forEach((slot) => {
        const item = items[slot.index];
        const img = item && item.image ? imageCache.get(item.image) : null;
        if (img && img.complete && img.naturalWidth > 0) {
          drawCoverImage(ctx, img, slot.x, slot.y, slot.w, slot.h, cornerR);
          if (state.showRatings && item.rating > 0) {
            drawRatingBadge(ctx, item.rating, slot.x, slot.y, slot.w, slot.h);
          }
        } else if (options.showPlaceholders) {
          drawPlaceholder(slot);
        }
        drawOverlays(slot);
      });
    }

    return layout;
  }

  window.WrapUp.computeLayout = computeLayout;
  window.WrapUp.renderWrapUp = renderWrapUp;
})();
