// Automatische Maßstabserkennung über ein Maßband oder Lineal im Foto.
// Idee: Die Striche eines Maßbands bilden ein sehr regelmäßiges Muster. Ein schmaler
// Streifen quer über das Foto wird zu einem Helligkeitsverlauf gemittelt; die
// Fourier-Transformation (FFT) findet darin den Strichabstand in Pixeln.
// Ob dieser Abstand 1 mm oder 0,5 mm entspricht, entscheidet die Person (Kontrollbalken).
// Läuft im Browser und in Node (nur reine Rechnung, kein DOM).

const MIN_PERIOD = 3;     // kleinster Strichabstand in Pixeln, der sich noch messen lässt
const MAX_PERIOD = 120;   // größter (sehr nahe Aufnahme)

// --- FFT (Radix 2, komplex, in place) ------------------------------------------
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
const pow2 = n => { let p = 1; while (p < n) p <<= 1; return p; };

// Verlauf ohne langsame Helligkeitsänderungen (Hochpass) und mit Hann-Fenster
function prepare(prof, win = 31) {
  const n = prof.length, out = new Float64Array(n), cs = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) cs[i + 1] = cs[i] + prof[i];
  const r = win >> 1;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - r), b = Math.min(n, i + r + 1);
    out[i] = prof[i] - (cs[b] - cs[a]) / (b - a);
  }
  return out;
}

// Stärkste Periode im Verlauf: { period, score, power }
function spectrumPeak(prof, pad = 1, minP = MIN_PERIOD, maxP = MAX_PERIOD) {
  const n = prof.length;
  if (n < 8 * minP) return null;
  const N = pow2(n) * pad, re = new Float64Array(N), im = new Float64Array(N);
  const p = prepare(prof, Math.max(9, Math.min(61, Math.round(maxP / 2)) | 1));
  for (let i = 0; i < n; i++) re[i] = p[i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));
  fft(re, im);
  const k0 = Math.max(2, Math.ceil(N / maxP)), k1 = Math.min(N / 2 - 1, Math.floor(N / minP));
  if (k1 <= k0 + 4) return null;
  const pw = new Float64Array(N / 2);
  for (let k = k0 - 1; k <= k1 + 1; k++) pw[k] = re[k] * re[k] + im[k] * im[k];
  let best = k0;
  for (let k = k0; k <= k1; k++) if (pw[k] > pw[best]) best = k;
  // Rauschniveau: Mittel des Spektrums ohne die Umgebung des Gipfels
  let s = 0, c = 0; const guard = 3 * pad;
  for (let k = k0; k <= k1; k++) if (Math.abs(k - best) > guard) { s += pw[k]; c++; }
  const noise = c ? s / c : 1e-9;
  // Parabel durch die drei Werte um den Gipfel für eine genauere Frequenz
  const a = pw[best - 1], b = pw[best], d = pw[best + 1];
  const den = a - 2 * b + d, off = den ? 0.5 * (a - d) / den : 0;
  const kf = best + Math.max(-0.5, Math.min(0.5, off));
  return { period: N / kf, score: b / (noise || 1e-9), power: b, pw, N };
}

// Leistung bei einer bestimmten Periode (direkte Summe, für Teilstücke)
function powerAt(prof, period) {
  const w = 2 * Math.PI / period, p = prepare(prof, Math.max(9, Math.round(period * 3) | 1));
  let cr = 0, ci = 0;
  for (let i = 0; i < p.length; i++) { cr += p[i] * Math.cos(w * i); ci -= p[i] * Math.sin(w * i); }
  return { power: (cr * cr + ci * ci) / (p.length * p.length), phase: Math.atan2(ci, cr) };
}

// Graustufen aus RGBA, optional mit Transposition (senkrechtes Maßband → waagrecht rechnen)
function toGray(img) {
  const { width: w, height: h, data } = img, g = new Float32Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
  return g;
}

