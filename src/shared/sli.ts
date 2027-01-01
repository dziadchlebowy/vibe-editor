/** Pas profilu splinu: odcinek przekroju między dwoma punktami profilu, z teksturą i mapowaniem współrzędnych tekstury. */
export interface SliBand {
  /** Boczne położenia krawędzi pasa (m od osi, w prawo +) — bez uwzględnienia odbicia splinu. */
  x0: number;
  x1: number;
  /** Współrzędne tekstury (U) na krawędziach pasa. */
  u0: number;
  u1: number;
  /** Wysokość krawędzi pasa nad osią splinu (m) — druga liczba punktu profilu; wyższe pasy są rysowane na wierzchu. */
  y0: number;
  y1: number;
  /** Indeks tekstury na liście `textures`. */
  tex: number;
  /** Współrzędna V tekstury na metr długości splinu (znak = kierunek); odwrotność długości powtórzenia tekstury. */
  vs: number;
}

export interface SliProfile {
  textures: string[];
  /** [matl_alpha] dla każdej tekstury: 0 = nieprzezroczysta, 1 = wycinana (1 bit), 2 = płynne mieszanie. */
  alpha: number[];
  bands: SliBand[];
  /** Plik zawiera znacznik [onlyeditor]: spline jest pomocniczy, widoczny tylko w edytorze. */
  onlyEditor: boolean;
}

/** Wysokość pasa nad ziemią do kolejności rysowania: średnia wysokość osi splinu (początek + dz/2) plus średnia wysokość krawędzi pasa. */
export const bandZ = (splineZ: number, splineDz: number, band: Pick<SliBand, 'y0' | 'y1'>): number => splineZ + splineDz / 2 + (band.y0 + band.y1) / 2;

/** Domyślne powtórzenie tekstury, gdy .sli nie podaje skali V: co 10 m. */
export const DEFAULT_VS = 0.1;

/**
 * Parsuje profil .sli: lista tekstur ([texture] i nazwa pliku w następnej linijce), profile ([profile] z indeksem tekstury)
 * i ich punkty ([profilepnt]: x, wysokość, U, opcjonalnie skala V). Pas powstaje między kolejnymi punktami profilu;
 * skala V profilu to czwarta liczba jego pierwszego punktu (w próbkach 0,167 = powtórzenie co 6 m, 0,1 = co 10 m).
 */
export function parseSliProfile(text: string): SliProfile {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const textures: string[] = [];
  const alpha: number[] = [];
  const profiles: { tex: number; pts: { x: number; y: number; u: number; v: number | null }[] }[] = [];
  let onlyEditor = false;
  let cur: (typeof profiles)[number] | null = null;
  const num = (s: string): number => Number(s.replace(',', '.'));
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].toLowerCase();
    if (!m.startsWith('[')) continue;
    if (m === '[onlyeditor]') {
      onlyEditor = true;
    } else if (m === '[texture]') {
      let j = i + 1;
      while (j < lines.length && lines[j] === '') j++;
      if (j < lines.length && !lines[j].startsWith('[')) {
        textures.push(lines[j]);
        alpha.push(0);
      }
      cur = null;
    } else if (m === '[matl_alpha]') {
      let j = i + 1;
      while (j < lines.length && lines[j] === '') j++;
      const mode = num(lines[j] ?? '');
      if (textures.length && (mode === 1 || mode === 2)) alpha[textures.length - 1] = mode;
    } else if (m === '[profile]') {
      let j = i + 1;
      while (j < lines.length && lines[j] === '') j++;
      const idx = Number.isInteger(num(lines[j] ?? '')) ? num(lines[j]) : 0;
      cur = { tex: idx, pts: [] };
      profiles.push(cur);
    } else if (m === '[profilepnt]') {
      const v: number[] = [];
      for (let j = i + 1; j < lines.length && v.length < 4; j++) {
        if (lines[j].startsWith('[')) break;
        if (lines[j] !== '') v.push(num(lines[j]));
      }
      if (cur && v.length >= 3 && v.slice(0, 3).every(Number.isFinite)) cur.pts.push({ x: v[0], y: v[1], u: v[2], v: v.length > 3 && Number.isFinite(v[3]) ? v[3] : null });
    } else if (m === '[path]') {
      cur = null;
    }
  }
  const bands: SliBand[] = [];
  for (const p of profiles) {
    const vs = p.pts[0]?.v ?? DEFAULT_VS;
    for (let i = 0; i + 1 < p.pts.length; i++) {
      const [a, b] = [p.pts[i], p.pts[i + 1]];
      if (Math.abs(b.x - a.x) < 1e-6 || p.tex < 0 || p.tex >= textures.length) continue;
      bands.push({ x0: a.x, x1: b.x, y0: a.y, y1: b.y, u0: a.u, u1: b.u, tex: p.tex, vs: Math.abs(vs) < 1e-9 ? DEFAULT_VS : vs });
    }
  }
  return { textures, alpha, bands, onlyEditor };
}

