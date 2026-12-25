// Cuts any outline into cells whose size is measured, not drawn by hand.
// Bigger share, bigger cell. Same input, same picture, every time.

export type Point = readonly [number, number];

/** One thing that needs room, and roughly where it should sit. */
export interface Plot {
   /** Relative size. Any positive number. */
   share: number;
   at: Point;
}

/** A finished cell. */
export interface Cell {
   path: string;
   /** The wall as points, for bending text or cutting again. */
   loop: Point[];
   /** The roomiest point inside, for a label or a picture. */
   centre: Point;
   /** Distance from the centre to the nearest wall. */
   room: number;
   box: { x: number; y: number; w: number; h: number };
}

/** How the cells are cut. */
export interface Cut {
   /** Space between neighbours, in drawing units. */
   gap: number;
   /** Softness of the corners. Larger is rounder. */
   round: number;
   /** Grid points along the longer side. */
   detail: number;
   rounds: number;
}

/** A sampled outline: grid points and their distance to the edge. */
interface Grid {
   x0: number;
   y0: number;
   step: number;
   cols: number;
   rows: number;
   /** Positive inside the outline, negative outside. */
   edge: Float64Array;
   inside: number[];
}

/** A cell centre with its power. */
interface Seed {
   x: number;
   y: number;
   power: number;
   goal: number;
}

/** Distance from a point to a line segment. */
function toSegment(px: number, py: number, a: Point, b: Point): number {
   const dx = b[0] - a[0];
   const dy = b[1] - a[1];
   const length = dx * dx + dy * dy || 1;
   const t = Math.max(0, Math.min(1,
      ((px - a[0]) * dx + (py - a[1]) * dy) / length));
   return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
}

/** Signed distance to a closed outline: positive means inside. */
export function signedEdge(
   px: number, py: number, outline: Point[],
): number {
   let inside = false;
   let near = Infinity;
   for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      const a = outline[i];
      const b = outline[j];
      near = Math.min(near, toSegment(px, py, a, b));
      if ((a[1] > py) !== (b[1] > py)
         && px < (b[0] - a[0]) * (py - a[1]) / (b[1] - a[1]) + a[0]) {
         inside = !inside;
      }
   }
   return inside ? near : -near;
}

/** Sample the outline on a square grid with a margin around it. */
function sample(outline: Point[], detail: number): Grid {
   const xs = outline.map((p) => p[0]);
   const ys = outline.map((p) => p[1]);
   const [left, top] = [Math.min(...xs), Math.min(...ys)];
   const [w, h] = [Math.max(...xs) - left, Math.max(...ys) - top];
   const step = Math.max(w, h) / detail;
   const MARGIN = 2;
   const x0 = left - step * MARGIN;
   const y0 = top - step * MARGIN;
   const cols = Math.ceil(w / step) + MARGIN * 2 + 1;
   const rows = Math.ceil(h / step) + MARGIN * 2 + 1;
   const edge = new Float64Array(cols * rows);
   const inside: number[] = [];
   for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
         const i = r * cols + c;
         edge[i] = signedEdge(x0 + c * step, y0 + r * step, outline);
         if (edge[i] > 0) inside.push(i);
      }
   }
   return { x0, y0, step, cols, rows, edge, inside };
}

/**
 * Move and grow the seeds until every cell has its share of the area.
 * This is the usual relaxation for a power diagram, on a grid.
 */
function relax(grid: Grid, seeds: Seed[], rounds: number): void {
   const unit = grid.step * grid.step;
   const total = grid.inside.length * unit;
   for (let round = 0; round < rounds; round++) {
      const sum = seeds.map(() => ({ x: 0, y: 0, n: 0 }));
      for (const i of grid.inside) {
         const x = grid.x0 + (i % grid.cols) * grid.step;
         const y = grid.y0 + Math.floor(i / grid.cols) * grid.step;
         let best = 0;
         let low = Infinity;
         for (let s = 0; s < seeds.length; s++) {
            const dx = x - seeds[s].x;
            const dy = y - seeds[s].y;
            const d = dx * dx + dy * dy - seeds[s].power;
            if (d < low) {
               low = d;
               best = s;
            }
         }
         sum[best].x += x;
         sum[best].y += y;
         sum[best].n++;
      } // ----- end of grid points
      const PULL = 0.7;
      const GROWTH = 0.42;
      seeds.forEach((seed, s) => {
         const { x, y, n } = sum[s];
         if (n) {
            seed.x += (x / n - seed.x) * PULL;
            seed.y += (y / n - seed.y) * PULL;
         }
         seed.power += (seed.goal * total - n * unit) * GROWTH;
      });
   }
}

/** Distance to the nearest wall of one cell, with softened corners. */
function wallField(
   grid: Grid, seeds: Seed[], s: number, cut: Cut, i: number,
): number {
   const x = grid.x0 + (i % grid.cols) * grid.step;
   const y = grid.y0 + Math.floor(i / grid.cols) * grid.step;
   const own = seeds[s];
   const power = (x - own.x) ** 2 + (y - own.y) ** 2 - own.power;
   const walls = [grid.edge[i]];
   for (let o = 0; o < seeds.length; o++) {
      if (o === s) continue;
      const other = seeds[o];
      const apart = Math.hypot(other.x - own.x, other.y - own.y) || 1;
      walls.push(((x - other.x) ** 2 + (y - other.y) ** 2 - other.power
         - power) / (2 * apart));
   }
   const near = Math.min(...walls);
   if (cut.round <= 0) return near;
   let sum = 0;
   for (const wall of walls) sum += Math.exp((near - wall) / cut.round);
   return near - cut.round * Math.log(sum);
}

