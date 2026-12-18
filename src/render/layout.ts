import type { LayoutId, SpacingId } from '../settings';
import { MapNode } from '../model/types';

export interface BoxSize {
	width: number;
	height: number;
}

export interface NodePlacement {
	x: number;
	y: number;
	side: -1 | 0 | 1;
}

export interface EdgePathSpec {
	childId: string;
	parentId: string;
	depth: number;
	d: string;
}

export interface ComputedLayout {
	positions: Map<string, NodePlacement>;
	edges: EdgePathSpec[];
	minX: number;
	maxX: number;
	minY: number;
	maxY: number;
}

function fmt(n: number): string {
	return (Math.round(n * 100) / 100).toString();
}

function visibleChildren(node: MapNode, depth: number, collapsedIds: ReadonlySet<string>): MapNode[] {
	if (depth > 0 && collapsedIds.has(node.id)) return [];
	return node.children;
}

function sizeOf(sizes: ReadonlyMap<string, BoxSize>, id: string): BoxSize {
	return sizes.get(id) ?? { width: 88, height: 30 };
}

/**
 * Computes tidy MindNode-style coordinates & edges using Pele's measured node sizes. Pele lays out
 * `balanced` and `compact` itself with fixed gaps; these are recomputed only for other spacings.
 */
export function computeCustomLayout(
	root: MapNode,
	layout: LayoutId,
	sizes: ReadonlyMap<string, BoxSize>,
	collapsedIds: ReadonlySet<string>,
	spacing: SpacingId = 'normal',
	previousSplit?: number,
): ComputedLayout {
	if (layout === 'balanced') return layoutBalanced(root, sizes, collapsedIds, spacing, previousSplit);
	if (layout === 'compact') return layoutOutline(root, sizes, collapsedIds, spacing);
	if (layout === 'right') return layoutHorizontal(root, 1, sizes, collapsedIds, spacing);
	if (layout === 'left') return layoutHorizontal(root, -1, sizes, collapsedIds, spacing);
	if (layout === 'vertical') return layoutVertical(root, sizes, collapsedIds, spacing);
	return layoutRadial(root, sizes, collapsedIds, spacing);
}

function layoutHorizontal(
	root: MapNode,
	dir: 1 | -1,
	sizes: ReadonlyMap<string, BoxSize>,
	collapsedIds: ReadonlySet<string>,
	spacing: SpacingId,
): ComputedLayout {
	const gaps = HORIZONTAL_GAPS[spacing];
	const ROOT_GAP = gaps.rootLevel;
	const SUB_GAP = gaps.level;
	const SIBLING_GAP = gaps.sibling;
	const BRANCH_GAP = gaps.branch;

	const subHeight = new Map<string, number>();

	const measure = (node: MapNode, depth: number): number => {
		const box = sizeOf(sizes, node.id);
		const kids = visibleChildren(node, depth, collapsedIds);
		if (kids.length === 0) {
			subHeight.set(node.id, box.height);
			return box.height;
		}
		const gap = depth === 0 ? BRANCH_GAP : SIBLING_GAP;
		let total = 0;
		kids.forEach((child, idx) => {
			total += measure(child, depth + 1);
			if (idx > 0) total += gap;
		});
		const h = Math.max(box.height, total);
		subHeight.set(node.id, h);
		return h;
	};
	measure(root, 0);

	const positions = new Map<string, NodePlacement>();
	const edges: EdgePathSpec[] = [];

	const place = (node: MapNode, depth: number, x: number, y: number) => {
		positions.set(node.id, { x, y, side: depth === 0 ? 0 : dir });
		const box = sizeOf(sizes, node.id);
		const kids = visibleChildren(node, depth, collapsedIds);
		if (kids.length === 0) return;

		const gap = depth === 0 ? BRANCH_GAP : SIBLING_GAP;
		const hGap = depth === 0 ? ROOT_GAP : SUB_GAP;
		let kidsTotal = 0;
		kids.forEach((child, idx) => {
			kidsTotal += subHeight.get(child.id) ?? sizeOf(sizes, child.id).height;
			if (idx > 0) kidsTotal += gap;
		});

		let cursorY = y - kidsTotal / 2;
		for (const child of kids) {
			const cBox = sizeOf(sizes, child.id);
			const cSubH = subHeight.get(child.id) ?? cBox.height;
			const childY = cursorY + cSubH / 2;
			const childX = x + dir * (box.width / 2 + hGap + cBox.width / 2);

			const x0 = x + dir * (box.width / 2);
			const x1 = childX - dir * (cBox.width / 2);
			const cx = (x0 + x1) / 2;
			edges.push({
				childId: child.id,
				parentId: node.id,
				depth: depth + 1,
				d: `M${fmt(x0)},${fmt(y)}C${fmt(cx)},${fmt(y)} ${fmt(cx)},${fmt(childY)} ${fmt(x1)},${fmt(childY)}`,
			});

			place(child, depth + 1, childX, childY);
			cursorY += cSubH + gap;
		}
	};

	place(root, 0, 0, 0);
	return finalizeBounds(positions, edges, sizes);
}