/**
 * Macierz afiniczna (a, b, c, d, e, f) wzoru canvas: piksel tekstury (X, Y) o rozmiarze W × H → punkt na ekranie, tak że
 * współrzędna U tekstury biegnie w poprzek pasa (U = u0 przy bocznym położeniu x0, kU metrów na jednostkę U), a V = vs · (przesunięcie
 * tekstury + odległość wzdłuż splinu). Środek kawałka splinu jest na ekranie w (px, py), a jego azymut wynosi `phi` (rad, od północy
 * zgodnie z ruchem wskazówek zegara) w odległości sMid od początku; mPx = piksele na metr. Oś Y ekranu rośnie w dół.
 */
export function texturePatternMatrix(o: { px: number; py: number; phi: number; mPx: number; u0: number; x0: number; kU: number; vs: number; texOff: number; sMid: number; W: number; H: number }): { a: number; b: number; c: number; d: number; e: number; f: number } {
  const [dX, dY] = [Math.sin(o.phi), -Math.cos(o.phi)]; // kierunek splinu na ekranie
  const [rX, rY] = [Math.cos(o.phi), Math.sin(o.phi)]; // w prawo od kierunku jazdy
  const off = o.x0 - o.u0 * o.kU; // boczne położenie U = 0
  const along = -(o.texOff + o.sMid); // położenie V = 0 względem środka kawałka
  return {
    a: (rX * o.kU * o.mPx) / o.W,
    b: (rY * o.kU * o.mPx) / o.W,
    c: (dX * o.mPx) / (o.H * o.vs),
    d: (dY * o.mPx) / (o.H * o.vs),
    e: o.px + (rX * off + dX * along) * o.mPx,
    f: o.py + (rY * off + dY * along) * o.mPx,
  };
}

/**
 * Stosuje [matl_alpha] do pikseli RGBA (w miejscu): 0 ignoruje kanał alfa, 1 tnie na progu 50%, 2 zostawia.
 * Zwraca średni kolor widocznych pikseli i pokrycie (0–1).
 */
export function applyAlphaMode(data: Uint8ClampedArray, mode: number): { avg: [number, number, number]; cover: number } {
  let r = 0, g = 0, b = 0, sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (mode !== 2) data[i + 3] = mode === 1 && data[i + 3] < 128 ? 0 : 255;
    const a = data[i + 3] / 255;
    r += data[i] * a;
    g += data[i + 1] * a;
    b += data[i + 2] * a;
    sum += a;
  }
  const n = sum || 1;
  return { avg: [Math.round(r / n), Math.round(g / n), Math.round(b / n)], cover: sum / (data.length / 4 || 1) };
}

type Pt = [number, number];

/** Macierz canvas (a…f) przenosząca trójkąt tekstury `t` dokładnie na trójkąt ekranu `q`; null dla zdegenerowanego. */
export function triangleTransform(t: [Pt, Pt, Pt], q: [Pt, Pt, Pt]): { a: number; b: number; c: number; d: number; e: number; f: number } | null {
  const [X1, Y1, X2, Y2] = [t[1][0] - t[0][0], t[1][1] - t[0][1], t[2][0] - t[0][0], t[2][1] - t[0][1]];
  const det = X1 * Y2 - X2 * Y1;
  if (Math.abs(det) < 1e-9) return null;
  const solve = (i: 0 | 1): [number, number, number] => {
    const p = q[1][i] - q[0][i], r = q[2][i] - q[0][i];
    const m = (p * Y2 - r * Y1) / det, n = (r * X1 - p * X2) / det;
    return [m, n, q[0][i] - m * t[0][0] - n * t[0][1]];
  };
  const [a, c, e] = solve(0), [b, d, f] = solve(1);
  return { a, b, c, d, e, f };
}

/**
 * Prostokąt splinu w metrach względem jego kafla [minX, minY, maxX, maxY]; może wystawać poza 0–300.
 * s = [_, x, y, kierunek°, długość, promień, …]; margin to zapas na szerokość profilu.
 */
export function splineBounds(s: number[], margin = 50): [number, number, number, number] {
  const [, x, y, hdg, len, radius] = s;
  const phi0 = (hdg * Math.PI) / 180, k = radius ? 1 / radius : 0;
  const n = Math.min(16, Math.max(1, Math.ceil(Math.abs(len * k) / (Math.PI / 8))));
  let x0 = x, y0 = y, x1 = x, y1 = y;
  for (let i = 1; i <= n; i++) {
    const d = (len * i) / n, phi = phi0 + k * d;
    const px = x + (k ? (Math.cos(phi0) - Math.cos(phi)) / k : Math.sin(phi0) * d);
    const py = y + (k ? (Math.sin(phi) - Math.sin(phi0)) / k : Math.cos(phi0) * d);
    x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py);
  }
  // strzałka łuku między próbkami
  const pad = margin + (k ? Math.abs(radius) * (1 - Math.cos(Math.min(Math.PI, Math.abs(len * k) / n) / 2)) : 0);
  return [x0 - pad, y0 - pad, x1 + pad, y1 + pad];
}