// Mittel über einen Streifen: waagrecht (Zeilen y0..y0+bh) oder senkrecht (Spalten)
function bandProfile(g, w, h, orient, c0, bh, from = 0, to = null) {
  if (orient === 'h') {
    const x1 = to ?? w, out = new Float64Array(x1 - from);
    for (let y = c0; y < Math.min(h, c0 + bh); y++) { const o = y * w; for (let x = from; x < x1; x++) out[x - from] += g[o + x]; }
    return out;
  }
  const y1 = to ?? h, out = new Float64Array(y1 - from);
  for (let y = from; y < y1; y++) { const o = y * w; let s = 0; for (let x = c0; x < Math.min(w, c0 + bh); x++) s += g[o + x]; out[y - from] = s; }
  return out;
}

// Verlauf entlang einer schrägen Linie: Achse t (x bei 'h', y bei 'v'), Mitte quer c(t) = a + b·t
function lineProfile(g, w, h, orient, a, b, bh, t0, t1) {
  const out = new Float64Array(t1 - t0), half = bh >> 1;
  for (let t = t0; t < t1; t++) {
    const c = Math.round(a + b * t); let s = 0, n = 0;
    for (let q = c - half; q <= c + half; q++) {
      if (orient === 'h') { if (q >= 0 && q < h) { s += g[q * w + t]; n++; } }
      else if (q >= 0 && q < w) { s += g[t * w + q]; n++; }
    }
    out[t - t0] = n ? s / n : 0;
  }
  return out;
}

/**
 * Sucht ein Maßband im Bild.
 * img: { width, height, data } (RGBA, z. B. ImageData). Koordinaten im Ergebnis beziehen sich auf dieses Bild.
 * Ergebnis oder null:
 *   period   Strichabstand in Pixeln (feinste gefundene Teilung, entlang des Maßbands)
 *   orient   'h' (waagrecht) oder 'v' (senkrecht)
 *   a, b     Mittellinie des Strichstreifens: quer = a + b·längs
 *   t0, t1   Bereich entlang des Maßbands, in dem Striche gefunden wurden
 *   phase    Lage der Striche: Striche bei längs = t0 + phase + k·periodAxis
 *   periodAxis  Strichabstand entlang der Bildachse (= period / cos Winkel)
 *   score    Deutlichkeit (Gipfel / Rauschen im Spektrum)
 */