function layoutVertical(
	root: MapNode,
	sizes: ReadonlyMap<string, BoxSize>,
	collapsedIds: ReadonlySet<string>,
	spacing: SpacingId,
): ComputedLayout {
	const gaps = VERTICAL_GAPS[spacing];
	const ROOT_VGAP = gaps.rootLevel;
	const SUB_VGAP = gaps.level;
	const SIBLING_HGAP = gaps.sibling;
	const BRANCH_HGAP = gaps.branch;

	const subWidth = new Map<string, number>();

	const measure = (node: MapNode, depth: number): number => {
		const box = sizeOf(sizes, node.id);
		const kids = visibleChildren(node, depth, collapsedIds);
		if (kids.length === 0) {
			subWidth.set(node.id, box.width);
			return box.width;
		}
		const gap = depth === 0 ? BRANCH_HGAP : SIBLING_HGAP;
		let total = 0;
		kids.forEach((child, idx) => {
			total += measure(child, depth + 1);
			if (idx > 0) total += gap;
		});
		const w = Math.max(box.width, total);
		subWidth.set(node.id, w);
		return w;
	};
	measure(root, 0);

	const positions = new Map<string, NodePlacement>();
	const edges: EdgePathSpec[] = [];

	const place = (node: MapNode, depth: number, x: number, y: number) => {
		positions.set(node.id, { x, y, side: depth === 0 ? 0 : x < -0.5 ? -1 : 1 });
		const box = sizeOf(sizes, node.id);
		const kids = visibleChildren(node, depth, collapsedIds);
		if (kids.length === 0) return;

		const hGap = depth === 0 ? BRANCH_HGAP : SIBLING_HGAP;
		const vGap = depth === 0 ? ROOT_VGAP : SUB_VGAP;
		let kidsTotal = 0;
		kids.forEach((child, idx) => {
			kidsTotal += subWidth.get(child.id) ?? sizeOf(sizes, child.id).width;
			if (idx > 0) kidsTotal += hGap;
		});

		let cursorX = x - kidsTotal / 2;
		for (const child of kids) {
			const cBox = sizeOf(sizes, child.id);
			const cSubW = subWidth.get(child.id) ?? cBox.width;
			const childX = cursorX + cSubW / 2;
			const childY = y + box.height / 2 + vGap + cBox.height / 2;

			const y0 = y + box.height / 2;
			const y1 = childY - cBox.height / 2;
			const cy = (y0 + y1) / 2;
			edges.push({
				childId: child.id,
				parentId: node.id,
				depth: depth + 1,
				d: `M${fmt(x)},${fmt(y0)}C${fmt(x)},${fmt(cy)} ${fmt(childX)},${fmt(cy)} ${fmt(childX)},${fmt(y1)}`,
			});

			place(child, depth + 1, childX, childY);
			cursorX += cSubW + hGap;
		}
	};

	place(root, 0, 0, 0);
	return finalizeBounds(positions, edges, sizes);
}

