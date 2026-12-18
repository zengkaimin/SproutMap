import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, register, render } from 'pele/core';
import mindmap from 'pele/diagrams/mindmap';
import type { MindmapModel } from 'pele/diagrams/mindmap';
import { parseDoc, parseOutline } from '../src/model/parse';
import { serializeDoc } from '../src/model/serialize';
import { displayText, extractTags, firstImage, firstLink, hasLatex, normalizeLatexForPele, normalizeNoteLines } from '../src/model/inline';
import { collectMapTags, descendantTaskStats } from '../src/model/tree';
import { buildProgressIconSvg, buildTaperedBranchPath, taperWidthsForDepth } from '../src/render/taper';
import { BoxSize, computeCustomLayout } from '../src/render/layout';
import {
	addChildNode,
	addSiblingNode,
	createStarterMarkdown,
	cycleNodeTask,
	deleteNodeById,
	findSpatialNeighbor,
	moveNodeAmongSiblings,
	pasteSubtree,
	reparentNode,
} from '../src/view/map-operations';
import type { NodeLayout } from '../src/render/pele-renderer';

register(mindmap);

test('add child, sibling, reorder, reparent, delete round-trip to clean Markdown', () => {
	const doc = parseDoc('- Sprout Map\n\t- Design\n\t- Build\n');
	assert.equal(doc.mode, 'item');

	const design = doc.root.children[0]!;
	const build = doc.root.children[1]!;

	const color = addChildNode(doc, design.id, 'Palette');
	assert.ok(color);

	const testNode = addSiblingNode(doc, build.id, false, 'Verify');
	assert.ok(testNode);

	assert.equal(moveNodeAmongSiblings(doc, testNode.id, -1), true);
	assert.equal(reparentNode(doc, color.id, testNode.id), true);
	// Disallow reparenting onto own descendant.
	assert.equal(reparentNode(doc, testNode.id, color.id), false);

	assert.equal(cycleNodeTask(doc, color.id, false), true);
	assert.equal(
		serializeDoc(doc).text,
		'- Sprout Map\n\t- Design\n\t- Verify\n\t\t- [ ] Palette\n\t- Build\n',
	);

	// Checkbox click toggles [ ] -> [x].
	assert.equal(cycleNodeTask(doc, color.id, true), true);
	assert.equal(
		serializeDoc(doc).text,
		'- Sprout Map\n\t- Design\n\t- Verify\n\t\t- [x] Palette\n\t- Build\n',
	);

	const res = deleteNodeById(doc, build.id);
	assert.equal(res.deleted, true);
	assert.equal(res.nextSelectedId, testNode.id);
	assert.equal(
		serializeDoc(doc).text,
		'- Sprout Map\n\t- Design\n\t- Verify\n\t\t- [x] Palette\n',
	);
});

test('paste subtree preserves hierarchy and generates clean Markdown', () => {
	const doc = parseDoc('- Root\n\t- A\n');
	const incoming = parseOutline('- B\n  - [ ] B1\n  - B2');
	const first = pasteSubtree(doc, doc.root.id, incoming);
	assert.ok(first);
	assert.equal(serializeDoc(doc).text, '- Root\n\t- A\n\t- B\n\t\t- [ ] B1\n\t\t- B2\n');
});

test('starter markdown parses cleanly as item-mode mind map', () => {
	const md = createStarterMarkdown('Project Plan');
	const doc = parseDoc(md);
	assert.equal(doc.mode, 'item');
	assert.equal(doc.root.text, 'Project Plan');
	assert.equal(doc.root.children.length, 2);
});

