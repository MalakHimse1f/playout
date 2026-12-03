// Lo-fi surface frame renderer (widgets, Live Activities, Lock Screen accessories).
// Pure ESM: runs in Node and in the browser, zero dependencies.
// Black, white and gray house style only; sized in platform units via CSS var(--sp, 1px).

const ENT = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ENT[c]);
const num = (v, fallback = 0) => (Number.isFinite(v) ? v : fallback);

/** Resolves a fact ID on a surface kit to its numeric value. */
export function surfaceFact(kit, id) {
  return kit?.facts?.[id]?.v;
}

/** Computes the effective dimensions of a surface form, clamped to bounded resize limits if provided. */
export function surfaceBounds(kit, form, { width, height } = {}) {
  let w = num(surfaceFact(kit, form?.size?.w), 160);
  let h = num(surfaceFact(kit, form?.size?.h), 160);
  if (form?.resize && typeof form.resize === 'object' && form.resize.mode === 'bounded') {
    const minW = num(surfaceFact(kit, form.resize.minW), w);
    const maxW = num(surfaceFact(kit, form.resize.maxW), w);
    const minH = num(surfaceFact(kit, form.resize.minH), h);
    const maxH = num(surfaceFact(kit, form.resize.maxH), h);
    if (Number.isFinite(width)) w = Math.max(minW, Math.min(maxW, width));
    if (Number.isFinite(height)) h = Math.max(minH, Math.min(maxH, height));
    return { w, h, minW, maxW, minH, maxH, resizable: true };
  }
  return { w, h, minW: w, maxW: w, minH: h, maxH: h, resizable: false };
}

/**
 * Renders one surface form as lo-fi monochrome HTML.
 * @param {object} kit
 * @param {string} formId
 * @param {{ state?: string, scale?: number, guides?: boolean, width?: number, height?: number, thumbnail?: boolean }} [opts]
 */
export function renderSurfaceForm(kit, formId, opts = {}) {
  const form = kit?.forms?.find((f) => f.id === formId) ?? kit?.forms?.[0];
  if (!form) return '';
  const state = form.states?.includes(opts.state) ? opts.state : (form.states?.[0] ?? 'default');
  const bounds = surfaceBounds(kit, form, opts);
  const scale = Number.isFinite(opts.scale) ? opts.scale : (opts.thumbnail ? 0.62 : 1);
  const cornerPx = form.specimen?.corner === 'capsule'
    ? Math.round(Math.min(bounds.w, bounds.h) / 2)
    : form.specimen?.corner === 'square'
      ? 4
      : num(surfaceFact(kit, form.size?.corner), 18);
  const safe = form.safe ?? { t: 0, r: 0, b: 0, l: 0 };
  const sp = form.specimen ?? { title: form.name };
  const compact = bounds.h <= 56 || bounds.w <= 72;

  const stateBody = state === 'empty'
    ? `<div class="sf-empty"><b class="sf-label">${esc(sp.title)}</b><small class="sf-cap">No items yet</small></div>`
    : state === 'redacted'
      ? `<div class="sf-redacted"><i class="sf-bar-ph"></i><i class="sf-bar-ph short"></i></div>`
      : state === 'error'
        ? `<div class="sf-empty"><b class="sf-label">${esc(sp.title)}</b><small class="sf-cap">Unavailable</small></div>`
        : compact
          ? `<div class="sf-compact"><b class="sf-label">${esc(sp.title)}</b>${sp.value ? `<span class="sf-val-sm">${esc(sp.value)}</span>` : ''}</div>`
          : `<div class="sf-head"><b class="sf-label">${esc(sp.title)}</b>${state === 'stale' ? '<i class="sf-stale">Stale</i>' : ''}</div>`
            + (Array.isArray(sp.bars) && sp.bars.length
              ? `<div class="sf-bars" aria-hidden="true">${sp.bars.map((pct) => `<i style="height:${Math.max(12, Math.min(100, pct))}%"></i>`).join('')}</div>`
              : '')
            + (sp.value ? `<strong class="sf-val">${esc(sp.value)}</strong>` : '')
            + (sp.caption ? `<small class="sf-cap">${esc(sp.caption)}</small>` : '');

  const safeGuide = opts.guides
    ? `<i class="sf-g-safe" style="top:${safe.t}px;right:${safe.r}px;bottom:${safe.b}px;left:${safe.l}px"></i>`
    : '';
  const zones = opts.guides
    ? (form.interactiveZones ?? []).map((z) =>
      `<i class="sf-g-zone" data-zone="${esc(z.id)}" style="left:${z.x}px;top:${z.y}px;width:${z.w}px;height:${z.h}px" title="${esc(z.label)}"></i>`,
    ).join('')
    : '';
  const zoneMarkers = (form.interactiveZones ?? []).map((z) =>
    `<span class="sf-zone-box" data-zone-id="${esc(z.id)}" data-zone-action="${esc(z.action)}" style="left:${z.x}px;top:${z.y}px;width:${z.w}px;height:${z.h}px"></span>`,
  ).join('');

  return `<div class="sf-wrap${opts.thumbnail ? ' sf-thumb' : ''}" data-surface-kit="${esc(kit.id)}" data-surface-form="${esc(form.id)}" data-surface-state="${esc(state)}" style="width:${Math.round(bounds.w * scale * 10) / 10}px;height:${Math.round(bounds.h * scale * 10) / 10}px">`
    + `<div class="sf-frame sf-fam-${esc(form.family)}" style="width:${bounds.w}px;height:${bounds.h}px;border-radius:${cornerPx}px;transform:scale(${scale});transform-origin:top left">`
    + `<div class="sf-safe" style="padding:${safe.t}px ${safe.r}px ${safe.b}px ${safe.l}px">${stateBody}</div>`
    + `${zoneMarkers}${safeGuide}${zones}`
    + `</div></div>`;
}