/** Ray intersection from box center `(cx, cy)` along unit vector `(ux, uy)` to its rounded border. */
function boxEdgePoint(cx: number, cy: number, box: BoxSize, ux: number, uy: number): { x: number; y: number } {
	const hw = box.width / 2;
	const hh = box.height / 2;
	const tx = Math.abs(ux) > 1e-4 ? hw / Math.abs(ux) : Infinity;
	const ty = Math.abs(uy) > 1e-4 ? hh / Math.abs(uy) : Infinity;
	const dist = Math.min(tx, ty);
	return { x: cx + ux * dist, y: cy + uy * dist };
}

function layoutRadial(
	root: MapNode,
	sizes: ReadonlyMap<string, BoxSize>,
	collapsedIds: ReadonlySet<string>,
	spacing: SpacingId,
): ComputedLayout {
	const k = RADIAL_SCALE[spacing];
	const gap = 12 * k;
	const weights = new Map<string, number>();
	const weigh = (node: MapNode, depth: number): number => {
		const box = sizeOf(sizes, node.id);
		let children = 0;
		for (const child of visibleChildren(node, depth, collapsedIds)) children += weigh(child, depth + 1);
		const weight = Math.max(Math.hypot(box.width, box.height) + gap, children);
		weights.set(node.id, weight);
		return weight;
	};
	weigh(root, 0);

	// Keep sectors in angular order, including the last/first pair across twelve o'clock.
	type Ray = { angle: number; x: number; y: number; box: BoxSize };
	const rings: Ray[][] = [];
	const rays = new Map<string, Ray>();
	const divide = (node: MapNode, depth: number, start: number, span: number) => {
		const kids = visibleChildren(node, depth, collapsedIds);
		// A dominant (or only) branch can own most of the circle. Keep its children
		// in an outward-facing fan so their links don't cut back across the centre.
		const fan = 2 * Math.PI / 3;
		if (depth > 0 && span > fan) {
			start += (span - fan) / 2;
			span = fan;
		}
		const sum = kids.reduce((total, child) => total + weights.get(child.id)!, 0);
		for (const child of kids) {
			const arc = span * weights.get(child.id)! / sum;
			const angle = start + arc / 2;
			const ray = { angle, x: Math.cos(angle), y: Math.sin(angle), box: sizeOf(sizes, child.id) };
			(rings[depth] ??= []).push(ray);
			rays.set(child.id, ray);
			divide(child, depth + 1, start, arc);
			start += arc;
		}
	};
	divide(root, 0, -Math.PI / 2, 2 * Math.PI);

	const extent = (box: BoxSize) => Math.hypot(box.width, box.height) / 2;
	let previous = extent(sizeOf(sizes, root.id));
	const ringRadius: number[] = [0];
	for (const [depth, ring] of rings.entries()) {
		const largest = ring.reduce((max, ray) => Math.max(max, extent(ray.box)), 0);
		let radius = ringRadius[depth]! + Math.max((depth ? 115 : 135) * k, previous + largest + 36 * k);
		// On fixed rays, the x/y separations are linear in radius. Separating on either
		// axis suffices. Stop once even the largest boxes cannot meet along this arc.
		for (const [i, a] of ring.entries()) {
			for (let j = i + 1; j < i + ring.length; j++) {
				const b = ring[j % ring.length]!;
				const arc = b.angle - a.angle + (j >= ring.length ? 2 * Math.PI : 0);
				if (arc > Math.PI || 2 * radius * Math.sin(arc / 2) > extent(a.box) + largest + 2 * gap) break;
				const rx = ((a.box.width + b.box.width) / 2 + gap) / Math.abs(a.x - b.x);
				const ry = ((a.box.height + b.box.height) / 2 + gap) / Math.abs(a.y - b.y);
				radius = Math.max(radius, Math.min(rx, ry));
			}
		}
		ringRadius.push(radius);
		previous = largest;
	}

	const positions = new Map<string, NodePlacement>();
	const edges: EdgePathSpec[] = [];
	positions.set(root.id, { x: 0, y: 0, side: 0 });

	const placeSector = (node: MapNode, depth: number) => {
		const kids = visibleChildren(node, depth, collapsedIds);
		if (kids.length === 0) return;

		const parentPos = positions.get(node.id) ?? { x: 0, y: 0, side: 0 };
		const parentBox = sizeOf(sizes, node.id);
		const r = ringRadius[depth + 1]!;
		for (const child of kids) {
			const ray = rays.get(child.id)!;
			const cx = ray.x * r;
			const cy = ray.y * r;
			const cBox = sizeOf(sizes, child.id);

			positions.set(child.id, { x: cx, y: cy, side: cx < -0.5 ? -1 : 1 });

			const dx = cx - parentPos.x;
			const dy = cy - parentPos.y;
			const len = Math.hypot(dx, dy) || 1;
			const ux = dx / len;
			const uy = dy / len;

			const p0 = boxEdgePoint(parentPos.x, parentPos.y, parentBox, ux, uy);
			const p3 = boxEdgePoint(cx, cy, cBox, -ux, -uy);
			const ctrl1 = {
				x: p0.x + (p3.x - p0.x) * 0.42,
				y: p0.y + (p3.y - p0.y) * 0.28,
			};
			const ctrl2 = {
				x: p0.x + (p3.x - p0.x) * 0.58,
				y: p0.y + (p3.y - p0.y) * 0.72,
			};

			edges.push({
				childId: child.id,
				parentId: node.id,
				depth: depth + 1,
				d: `M${fmt(p0.x)},${fmt(p0.y)}C${fmt(ctrl1.x)},${fmt(ctrl1.y)} ${fmt(ctrl2.x)},${fmt(ctrl2.y)} ${fmt(p3.x)},${fmt(p3.y)}`,
			});

			placeSector(child, depth + 1);
		}
	};

	placeSector(root, 0);
	return finalizeBounds(positions, edges, sizes);
}

