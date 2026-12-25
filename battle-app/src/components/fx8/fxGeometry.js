// 8bit風攻撃エフェクトの純粋ジオメトリヘルパー：
// 2×2 ドットグリッドスナップ・矩形ドット枠・直角階段折線・ビームドットサンプリング。
// JSX を含まず、DOM 出力は fxParts.jsx が担当する。

export const INK = "#181818";
export const DOT = 2;

// 2×2 ドットを2グリッド単位にスナップ（ピクセルグリッド整列）
export function snap(v) {
  return Math.round(v / DOT) * DOT;
}

// w×h の矩形ドット枠（2×2 ドットの集まり）を座標配列で返す
export function frameDots(x, y, w, h) {
  const dots = [];
  for (let c = 0; c < w / DOT; c++) {
    dots.push({ x: x + c * DOT, y });
    dots.push({ x: x + c * DOT, y: y + h - DOT });
  }
  for (let r = 1; r < h / DOT; r++) {
    dots.push({ x, y: y + r * DOT });
    dots.push({ x: x + w - DOT, y: y + r * DOT });
  }
  return dots;
}

// 起点→終点の直角階段折線（x 方向4 / y 方向2 のステップでジグザグ化）
export function stairPoints(x0, y0, x1, y1) {
  const pts = [[snap(x0), snap(y0)]];
  let x = pts[0][0];
  let y = pts[0][1];
  while (x !== x1 || y !== y1) {
    const dx = x1 - x;
    const dy = y1 - y;
    if (Math.abs(dx) >= Math.abs(dy)) {
      x += Math.sign(dx) * Math.min(4, Math.abs(dx));
    } else {
      y += Math.sign(dy) * Math.min(2, Math.abs(dy));
    }
    pts.push([x, y]);
  }
  return pts;
}

export function beamDots(origin, target) {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const len = Math.hypot(dx, dy) || 1;
  const n = Math.max(8, Math.round(len / 2.5));
  const px = -dy / len;
  const py = dx / len;
  const seen = new Map();
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const cx = origin.x + dx * t;
    const cy = origin.y + dy * t;
    for (const [off, core] of [[-2, false], [0, true], [2, false]]) {
      const x = snap(cx + px * off);
      const y = snap(cy + py * off);
      const key = `${x},${y}`;
      const prev = seen.get(key);
      if (!prev || (core && !prev.core)) seen.set(key, { x, y, core });
    }
  }
  return [...seen.values()];
}

export function energyDots(origin, target) {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const len = Math.hypot(dx, dy) || 1;
  const px = -dy / len;
  const py = dx / len;
  const tStops = [0.3, 0.55, 0.8];
  return tStops.map((t, i) => ({
    x: snap(origin.x + dx * t + px * 4),
    y: snap(origin.y + dy * t + py * 4),
    core: i % 2 === 0,
    delay: i * 40,
  }));
}
