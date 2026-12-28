(() => {
  function niceStep(value) {
    const base = 10 ** Math.floor(Math.log10(value));
    return [1, 2, 2.5, 5, 10].find(n => n * base >= value) * base;
  }
  const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

  window.createProfile = function (onMove, onTap, onRange) {
    const host = document.getElementById('profile');
    const canvas = document.createElement('canvas');
    const base = document.createElement('canvas');
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;user-select:none;cursor:crosshair';
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'slider');
    canvas.setAttribute('aria-label', '標高グラフ上の距離。左右キーで移動、Enterで地点を選択');
    canvas.setAttribute('aria-valuemin', '0');
    host.replaceChildren(canvas);

    let footage = null, scrub = null;
    let points = [], total = 0, cursor = null, a = null, b = null;
    let left, width, top, bottom, x, y, ratio, drag;
    let startD = 0, span = 0, rangeMode = false, colors = false, pinch;
    const pointers = new Map();
    const strip = document.getElementById('spotStrip');
    let spots = [], selectSpot, reportCount;
    function drawSpots() {
      if (!strip || !x) return;
      const spacing = 32;
      const limit = Math.max(1, Math.floor(width / 22));
      const visible = spots.filter(p => p.d >= startD && p.d <= startD + span);
      const selected = [];
      // Reserve the exact chart positions of manual points before adding automatic ones.
      for (const manual of [true, false]) {
        if (!manual && visible.length > limit) break;
        for (const item of visible) {
          if (selected.length >= limit) break;
          if (Boolean(item.manual) !== manual) continue;
          const col = x(item.d);
          if (selected.every(p => Math.abs(p.col - col) >= spacing)) selected.push({item, col});
        }
      }
      const buttons = selected.sort((a, b) => a.col - b.col).map(({item, col}) => {
        const button = window.spotButton(item);
        button.type = 'button';
        Object.assign(button.style, {position:'absolute', left:(col - 14) + 'px', top:'1px'});
        button.addEventListener('click', () => selectSpot?.(item));
        return button;
      });
      strip.replaceChildren(...buttons);
      reportCount?.(buttons.length, visible.length, limit);
    }
    function drawBase() {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      ratio = window.devicePixelRatio || 1;
      canvas.width = base.width = Math.round(w * ratio);
      canvas.height = base.height = Math.round(h * ratio);
      const ctx = base.getContext('2d');
      ctx.scale(ratio, ratio);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      let lo = Infinity, hi = -Infinity;
      for (const p of points) {
        if (!Number.isFinite(p.ele)) continue;
        lo = Math.min(lo, p.ele);
        hi = Math.max(hi, p.ele);
      }
      const missing = lo === Infinity;
      if (missing) lo = hi = 0;
      const step = niceStep(Math.max(10, hi - lo) / Math.max(2, Math.floor((h - 42) / 32)));
      lo = Math.floor(lo / step) * step;
      hi = Math.max(lo + step, Math.ceil(hi / step) * step);
      ctx.font = '12px Arial, sans-serif';
      const label = n => +n.toFixed(2) + ' m';
      left = Math.ceil(Math.max(ctx.measureText(label(lo)).width, ctx.measureText(label(hi)).width)) + 11;
      width = Math.max(1, w - left - 12);
      top = 16;
      bottom = h - 25;
      x = d => left + width * (d - startD) / (span || 1);
      y = ele => bottom - (bottom - top) * (ele - lo) / (hi - lo);

      ctx.fillStyle = '#516474';
      ctx.strokeStyle = '#d7e1e3';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'right';
      ctx.beginPath();
      for (let i = 0; !missing && i <= Math.round((hi - lo) / step); i++) {
        const n = lo + i * step, row = Math.round(y(n)) + .5;
        ctx.fillText(label(n), left - 7, row);
        ctx.moveTo(left, row);
        ctx.lineTo(left + width, row);
      }
      const tick = niceStep((span / 1000 || 1) / Math.max(2, width / (span < 1000 ? 84 : 68)));
      ctx.textAlign = 'center';
      for (let i = Math.ceil(startD / 1000 / tick); i * tick <= (startD + span) / 1000; i++) {
        const col = Math.round(x(i * tick * 1000)) + .5;
        const text = +((i * tick).toFixed(4)) + ' km';
        ctx.fillText(text, Math.min(w - ctx.measureText(text).width / 2 - 4, col), bottom + 14);
        ctx.moveTo(col, top);
        ctx.lineTo(col, bottom);
      }
      ctx.stroke();
      if (missing && total) ctx.fillText('このGPXには標高データがありません', w / 2, h / 2, w - 20);
      ctx.beginPath();
      ctx.rect(left, top - 2, width, bottom - top + 4);
      ctx.clip();
      const green = ctx.createLinearGradient(0, top, 0, bottom);
      green.addColorStop(0, '#8ccb3f');
      green.addColorStop(1, '#dcf294cc');
      ctx.fillStyle = green;
      ctx.strokeStyle = '#4c9b20';
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      // Draw each continuous run separately. Gaps in GPX elevation are not zeroes.
      let first, last, color;
      function finish() {
        if (!last) return;
        if (colors) ctx.fillStyle = ctx.strokeStyle = color;
        ctx.stroke();
        ctx.lineTo(x(last.d), bottom);
        ctx.lineTo(x(first.d), bottom);
        ctx.closePath();
        ctx.globalAlpha = colors ? 0.65 : 1;
        ctx.fill();
        ctx.globalAlpha = 1;
        last = null;
      }
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        if (points[i + 1]?.d < startD) continue;
        if (points[i - 1]?.d > startD + span) break;
        if (!Number.isFinite(p.ele)) { finish(); continue; }
        if (last && last.seg !== p.seg) finish();
        if (colors) {
          const nextColor = window.gradeColor((last || p).grade) || '#89a0a8';
          if (last && nextColor !== color) {
            const previous = last;
            finish();
            first = last = previous;
            ctx.beginPath();
            ctx.moveTo(x(previous.d), y(previous.ele));
          }
          color = nextColor;
        }
        if (!last) {
          first = p;
          ctx.beginPath();
          ctx.moveTo(x(p.d), y(p.ele));
        } else ctx.lineTo(x(p.d), y(p.ele));
        last = p;
      }
      finish();
      drawSpots();
      drawOverlay();
    }

    function drawOverlay() {
      if (!x) return;
      const ctx = canvas.getContext('2d');
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(base, 0, 0);
      ctx.scale(ratio, ratio);
      if (footage && footage.end >= startD && footage.start <= startD + span) {
        const u = clamp(x(footage.start),left,left+width), v = clamp(x(footage.end),left,left+width);
        ctx.fillStyle = '#8735bf38';
        ctx.fillRect(u,top,Math.max(2,v-u),bottom-top);
        ctx.fillStyle = '#8735bf';
        ctx.fillRect(u,top-8,Math.max(3,v-u),6);
        for (const d of [footage.start,footage.end]) {
          if (d>=startD && d<=startD+span) ctx.fillRect(x(d)-1,top-5,2,bottom-top+5);
        }
      }
      const red = '#dc2830', orange = '#d96300';
      if (a && b) {
        ctx.fillStyle = '#ff9b153d';
        const edge = d => clamp(x(d), left, left + width);
        ctx.fillRect(edge(a.d), top, edge(b.d) - edge(a.d), bottom - top);
      }
      function mark(p, tag, offset = 0) {
        if (!p || p.d < startD || p.d > startD + span) return;
        const col = x(p.d);
        ctx.fillStyle = tag ? orange : red;
        ctx.fillRect(col - 1, top, 2, bottom - top);
        if (Number.isFinite(p.ele)) {
          ctx.beginPath();
          ctx.arc(col, y(p.ele), tag ? 4 : 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#fff';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
        if (tag) {
          ctx.beginPath();
          ctx.arc(col, 11 + offset, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = '#fff';
          ctx.font = 'bold 12px Arial';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(tag, col, 12 + offset);
        }
      }
      if (scrub || !footage || (cursor?.d!==footage.start && cursor?.d!==footage.end)) mark(cursor);
      mark(a, 'A');
      mark(b, 'B', a && b && Math.abs(x(a.d) - x(b.d)) < 21 ? 21 : 0);
      canvas.setAttribute('aria-valuenow', String(Math.round(cursor?.d || 0)));
      canvas.setAttribute('aria-valuetext', ((cursor?.d || 0) / 1000).toFixed(2) + ' km');
    }

    function fraction(clientX) {
      const rect = canvas.getBoundingClientRect();
      return clamp(((clientX - rect.left) * canvas.clientWidth / rect.width - left) / width, 0, 1);
    }
    const distance = e => startD + span * fraction(e.clientX);
    function zoom(anchor, offset, newSpan) {
      span = clamp(newSpan, Math.min(total, Math.max(total / 256, 25)), total);
      startD = clamp(anchor - offset * span, 0, total - span);
      drawBase();
    }
    function pair() {
      const [p, q] = pointers.values();
      return {
        offset: fraction((p.clientX + q.clientX) / 2),
        gap: Math.max(12, Math.hypot(p.clientX - q.clientX, p.clientY - q.clientY))
      };
    }
    canvas.addEventListener('wheel', e => {
      if (!total) return;
      e.preventDefault();
      const unit = e.deltaMode ? 30 : 1;
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        zoom(startD + (e.deltaX || e.deltaY) * unit * span / width, 0, span);
      } else {
        zoom(distance(e), fraction(e.clientX), span * Math.exp(clamp(e.deltaY * unit / 400, -1, 1)));
      }
    }, {passive:false});
    // Consume chart drags so a browser fling cannot swallow the next button tap.
    canvas.addEventListener('touchmove', e => {
      if (e.cancelable && pointers.size) e.preventDefault();
    }, {passive:false});
    canvas.onpointerdown = e => {
      if (e.button !== 0 || !total || pointers.size >= 2) return;
      pointers.set(e.pointerId, e);
      canvas.setPointerCapture(e.pointerId);
      if (pointers.size === 2) {
        scrub?.(null,'cancel');
        const {gap, offset} = pair();
        pinch = {gap, span, anchor:startD + span * offset};
        drag = null;
        return;
      }
      drag = {id:e.pointerId, x:e.clientX, y:e.clientY, moved:false, d:distance(e)};
      if (!scrub && e.pointerType !== 'touch') onMove(drag.d);
    };
    function updateDrag(e, released) {
      if (drag?.id !== e.pointerId) return;
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 6) drag.moved = true;
      const d = distance(e);
      if (scrub) {
        if (drag.moved || released) scrub(d, released ? 'end' : 'move');
        return;
      }
      if (drag.moved) {
        if (rangeMode && onRange) onRange(drag.d, d);
        else onMove(d);
      } else if (released) {
        if (e.pointerType === 'touch') onMove(d);
        onTap(d);
      }
    }
    canvas.onpointermove = e => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, e);
      if (pinch) {
        const {gap, offset} = pair();
        zoom(pinch.anchor, offset, pinch.span * pinch.gap / gap);
      } else updateDrag(e, false);
    };
    canvas.onpointerup = canvas.onlostpointercapture = canvas.onpointercancel = e => {
      if (!pointers.delete(e.pointerId)) return;
      if (e.type === 'pointerup') updateDrag(e, true);
      else if (drag) scrub?.(null,'cancel');
      pinch = drag = null;
    };
    canvas.onkeydown = e => {
      if (!total) return;
      const d = cursor?.d || 0;
      if (e.key === 'Enter' || e.key === ' ') onTap(d);
      else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
        (scrub || onMove)(clamp(d + (e.key === 'ArrowLeft' ? -1 : 1) * span / width, 0, total));
      else return;
      e.preventDefault();
    };
    new ResizeObserver(drawBase).observe(host);
    return {
      setSpots(items, onSelect, onCount) {
        spots = [...items];
        selectSpot = onSelect;
        reportCount = onCount;
        drawSpots();
      },
      setScrub(fn) { scrub = fn; drag = pinch = null; pointers.clear(); },
      followClip(d) {
        if (span && !pointers.size && (d < startD || d > startD + span)) zoom(d,.35,span);
      },
      clip(range) { footage = range; drawOverlay(); },
      focusClip() {
        if(footage) zoom((footage.start+footage.end)/2,.5,(footage.end-footage.start)*1.55);
      },
      setRangeMode(value) { rangeMode = value; },
      resetZoom() { startD = 0; span = total; drawBase(); },
      setColors(value) { colors = value; drawBase(); },
      setRoute(route) {
        points = route;
        total = points[points.length - 1]?.d || 0;
        startD = 0;
        span = total;
        pointers.clear();
        pinch = null;
        canvas.setAttribute('aria-valuemax', String(Math.round(total)));
        cursor = a = b = drag = null;
        drawBase();
      },
      show(point, start, end) {
        cursor = point;
        a = start;
        b = end;
        drawOverlay();
      }
    };
  };
})();