// ---------- Spacing ----------

/**
 * Gaps for Pele's two-sided layout. `normal` matches Pele's own constants exactly. Pele spaces
 * text topics by a box shorter than the card or pill drawn around them, so at its sibling gap
 * cards already touch: compact tightens only the gaps between levels and branches.
 */
const BALANCED_GAPS: Record<SpacingId, { rootLevel: number; level: number; sibling: number; nearKids: number; rootSibling: number }> = {
	compact: { rootLevel: 42, level: 28, sibling: 8, nearKids: 12, rootSibling: 16 },
	normal: { rootLevel: 52, level: 36, sibling: 8, nearKids: 18, rootSibling: 28 },
	loose: { rootLevel: 68, level: 46, sibling: 16, nearKids: 30, rootSibling: 44 },
};

/** Gaps for Pele's outline (compact layout). `normal` matches Pele; rows stay clear of drawn cards. */
const OUTLINE_GAPS: Record<SpacingId, { row: number; branch: number }> = {
	compact: { row: 9, branch: 2 },
	normal: { row: 10, branch: 10 },
	loose: { row: 16, branch: 16 },
};
const OUTLINE_INDENT = 28;

const HORIZONTAL_GAPS: Record<SpacingId, { rootLevel: number; level: number; sibling: number; branch: number }> = {
	compact: { rootLevel: 48, level: 34, sibling: 7, branch: 14 },
	normal: { rootLevel: 54, level: 36, sibling: 14, branch: 24 },
	loose: { rootLevel: 70, level: 46, sibling: 24, branch: 40 },
};

const VERTICAL_GAPS: Record<SpacingId, { rootLevel: number; level: number; sibling: number; branch: number }> = {
	compact: { rootLevel: 50, level: 40, sibling: 12, branch: 18 },
	normal: { rootLevel: 58, level: 46, sibling: 22, branch: 32 },
	loose: { rootLevel: 74, level: 58, sibling: 34, branch: 50 },
};

