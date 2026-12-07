/** Canvas roulette wheel. Spins when the server announces a spin and lands on the server's number. */
import { WHEEL_ORDER, colorOf } from '../../../shared/src/roulette.js';
import type { RlTableView } from '../../../shared/src/protocol.js';
import { LEAGUE } from '../../../shared/src/config.js';

const POCKET = (Math.PI * 2) / WHEEL_ORDER.length;

export class RouletteWheel {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private angle = 0;
  private ball = 0;
  private spin: { id: number; start: number; from: number; to: number; ballFrom: number; dur: number } | null = null;
  private lastSpinId = -1;
  private idle = true;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = 440;
    this.canvas.height = 440;
    this.canvas.setAttribute('role', 'img');
    this.canvas.setAttribute('aria-label', 'Roulette wheel');
    this.ctx = this.canvas.getContext('2d')!;
    this.draw();
  }

  update(st: RlTableView): void {
    if (st.phase === 'spinning' && st.result != null && st.spin !== this.lastSpinId) {
      this.lastSpinId = st.spin;
      // Rotate so the result pocket finishes under the pointer at the top (-π/2).
      const idx = WHEEL_ORDER.indexOf(st.result);
      const target = -Math.PI / 2 - (idx + 0.5) * POCKET;
      const base = this.angle - (this.angle % (Math.PI * 2));
      let to = base + Math.PI * 2 * 5 + (((target - base) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      if (to - this.angle < Math.PI * 8) to += Math.PI * 2;
      const dur = Math.max(2500, (st.msLeft ?? LEAGUE.timers.rouletteSpinMs) - 600);
      this.spin = { id: st.spin, start: performance.now(), from: this.angle, to, ballFrom: this.ball, dur };
      this.idle = false;
      this.canvas.setAttribute('aria-label', 'Roulette wheel spinning');
    } else if (st.phase === 'result' && st.result != null) {
      this.canvas.setAttribute('aria-label', `Roulette wheel stopped on ${st.result} ${colorOf(st.result)}`);
    } else if (st.phase === 'betting') {
      this.idle = true;
    }
  }

  frame(): void {
    const now = performance.now();
    if (this.spin) {
      const t = Math.min(1, (now - this.spin.start) / this.spin.dur);
      const e = 1 - Math.pow(1 - t, 3);
      this.angle = this.spin.from + (this.spin.to - this.spin.from) * e;
      // Ball runs the other way, settling on the pointer (top) as the wheel stops.
      this.ball = -Math.PI / 2 + (1 - e) * Math.PI * 14;
      if (t >= 1) this.spin = null;
    } else if (this.idle) {
      this.angle += 0.002;
    }
    this.draw();
  }

  private draw(): void {
    const c = this.ctx, W = this.canvas.width, cx = W / 2, cy = W / 2, R = W / 2 - 8;
    c.clearRect(0, 0, W, W);
    // Rim
    const rim = c.createRadialGradient(cx, cy, R * 0.7, cx, cy, R);
    rim.addColorStop(0, '#2a1d0c');
    rim.addColorStop(1, '#0b0b0d');
    c.fillStyle = rim;
    c.beginPath();
    c.arc(cx, cy, R, 0, Math.PI * 2);
    c.fill();
    c.lineWidth = 6;
    c.strokeStyle = '#b08a3e';
    c.stroke();
    // Pockets
    const ro = R * 0.86, ri = R * 0.6;
    for (let i = 0; i < WHEEL_ORDER.length; i++) {
      const n = WHEEL_ORDER[i];
      const a0 = this.angle + i * POCKET, a1 = a0 + POCKET;
      c.beginPath();
      c.arc(cx, cy, ro, a0, a1);
      c.arc(cx, cy, ri, a1, a0, true);
      c.closePath();
      const col = colorOf(n);
      c.fillStyle = col === 'red' ? '#b3132b' : col === 'green' ? '#0d6b3d' : '#121418';
      c.fill();
      c.strokeStyle = '#c9a75a';
      c.lineWidth = 1;
      c.stroke();
      const mid = a0 + POCKET / 2;
      c.save();
      c.translate(cx + Math.cos(mid) * (ro - 16), cy + Math.sin(mid) * (ro - 16));
      c.rotate(mid + Math.PI / 2);
      c.fillStyle = '#fff';
      c.font = 'bold 15px Saira, sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(String(n), 0, 0);
      c.restore();
    }
    // Hub with the GL mark
    const hub = c.createRadialGradient(cx - 10, cy - 10, 4, cx, cy, ri);
    hub.addColorStop(0, '#3a3f4b');
    hub.addColorStop(1, '#0d0f13');
    c.fillStyle = hub;
    c.beginPath();
    c.arc(cx, cy, ri - 2, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#e9edf3';
    c.font = 'italic 34px "Russo One", sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('GL', cx, cy + 2);
    // Pointer
    c.fillStyle = '#e9edf3';
    c.beginPath();
    c.moveTo(cx - 10, 2);
    c.lineTo(cx + 10, 2);
    c.lineTo(cx, 24);
    c.closePath();
    c.fill();
    // Ball
    if (!this.idle || this.spin) {
      const br = this.spin ? R * 0.93 - (1 - Math.min(1, (performance.now() - this.spin.start) / this.spin.dur)) * 0 : ro - 6;
      const bx = cx + Math.cos(this.ball) * (this.spin ? br : ro - 30), by = cy + Math.sin(this.ball) * (this.spin ? br : ro - 30);
      c.fillStyle = '#fafafa';
      c.beginPath();
      c.arc(bx, by, 8, 0, Math.PI * 2);
      c.fill();
    }
  }
}
