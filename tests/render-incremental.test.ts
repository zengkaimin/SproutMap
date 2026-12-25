import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDoc } from '../src/model/parse';
import { countDescendants, descendantTaskStats, indexSubtrees, walk } from '../src/model/tree';
import { hasQuotedLabel, literalReplacement, patchPlainLabel } from '../src/render/node-cache';
import { LabelWidths } from '../src/render/label-widths';
import { animateLayout, layoutDelta } from '../src/render/layout-motion';
import type { RenderedMap } from '../src/render/pele-renderer';
import { ViewportController } from '../src/view/viewport';

test('subtree index includes hidden descendants but excludes self and cancelled tasks', () => {
	const { root } = parseDoc('- [x] Root\n    - [ ] Branch\n        - [-] Removed\n        - [X] Done\n    - [?] Custom');
	const stats = indexSubtrees(root);
	walk(root, node => {
		assert.deepEqual(stats.get(node.id), { count: countDescendants(node), ...descendantTaskStats(node) });
	});
	assert.deepEqual(stats.get(root.id), { count: 4, total: 3, done: 1 });
});

test('regular note dots may be reused but quoted summaries and section tails must be redrawn', () => {
	const node = parseDoc('- A\n  > old text\n- B').root.children[0]!;
	assert.equal(hasQuotedLabel(node), true);
	node.notes = [' [[#^other|custom caption]]'];
	assert.equal(hasQuotedLabel(node), false);
	const heading = parseDoc('# Head\n- A\n\n> [!warning] old\n> text').root;
	assert.ok(heading.section?.tail.length);
	assert.equal(hasQuotedLabel(heading), true);
});

test('only a complete literal or the final visible run following a tag can be patched', () => {
	assert.equal(literalReplacement('任务甲', '任务乙', '任务甲', false), '任务乙');
	assert.equal(literalReplacement('**项目** #tag 甲', '**项目** #tag 乙', ' 甲', true), ' 乙');
	assert.equal(literalReplacement('甲 #tag 甲', '乙 #tag 乙', ' 甲', true), null);
	assert.equal(literalReplacement('[[a|甲]]', '[[a|乙]]', '甲', false), null);
	assert.equal(literalReplacement('标签甲', '标签乙', '甲', false), null);
});

test('a suffix inside a hidden comment must never replace visible or exported text', () => {
	for (const marker of ['%%', '<!--']) {
		const prefix = '#tag 甲' + marker + '#tag ';
		assert.equal(literalReplacement(prefix + '甲', prefix + '密', ' 甲', true), null);
	}
});

test('same character count cannot bypass line breaking after a space or script change', () => {
	const old = '1'.repeat(30);
	for (const replacement of [' ', '汉', '-', 'a']) {
		const value = old.slice(0, 15) + replacement + old.slice(16);
		assert.equal(literalReplacement(old, value, old, false), null);
	}
});

test('label patches require stable metrics and invalidate the old cache key for undo', () => {
	const ctx = { font: '', measureText: (s: string) => ({ width: s === 'iii' && ctx.font.startsWith('560') ? 12 : 24 }) };
	const doc = { fonts: { status: 'loaded' }, createElement: () => ({ getContext: () => ctx }) } as unknown as Document;
	const widths = new LabelWidths();
	widths.begin(doc, 'Test');
	widths.finish();
	const node = parseDoc('- abc').root;
	const text = { textContent: 'abc', hasAttribute: () => false };
	const el = { ownerDocument: doc, isConnected: true, querySelector: () => text,
		classList: { contains: () => true, remove() {} } };
	const cache = { key: 'abc' };
	const map = { nodes: new Map([[node.id, { el, cache, side: 1, width: 60 }]]) } as unknown as RenderedMap;
	const patch = (maxWidth = 240) => patchPlainLabel(map, node, 'abc', widths, 15, 'Test', maxWidth);
	node.text = 'iii';
	assert.equal(patch(), false);
	node.text = 'def';
	assert.equal(patch(50), false);
	assert.equal(text.textContent, 'abc');
	assert.equal(cache.key, 'abc');
	assert.equal(patch(), true);
	assert.equal(text.textContent, 'def');
	assert.equal(cache.key, '');
});

test('motion accounts for anchor compensation or the root offset, never both', () => {
	const map = (x: number, y: number) => ({ rootOffsetX: x, rootOffsetY: y,
		nodes: new Map([['anchor', { x: x * 2, y: y * 2 }]]) }) as unknown as RenderedMap;
	const before = map(10, 30), after = map(40, 5);
	assert.deepEqual(layoutDelta(before, after, 'anchor'), { x: 60, y: -50 });
	assert.deepEqual(layoutDelta(before, after, null), { x: -30, y: 25 });
});

test('reduced motion and large maps skip all layout animations', () => {
	const win = { matchMedia: () => ({ matches: true }) };
	const svg = { ownerDocument: { defaultView: win }, animate: () => assert.fail() };
	const map = { svg, nodes: new Map([['a', {}]]) } as unknown as RenderedMap;
	assert.deepEqual(animateLayout(map, map, null), []);
	win.matchMedia = () => ({ matches: false });
	const large = { ...map, nodes: { size: 301 } } as unknown as RenderedMap;
	assert.deepEqual(animateLayout(large, map, null), []);
	assert.deepEqual(animateLayout(map, large, null), []);
});

test('overview uses separate entry and exit thresholds while pinching', () => {
	const toggles: boolean[] = [];
	const stage = { setCssProps() {}, toggleClass: (name: string, on: boolean) => {
		assert.equal(name, 'sm-overview');
		toggles.push(on);
	} } as unknown as HTMLElement;
	const view = new ViewportController({} as HTMLElement, stage, () => {});
	for (const scale of [1, 0.4, 0.39, 0.42, 0.38, 0.47, 0.48, 0.41]) {
		view.scale = scale;
		view.apply();
	}
	assert.deepEqual(toggles, [true, false]);
});