const RADIAL_SCALE: Record<SpacingId, number> = { compact: 0.85, normal: 1, loose: 1.25 };

/** One line fragment of a Pele label: plain text, or an inline part (math, chip, image). */
export interface LabelPart {
	/** Vertical center of the line the fragment sits on, relative to the node center. */
	center: number;
	/** Height of an inline part; plain text leaves it out. */
	partHeight?: number;
}

/**
 * Height Pele gave a text-only topic, rebuilt from where it drew the label lines: one line is
 * 1.5 × the font size, wrapped lines 1.3 × each, and a line holding an inline part grows to fit it.
 */
export function peleTextHeight(fontSize: number, parts: readonly LabelPart[]): number {
	const single = Math.round(fontSize * 1.5);
	const lines: { center: number; part: number }[] = [];
	for (const { center, partHeight = 0 } of parts) {
		const line = lines.find((l) => Math.abs(l.center - center) < 1);
		if (line) line.part = Math.max(line.part, partHeight);
		else lines.push({ center, part: partHeight });
	}
	const base = lines.length > 1 ? Math.round(fontSize * 1.3) : single;
	let height = 0;
	for (const line of lines) height += line.part > 0 ? Math.max(base, Math.ceil(line.part + fontSize / 4)) : base;
	return Math.max(height, single);
}

/** Where Pele drew a node, and its box when it drew one (topics with children, the root). */
export interface PelePlacement {
	x: number;
	y: number;
	box?: BoxSize;
}

/**
 * Pele's own box sizes for the two layouts it lays out itself, recovered from where it placed
 * each node. Text-only topics have no drawn box, but Pele's fixed gaps pin down their widths.
 * `textHeight` gives a text-only topic's height.
 */
export function recoverPeleBoxes(
	root: MapNode,
	layout: 'balanced' | 'compact',
	collapsedIds: ReadonlySet<string>,
	placed: ReadonlyMap<string, PelePlacement>,
	textHeight: (id: string) => number,
): Map<string, BoxSize> {
	const boxes = new Map<string, BoxSize>();
	const normal = BALANCED_GAPS.normal;
	const rootAt = placed.get(root.id);
	if (!rootAt) return boxes;

	let rootBox = rootAt.box;
	if (!rootBox && layout === 'balanced') {
		for (const child of visibleChildren(root, 0, collapsedIds)) {
			const at = placed.get(child.id);
			if (!at?.box) continue;
			rootBox = { width: 2 * (Math.abs(at.x - rootAt.x) - normal.rootLevel - at.box.width / 2), height: textHeight(root.id) };
			break;
		}
	}
	boxes.set(root.id, rootBox ?? { width: layout === 'compact' ? 2 * rootAt.x : 88, height: textHeight(root.id) });

	const visit = (node: MapNode, depth: number) => {
		const parentBox = boxes.get(node.id);
		const parentAt = placed.get(node.id);
		for (const child of visibleChildren(node, depth, collapsedIds)) {
			const at = placed.get(child.id);
			if (!at) continue;
			let box = at.box;
			if (!box) {
				const width = layout === 'compact'
					? 2 * (at.x - (depth + 1) * OUTLINE_INDENT)
					: 2 * (Math.abs(at.x - (parentAt?.x ?? 0)) - (parentBox?.width ?? 0) / 2 - (depth === 0 ? normal.rootLevel : normal.level));
				box = { width: Math.max(1, width), height: textHeight(child.id) };
			}
			boxes.set(child.id, box);
			visit(child, depth + 1);
		}
	};
	visit(root, 0);
	return boxes;
}