test('spatial navigation respects left/right layout sides', () => {
	const doc = parseDoc('- Root\n\t- RightA\n\t\t- RightA1\n\t- LeftB\n\t\t- LeftB1\n');
	const root = doc.root;
	const rightA = root.children[0]!;
	const rightA1 = rightA.children[0]!;
	const leftB = root.children[1]!;
	const leftB1 = leftB.children[0]!;

	const mkLayout = (id: string, x: number, y: number, side: -1 | 0 | 1): NodeLayout => ({
		id,
		x,
		y,
		svgX: x + 300,
		svgY: y + 200,
		width: 80,
		height: 30,
		side,
		section: 0,
		el: null as unknown as SVGGElement,
	});

	const layouts = new Map<string, NodeLayout>([
		[root.id, mkLayout(root.id, 0, 0, 0)],
		[rightA.id, mkLayout(rightA.id, 140, 0, 1)],
		[rightA1.id, mkLayout(rightA1.id, 260, 0, 1)],
		[leftB.id, mkLayout(leftB.id, -140, 0, -1)],
		[leftB1.id, mkLayout(leftB1.id, -260, 0, -1)],
	]);
	const empty = new Set<string>();

	assert.equal(findSpatialNeighbor(doc, layouts, root.id, 'right', empty), rightA.id);
	assert.equal(findSpatialNeighbor(doc, layouts, root.id, 'left', empty), leftB.id);
	assert.equal(findSpatialNeighbor(doc, layouts, rightA.id, 'right', empty), rightA1.id);
	assert.equal(findSpatialNeighbor(doc, layouts, rightA.id, 'left', empty), root.id);
	assert.equal(findSpatialNeighbor(doc, layouts, leftB.id, 'left', empty), leftB1.id);
	assert.equal(findSpatialNeighbor(doc, layouts, leftB.id, 'right', empty), root.id);
	// Collapsed node should not step into hidden children.
	assert.equal(findSpatialNeighbor(doc, layouts, rightA.id, 'right', new Set([rightA.id])), null);
});

test('Pele renders tricky Markdown labels (CJK, quotes, parens, brackets, links) safely', () => {
	const md = [
		'- 思维导图 (Sprout Map)',
		'\t- [ ] 支持 **加粗** 与 [[笔记|别名]]',
		'\t- 特殊字符: [a](https://pele.run) "引号" {花括号}',
		'\t\t- 子节点 ((圆括号))',
	].join('\n') + '\n';
	const doc = parseDoc(md);
	const lines = ['mindmap'];
	const flat: string[] = [];
	const walkBuild = (node: typeof doc.root, depth: number) => {
		lines.push(`${'  '.repeat(depth + 1)}${node.id}[x]`);
		flat.push(displayText(node.text));
		for (const c of node.children) walkBuild(c, depth + 1);
	};
	walkBuild(doc.root, 0);

	const model = parse(lines.join('\n')) as unknown as MindmapModel;
	model.nodes.forEach((n, i) => {
		n.type = 0;
		n.descr = flat[i] ?? 'Topic';
	});
	const out = render(model, { responsive: false, autoDirection: false });
	assert.ok(out.svg.includes('class="pele pele-mindmap"'));
	assert.ok(out.svg.includes('思维导图 (Sprout Map)'));
	assert.ok(out.svg.includes('别名'));
	assert.ok(out.svg.includes('((圆括号))'));
});

test('descendantTaskStats recursively computes parent progress', () => {
	const doc = parseDoc(
		[
			'- Launch',
			'\t- Design',
			'\t\t- [x] Mockups',
			'\t\t- [ ] Tokens',
			'\t- Engineering',
			'\t\t- [x] Core',
			'\t\t- [x] Tests',
			'\t- Notes only',
		].join('\n') + '\n',
	);
	assert.deepEqual(descendantTaskStats(doc.root), { done: 3, total: 4 });
	assert.deepEqual(descendantTaskStats(doc.root.children[0]!), { done: 1, total: 2 });
	assert.deepEqual(descendantTaskStats(doc.root.children[1]!), { done: 2, total: 2 });
	assert.deepEqual(descendantTaskStats(doc.root.children[2]!), { done: 0, total: 0 });
});

test('tapered branch builder turns cubic Béziers into closed organic paths', () => {
	const { startRadius, endRadius } = taperWidthsForDepth(1);
	assert.ok(startRadius > endRadius);
	const path = buildTaperedBranchPath('M51.06,0C77.06,0 77.06,-35.5 103.06,-35.5', startRadius, endRadius);
	assert.ok(path !== null);
	assert.ok(path.startsWith('M'));
	assert.ok(path.includes('A'));
	assert.ok(path.endsWith('Z'));
	assert.equal(buildTaperedBranchPath('M0,0 L10,10', 4, 1), null);
});

