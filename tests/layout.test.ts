import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, register, render } from 'pele/core';
import mindmap from 'pele/diagrams/mindmap';
import type { MindmapModel } from 'pele/diagrams/mindmap';
import { parseDoc } from '../src/model/parse';
import type { MapNode } from '../src/model/types';
import {
	type BoxSize,
	type LabelPart,
	type PelePlacement,
	computeCustomLayout,
	peleTextHeight,
	recoverPeleBoxes,
} from '../src/render/layout';
import type { SpacingId } from '../src/settings';

register(mindmap);

// Inline parts as RichLabels reserves them: chips, images, quotes.
const PARTS: Record<string, { width: number; height: number }> = {
	chip: { width: 46, height: 18 },
	image: { width: 156, height: 97 },
	quote: { width: 120, height: 42 },
};

const MD = [
	'- Central topic',
	'\t- Planning with a fairly long title that has to wrap onto more lines',
	'\t\t- Short',
	'\t\t- Tagged $$chip$$ item',
	'\t\t\t- Deep one',
	'\t\t\t- Deep two',
	'\t\t- Picture\\n$$image$$',
	'\t- Build',
	'\t\t- Notes\\n$$quote$$',
	'\t- Ship',
	'\t- Folded branch',
	'\t\t- Hidden',
	'\t- Last',
	'\t\t- One',
	'\t\t- Two',
].join('\n');

interface PeleRun {
	root: MapNode;
	collapsed: Set<string>;
	placed: Map<string, PelePlacement>;
	heights: Map<string, number>;
}

function runPele(layout: 'balanced' | 'compact', fontSize: number, maxNodeWidth = 240): PeleRun {
	const doc = parseDoc(MD);
	const folded = doc.root.children.find((n) => n.text === 'Folded branch');
	const collapsed = new Set(folded ? [folded.id] : []);
	const lines = ['mindmap'];
	const order: MapNode[] = [];
	const visit = (node: MapNode, depth: number) => {
		lines.push(`${'  '.repeat(depth + 1)}${node.id}[x]`);
		order.push(node);
		if (depth > 0 && collapsed.has(node.id)) return;
		for (const child of node.children) visit(child, depth + 1);
	};
	visit(doc.root, 0);
	const model = parse(lines.join('\n')) as unknown as MindmapModel;
	model.nodes.forEach((node, i) => {
		node.type = 0;
		node.descr = (order[i]?.text ?? '').replace(/\\n/g, '\n');
	});
	const compact = layout === 'compact';
	const { svg } = render(model as never, {
		fontSize,
		padding: 68,
		responsive: false,
		autoDirection: compact,
		maxWidth: compact ? Math.max(520, maxNodeWidth + 280) : undefined,
		directionBreakpoint: compact ? 100000 : undefined,
		math: (tex: string) => (PARTS[tex] ? { svg: '<g/>', ...PARTS[tex] } : null),
		config: { mindmap: { maxNodeWidth } },
	});

	const placed = new Map<string, PelePlacement>();
	const heights = new Map<string, number>();
	const nodeRe = /<g class="pele-node[^"]*" data-id="([^"]+)" transform="translate\(([-\d.]+),([-\d.]+)\)">([\s\S]*?)<\/g>/g;
	for (const match of svg.matchAll(nodeRe)) {
		const [, id = '', x = '0', y = '0', body = ''] = match;
		const rect = /^<rect x="[-\d.]+" y="[-\d.]+" width="([\d.]+)" height="([\d.]+)"/.exec(body);
		placed.set(id, {
			x: Number(x),
			y: Number(y),
			box: rect ? { width: Number(rect[1]), height: Number(rect[2]) } : undefined,
		});
		const parts: LabelPart[] = [];
		const baseline = (value: string) => parts.push({ center: Number(value) - fontSize * 0.35 });
		const single = /<text class="pele-label" x="[^"]*" y="([-\d.]+)"/.exec(body);
		if (single?.[1]) baseline(single[1]);
		for (const span of body.matchAll(/<tspan [^>]*y="([-\d.]+)"/g)) baseline(span[1] ?? '0');
		for (const part of body.matchAll(/<svg class="pele-math" x="[^"]*" y="([-\d.]+)" width="[^"]*" height="([\d.]+)"/g)) {
			const height = Number(part[2]);
			parts.push({ center: Number(part[1]) + height / 2, partHeight: height });
		}
		heights.set(id, peleTextHeight(fontSize, parts));
	}
	return { root: doc.root, collapsed, placed, heights };
}

function relayout(run: PeleRun, layout: 'balanced' | 'compact', spacing: SpacingId) {
	const boxes = recoverPeleBoxes(run.root, layout, run.collapsed, run.placed, (id) => run.heights.get(id) ?? 0);
	return { boxes, computed: computeCustomLayout(run.root, layout, boxes, run.collapsed, spacing) };
}