/** Pele's two-sided tidy tree with adjustable gaps. With `normal` spacing it reproduces Pele. */
function layoutBalanced(
	root: MapNode,
	sizes: ReadonlyMap<string, BoxSize>,
	collapsedIds: ReadonlySet<string>,
	spacing: SpacingId,
	previousSplit?: number,
): ComputedLayout {
	const gaps = BALANCED_GAPS[spacing];
	const blockHeight = new Map<string, number>();
	const offsetInStack = new Map<string, number>();
	const topInBlock = new Map<string, number>();
	const kidsShift = new Map<string, number>();
	const blockTop = new Map<string, number>();
	const sideOf = new Map<string, -1 | 1>();
	const box = (id: string) => sizeOf(sizes, id);
	const hasKids = (node: MapNode, depth: number) => visibleChildren(node, depth, collapsedIds).length > 0;

	// Stacks sibling blocks top to bottom; returns the midpoint between the first and last centers.
	let stackHeight = 0;
	const stack = (list: MapNode[], depth: number, gap: number): number => {
		let y = 0;
		let step = 0;
		list.forEach((node, i) => {
			offsetInStack.set(node.id, y);
			const next = list[i + 1];
			step = hasKids(node, depth) || (next && hasKids(next, depth)) ? Math.max(gap, gaps.nearKids) : gap;
			y += (blockHeight.get(node.id) ?? 0) + step;
		});
		stackHeight = y - step;
		const center = (node: MapNode | undefined) => node
			? (offsetInStack.get(node.id) ?? 0) + (topInBlock.get(node.id) ?? 0) + box(node.id).height / 2
			: 0;
		return (center(list[0]) + center(list[list.length - 1])) / 2;
	};

	const measure = (node: MapNode, depth: number) => {
		const kids = visibleChildren(node, depth, collapsedIds);
		for (const child of kids) measure(child, depth + 1);
		if (depth === 0) return;
		const height = box(node.id).height;
		if (kids.length === 0) {
			blockHeight.set(node.id, height);
			return;
		}
		const top = stack(kids, depth + 1, gaps.sibling) - height / 2;
		const lift = Math.min(0, top);
		blockHeight.set(node.id, Math.max(stackHeight, top + height) - lift);
		topInBlock.set(node.id, top - lift);
		kidsShift.set(node.id, -lift);
	};
	measure(root, 0);

	// Pele's split: the first `split` main branches go right, the rest left, balancing heights.
	const main = visibleChildren(root, 0, collapsedIds);
	const total = main.reduce((sum, child) => sum + (blockHeight.get(child.id) ?? 0), 0);
	let split = main.length;
	let best = Infinity;
	let prior = Infinity;
	let above = 0;
	for (let n = 1; n < main.length; n++) {
		above += blockHeight.get(main[n - 1]?.id ?? '') ?? 0;
		const imbalance = Math.abs(2 * above - total + (2 * n - main.length) * gaps.rootSibling);
		if (n === previousSplit) prior = imbalance;
		if (imbalance < best) {
			best = imbalance;
			split = n;
		}
	}
	// Avoid moving whole branches across the root for a small change in wrapped height.
	if (previousSplit !== undefined && Number.isFinite(prior) && prior <= best + Math.max(2 * gaps.rootSibling, total * 0.1)) {
		split = previousSplit;
	}
	for (const [from, to, side] of [[0, split, 1], [split, main.length, -1]] as const) {
		if (from >= to) continue;
		const group = main.slice(from, to);
		const mid = stack(group, 1, gaps.rootSibling);
		for (const child of group) {
			blockTop.set(child.id, (offsetInStack.get(child.id) ?? 0) - mid);
			sideOf.set(child.id, side);
		}
	}

	const positions = new Map<string, NodePlacement>();
	const edges: EdgePathSpec[] = [];
	positions.set(root.id, { x: 0, y: 0, side: 0 });
	const place = (node: MapNode, depth: number, x: number, y: number) => {
		const parentBox = box(node.id);
		for (const child of visibleChildren(node, depth, collapsedIds)) {
			if (depth > 0) {
				sideOf.set(child.id, sideOf.get(node.id) ?? 1);
				blockTop.set(child.id, (blockTop.get(node.id) ?? 0) + (kidsShift.get(node.id) ?? 0) + (offsetInStack.get(child.id) ?? 0));
			}
			const side = sideOf.get(child.id) ?? 1;
			const childBox = box(child.id);
			const childX = x + side * (parentBox.width / 2 + (depth === 0 ? gaps.rootLevel : gaps.level) + childBox.width / 2);
			const childY = (blockTop.get(child.id) ?? 0) + (topInBlock.get(child.id) ?? 0) + childBox.height / 2;
			positions.set(child.id, { x: childX, y: childY, side });
			const x0 = x + side * (parentBox.width / 2);
			const x1 = childX - side * (childBox.width / 2);
			const cx = (x0 + x1) / 2;
			edges.push({
				childId: child.id,
				parentId: node.id,
				depth: depth + 1,
				d: `M${fmt(x0)},${fmt(y)}C${fmt(cx)},${fmt(y)} ${fmt(cx)},${fmt(childY)} ${fmt(x1)},${fmt(childY)}`,
			});
			place(child, depth + 1, childX, childY);
		}
	};
	place(root, 0, 0, 0);
	return finalizeBounds(positions, edges, sizes);
}

