/* Çark Atölyesi: arayüzden bağımsız olasılık ve şekil hesapları.
 * Klasik script olarak file:// üzerinden de yüklenir; Node testleri aynı
 * hesapları require() ile kullanır. Harici paket veya internet gerekmez. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.WheelCore = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const TAU = Math.PI * 2;
  const SHAPES = ['circle', 'polygon', 'badge', 'star', 'flower', 'ring'];
  const mod = (value, size) => ((value % size) + size) % size;
  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  function weight(entry, enabled) {
    return enabled ? clamp(Math.round(Number(entry.weight) || 1), 1, 1000) : 1;
  }

  // Dilim genişliği ve seçim olasılığı aynı ağırlıklardan hesaplanır.
  function segments(entries, enabled = false) {
    const total = entries.reduce((sum, entry) => sum + weight(entry, enabled), 0);
    let start = -Math.PI / 2;
    return entries.map((entry, index) => {
      const amount = weight(entry, enabled);
      const span = (amount / total) * TAU;
      const segment = { index, entry, start, end: start + span,
        center: start + span / 2, span, chance: amount / total, weight: amount };
      start += span;
      return segment;
    });
  }

  // Modulo yanlılığını reddetme örneklemesiyle önler.
  function randomInt(max, cryptoApi = globalThis.crypto) {
    if (!Number.isSafeInteger(max) || max < 1 || max > 0xffffffff) {
      throw new Error('Geçersiz rastgele sayı aralığı.');
    }
    const sample = new Uint32Array(1);
    const limit = Math.floor(0x100000000 / max) * max;
    do { cryptoApi.getRandomValues(sample); } while (sample[0] >= limit);
    return sample[0] % max;
  }

  function choose(entries, enabled = false, draw = randomInt) {
    if (!entries.length) return -1;
    const amounts = entries.map(entry => weight(entry, enabled));
    let value = draw(amounts.reduce((sum, amount) => sum + amount, 0));
    for (let i = 0; i < amounts.length; i++) {
      if (value < amounts[i]) return i;
      value -= amounts[i];
    }
    return amounts.length - 1;
  }

  function entryAtRotation(entries, enabled, rotation) {
    const angle = -Math.PI / 2 + mod(-rotation, TAU);
    const slices = segments(entries, enabled);
    const hit = slices.find(slice => angle >= slice.start - 1e-10 && angle < slice.end);
    return hit ? hit.index : slices.length - 1;
  }

  function targetRotation(segment, jitter = 0) {
    return mod(-Math.PI / 2 - segment.center +
      clamp(jitter, -0.35, 0.35) * segment.span, TAU);
  }

  function angularDelta(currentAngle, previousAngle) {
    return mod(currentAngle - previousAngle + Math.PI, TAU) - Math.PI;
  }

  function vertices(shape, count, radius) {
    if (shape === 'polygon' && count >= 3) {
      return Array.from({ length: count }, (_, index) => {
        const angle = -Math.PI / 2 + index * TAU / count;
        return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
      });
    }
    if (shape === 'star') {
      return Array.from({ length: 10 }, (_, index) => {
        const angle = -Math.PI / 2 + index * TAU / 10;
        const r = radius * (index % 2 ? 0.70 : 1);
        return { x: Math.cos(angle) * r, y: Math.sin(angle) * r };
      });
    }
    return null;
  }

  // Işının dış kenarla kesişimi; işaretçi çokgen/yıldız kenarını izler.
  function radiusAt(shape, count, angle, radius) {
    if (shape === 'flower') return radius * (0.93 + 0.07 * Math.cos((angle + Math.PI / 2) * 8));
    if (shape === 'badge') {
      const phase = mod(angle + Math.PI / 2, TAU) / TAU * 96;
      const index = Math.floor(phase), t = phase - index;
      const a = index % 4 === 0 || index % 4 === 3 ? 1 : 0.963;
      const next = (index + 1) % 4;
      const b = next === 0 || next === 3 ? 1 : 0.963;
      return radius * (a + (b - a) * t);
    }
    const points = vertices(shape, count, radius);
    if (!points) return radius;
    const dx = Math.cos(angle), dy = Math.sin(angle);
    for (let index = 0; index < points.length; index++) {
      const a = points[index], b = points[(index + 1) % points.length];
      const ex = b.x - a.x, ey = b.y - a.y;
      const denominator = dx * ey - dy * ex;
      if (Math.abs(denominator) < 1e-10) continue;
      const distance = (a.x * ey - a.y * ex) / denominator;
      const along = (a.x * dy - a.y * dx) / denominator;
      if (distance > 0 && along >= -1e-8 && along <= 1 + 1e-8) return distance;
    }
    return radius;
  }

  function outline(ctx, radius, count, shape) {
    const points = vertices(shape, count, radius);
    ctx.beginPath();
    if (points) {
      points.forEach((point, index) => index ? ctx.lineTo(point.x, point.y) : ctx.moveTo(point.x, point.y));
      ctx.closePath();
    } else if (shape === 'flower' || shape === 'badge') {
      for (let index = 0; index <= 240; index++) {
        const angle = -Math.PI / 2 + index * TAU / 240;
        const r = radiusAt(shape, count, angle, radius);
        const x = Math.cos(angle) * r, y = Math.sin(angle) * r;
        index ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.closePath();
    } else ctx.arc(0, 0, radius, 0, TAU);
  }

  function normalizeWheel(wheel) {
    wheel.weighted = !!wheel.weighted;
    wheel.elimination = wheel.elimination === 'auto' ? 'auto' : 'manual';
    wheel.imageScale = clamp(Number(wheel.imageScale) || 100, 40, 220);
    if (!SHAPES.includes(wheel.shape)) wheel.shape = 'circle';
    wheel.entries.forEach(entry => {
      entry.weight = weight(entry, true);
      entry.imageSize = clamp(Number(entry.imageSize) || 100, 40, 220);
      entry.imageShape = ['circle', 'square', 'rounded'].includes(entry.imageShape)
        ? entry.imageShape : 'circle';
    });
    return wheel;
  }

  return { TAU, SHAPES, mod, clamp, weight, segments, randomInt, choose,
    entryAtRotation, targetRotation, angularDelta, radiusAt, outline, normalizeWheel };
});
