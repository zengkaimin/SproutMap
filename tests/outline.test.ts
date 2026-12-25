import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildLineIndex } from '../src/model/line-index';
import { parseDoc } from '../src/model/parse';
import type { RenderedMap } from '../src/render/pele-renderer';
import { moveReadingPositions, rememberOutline, resumeOutline } from '../src/view/reading-position';
import { ViewportController } from '../src/view/viewport';
import { SproutMapView } from '../src/view/sprout-map-view';

function outline() {
	const doc = parseDoc('# Example\n' + Array.from({ length: 200 }, (_, i) => '- Label ' + i).join('\n'));
	const nodes = [doc.root, ...doc.root.children];
	const map = { width: 300, height: 7100, nodes: new Map(nodes.map(({ id }, i) =>
		[id, { id, svgX: 150, svgY: 40 + i * 35, width: 114, height: 28 }])) } as unknown as RenderedMap;
	const size = { width: 800, height: 550 };
	const viewport = new ViewportController({ getBoundingClientRect: () => size } as unknown as HTMLElement,
		{ setCssProps() {}, toggleClass() {}, addClass() {}, removeClass() {} } as unknown as HTMLElement, () => {});
	const index = buildLineIndex(doc);
	return { doc, map, viewport, index, nodes };
}

test('a long outline opens at the root, explicit fit still fits, and search restores a readable scale', () => {
	const { doc, map, viewport, nodes } = outline();
	const id = nodes[180]!.id;
	const view = Object.assign(Object.create(SproutMapView.prototype), {
		doc, rendered: map, viewport, style: () => ({ layout: 'compact', fontSize: 15 }),
		paintSearchHits() {}, selectNode(target: string) { this.selectedId = target; },
		collapsedIds: new Set(), searchHits: [id], searchUnfolded: new Set(),
	});
	view.fitInitialView();
	assert.equal(viewport.scale * 15, 13);
	assert.ok(viewport.svgToViewport(150, 40).y > 0);
	view.fitToView(false);
	assert.ok(viewport.scale < 0.1);
	view.locate = (target: string) => SproutMapView.prototype['locate'].call(view, target, false);
	view.goToHit(0);
	assert.equal(view.selectedId, id);
	assert.equal(viewport.scale * 15, 13);
	assert.equal(viewport.svgToViewport(150, map.nodes.get(id)!.svgY).y, 275);
});

test('an outline resumes its visible row after reparsing and renaming, without saving title text', () => {
	const a = outline(), b = outline();
	let data: unknown;
	const app = { loadLocalStorage: () => data, saveLocalStorage: (_: string, value: unknown) => { data = value; } };
	a.viewport.scale = 1.25;
	a.viewport.centerOn(150, 40 + 180 * 35, false);
	rememberOutline(app, 'A/File.md', a.map, a.viewport, a.doc.root.id, () => a.index);
	assert.doesNotMatch(JSON.stringify(data), /Label|Example/);
	moveReadingPositions(app, 'A', 'B');
	const resume = () => resumeOutline(app, 'B/File.md', b.map, b.viewport, 0.87, () => b.index);
	assert.equal(resume(), b.nodes[180]!.id);
	assert.equal(b.viewport.scale, 1.25);
	assert.equal(b.viewport.ty, a.viewport.ty);
	b.index.lines.push('');
	assert.equal(resume(), undefined);
	b.index.lines.pop();
	moveReadingPositions(app, 'B/File.md');
	assert.equal(resume(), undefined);
	data = [{ path: 'B/File.md', scale: Infinity, line: 1 }];
	assert.equal(resume(), undefined);
	const unavailable = () => { throw new Error('storage unavailable'); };
	assert.doesNotThrow(() => rememberOutline({ loadLocalStorage: unavailable, saveLocalStorage: unavailable },
		'B/File.md', b.map, b.viewport, null, () => b.index));
});
