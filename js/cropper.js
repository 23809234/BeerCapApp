// Pick a photo, then drag and zoom until the cap fills the circle. Returns a square image.
const VIEW = 280, OUT = 640;

export function cropper(root, onChange) {
  const canvas = root.querySelector('canvas'), zoom = root.querySelector('input[type=range]'), ctx = canvas.getContext('2d');
  let img = null, x = 0, y = 0, base = 1;
  const scale = () => base * zoom.value;
  const clamp = () => {
    const w = img.width * scale(), h = img.height * scale();
    x = Math.min(0, Math.max(VIEW - w, x)); y = Math.min(0, Math.max(VIEW - h, y));
  };
  const paint = (c = ctx, size = canvas.width) => {
    const k = size / VIEW;
    c.fillStyle = '#fff'; c.fillRect(0, 0, size, size); c.imageSmoothingQuality = 'high';
    c.drawImage(img, x * k, y * k, img.width * scale() * k, img.height * scale() * k);
  };
  const moved = () => { clamp(); paint(); onChange?.(); };
  let last = scale();
  zoom.addEventListener('input', () => {
    if (!img) return;
    const k = scale() / last; // keep the middle in place
    x = VIEW / 2 - (VIEW / 2 - x) * k; y = VIEW / 2 - (VIEW / 2 - y) * k; last = scale(); moved();
  });
  canvas.addEventListener('pointerdown', e => {
    if (!img) return;
    canvas.setPointerCapture(e.pointerId);
    let px = e.clientX, py = e.clientY;
    const k = VIEW / canvas.getBoundingClientRect().width;
    const drag = m => { x += (m.clientX - px) * k; y += (m.clientY - py) * k; px = m.clientX; py = m.clientY; moved(); };
    canvas.addEventListener('pointermove', drag);
    const stop = () => canvas.removeEventListener('pointermove', drag);
    canvas.addEventListener('pointerup', stop, { once: true }); canvas.addEventListener('pointercancel', stop, { once: true });
  });
  canvas.addEventListener('wheel', e => { if (!img) return; e.preventDefault(); zoom.value = +zoom.value - e.deltaY / 400; zoom.dispatchEvent(new Event('input')); }, { passive: false });
  canvas.addEventListener('keydown', e => {
    const step = { ArrowLeft: [8, 0], ArrowRight: [-8, 0], ArrowUp: [0, 8], ArrowDown: [0, -8] }[e.key];
    if (!img || !step) return;
    e.preventDefault(); x += step[0]; y += step[1]; moved();
  });
  return {
    async load(file) {
      try { img = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
      catch { throw new Error('That file did not open as a picture. Try a JPEG or PNG.'); }
      canvas.width = canvas.height = VIEW * Math.min(2, devicePixelRatio || 1);
      base = VIEW / Math.min(img.width, img.height); zoom.value = 1; last = scale();
      x = (VIEW - img.width * base) / 2; y = (VIEW - img.height * base) / 2; moved();
    },
    clear() { img = null; },
    // The picture with room around the circle, for matching: the circle's radius is 0.4 of the side
    shot(size) {
      if (!img) return null;
      const c = document.createElement('canvas'), k = size * 0.8 / VIEW, off = size * 0.1; c.width = c.height = size;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.fillStyle = '#777'; g.fillRect(0, 0, size, size); g.imageSmoothingQuality = 'high';
      g.drawImage(img, off + x * k, off + y * k, img.width * scale() * k, img.height * scale() * k);
      return c;
    },
    async blob() {
      if (!img) return null;
      const c = document.createElement('canvas'); c.width = c.height = OUT;
      paint(c.getContext('2d'), OUT);
      const make = type => new Promise(ok => c.toBlob(ok, type, 0.88));
      const b = await make('image/webp');
      return b?.type === 'image/webp' ? b : make('image/jpeg');
    },
  };
}
