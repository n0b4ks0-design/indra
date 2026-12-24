/** Animasi sapuan radar untuk header. Mengembalikan fungsi berhenti. */
export function startRadar(canvas: HTMLCanvasElement): () => void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => undefined;
  const size = 112;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  let raf = 0;
  let angle = 0;
  const draw = (): void => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size, size);
    const c = size / 2;
    ctx.strokeStyle = 'rgba(57,255,182,0.35)';
    ctx.lineWidth = 1;
    for (let r = 14; r <= 52; r += 19) {
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(c - 52, c);
    ctx.lineTo(c + 52, c);
    ctx.moveTo(c, c - 52);
    ctx.lineTo(c, c + 52);
    ctx.stroke();
    const anyCtx = ctx as unknown as { createConicGradient?: (a: number, x: number, y: number) => CanvasGradient };
    if (typeof anyCtx.createConicGradient === 'function') {
      const grad = anyCtx.createConicGradient(angle, c, c);
      grad.addColorStop(0, 'rgba(57,255,182,0.5)');
      grad.addColorStop(0.14, 'rgba(57,255,182,0)');
      grad.addColorStop(1, 'rgba(57,255,182,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(c, c, 52, 0, Math.PI * 2);
      ctx.fill();
    }
    const a2 = angle - Math.PI / 2;
    ctx.strokeStyle = 'rgba(57,255,182,0.95)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.lineTo(c + Math.cos(a2) * 52, c + Math.sin(a2) * 52);
    ctx.stroke();
    ctx.fillStyle = '#39ffb6';
    ctx.beginPath();
    ctx.arc(c, c, 3, 0, Math.PI * 2);
    ctx.fill();
    angle += 0.025;
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);
  return () => cancelAnimationFrame(raf);
}
