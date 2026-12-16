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

test('label height follows wrapped lines and inline parts', () => {
	assert.equal(peleTextHeight(15, [{ center: 0 }]), 23);
	assert.equal(peleTextHeight(15, [{ center: -10 }, { center: 10 }]), 40);
	// A line holding a part is as tall as the part plus a quarter of the font size.
	assert.equal(peleTextHeight(15, [{ center: -33 }, { center: -33, partHeight: 20 }, { center: 12, partHeight: 62 }]), 90);
});