export function detectRuler(img, opts = {}) {
  const { width: w, height: h } = img;
  const g = toGray(img);
  const bh = Math.max(8, Math.round(Math.min(w, h) / 110));
  // Suche in Teilstücken: ein schräg liegendes oder kurzes Maßband füllt nie die ganze Bildbreite
  const SEG = 512, STEP = 256;
  let best = null;
  for (const orient of ['h', 'v']) {
    const across = orient === 'h' ? h : w, along = orient === 'h' ? w : h;
    const starts = []; for (let t = 0; t + SEG <= along; t += STEP) starts.push(t);
    if (!starts.length) starts.push(0);
    for (let c0 = 0; c0 + bh <= across; c0 += bh >> 1) {
      for (const t of starts) {
        const pk = spectrumPeak(bandProfile(g, w, h, orient, c0, bh, t, Math.min(along, t + SEG)));
        if (pk && (!best || pk.score > best.score)) best = { orient, c0, t, score: pk.score, period: pk.period };
      }
    }
  }
  if (!best || best.score < (opts.minScore ?? 300) || best.period > 40) return null;
  const { orient } = best, along = orient === 'h' ? w : h, across = orient === 'h' ? h : w;
  let P = best.period;
  const segEnd = t => Math.min(along, t + SEG);

  // Feinere Teilung? (z. B. 0,5-mm-Striche zwischen längeren mm-Strichen)
  const pk = spectrumPeak(bandProfile(g, w, h, orient, best.c0, bh, best.t, segEnd(best.t)), 4);
  if (pk) {
    P = pk.period;
    for (let i = 0; i < 2; i++) {
      const half = P / 2; if (half < MIN_PERIOD) break;
      const kh = Math.round(pk.N / half);
      let ph = 0; for (let k = kh - 4; k <= kh + 4; k++) if (pk.pw[k] > ph) ph = pk.pw[k];
      if (ph > 0.25 * pk.power) P = half; else break;
    }
  }

  // Dem Band Stück für Stück folgen (erlaubt bis ca. 12 % Schräglage)
  const bestAt = (t, cCenter, radius) => {
    let bp = 0, bc = null;
    for (let c = Math.max(0, Math.round(cCenter - radius - bh / 2)); c + bh <= Math.min(across, cCenter + radius + bh / 2); c += Math.max(2, bh >> 2)) {
      const prof = bandProfile(g, w, h, orient, c, bh, t, segEnd(t));
      // kleine Abweichungen des Strichabstands zulassen (Perspektive, Messfehler im ersten Stück)
      let power = 0; for (let e = -0.03; e <= 0.0301; e += 0.005) power = Math.max(power, powerAt(prof, P * (1 + e)).power);
      if (power > bp) { bp = power; bc = c + bh / 2; }
    }
    return { p: bp, c: bc };
  };
  const first = bestAt(best.t, best.c0 + bh / 2, bh);
  const p0 = first.p, pts = [{ t: best.t + SEG / 2, c: first.c, p: first.p }];
  for (const dir of [1, -1]) {
    let c = first.c, miss = 0;
    for (let t = best.t + dir * STEP; t >= 0 && t + SEG / 2 < along; t += dir * STEP) {
      const r = bestAt(t, c, STEP * 0.12 + bh);
      if (r.c === null || r.p < 0.04 * p0) { if (++miss >= 3) break; continue; }
      miss = 0; c = r.c; pts.push({ t: Math.min(along, t + SEG / 2), c: r.c, p: r.p });
    }
  }
  const cMid = first.c;
  const good = pts;
  let a = cMid, b = 0;
  if (good.length >= 2) {
    // gewichtete Ausgleichsgerade, danach Ausreißer verwerfen und nochmals
    const fit = (arr) => {
      let sw = 0, st = 0, sc = 0, stt = 0, stc = 0;
      for (const p of arr) { const q = p.p; sw += q; st += q * p.t; sc += q * p.c; stt += q * p.t * p.t; stc += q * p.t * p.c; }
      const den = sw * stt - st * st; const bb = den ? (sw * stc - st * sc) / den : 0;
      return [(sc - bb * st) / sw, bb];
    };
    [a, b] = fit(good);
    const ok = good.filter(p => Math.abs(p.c - (a + b * p.t)) < 1.5 * bh);
    if (ok.length >= 2) [a, b] = fit(ok);
    if (Math.abs(b) > 0.2) { a = cMid; b = 0; }
  }
  const seg = SEG;
  const tr = [Math.max(0, Math.min(...good.map(p => p.t)) - seg / 2), Math.min(along, Math.max(...good.map(p => p.t)) + seg / 2)];
  const t0 = Math.round(tr[0]), t1 = Math.round(tr[1]);

  // Genaue Messung entlang der schrägen Linie
  const prof = lineProfile(g, w, h, orient, a, b, bh, t0, t1);
  const fine = spectrumPeak(prof, 8, Math.max(MIN_PERIOD, P * 0.8), Math.min(MAX_PERIOD * 1.2, P * 1.25));
  const periodAxis = fine ? fine.period : P;
  const { phase } = powerAt(prof, periodAxis);
  // dunkle Striche = Minimum der Kosinuswelle
  let ph = ((Math.PI - phase) / (2 * Math.PI)) * periodAxis;
  ph = ((ph % periodAxis) + periodAxis) % periodAxis;
  const cos = 1 / Math.sqrt(1 + b * b);

  // Ausdehnung des Maßbands quer zur Linie (für den Ausschluss aus der Zählung)
  const ext = rulerExtent(g, w, h, orient, a, b, t0, t1, periodAxis);
  // Plausibilität: viele Striche hintereinander, und das Band hebt sich von der Windel ab
  if ((t1 - t0) / periodAxis < 30 || ext.minus + ext.plus < 3 * periodAxis) return null;

  return { orient, a, b, t0, t1, period: periodAxis * cos, periodAxis, phase: ph, score: Math.round(best.score), bandPx: bh, extent: ext, width: w, height: h };
}