/** Follow the line where the field equals a level (marching squares). */
function trace(field: Float64Array, grid: Grid, level: number): Point[] {
   const { cols, rows, step, x0, y0 } = grid;
   const next = new Map<string, { to: string; at: Point }>();
   const mix = (a: number, b: number): number =>
      (level - field[a]) / (field[b] - field[a] || 1);
   for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
         const [a, b] = [r * cols + c, r * cols + c + 1];
         const [e, d] = [a + cols, b + cols];
         const code = (field[a] > level ? 8 : 0) + (field[b] > level ? 4 : 0)
            + (field[d] > level ? 2 : 0) + (field[e] > level ? 1 : 0);
         if (code === 0 || code === 15) continue;
         const side = {
            t: [`h${a}`, [x0 + (c + mix(a, b)) * step, y0 + r * step]],
            r: [`v${b}`, [x0 + (c + 1) * step, y0 + (r + mix(b, d)) * step]],
            b: [`h${e}`, [x0 + (c + mix(e, d)) * step, y0 + (r + 1) * step]],
            l: [`v${a}`, [x0 + c * step, y0 + (r + mix(a, e)) * step]],
         } as unknown as Record<string, [string, Point]>;
         const join = (from: string, to: string): void => {
            next.set(side[from][0], { to: side[to][0], at: side[from][1] });
         };
         const LINES: Record<number, string> = { 1: 'bl', 2: 'rb', 3: 'rl',
            4: 'tr', 5: 'tr bl', 6: 'tb', 7: 'tl', 8: 'lt', 9: 'bt',
            10: 'lt rb', 11: 'rt', 12: 'lr', 13: 'br', 14: 'lb' };
         for (const line of LINES[code].split(' ')) join(line[0], line[1]);
      }
   } // ----- end of squares
   let longest: Point[] = [];
   const seen = new Set<string>();
   for (const start of next.keys()) {
      const loop: Point[] = [];
      let key: string | undefined = start;
      while (key !== undefined && !seen.has(key)) {
         seen.add(key);
         const link = next.get(key);
         if (!link) break;
         loop.push(link.at);
         key = link.to;
      }
      if (loop.length > longest.length) longest = loop;
   }
   return longest;
}

/** Draw a loop of points as one smooth closed path. */
export function smooth(points: Point[]): string {
   const MIN_POINTS = 4;
   if (points.length < MIN_POINTS) return '';
   const half = (a: Point, b: Point): string =>
      `${Math.round((a[0] + b[0]) / 2)} ${Math.round((a[1] + b[1]) / 2)}`;
   const last = points[points.length - 1];
   let path = `M${half(last, points[0])}`;
   points.forEach((p, i) => {
      const after = points[(i + 1) % points.length];
      path += `Q${Math.round(p[0])} ${Math.round(p[1])} ${half(p, after)}`;
   });
   return `${path}Z`;
}

/** Cut an outline into one cell per plot. */
export function carve(outline: Point[], plots: Plot[], cut: Cut): Cell[] {
   const total = plots.reduce((sum, p) => sum + p.share, 0) || 1;
   const grid = sample(outline, cut.detail);
   const seeds: Seed[] = plots.map((p) =>
      ({ x: p.at[0], y: p.at[1], power: 0, goal: p.share / total }));
   relax(grid, seeds, cut.rounds);
   return seeds.map((_, s) => {
      const field = new Float64Array(grid.edge.length);
      let peak = 0;
      for (let i = 0; i < field.length; i++) {
         field[i] = wallField(grid, seeds, s, cut, i);
         if (field[i] > field[peak]) peak = i;
      }
      const loop = trace(field, grid, cut.gap / 2);
      const xs = loop.map((p) => p[0]);
      const ys = loop.map((p) => p[1]);
      const x = Math.min(...xs);
      const y = Math.min(...ys);
      return {
         path: smooth(loop), loop,
         centre: [grid.x0 + (peak % grid.cols) * grid.step,
            grid.y0 + Math.floor(peak / grid.cols) * grid.step] as Point,
         room: Math.max(0, field[peak] - cut.gap / 2),
         box: { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y },
      };
   });
}

/** Spread points inside an outline, in a sunflower pattern. */
export function scatter(outline: Point[], count: number): Point[] {
   const GOLDEN = Math.PI * (3 - Math.sqrt(5));
   const xs = outline.map((p) => p[0]);
   const ys = outline.map((p) => p[1]);
   const mid = [(Math.min(...xs) + Math.max(...xs)) / 2,
      (Math.min(...ys) + Math.max(...ys)) / 2];
   const reach = [(Math.max(...xs) - Math.min(...xs)) / 2.6,
      (Math.max(...ys) - Math.min(...ys)) / 2.6];
   return Array.from({ length: count }, (_, i) => {
      const r = Math.sqrt((i + 0.5) / count);
      return [mid[0] + Math.cos(i * GOLDEN) * r * reach[0],
         mid[1] + Math.sin(i * GOLDEN) * r * reach[1]] as Point;
   });
}
