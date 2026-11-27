const GLYPHS: Record<string, number[][]> = {
  move: [[3, 3, 8, 16, 10, 10, 16, 8, 3, 3], [10, 10, 15, 15]],
  dig: [[5, 4, 15, 14], [9, 4, 13, 4, 17, 8, 17, 12], [3, 17, 8, 17]],
  gather: [[10, 2, 16, 9, 10, 17, 4, 9, 10, 2], [4, 9, 16, 9], [10, 2, 8, 9, 10, 17]],
  attack: [[7, 4, 13, 4, 16, 7, 16, 13, 13, 16, 7, 16, 4, 13, 4, 7, 7, 4], [10, 2, 10, 7], [10, 13, 10, 18], [2, 10, 7, 10], [13, 10, 18, 10]],
  ground: [[2, 15, 18, 15], [5, 18, 15, 18], [5, 5, 10, 11, 15, 5], [10, 2, 10, 11]],
  advance: [[3, 4, 9, 10, 3, 16], [10, 4, 16, 10, 10, 16]],
  charge: [[4, 7, 14, 7, 14, 17, 4, 17, 4, 7], [8, 7, 8, 17], [12, 7, 12, 17], [10, 7, 11, 3, 14, 3], [16, 5, 18, 7]],
  rally: [[4, 3, 4, 18], [4, 3, 16, 6, 4, 10], [16, 6, 16, 11], [12, 15, 18, 15], [15, 12, 18, 15, 15, 18]],
  stop: [[5, 5, 15, 5, 15, 15, 5, 15, 5, 5]],
  build: [[3, 17, 17, 17], [6, 17, 6, 6, 4, 6, 7, 3, 14, 7, 3, 7], [13, 7, 13, 12, 17, 12, 17, 8], [6, 10, 11, 17]],
  back: [[9, 4, 3, 10, 9, 16], [3, 10, 16, 10]],
  cancel: [[5, 5, 15, 15], [15, 5, 5, 15]],
  empty: [[7, 3, 3, 3, 3, 7], [13, 3, 17, 3, 17, 7], [17, 13, 17, 17, 13, 17], [7, 17, 3, 17, 3, 13], [8, 10, 12, 10]],
};

export function hudIcon(kind: string): HTMLCanvasElement {
  const sprite = document.createElement('canvas');
  sprite.className = 'hud-icon';
  sprite.width = sprite.height = 32;
  sprite.setAttribute('aria-hidden', 'true');
  const ctx = sprite.getContext('2d');
  if (!ctx) return sprite;
  const glyph = GLYPHS[kind];
  if (glyph) {
    sprite.classList.add('glyph');
    ctx.scale(1.6, 1.6);
    ctx.lineWidth = 1.45;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = kind === 'empty' ? '#82948f' : kind === 'cancel' ? '#ecae91' : '#e0c08b';
    ctx.beginPath();
    for (const [x, y, ...points] of glyph) {
      ctx.moveTo(x, y);
      for (let i = 0; i < points.length; i += 2) ctx.lineTo(points[i], points[i + 1]);
    }
    ctx.stroke();
    return sprite;
  }

  sprite.classList.add('sprite');
  const rect = (color: string, x: number, y: number, width: number, height: number) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, width, height);
  };
  if (kind === 'rifle' || kind === 'digger' || kind === 'sapper') {
    rect('#0c100e', 4, 23, 25, 3);
    rect('#56392d', 4, 15, 17, 8);
    rect('#8b563b', 6, 12, 15, 12);
    rect('#bb8056', 8, 11, 13, 7);
    rect('#e4a36e', 17, 10, 7, 12);
    rect('#d48b62', 21, 12, 5, 9);
    rect('#b46f5b', 24, 15, 5, 5);
    rect('#efaaa3', 27, 15, 3, 2);
    rect('#e8bb9e', 19, 8, 3, 3);
    rect('#3a2624', 23, 13, 2, 2);
    rect('#b96655', 20, 22, 4, 3);
    rect('#eac9a5', 23, 23, 3, 1);
    rect('#a76e50', 8, 23, 4, 2);
    if (kind === 'rifle') {
      rect('#53684d', 10, 11, 4, 10);
      rect('#c1a874', 11, 13, 2, 5);
      rect('#3d4946', 16, 22, 13, 3);
      rect('#8a9d8e', 21, 22, 9, 1);
    } else if (kind === 'sapper') {
      rect('#70352d', 8, 9, 8, 10);
      rect('#d16c54', 9, 9, 6, 2);
      rect('#d6ad65', 12, 9, 2, 10);
    } else {
      rect('#425f4a', 6, 10, 9, 10);
      rect('#759576', 6, 10, 8, 2);
      rect('#a7cc94', 8, 10, 3, 3);
      rect('#f3c579', 22, 9, 3, 2);
    }
  } else if (kind === 'light' || kind === 'shell' || kind === 'explosive') {
    const shell = kind === 'shell';
    const explosive = kind === 'explosive';
    for (const x of shell ? [9, 18] : [7, 14, 21]) {
      rect(explosive ? '#aa5140' : '#af7d42', x, 12, shell ? 6 : 4, 13);
      rect(explosive ? '#daa777' : '#efc174', x + 1, 8, shell ? 4 : 2, 5);
      rect('#e0d2a3', x, 23, shell ? 6 : 4, 2);
    }
  } else {
    rect('#0d130f', 3, 24, 26, 3);
    rect('#465f56', 4, 13, 24, 12);
    rect('#90a997', 5, 12, 22, 3);
    rect('#60796f', 6, 16, 20, 2);
    rect('#2d423b', 8, 21, 16, 4);
    if (kind === 'cannon') {
      rect('#192825', 7, 13, 13, 9);
      rect('#748988', 9, 10, 11, 9);
      rect('#aebbaa', 16, 11, 14, 4);
      rect('#465651', 25, 15, 4, 2);
    } else if (kind === 'steel_wall') {
      for (let x = 7; x < 27; x += 5) rect('#253831', x, 16, 2, 8);
      rect('#abbaac', 5, 12, 22, 1);
    } else {
      rect('#172624', 11, 17, 10, 8);
      rect(kind === 'workshop' ? '#eec17a' : '#a3dcb4', 13, 18, 6, 2);
      if (kind === 'hq') {
        rect('#9eb09f', 14, 7, 2, 6);
        rect('#a3dcb4', 16, 6, 5, 3);
      }
      if (kind === 'barracks') rect('#b88565', 7, 10, 7, 2);
      if (kind === 'workshop') rect('#a48e72', 22, 8, 3, 5);
    }
  }
  return sprite;
}
