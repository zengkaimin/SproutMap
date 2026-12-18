import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pngSize, PngSizeError, mapToPng } from '../src/render/export';
import { clipLabel, wrapLabel } from '../src/render/text-fit';
import { LabelWidths } from '../src/render/label-widths';
import { RichLabels } from '../src/render/rich-label';
import { DEFAULT_SETTINGS } from '../src/settings';
import { defaultStyle, needsMapRender } from '../src/map-style';
import { parseDoc } from '../src/model/parse';
import { SproutMapView } from '../src/view/sprout-map-view';

test('PNG limits cap area and edge independently while preserving small maps at 2×', () => {
	for (const mobile of [true, false]) {
		assert.deepEqual(pngSize(500, 300, mobile), { width: 1000, height: 600 });
		const square = pngSize(4000, 4000, mobile);
		assert.equal(square.width, square.height);
		assert.ok(square.width * square.height <= (mobile ? 8 : 16) * 1024 ** 2);
		const edge = mobile ? 8192 : 16384;
		assert.deepEqual(pngSize(250, 10000, mobile), { width: Math.floor(edge / 40), height: edge });
		for (const width of [0, -1, NaN, Infinity, 103040]) assert.throws(() => pngSize(width, 347, mobile), PngSizeError);
	}
});

test('a huge radial PNG is rejected before cloning the SVG or allocating an image', async () => {
	const svg = { getAttribute: () => '25480', cloneNode: () => assert.fail('must not clone') };
	await assert.rejects(mapToPng(svg as unknown as SVGSVGElement, {} as HTMLElement, 'card', false), PngSizeError);
});

test('clipping and wrapping preserve combining marks and emoji sequences', () => {
	const text = '中👩‍💻e\u0301文';
	const units = new Intl.Segmenter();
	const measure = (value: string) => [...units.segment(value)].length;
	assert.equal(clipLabel(text, 3, measure), '中👩‍💻…');
	assert.deepEqual(wrapLabel(text, 2, measure), ['中👩‍💻', 'e\u0301文']);
	assert.equal(wrapLabel(text, 0, measure).join(''), text);
});

test('rich text uses the view cache across renders and limits a long tag without editing the source', () => {
	let calls = 0;
	const ctx = { measureText: (s: string) => { calls++; return { width: s.length * 10 }; } };
	const doc = { createElement: () => ({ getContext: () => ctx }), fonts: { size: 1, check: () => true } } as unknown as Document;
	const widths = new LabelWidths();
	const tag = '#' + '产品迭代与交付计划'.repeat(5);
	const node = parseDoc('- Branch\n\t- ' + tag).root.children[0]!;
	const draw = () => {
		widths.begin(doc, 'Arial');
		const labels = new RichLabels(widths, 'test', 15, 140);
		const token = labels.label(node, null);
		const part = labels.resolver!(token.slice(2, -2), 15)!;
		widths.finish();
		assert.ok(part.width > 0 && part.width <= 120);
		assert.equal(node.text, tag);
	};
	draw();
	const first = calls;
	assert.ok(first > 0);
	draw();
	assert.equal(calls, first);
	widths.clear();
	draw();
	assert.equal(calls, first * 2);
});

test('palette changes preserve the SVG but geometry and line changes redraw it', () => {
	const style = defaultStyle(DEFAULT_SETTINGS);
	assert.equal(needsMapRender(undefined, style), true);
	assert.equal(needsMapRender(style, { ...style, palette: 'nordic' }), false);
	assert.equal(needsMapRender(style, { ...style, spacing: 'loose' }), true);
	assert.equal(needsMapRender(style, { ...style, branchShape: 'elbow' }), true);
	assert.equal(needsMapRender(style, { ...style, fontSize: 16 }), true);
});

test('hidden updates discard stale SVG once and stop before measuring or building any nodes', () => {
	let cleared = 0;
	const view = Object.assign(Object.create(SproutMapView.prototype), {
		layoutAnimations: [], openingFit: { tx: 12, ty: 10, scale: 1 }, viewport: { tx: 12, ty: 10, scale: 1 },
		viewportEl: { isShown: () => false }, stageEl: { empty: () => cleared++ },
		excerpts: { beginRender() {} }, rendered: { svg: {} }, scheduleTextCheck() {}, syncLinkedEditor() {},
	});
	for (let i = 0; i < 3; i++) view.renderMap();
	assert.equal(view.rendered, null);
	assert.equal(view.renderPending, true);
	assert.equal(view.needsFit, true);
	assert.equal(cleared, 1);
});
