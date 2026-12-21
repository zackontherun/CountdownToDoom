// Project an energy trail from the active player's badge onto the selected
// target. The canvas lives for one hit and never captures game input.
export function fire(
  target: HTMLElement,
  color: string,
  ms: number,
  collapse: boolean,
  boss: boolean,
  squad: string[] = [],
) {
  const origin = document.querySelector('.battlefield .command .portrait')?.getBoundingClientRect();
  if (!origin) return;
  const box = (target.querySelector('.reactor, .boss-dial') || target).getBoundingClientRect();
  const x = box.left + box.width / 2,
    y = box.top + box.height * (boss ? 0.5 : 0.38);
  const a = origin.left + origin.width / 2,
    b = origin.top + origin.height / 2;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const scale = Math.min(1.5, devicePixelRatio || 1);
  canvas.width = innerWidth * scale;
  canvas.height = innerHeight * scale;
  canvas.className = 'volley';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  ctx.scale(scale, scale);
  const radius = Math.min(265, innerWidth * 0.4) * (collapse ? 1.6 : boss ? 1.1 : 0.76);
  const debris = Array.from({ length: collapse ? 95 : 32 }, (_, i) => {
    const angle = Math.random() * Math.PI * 2,
      v = (0.25 + Math.random()) * radius;
    return {
      vx: Math.cos(angle) * v,
      vy: Math.sin(angle) * v - radius * 0.33,
      size: 1 + Math.random() * 3,
      ink: i % 4 === 0 ? '#fffdec' : collapse ? '#ffad44' : color,
    };
  });
  function flare(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, tint: string) {
    const shine = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    shine.addColorStop(0, '#fff');
    shine.addColorStop(0.18, tint);
    shine.addColorStop(1, tint + '00');
    g.fillStyle = shine;
    g.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  const start = performance.now();
  function render(now: number) {
    const t = Math.max(0, (now - start) / ms);
    if (t >= 1) {
      canvas.remove();
      return;
    }
    const g = ctx!;
    g.clearRect(0, 0, innerWidth, innerHeight);
    g.globalCompositeOperation = 'lighter';
    // On the finishing blow, coloured trails converge on the life ring.
    if (squad.length && t < 0.53) {
      const front = Math.min(1, t / 0.24),
        back = Math.max(0, (t - 0.22) / 0.31);
      squad.forEach((tint, i) => {
        const angle = ((i + 0.25) * Math.PI * 2) / squad.length;
        const reach = Math.hypot(innerWidth, innerHeight) * 0.72;
        const at = (p: number) => {
          const r = reach * (1 - p) ** 1.8;
          const theta = angle + p * 0.65;
          return [x + Math.cos(theta) * r, y + Math.sin(theta) * r] as const;
        };
        g.beginPath();
        g.moveTo(...at(back));
        for (let j = 1; j <= 28; j++) g.lineTo(...at(back + ((front - back) * j) / 28));
        for (const width of [36, 10, 2]) {
          g.lineWidth = width;
          g.strokeStyle = width === 2 ? '#fff' : tint + (width === 10 ? 'b7' : '30');
          g.stroke();
        }
        flare(g, ...at(front), 34, tint);
      });
    }
    if (t < 0.39) {
      const head = Math.min(1, t / 0.24),
        tail = Math.max(0, (t - 0.14) / 0.25);
      const pos = (f: number) => [a + (x - a) * f, b + (y - b) * f - 80 * Math.sin(Math.PI * f)] as const;
      for (const width of [25, 10, 3]) {
        g.beginPath();
        g.moveTo(...pos(tail));
        for (let i = 1; i <= 24; i++) g.lineTo(...pos(tail + ((head - tail) * i) / 24));
        g.lineWidth = width;
        g.strokeStyle = width === 3 ? '#fff' : color + (width === 10 ? 'bd' : '44');
        g.stroke();
      }
      flare(g, ...pos(head), 39, color);
    }
    if (t >= 0.24) {
      const p = (t - 0.24) / 0.76,
        f = 1 - (1 - p) ** 3;
      g.globalAlpha = 1 - p;
      const heat = collapse ? '#ff852f' : color;
      flare(g, x, y, Math.max(1, radius * (1 - p) ** 2), heat);
      g.beginPath();
      g.ellipse(x, y, radius * f, radius * 0.78 * f, 0, 0, Math.PI * 2);
      g.lineWidth = 2 + 6 * (1 - p) ** 3;
      g.strokeStyle = heat;
      g.stroke();
      for (const { vx, vy, size, ink } of debris) {
        const tx = x + vx * p,
          ty = y + vy * p + radius * 0.9 * p * p;
        g.beginPath();
        g.moveTo(tx, ty);
        g.lineTo(tx - vx * 0.065, ty - (vy + 1.8 * radius * p) * 0.065);
        g.strokeStyle = ink;
        g.lineWidth = size * (1 - p);
        g.stroke();
      }
      g.globalAlpha = 1;
    }
    requestAnimationFrame(render);
  }
  requestAnimationFrame(render);
}
