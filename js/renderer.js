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
    const label = Number.isInteger(rating * 2) ? '★'.repeat(fullStars) + (hasHalf ? '½' : '') : '★ ' + rating;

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

  function drawSpiceBadge(ctx, spice, { x, y, w, h }) {
    const fontSize = Math.max(1, Math.min(h * 0.065, w / 7));
    const width = fontSize * 6;
    const height = fontSize * 1.65;
    const left = x + (w - width) / 2;
    const top = y + h * 0.04;

    ctx.save();
    ctx.fillStyle = '#72152c';
    drawRoundedRect(ctx, left, top, width, height, height / 2);
    ctx.fill();
    ctx.fillStyle = '#fff3ed';
    ctx.font = `700 ${fontSize}px "DM Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`SPICE ${spice}/5`, x + w / 2, top + height / 2, width - fontSize * 0.5);
    ctx.restore();
  }

  function createReadingListTemplate() {
    const background = document.createElement('canvas');
    const width = background.width = 1080;
    const height = background.height = 1920;
    const ctx = background.getContext('2d');
    const glow = ctx.createRadialGradient(540, 260, 30, 540, 650, 1260);
    glow.addColorStop(0, '#941c39');
    glow.addColorStop(0.5, '#420e21');
    glow.addColorStop(1, '#18090e');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = '#e3a393';
    ctx.lineWidth = 2;
    ctx.strokeRect(42, 42, width - 84, height - 84);
    ctx.strokeStyle = '#9d5462';
    ctx.strokeRect(55, 55, width - 110, height - 110);

    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffdacb';
    ctx.font = 'bold 28px sans-serif';
    ctx.fillText('M O N T H L Y   R E A D S', 540, 170);
    const foil = ctx.createLinearGradient(0, 200, 0, 372);
    foil.addColorStop(0, '#ffd4cb');
    foil.addColorStop(0.55, '#ff889f');
    foil.addColorStop(1, '#e74869');
    ctx.fillStyle = foil;
    ctx.font = 'italic 88px Georgia, serif';
    ctx.fillText('My Filthy Little', 540, 275);
    ctx.fillText('Reading List', 540, 365);

    ctx.font = 'bold 44px sans-serif';
    ctx.fillStyle = '#f4abb9';
    ctx.fillText('X X X', 540, 1778);
    ctx.save();
    ctx.translate(587, 1755);
    ctx.rotate(-0.25);
    ctx.fillStyle = '#df2956';
    ctx.beginPath();
    ctx.moveTo(-45, 0);
    ctx.bezierCurveTo(-26, -12, -15, -29, 0, -15);
    ctx.bezierCurveTo(15, -29, 26, -12, 45, 0);
    ctx.bezierCurveTo(19, 31, -19, 31, -45, 0);
    ctx.fill();
    ctx.strokeStyle = '#531127';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-38, 1);
    ctx.quadraticCurveTo(0, 12, 38, 1);
    ctx.stroke();
    ctx.restore();

    const slots = Array.from({ length: 9 }, (_, index) => {
      const x = 126 + (index % 3) * 294;
      const y = 408 + Math.floor(index / 3) * 414;
      const w = 240;
      const h = 360;
      return { x: x / width, y: y / height, w: w / width, h: h / height };
    });
    return {
      image: background.toDataURL('image/png'),
      name: 'My Filthy Little Reading List',
      width,
      height,
      slots,
      drawBehind: false,
      detectLabel: 'Built-in reading list · 9 cover slots',
    };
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

    const drawBadges = (item, slot) => {
      if (state.showRatings && item.rating > 0) {
        drawRatingBadge(ctx, item.rating, slot.x, slot.y, slot.w, slot.h);
      }
      if (state.showSpice && item.spice > 0) {
        drawSpiceBadge(ctx, item.spice, slot);
      }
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
        if (item && item.image) {
          drawBadges(item, slot);
        } else if (options.showPlaceholders) {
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
          drawBadges(item, slot);
        } else if (options.showPlaceholders) {
          drawPlaceholder(slot);
        }
        drawOverlays(slot);
      });
    }

    return layout;
  }

  window.WrapUp.createReadingListTemplate = createReadingListTemplate;
  window.WrapUp.computeLayout = computeLayout;
  window.WrapUp.renderWrapUp = renderWrapUp;
})();
