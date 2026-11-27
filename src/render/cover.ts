import { mulberry32 } from '../terrain/worldgen.js';

export function paintCover(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const { width, height } = canvas;
  const random = mulberry32(1846);
  const palette = ['#151b17', '#1b221c', '#222820', '#302d22', '#383124', '#28281e'];
  for (let y = 0; y < height; y += 3) {
    for (let x = 0; x < width; x += 3) {
      const band = Math.sin(y * .08 + x * .015) * .9 + Math.sin(y * .035 - x * .014);
      ctx.fillStyle = palette[Math.max(0, Math.min(5, Math.floor(1 + 1.9 * random() + band)))];
      ctx.fillRect(x, y, 3, 3);
    }
  }
  const tunnel = new Path2D('M 212 241 L 291 211 L 329 156 L 363 151 L 403 117 L 508 113 L 541 151 L 606 163 L 640 214 L 640 294 L 568 289 L 521 303 L 433 300 L 399 275 L 335 281 L 270 270 Z');
  ctx.lineWidth = 17;
  ctx.strokeStyle = '#49422e';
  ctx.stroke(tunnel);
  ctx.save();
  ctx.clip(tunnel);
  const air = ctx.createLinearGradient(0, 111, 0, 330);
  air.addColorStop(0, '#111612');
  air.addColorStop(.6, '#252a1d');
  air.addColorStop(1, '#42392a');
  ctx.fillStyle = air;
  ctx.fillRect(0, 100, width, 240);
  for (let i = 0; i < 750; i++) {
    ctx.fillStyle = random() < .3 ? '#9c82522a' : '#070a0660';
    ctx.fillRect(200 + random() * 450, 123 + random() * 188, 1 + random() * 5, 1 + random() * 2);
  }
  for (const x of [330, 401, 493, 577]) {
    const y = x === 330 ? 174 : x === 577 ? 177 : 135;
    ctx.strokeStyle = '#493c2b'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(x - 13, 285); ctx.lineTo(x, y + 18); ctx.lineTo(x + 43, y); ctx.lineTo(x + 60, 298); ctx.stroke();
    const light = ctx.createRadialGradient(x + 18, y + 18, 0, x + 18, y + 18, 70);
    light.addColorStop(0, '#ffbf637a'); light.addColorStop(1, '#ffb65100');
    ctx.fillStyle = light; ctx.fillRect(x - 55, y - 55, 145, 145);
    ctx.fillStyle = '#f1b564'; ctx.fillRect(x + 15, y + 12, 5, 8);
    ctx.fillStyle = '#fff3bd'; ctx.fillRect(x + 16, y + 14, 3, 4);
  }
  for (let x = 250; x < 640; x += 13) {
    const y = 264 - 78 * ((x - 250) / 400) * (1 - (x - 250) / 400);
    ctx.fillStyle = '#332a1f'; ctx.fillRect(x, y - 3, 4, 16);
  }
  ctx.strokeStyle = '#958065'; ctx.lineWidth = 2;
  for (const drift of [0, 12]) {
    ctx.beginPath(); ctx.moveTo(246, 263 + drift); ctx.quadraticCurveTo(455, 222 + drift, 653, 261 + drift); ctx.stroke();
  }
  ctx.restore();
  for (const [x, y, scale] of [[549, 302, 1.15], [604, 288, .87], [397, 285, .63], [568, 163, .42]]) {
    const glow = ctx.createRadialGradient(x, y - 9, 1, x, y - 9, 48 * scale);
    glow.addColorStop(0, '#52d29c77'); glow.addColorStop(1, '#52d29c00');
    ctx.fillStyle = glow; ctx.fillRect(x - 60 * scale, y - 65 * scale, 120 * scale, 100 * scale);
    ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
    for (const [ox, oy, lean, h] of [[-14, -1, -9, 20], [-3, 2, 0, 40], [11, -4, 9, 28], [25, 3, 7, 13]]) {
      ctx.save(); ctx.translate(ox, oy);
      ctx.fillStyle = '#225b47';
      ctx.beginPath(); ctx.moveTo(-6, 0); ctx.lineTo(lean - 6, -h + 7); ctx.lineTo(lean + 2, -h);
      ctx.lineTo(lean + 8, -h + 11); ctx.lineTo(7, 2); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#6dbf91';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(lean - 2, -h + 10); ctx.lineTo(lean + 2, -h);
      ctx.lineTo(lean + 8, -h + 11); ctx.lineTo(7, 2); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
  ctx.save(); ctx.translate(469, 219); ctx.rotate(-.11);
  const oval = (x: number, y: number, rx: number, ry: number, color: string) => {
    ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
  };
  oval(0, 4, 24, 12, '#121610a8');
  for (const [x, y, rx, ry] of [[9, -12, 7, 4], [9, 12, 7, 4], [-11, -9, 5, 3], [-11, 9, 5, 3]]) oval(x, y, rx, ry, '#ab7852');
  oval(0, 0, 18, 9, '#bc8a61');
  ctx.fillStyle = '#697063'; ctx.fillRect(-11, -7, 13, 14);
  oval(17, 0, 3.4, 2.8, '#dda29c');
  ctx.fillStyle = '#171914'; ctx.fillRect(11, -5, 2.4, 2.2); ctx.fillRect(11, 3, 2.4, 2.2);
  ctx.restore();
}