test('progress ring SVG covers 0%, partial, and 100% states', () => {
	const empty = buildProgressIconSvg(0, 3);
	assert.ok(empty.includes('<circle'));
	assert.ok(!empty.includes('<path'));

	const partial = buildProgressIconSvg(2, 4);
	assert.ok(partial.includes('<circle'));
	assert.ok(partial.includes('<path'));

	const complete = buildProgressIconSvg(3, 3);
	assert.ok(complete.includes('fill="currentColor"'));
	assert.ok(complete.includes('<path'));
	const bounds = (svg: string) => svg.match(/<circle cx="[^"]+" cy="[^"]+" r="[^"]+"/)?.[0];
	assert.ok(bounds(empty));
	assert.equal(bounds(empty), bounds(partial));
	assert.equal(bounds(empty), bounds(complete));
});

test('note normalization and Markdown continuation round-trip', () => {
	assert.deepEqual(normalizeNoteLines('\n  \nFirst line\nSecond line\n\n'), ['First line', 'Second line']);
	assert.deepEqual(normalizeNoteLines('   \n  '), []);

	const doc = parseDoc('- Root\n\t- Topic\n\t\t- Child\n');
	const topic = doc.root.children[0]!;
	topic.notes = normalizeNoteLines('Detail line 1\nDetail line 2\n');
	const md = serializeDoc(doc).text;
	assert.equal(md, '- Root\n\t- Topic\n\t\tDetail line 1\n\t\tDetail line 2\n\t\t- Child\n');
	// Re-parsing restores the exact notes cleanly.
	const reparsed = parseDoc(md);
	assert.deepEqual(reparsed.root.children[0]?.notes, ['Detail line 1', 'Detail line 2']);
});

test('extractTags and collectMapTags handle CJK, nested tags, and ignore code/hex/links', () => {
	assert.deepEqual(extractTags('Design #高优先级 #work/ui `code #skip` #ff00aa https://a.b#frag'), [
		'高优先级',
		'work/ui',
	]);
	assert.deepEqual(extractTags('Link [[Note#Section]] and #Idea #idea'), ['Idea']);

	const doc = parseDoc('- Root #plan\n\t- A #plan #urgent\n\t- B #urgent\n');
	const summary = collectMapTags(doc.root);
	assert.equal(summary.length, 2);
	assert.equal(summary[0]?.count, 2);
	assert.equal(summary[1]?.count, 2);
});

test('firstImage detects wikilink and Markdown image embeds cleanly', () => {
	assert.deepEqual(firstImage('Look ![[diagram.png|Architecture]]'), {
		linkpath: 'diagram.png',
		alt: 'Architecture',
	});
	assert.deepEqual(firstImage('![Cover](https://example.com/a.webp)'), {
		url: 'https://example.com/a.webp',
		alt: 'Cover',
	});
	// Pure image embed should not be mistaken for a regular link.
	assert.equal(firstLink('![[photo.jpg]]'), null);
	assert.equal(firstImage('[[Just a note]]'), null);
});

test('LaTeX normalization converts inline $...$ to Pele $$...$$ without breaking currency', () => {
	assert.equal(normalizeLatexForPele('Energy $E = mc^2$ and $$a^2+b^2$$'), 'Energy $$E = mc^2$$ and $$a^2+b^2$$');
	assert.equal(normalizeLatexForPele('Price is $5 or $10.50'), 'Price is $5 or $10.50');
	assert.equal(hasLatex('Solve $x + 1 = 0$'), true);
	assert.equal(hasLatex('Costs $5 today'), false);

	// Verify Pele invokes math resolver on normalized labels.
	const m = parse('mindmap\n  n0[x]\n    n1[x]\n') as unknown as Parameters<typeof mindmap.render>[0];
	m.nodes[0]!.type = 0;
	m.nodes[0]!.descr = 'Math';
	m.nodes[1]!.type = 0;
	m.nodes[1]!.descr = displayText('Euler $e^{i\\pi}+1=0$');
	let seenTex = '';
	const out = render(m, {
		responsive: false,
		autoDirection: false,
		math: (tex) => {
			seenTex = tex;
			return { svg: '<svg width="40" height="16"></svg>', width: 40, height: 16 };
		},
	});
	assert.equal(seenTex, 'e^{i\\pi}+1=0');
	assert.ok(out.svg.includes('pele-math'));
});

