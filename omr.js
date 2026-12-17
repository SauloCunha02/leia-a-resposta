/* Leitor óptico do CARTÃO-RESPOSTA (Avaliação Global Técnica).
 * Coordenadas em pontos do PDF (A4 = 595 x 842). Funciona no navegador e no Node (para testes).
 */
(function (root) {
  'use strict';

  // ---------- Geometria do cartão (medida no PDF) ----------
  var MARK = 17.25; // lado do quadrado preto
  var CORNERS = [ // centros: TL, TR, BR, BL
    [59.625, 217.875], [535.875, 217.875], [535.875, 472.875], [59.625, 472.875]
  ];
  var ORIENT = [127.875, 217.875]; // quadrado extra ao lado do canto superior esquerdo
  var BUBBLE_R = 6;
  var ROW_Y = [309.37, 324.37, 339.37, 354.37, 369.74, 384.74, 399.74, 414.74, 429.74, 444.74];
  var COL_X = [
    [107.62, 125.62, 142.87, 160.5, 178.12],
    [263.62, 281.24, 298.87, 316.49, 334.12],
    [419.62, 437.24, 454.87, 472.49, 490.11]
  ];
  var NUM_Y = 264.37;
  var DEZ_X = [127.87, 144.75, 161.62, 178.87, 195.75];
  var UNI_X = [241.12, 258.0, 274.87, 292.12, 308.99, 325.87, 343.12, 359.99, 377.24, 394.12];
  var LETTERS = 'ABCDE';

  function questionBubbles(q) { // q = 1..30
    var col = Math.floor((q - 1) / 10), row = (q - 1) % 10;
    return COL_X[col].map(function (x) { return [x, ROW_Y[row]]; });
  }

  // ---------- Álgebra: homografia ----------
  function solve(A, b) { // eliminação gaussiana com pivô
    var n = b.length, i, j, k;
    for (i = 0; i < n; i++) {
      var p = i;
      for (k = i + 1; k < n; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k;
      var t = A[i]; A[i] = A[p]; A[p] = t; t = b[i]; b[i] = b[p]; b[p] = t;
      if (Math.abs(A[i][i]) < 1e-12) return null;
      for (k = i + 1; k < n; k++) {
        var f = A[k][i] / A[i][i];
        for (j = i; j < n; j++) A[k][j] -= f * A[i][j];
        b[k] -= f * b[i];
      }
    }
    var x = new Array(n);
    for (i = n - 1; i >= 0; i--) {
      var s = b[i];
      for (j = i + 1; j < n; j++) s -= A[i][j] * x[j];
      x[i] = s / A[i][i];
    }
    return x;
  }
  function homography(src, dst) {
    var A = [], b = [];
    for (var i = 0; i < 4; i++) {
      var x = src[i][0], y = src[i][1], u = dst[i][0], v = dst[i][1];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    var h = solve(A, b);
    if (!h) return null;
    h.push(1);
    return h;
  }
  function project(H, x, y) {
    var w = H[6] * x + H[7] * y + H[8];
    return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w];
  }

  // ---------- Imagem ----------
  // "Cinza" = menor canal (caneta azul fica escura, papel fica claro)
  function toGray(img) {
    var d = img.data, n = img.width * img.height, g = new Uint8Array(n);
    for (var i = 0, j = 0; i < n; i++, j += 4) {
      var r = d[j], gg = d[j + 1], b = d[j + 2];
      var m = r < gg ? r : gg; if (b < m) m = b;
      // mistura com luminância para reduzir ruído
      g[i] = (m * 0.6 + (0.299 * r + 0.587 * gg + 0.114 * b) * 0.4) | 0;
    }
    return { g: g, w: img.width, h: img.height };
  }

  function threshold(G) { // Bradley (média local via imagem integral)
    var w = G.w, h = G.h, g = G.g;
    var I = new Float64Array((w + 1) * (h + 1));
    for (var y = 0; y < h; y++) {
      var s = 0;
      for (var x = 0; x < w; x++) {
        s += g[y * w + x];
        I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + s;
      }
    }
    var S = Math.max(31, Math.round(Math.max(w, h) / 9)), r = S >> 1;
    var out = new Uint8Array(w * h);
    for (y = 0; y < h; y++) {
      var y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1);
      for (x = 0; x < w; x++) {
        var x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1);
        var cnt = (x1 - x0) * (y1 - y0);
        var sum = I[y1 * (w + 1) + x1] - I[y0 * (w + 1) + x1] - I[y1 * (w + 1) + x0] + I[y0 * (w + 1) + x0];
        if (g[y * w + x] * cnt < sum * 0.72 && g[y * w + x] < 150) out[y * w + x] = 1;
      }
    }
    return out;
  }

  function blobs(bin, w, h) { // componentes conexos (4-vizinhança)
    var lab = new Int32Array(w * h), stack = new Int32Array(w * h), list = [], id = 0;
    for (var start = 0; start < w * h; start++) {
      if (!bin[start] || lab[start]) continue;
      id++;
      var sp = 0; stack[sp++] = start; lab[start] = id;
      var area = 0, sx = 0, sy = 0, minx = w, miny = h, maxx = 0, maxy = 0;
      while (sp) {
        var p = stack[--sp], x = p % w, y = (p / w) | 0;
        area++; sx += x; sy += y;
        if (x < minx) minx = x; if (x > maxx) maxx = x;
        if (y < miny) miny = y; if (y > maxy) maxy = y;
        if (x > 0 && bin[p - 1] && !lab[p - 1]) { lab[p - 1] = id; stack[sp++] = p - 1; }
        if (x < w - 1 && bin[p + 1] && !lab[p + 1]) { lab[p + 1] = id; stack[sp++] = p + 1; }
        if (y > 0 && bin[p - w] && !lab[p - w]) { lab[p - w] = id; stack[sp++] = p - w; }
        if (y < h - 1 && bin[p + w] && !lab[p + w]) { lab[p + w] = id; stack[sp++] = p + w; }
      }
      var bw = maxx - minx + 1, bh = maxy - miny + 1;
      if (area < 30 || bw < 6 || bh < 6) continue;
      var asp = bw / bh;
      if (asp < 0.45 || asp > 2.2) continue;
      var fill = area / (bw * bh);
      if (fill < 0.5) continue;
      list.push({ x: sx / area, y: sy / area, area: area, w: bw, h: bh, fill: fill });
    }
    return list;
  }

  function orderQuad(pts) { // ordena no sentido horário a partir do ângulo
    var cx = 0, cy = 0;
    pts.forEach(function (p) { cx += p.x; cy += p.y; });
    cx /= 4; cy /= 4;
    return pts.slice().sort(function (a, b) {
      return Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx);
    });
  }
  function convex(q) {
    var sign = 0;
    for (var i = 0; i < 4; i++) {
      var a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
      var cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
      if (Math.abs(cr) < 1e-6) return false;
      var s = cr > 0 ? 1 : -1;
      if (!sign) sign = s; else if (s !== sign) return false;
    }
    return true;
  }

  // Encontra os 4 cantos + marcador de orientação
  function findSheet(cands) {
    cands = cands.slice().sort(function (a, b) { return b.area - a.area; }).slice(0, 14);
    var n = cands.length, best = null;
    var markArea = MARK * MARK;
    for (var a = 0; a < n; a++) for (var b = a + 1; b < n; b++)
      for (var c = b + 1; c < n; c++) for (var d = c + 1; d < n; d++) {
        var four = [cands[a], cands[b], cands[c], cands[d]];
        var amin = Math.min(four[0].area, four[1].area, four[2].area, four[3].area);
        var amax = Math.max(four[0].area, four[1].area, four[2].area, four[3].area);
        if (amax > amin * 3.2) continue;
        var q = orderQuad(four);
        if (!convex(q)) continue;
        for (var rot = 0; rot < 4; rot++) {
          var dst = [], k;
          for (k = 0; k < 4; k++) { var p = q[(rot + k) % 4]; dst.push([p.x, p.y]); }
          // tenta as duas orientações de varredura (normal e espelhada)
          for (var mir = 0; mir < 2; mir++) {
            var dd = mir ? [dst[0], dst[3], dst[2], dst[1]] : dst;
            var H = homography(CORNERS, dd);
            if (!H) continue;
            // escala local: área esperada do marcador
            var o = project(H, ORIENT[0], ORIENT[1]);
            var e1 = project(H, ORIENT[0] - MARK / 2, ORIENT[1] - MARK / 2);
            var e2 = project(H, ORIENT[0] + MARK / 2, ORIENT[1] + MARK / 2);
            var diag = Math.hypot(e2[0] - e1[0], e2[1] - e1[1]);
            var expA = diag * diag / 2;
            var hit = null;
            for (k = 0; k < cands.length; k++) {
              var cc = cands[k];
              if (four.indexOf(cc) >= 0) continue;
              if (Math.hypot(cc.x - o[0], cc.y - o[1]) < diag * 0.45 && cc.area > expA * 0.4 && cc.area < expA * 2.2) { hit = cc; break; }
            }
            if (!hit) continue;
            // cantos devem ter área parecida com a esperada
            var err = 0;
            for (k = 0; k < 4; k++) {
              var ca = project(H, CORNERS[k][0] - MARK / 2, CORNERS[k][1] - MARK / 2);
              var cb = project(H, CORNERS[k][0] + MARK / 2, CORNERS[k][1] + MARK / 2);
              var dg = Math.hypot(cb[0] - ca[0], cb[1] - ca[1]);
              var ea = dg * dg / 2;
              var p2 = q[(rot + (mir ? (4 - k) % 4 : k)) % 4];
              var ratio = p2.area / ea;
              if (ratio < 0.35 || ratio > 2.5) { err = 1e9; break; }
              err += Math.abs(Math.log(ratio));
            }
            if (err > 1e8) continue;
            err += Math.abs(Math.log(hit.area / expA));
            if (!best || err < best.err) best = { err: err, H: H, corners: dd, orient: hit };
          }
        }
      }
    return best;
  }

  // ---------- Amostragem das bolhas ----------
  function sampleAt(G, H, cx, cy, rad) {
    var sum = 0, cnt = 0, g = G.g, w = G.w, h = G.h;
    for (var dy = -rad; dy <= rad + 1e-9; dy += rad / 3) {
      for (var dx = -rad; dx <= rad + 1e-9; dx += rad / 3) {
        if (dx * dx + dy * dy > rad * rad * 1.01) continue;
        var p = project(H, cx + dx, cy + dy);
        var x = p[0], y = p[1];
        if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return -1;
        var x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * w + x0;
        var v = g[i] * (1 - fx) * (1 - fy) + g[i + 1] * fx * (1 - fy) + g[i + w] * (1 - fx) * fy + g[i + w + 1] * fx * fy;
        sum += v; cnt++;
      }
    }
    return sum / cnt;
  }

  function median(arr) {
    var a = arr.slice().sort(function (x, y) { return x - y; });
    return a[a.length >> 1];
  }

  var T_MIN = 0.16;    // escurecimento mínimo para contar como marca (caneta fraca/preenchimento parcial)

  function pick(vals) { // vals = frações de preenchimento (0 = papel, 1 = preto do marcador)
    var idx = vals.map(function (v, i) { return i; }).sort(function (a, b) { return vals[b] - vals[a]; });
    var m1 = vals[idx[0]], m2 = vals[idx[1]];
    if (m1 < T_MIN) return { ans: null, status: 'branco' };
    // segunda bolha também bem marcada -> mais de uma marcação (anula, regra da prova)
    if (m2 >= T_MIN && m2 >= m1 * 0.6) return { ans: null, status: 'multipla', marks: [idx[0], idx[1]] };
    if (m1 - m2 < 0.10) return { ans: null, status: 'branco' };
    return { ans: idx[0], status: 'ok' };
  }

  function readSheet(img, nQuestions) {
    var G = toGray(img);
    var bin = threshold(G);
    var cands = blobs(bin, G.w, G.h);
    var sheet = findSheet(cands);
    if (!sheet) return { found: false, candidates: cands.length };
    var H = sheet.H;
    // referência de preto: interior dos marcadores
    var blacks = CORNERS.concat([ORIENT]).map(function (c) { return sampleAt(G, H, c[0], c[1], MARK * 0.3); });
    if (blacks.some(function (v) { return v < 0; })) return { found: false, outOfFrame: true };
    var black = median(blacks);
    var rIn = BUBBLE_R * 0.62;
    var raw = [], all = [];
    var q, k;
    for (q = 1; q <= 30; q++) {
      var row = questionBubbles(q).map(function (c) { return sampleAt(G, H, c[0], c[1], rIn); });
      raw.push(row); all = all.concat(row);
    }
    var dez = DEZ_X.map(function (x) { return sampleAt(G, H, x, NUM_Y, rIn); });
    var uni = UNI_X.map(function (x) { return sampleAt(G, H, x, NUM_Y, rIn); });
    all = all.concat(dez, uni);
    if (all.some(function (v) { return v < 0; })) return { found: false, outOfFrame: true, corners: sheet.corners };
    // papel: percentil alto das bolhas (a maioria está vazia)
    var sorted = all.slice().sort(function (a, b) { return a - b; });
    var paper = sorted[Math.floor(sorted.length * 0.75)];
    // referência de papel LOCAL (mediana da própria linha) para aguentar luz desigual
    var fracRow = function (vals) {
      var loc = median(vals), ref = Math.max(loc, Math.min(paper, loc + 12));
      var span = Math.max(25, ref - black);
      return vals.map(function (v) { return Math.max(0, Math.min(1, (ref - v) / span)); });
    };

    var answers = [], fills = [];
    for (q = 0; q < nQuestions; q++) {
      var f = fracRow(raw[q]); fills.push(f);
      var r = pick(f);
      answers.push({ q: q + 1, letter: r.ans === null ? null : LETTERS[r.ans], status: r.status });
    }
    var fd = fracRow(dez), fu = fracRow(uni);
    var pd = pick(fd), pu = pick(fu);
    var numero = (pd.status === 'ok' && pu.status === 'ok') ? (pd.ans * 10 + pu.ans) : null;
    return {
      found: true, H: H, corners: sheet.corners, answers: answers, fills: fills,
      numero: numero, numeroStatus: { dezena: pd.status, unidade: pu.status },
      paper: paper, black: black
    };
  }

  var OMR = {
    readSheet: readSheet, project: project, questionBubbles: questionBubbles,
    geometry: { CORNERS: CORNERS, ORIENT: ORIENT, MARK: MARK, NUM_Y: NUM_Y, DEZ_X: DEZ_X, UNI_X: UNI_X, BUBBLE_R: BUBBLE_R }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = OMR;
  else root.OMR = OMR;
})(this);