function overlaps(positions: Map<string, { x: number; y: number }>, boxes: Map<string, BoxSize>): string[] {
	const list = [...positions].map(([id, p]) => ({ id, p, b: boxes.get(id) ?? { width: 0, height: 0 } }));
	const hits: string[] = [];
	for (let i = 0; i < list.length; i++) {
		for (let j = i + 1; j < list.length; j++) {
			const a = list[i]!;
			const c = list[j]!;
			if (Math.abs(a.p.x - c.p.x) < (a.b.width + c.b.width) / 2 - 0.5 &&
				Math.abs(a.p.y - c.p.y) < (a.b.height + c.b.height) / 2 - 0.5) hits.push(`${a.id}/${c.id}`);
		}
	}
	return hits;
}

for (const layout of ['balanced', 'compact'] as const) {
	for (const fontSize of [13, 15, 19]) {
		test(`${layout} at normal spacing reproduces Pele's own layout (${fontSize}px)`, () => {
			const run = runPele(layout, fontSize);
			assert.ok(run.placed.size >= 14);
			const { computed } = relayout(run, layout, 'normal');
			for (const [id, at] of run.placed) {
				const pos = computed.positions.get(id);
				assert.ok(pos, `missing ${id}`);
				assert.ok(Math.abs(pos.x - at.x) < 0.05 && Math.abs(pos.y - at.y) < 0.05,
					`${id}: ours ${pos.x},${pos.y} vs Pele ${at.x},${at.y}`);
			}
		});
	}

	test(`${layout} spacing grows the map without overlapping topics`, () => {
		const run = runPele(layout, 15);
		const extent: number[] = [];
		for (const spacing of ['compact', 'normal', 'loose'] as const) {
			const { boxes, computed } = relayout(run, layout, spacing);
			assert.deepEqual(overlaps(computed.positions, boxes), [], spacing);
			extent.push(computed.maxY - computed.minY);
		}
		assert.ok(extent[0]! < extent[1]! && extent[1]! < extent[2]!, extent.join(' < '));
	});
}

test('radial separates wrapped, uneven and wide topics across the seam and between rings', () => {
	for (const count of [6, 10]) {
		const { root } = parseDoc(Array.from({ length: count }, (_, i) => ['- group ' + i,
			...Array.from({ length: count === 6 ? 5 : i + 4 }, (_, j) => '\t- task ' + j),
		].join('\n')).join('\n'));
		const boxes = new Map<string, BoxSize>([[root.id, { width: 140, height: 52 }]]);
		for (const [i, branch] of root.children.entries()) {
			boxes.set(branch.id, { width: i % 2 ? 235 : 100, height: 45 });
			branch.children.forEach((n, j) => boxes.set(n.id, { width: 215, height: count === 10 && j % 3 === 0 ? 136 : 31 }));
		}
		for (const spacing of ['compact', 'normal', 'loose'] as const) {
			const map = computeCustomLayout(root, 'radial', boxes, new Set(), spacing);
			assert.equal(map.positions.size, boxes.size);
			assert.deepEqual(overlaps(map.positions, boxes), [], spacing);
		}
	}
});

test('an empty map gaining its first branch uses the same right side as a fresh render', () => {
	const root = parseDoc('- Root\n\t- Branch').root;
	const map = computeCustomLayout(root, 'balanced', new Map(), new Set(), 'normal', 0);
	assert.equal(map.positions.get(root.children[0]!.id)?.side, 1);
});

test('a single radial branch fans outward instead of sending curves back through the root', () => {
	const root = parseDoc('- Root\n\t- Main\n\t\t- A\n\t\t- B\n\t\t- C').root;
	const branch = root.children[0]!;
	const sizes = new Map([[root.id, { width: 160, height: 48 }], [branch.id, { width: 86, height: 40 }]]);
	branch.children.forEach((c, i) => sizes.set(c.id, { width: i ? 220 : 48, height: 30 }));
	const map = computeCustomLayout(root, 'radial', sizes, new Set());
	assert.equal(map.edges.length, 4);
	for (const edge of map.edges.filter(e => e.depth === 2)) {
		// All four Bézier points below the root imply the entire curve is below it.
		const values = edge.d.match(/-?[\d.]+/g)!.map(Number);
		assert.equal(values.length, 8);
		assert.ok(values.every((v, i) => i % 2 === 0 || v > 24), edge.d);
	}
});

test('balanced keeps a close previous split but rebalances a heavy branch', () => {
	const { root } = parseDoc('- A\n- B\n- C\n- D\n- E');
	const boxes = new Map(root.children.map(n => [n.id, { width: 90, height: 40 }]));
	const sides = () => Array.from(computeCustomLayout(root, 'balanced', boxes, new Set(), 'normal', 3).positions.values(), n => n.side);
	assert.deepEqual(sides(), [0, 1, 1, 1, -1, -1]);
	boxes.get(root.children[0]!.id)!.height = 500;
	assert.deepEqual(sides(), [0, 1, -1, -1, -1, -1]);
});

test('label height follows wrapped lines and inline parts', () => {
	assert.equal(peleTextHeight(15, [{ center: 0 }]), 23);
	assert.equal(peleTextHeight(15, [{ center: -10 }, { center: 10 }]), 40);
	// A line holding a part is as tall as the part plus a quarter of the font size.
	assert.equal(peleTextHeight(15, [{ center: -33 }, { center: -33, partHeight: 20 }, { center: 12, partHeight: 62 }]), 90);
});