test('custom layouts (right, left, vertical, radial) compute valid positions and edges', () => {
	const doc = parseDoc('- Root\n\t- Branch A\n\t\t- Leaf 1\n\t\t- Leaf 2\n\t- Branch B\n\t- Branch C\n');
	const sizes = new Map<string, BoxSize>();
	const fillSizes = (n: typeof doc.root) => {
		sizes.set(n.id, { width: 90, height: 30 });
		for (const c of n.children) fillSizes(c);
	};
	fillSizes(doc.root);
	const empty = new Set<string>();

	const right = computeCustomLayout(doc.root, 'right', sizes, empty);
	assert.equal(right.edges.length, 5);
	for (const c of doc.root.children) {
		const pos = right.positions.get(c.id)!;
		assert.ok(pos.x > 0 && pos.side === 1);
	}

	const left = computeCustomLayout(doc.root, 'left', sizes, empty);
	for (const c of doc.root.children) {
		const pos = left.positions.get(c.id)!;
		assert.ok(pos.x < 0 && pos.side === -1);
	}

	const vert = computeCustomLayout(doc.root, 'vertical', sizes, empty);
	const rootPos = vert.positions.get(doc.root.id)!;
	for (const c of doc.root.children) {
		const pos = vert.positions.get(c.id)!;
		assert.ok(pos.y > rootPos.y);
	}
	// Siblings should be ordered left to right without horizontal overlap.
	const xs = doc.root.children.map((c) => vert.positions.get(c.id)!.x);
	assert.ok(xs[0]! < xs[1]! && xs[1]! < xs[2]!);

	const radial = computeCustomLayout(doc.root, 'radial', sizes, empty);
	assert.equal(radial.edges.length, 5);
	assert.deepEqual(radial.positions.get(doc.root.id), { x: 0, y: 0, side: 0 });
	// All radial children should lie at a positive distance from the origin.
	for (const c of doc.root.children) {
		const p = radial.positions.get(c.id)!;
		assert.ok(Math.hypot(p.x, p.y) > 100);
	}
});

test('spatial navigation adapts cleanly to vertical and compact layouts', () => {
	const doc = parseDoc('- Root\n\t- A\n\t\t- A1\n\t- B\n');
	const root = doc.root;
	const a = root.children[0]!;
	const a1 = a.children[0]!;
	const b = root.children[1]!;

	const mk = (id: string, x: number, y: number, side: -1 | 0 | 1): NodeLayout => ({
		id,
		x,
		y,
		svgX: x + 200,
		svgY: y + 200,
		width: 80,
		height: 30,
		side,
		section: 0,
		el: null as unknown as SVGGElement,
	});
	const empty = new Set<string>();

	const vertLayouts = new Map<string, NodeLayout>([
		[root.id, mk(root.id, 0, 0, 0)],
		[a.id, mk(a.id, -80, 90, -1)],
		[a1.id, mk(a1.id, -80, 180, -1)],
		[b.id, mk(b.id, 80, 90, 1)],
	]);
	assert.equal(findSpatialNeighbor(doc, vertLayouts, root.id, 'down', empty, 'vertical'), a.id);
	assert.equal(findSpatialNeighbor(doc, vertLayouts, a.id, 'right', empty, 'vertical'), b.id);
	assert.equal(findSpatialNeighbor(doc, vertLayouts, a.id, 'down', empty, 'vertical'), a1.id);
	assert.equal(findSpatialNeighbor(doc, vertLayouts, a1.id, 'up', empty, 'vertical'), a.id);

	const compactLayouts = new Map<string, NodeLayout>([
		[root.id, mk(root.id, 40, 0, 0)],
		[a.id, mk(a.id, 70, 40, 1)],
		[a1.id, mk(a1.id, 100, 80, 1)],
		[b.id, mk(b.id, 70, 120, 1)],
	]);
	assert.equal(findSpatialNeighbor(doc, compactLayouts, root.id, 'down', empty, 'compact'), a.id);
	assert.equal(findSpatialNeighbor(doc, compactLayouts, a.id, 'down', empty, 'compact'), a1.id);
	assert.equal(findSpatialNeighbor(doc, compactLayouts, a1.id, 'down', empty, 'compact'), b.id);
	assert.equal(findSpatialNeighbor(doc, compactLayouts, a1.id, 'left', empty, 'compact'), a.id);
});
