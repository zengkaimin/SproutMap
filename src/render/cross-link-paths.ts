import type { LayoutId } from '../settings';

export interface LinkBox {
	svgX: number;
	svgY: number;
	width: number;
	height: number;
}

interface Point { x: number; y: number }
const directions: Point[] = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }];
const point = (p: Point) => Math.round(p.x * 10) / 10 + ',' + Math.round(p.y * 10) / 10;
const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const step = (p: Point, dir: Point, d: number) => ({ x: p.x + dir.x * d, y: p.y + dir.y * d });

function port(box: LinkBox, side: Point, other: LinkBox): Point {
	// Leave the middle of each side to the tree and its fold/add controls.
	return {
		x: box.svgX + (side.x ? side.x * (box.width / 2 + 2) :
			Math.sign(other.svgX - box.svgX || 1) * Math.min(14, box.width / 4)),
		y: box.svgY + (side.y ? side.y * (box.height / 2 + 2) :
			Math.sign(other.svgY - box.svgY || 1) * Math.min(12, box.height / 2 - 3)),
	};
}

function cubic(a: Point, c: Point, d: Point, b: Point, t: number): Point {
	const f = (p: number, q: number, r: number, s: number) =>
		(1 - t) ** 3 * p + 3 * (1 - t) ** 2 * t * q + 3 * (1 - t) * t * t * r + t ** 3 * s;
	return { x: f(a.x, c.x, d.x, b.x), y: f(a.y, c.y, d.y, b.y) };
}

/** Rounded brackets run in a separate rail outside the rightmost fold and add buttons. */
export function outlinePath(a: LinkBox, b: LinkBox, rail: number): string {
	const right = (node: LinkBox) => ({
		x: node.svgX + node.width / 2 + 2,
		y: node.svgY + Math.min(12, node.height / 2 - 2),
	});
	const start = right(a), end = right(b);
	const dy = Math.sign(end.y - start.y);
	const r = Math.min(10, Math.abs(end.y - start.y) / 2, rail - Math.max(start.x, end.x));
	return 'M' + point(start) + 'H' + (rail - r) + 'Q' + point({ x: rail, y: start.y }) + ' ' +
		point({ x: rail, y: start.y + r * dy }) + 'V' + (end.y - r * dy) +
		'Q' + point({ x: rail, y: end.y }) + ' ' + point({ x: rail - r, y: end.y }) + 'H' + end.x;
}

/** Interval colouring: non-overlapping outline links share a lane. Bound the width of dense outlines. */
export function assignLanes(intervals: { low: number; high: number }[]): number[] {
	const ends: number[] = [];
	const slots: number[] = [];
	const order = intervals.map(({ low, high }, index) => ({ low, high, index })).sort((a, b) => a.low - b.low || a.high - b.high);
	for (const { low, high, index } of order) {
		let lane = ends.findIndex(end => end + 4 < low);
		if (lane < 0) lane = ends.length < 12 ? ends.length : ends.indexOf(Math.min(...ends));
		ends[lane] = high;
		slots[index] = lane;
	}
	return slots;
}

const CELL = 96;

/** Shared spatial bins keep a local hover independent of the number of unrelated topics. */
export class LinkRouter {
	readonly rail: number;
	private readonly grid = new Map<number, Map<number, LinkBox[]>>();
	constructor(readonly layout: LayoutId, boxes: Iterable<LinkBox>, private width: number, private height: number) {
		let right = 0;
		for (const b of boxes) {
			right = Math.max(right, b.svgX + b.width / 2);
			if (layout === 'compact') continue;
			const x = b.width / 2 + 4, y = b.height / 2 + 4;
			for (let i = Math.floor((b.svgX - x) / CELL); i <= (b.svgX + x) / CELL; i++) {
				let col = this.grid.get(i);
				if (!col) this.grid.set(i, col = new Map<number, LinkBox[]>());
				for (let j = Math.floor((b.svgY - y) / CELL); j <= (b.svgY + y) / CELL; j++) {
					const entries = col.get(j) ?? [];
					entries.push(b);
					col.set(j, entries);
				}
			}
		}
		this.rail = Math.ceil(right + 64);
	}

	private blocked(p: Point) {
		const nearby = this.grid.get(Math.floor(p.x / CELL))?.get(Math.floor(p.y / CELL));
		return nearby?.some(b => Math.abs(p.x - b.svgX) < b.width / 2 + 3 && Math.abs(p.y - b.svgY) < b.height / 2 + 3);
	}

	path(a: LinkBox, b: LinkBox, lane = 0): string {
		if (this.layout === 'compact') return outlinePath(a, b, this.rail + lane * 10);
		let best = '', score = Infinity;
		const dx = b.svgX - a.svgX, dy = b.svgY - a.svgY;
		// Compare facing, tangential, and outward arcs. Clip the remaining obstructed spans
		// in the SVG for exceptionally dense maps where no single cubic can clear every box.
		for (const u of directions) {
			for (const v of directions) {
				const outside = u === v;
				if (!outside && (dx * u.x + dy * u.y < -1 || dx * v.x + dy * v.y > 1)) continue;
				// A same-side route is useful for stacked or neighbouring topics. On
				// opposite sides of the tree it would fold a long line back over itself.
				if (outside && (u.x ? Math.abs(dy) < Math.max((a.height + b.height) / 2, Math.abs(dx) * .65)
					: Math.abs(dx) < Math.max((a.width + b.width) / 2, Math.abs(dy) * .65))) continue;
				const start = port(a, u, b), end = port(b, v, a);
				const length = distance(start, end);
				if (length >= score) continue;
				const bends = outside ? [Math.max(24, Math.min(54, length * 0.23)), 76, 128, 205, 330] :
					[Math.min(128, Math.max(12, length * 0.42)), Math.min(340, length * 0.95)];
				for (const reach of bends) {
					const control = (p: Point, dir: Point, other: Point) => {
						const past = outside ? Math.max(0, (other.x - p.x) * dir.x + (other.y - p.y) * dir.y) : 0;
						const next = step(p, dir, reach + past);
						return { x: Math.min(this.width - 6, Math.max(6, next.x)), y: Math.min(this.height - 6, Math.max(6, next.y)) };
					};
					const c = control(start, u, end), d = control(end, v, start);
					// Don't loop back when two boxes are very close.
					if (!outside && ((end.x - start.x) * u.x + (end.y - start.y) * u.y < -3 ||
						(start.x - end.x) * v.x + (start.y - end.y) * v.y < -3)) continue;
					let cost = length + 0.3 * (distance(start, c) + distance(c, d) + distance(d, end) - length);
					const samples = Math.min(180, Math.max(12, Math.ceil((length + reach) / 8)));
					for (let i = 1; cost < score && i < samples; i++) {
						if (this.blocked(cubic(start, c, d, end, i / samples))) cost += 450;
					}
					if (cost >= score) continue;
					best = 'M' + point(start) + 'C' + point(c) + ' ' + point(d) + ' ' + point(end);
					score = cost;
				}
			}
		}
		return best || outlinePath(a, b, Math.min(this.width - 3, this.rail));
	}
}
