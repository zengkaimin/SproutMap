import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cyclePanelFocus, revealPanelRow } from '../src/view/panel-focus';
import { selectionDetails } from '../src/view/map-controls';
import { SproutMapView } from '../src/view/sprout-map-view';
import { parseDoc } from '../src/model/parse';
import { ViewportController } from '../src/view/viewport';

test('canvas details include depth, branch state and only visible link counts', () => {
	assert.equal(selectionDetails(1, false, 0), 'Level 1 · Expanded');
	assert.equal(selectionDetails(2, true, 1), 'Level 2 · Collapsed · 1 related topic');
	assert.equal(selectionDetails(3, null, 2), 'Level 3 · 2 related topics');
	assert.equal(selectionDetails(2, null, 1, true), 'Level 2 · 1 related topic · Read-only');
});

test('a fast label edit can invalidate the graph before selecting another linked topic', () => {
	const doc = parseDoc('- A\n- B [[#^c]]\n- C ^c');
	const counts: number[] = [];
	const view = Object.assign(Object.create(SproutMapView.prototype), {
		doc, selectedId: doc.root.children[1]!.id, graph: undefined, collapsedIds: new Set(),
		viewport: { scale: 0.35 }, renderedStyle: { crossLinks: 'smart' },
		mapControls: { describe(_title: string, _level: number, _state: unknown, count: number) { counts.push(count); } },
	});
	view.updateMobileActions();
	view.renderedStyle.crossLinks = 'hidden';
	view.updateMobileActions();
	assert.deepEqual(counts, [1, 0]);
});

test('focus reveals the row with its heading, falling back to the control for an oversized row', () => {
	const box = (top: number, height: number) => ({ getBoundingClientRect: () => ({ top, height, bottom: top + height }) }) as HTMLElement;
	const body = Object.assign(box(100, 180), { scrollTop: 60, clientHeight: 180 });
	revealPanelRow(body, box(251, 26), box(210, 70));
	assert.equal(body.scrollTop, 66);
	revealPanelRow(body, box(123, 25), box(90, 64));
	assert.equal(body.scrollTop, 50);
	revealPanelRow(body, box(267, 26), box(60, 260));
	assert.equal(body.scrollTop, 69);
	revealPanelRow(body, box(124, 26), box(110, 80));
	assert.equal(body.scrollTop, 69);
});

test('Tab moves from the dialog to its buttons even when native tabbing skips all buttons', () => {
	const focus: number[] = [];
	const buttons = [0, 1, 2].map(i => ({ focus: () => focus.push(i) }));
	const panel = { querySelectorAll: () => buttons } as unknown as HTMLElement;
	const press = (i: number, shiftKey = false, ctrlKey = false) => cyclePanelFocus(panel,
		{ key: 'Tab', target: buttons[i] ?? panel, shiftKey, ctrlKey, preventDefault() {} } as unknown as KeyboardEvent);
	press(2, false, true);
	assert.deepEqual(focus, []);
	press(-1); press(1); press(1, true);
	press(2); press(0, true); press(-1, true);
	assert.deepEqual(focus, [0, 2, 0, 0, 2, 2]);
});

test('sheet pan is recomputed after rotating, preserves the original position and respects later gestures', () => {
	const viewport = new ViewportController({} as HTMLElement, { setCssProps() {}, toggleClass() {} } as unknown as HTMLElement, () => {});
	viewport.setSize({ width: 390, height: 700 });
	const topic = { svgX: 190, svgY: 620, width: 120, height: 32 };
	let sheet = 530;
	const view = Object.assign(Object.create(SproutMapView.prototype), {
		viewport, viewportEl: { getBoundingClientRect: () => ({ top: 40 }) },
		linkPanel: { sheetTop: () => sheet }, rendered: { nodes: new Map([['target', topic]]) },
	});
	const old = view.revealAboveLinkSheet('target');
	assert.equal(viewport.ty, -158);
	old();
	assert.equal(viewport.ty, 0);
	viewport.setSize({ width: 480, height: 218 }, true);
	sheet = 109;
	const rotated = view.revealAboveLinkSheet('target');
	assert.equal(viewport.svgToViewport(190, 620).y, 41);
	rotated();
	assert.equal(viewport.ty, -241);
	const manual = view.revealAboveLinkSheet('target');
	viewport.panBy(10, -8, false);
	manual();
	assert.equal(viewport.svgToViewport(190, 620).y, 33);
});