/** Pele's indented outline with adjustable row gaps. With `normal` spacing it reproduces Pele. */
function layoutOutline(
	root: MapNode,
	sizes: ReadonlyMap<string, BoxSize>,
	collapsedIds: ReadonlySet<string>,
	spacing: SpacingId,
): ComputedLayout {
	const gaps = OUTLINE_GAPS[spacing];
	const positions = new Map<string, NodePlacement>();
	const edges: EdgePathSpec[] = [];
	const lastAttach = new Map<string, number>();
	let cursor = 0;

	const visit = (node: MapNode, depth: number, parent: MapNode | null) => {
		if (depth === 1) cursor += gaps.branch;
		const b = sizeOf(sizes, node.id);
		const x = depth * OUTLINE_INDENT + b.width / 2;
		const y = cursor + b.height / 2;
		cursor += b.height + gaps.row;
		positions.set(node.id, { x, y, side: depth === 0 ? 0 : 1 });

		if (parent) {
			const pPos = positions.get(parent.id) ?? { x: 0, y: 0 };
			const pBox = sizeOf(sizes, parent.id);
			const reach = depth === 1 ? Math.min(Math.max(12, pBox.height / 2), OUTLINE_INDENT - 8) : 12;
			const fx = pPos.x - pBox.width / 2 + Math.min(reach, pBox.width / 2);
			const from = lastAttach.get(parent.id) ?? pPos.y + pBox.height / 2;
			const to = x - b.width / 2;
			const r = Math.max(0, Math.min(8, to - fx, y - from));
			lastAttach.set(parent.id, y - r);
			edges.push({
				childId: node.id,
				parentId: parent.id,
				depth,
				d: `M${fmt(fx)},${fmt(from)}V${fmt(y - r)}Q${fmt(fx)},${fmt(y)} ${fmt(fx + r)},${fmt(y)}H${fmt(to)}`,
			});
		}
		for (const child of visibleChildren(node, depth, collapsedIds)) visit(child, depth + 1, node);
	};
	visit(root, 0, null);
	return finalizeBounds(positions, edges, sizes);
}

function finalizeBounds(
	positions: Map<string, NodePlacement>,
	edges: EdgePathSpec[],
	sizes: ReadonlyMap<string, BoxSize>,
): ComputedLayout {
	let minX = Infinity;
	let maxX = -Infinity;
	let minY = Infinity;
	let maxY = -Infinity;
	for (const [id, pos] of positions) {
		const b = sizeOf(sizes, id);
		minX = Math.min(minX, pos.x - b.width / 2);
		maxX = Math.max(maxX, pos.x + b.width / 2);
		minY = Math.min(minY, pos.y - b.height / 2);
		maxY = Math.max(maxY, pos.y + b.height / 2);
	}
	if (!Number.isFinite(minX)) {
		minX = -60;
		maxX = 60;
		minY = -30;
		maxY = 30;
	}
	return { positions, edges, minX, maxX, minY, maxY };
}
