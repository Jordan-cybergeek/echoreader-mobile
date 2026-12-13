window.__checkLayout = function () {
  const vw = window.innerWidth;
  const doc = document.documentElement;
  const out = { vw, pageScrollWidth: doc.scrollWidth, horizontalScroll: doc.scrollWidth > vw + 1, overflows: [], overlaps: [] };

  // Leaf text elements
  const leaves = [];
  document.querySelectorAll('.admin-shell *').forEach(el => {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return;
    const ownText = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join('');
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    if (ownText) leaves.push({ el, text: ownText.slice(0, 30), r });
  });

  // Text that spills over its own box or its nearest bordered card
  leaves.forEach(({ el, text, r }) => {
    if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflow === 'visible') {
      out.overflows.push({ kind: 'scroll', text, cls: el.className.toString().slice(0, 40), sw: el.scrollWidth, cw: el.clientWidth });
    }
  });

  // Overlapping leaf text boxes (not ancestors of each other)
  for (let i = 0; i < leaves.length; i++) {
    for (let j = i + 1; j < leaves.length; j++) {
      const a = leaves[i], b = leaves[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (ox > 2 && oy > 2) out.overlaps.push({ a: a.text, b: b.text, clsA: a.el.className.toString().slice(0, 28), clsB: b.el.className.toString().slice(0, 28), ox: Math.round(ox), oy: Math.round(oy) });
    }
  }

  // Elements sticking out of the viewport to the right
  document.querySelectorAll('.admin-shell *').forEach(el => {
    const r = el.getBoundingClientRect();
    if (r.width && r.right > vw + 1 && getComputedStyle(el).position !== 'fixed') {
      const t = (el.textContent || '').trim().slice(0, 24);
      if (t && out.overflows.length < 40) out.overflows.push({ kind: 'viewport', text: t, cls: el.className.toString().slice(0, 40), right: Math.round(r.right) });
    }
  });

  out.overlaps = out.overlaps.slice(0, 25);
  out.overflows = out.overflows.slice(0, 25);
  return out;
};