// Wie weit reicht das Maßband quer zur Strichlinie? Gesucht werden seine beiden Längskanten:
// Helligkeitsverlauf quer zur Linie, gemittelt über die ganze Länge (Gemüll mittelt sich weg).
// Das Band ist dunkler als die Windel: an der einen Kante fällt die Helligkeit, an der anderen steigt sie.
function rulerExtent(g, w, h, orient, a, b, t0, t1, P) {
  const across = orient === 'h' ? h : w;
  const R = Math.round(Math.min(90 * P, across / 3));
  const n = 2 * R + 1, prof = new Float64Array(n), cnt = new Float64Array(n);
  const stepT = Math.max(1, Math.round((t1 - t0) / 800));
  for (let t = Math.round(t0); t < t1; t += stepT) {
    const c0 = a + b * t;
    for (let i = 0; i < n; i++) {
      const c = Math.round(c0 + i - R);
      if (c < 0 || c >= across) continue;
      prof[i] += orient === 'h' ? g[c * w + t] : g[t * w + c]; cnt[i]++;
    }
  }
  for (let i = 0; i < n; i++) prof[i] = cnt[i] ? prof[i] / cnt[i] : NaN;
  // Ableitung über ±2 Pixel
  const D = new Float64Array(n);
  for (let i = 2; i < n - 2; i++) D[i] = Number.isFinite(prof[i + 2]) && Number.isFinite(prof[i - 2]) ? prof[i + 2] - prof[i - 2] : 0;
  const minW = Math.round(6 * P), maxW = Math.round(90 * P), tol = Math.round(2 * P);
  let best = null;
  for (let i = 2; i <= R + tol && i < n - 2; i++) {
    if (D[i] >= 0) continue;
    for (let j = Math.max(i + minW, R - tol); j <= Math.min(n - 3, i + maxW); j++) {
      if (D[j] <= 0) continue;
      const sc = Math.min(-D[i], D[j]); // beide Kanten sollen deutlich sein
      if (!best || sc > best.sc) best = { i, j, sc };
    }
  }
  if (!best || best.sc < 6) return { minus: 0, plus: 0 }; // keine klaren Kanten: vermutlich kein Maßband
  return { minus: R - best.i, plus: best.j - R };
}

// Polygon (4 Punkte, Bildkoordinaten) um das Maßband, zum Ausschluss aus der Kandidatensuche.
// margin in Pixeln zusätzlich auf beiden Seiten.
export function rulerPolygon(r, margin = 0) {
  const lo = -(r.extent.minus + margin), hi = r.extent.plus + margin;
  const pt = (t, d) => r.orient === 'h' ? [t, r.a + r.b * t + d] : [r.a + r.b * t + d, t];
  const L = r.orient === 'h' ? r.width : r.height;
  return [pt(0, lo), pt(L, lo), pt(L, hi), pt(0, hi)];
}

// Strichpositionen für einen Kontrollbalken: n Striche ab einem Strich nahe start (Anteil 0..1)
export function rulerTicks(r, stepPx, count, start = 0.25) {
  const t = r.t0 + (r.t1 - r.t0) * start;
  const k = Math.round((t - r.t0 - r.phase) / r.periodAxis);
  const tStart = r.t0 + r.phase + k * r.periodAxis, axisStep = stepPx / r.period * r.periodAxis;
  const out = [];
  for (let i = 0; i <= count; i++) {
    const tt = tStart + i * axisStep, c = r.a + r.b * tt;
    out.push(r.orient === 'h' ? [tt, c] : [c, tt]);
  }
  return out;
}

export function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
