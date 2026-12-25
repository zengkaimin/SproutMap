import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hasOwnStyle, loadSettingsData, setNoteStyle, styleFor } from '../src/map-style';
import { parseDoc } from '../src/model/parse';
import { CrossLinks } from '../src/model/cross-links';
import { assignLanes, LinkRouter } from '../src/render/cross-link-paths';
import { CrossLinkNavigation } from '../src/view/cross-link-navigation';
import { SproutMapView } from '../src/view/sprout-map-view';

test('existing notes start in smart mode and can follow a global or per-map preference', () => {
	const settings = loadSettingsData({ crossLinks: 'legacy', noteStyles: { 'map.md': { crossLinks: 1 } } });
	assert.equal(styleFor(settings, 'map.md').crossLinks, 'smart');
	setNoteStyle(settings, 'map.md', { crossLinks: 'all' });
	assert.equal(styleFor(loadSettingsData(settings), 'map.md').crossLinks, 'all');
	settings.crossLinks = 'hidden';
	assert.equal(styleFor(settings, 'other.md').crossLinks, 'hidden');
	setNoteStyle(settings, 'map.md', { crossLinks: 'hidden' });
	assert.equal(hasOwnStyle(settings, 'map.md'), false);
});

test('only a badge is needed for plain cross-links, other notes remain accessible', () => {
	for (const [note, only] of [
		['[[#^b|B]]', true], ['[[#^b]]\n  [[#^c|C]]', true], ['[[#^b|说明]]', false],
		['[[#^b|B]]\n  Keep this', false], ['Before [[#^b]]', false], ['[[#^missing]]', false],
		['[[#^b]] [[#^c]]', false], ['[[#^b]]\n  \x60[[#^b]]\x60', false],
	] as const) {
		const doc = parseDoc('- A\n  ' + note + '\n- B ^b\n- C ^c\n');
		const graph = new CrossLinks(doc);
		assert.equal(graph.onlyReferences(doc.root.children[0]!), only, note);
	}
});

test('outline links stay to the right of the widest topic and reuse only unoccupied lanes', () => {
	const a = { svgX: 100, svgY: 50, width: 60, height: 30 };
	const b = { svgX: 200, svgY: 150, width: 200, height: 30 };
	const router = new LinkRouter('compact', [a, b], 400, 240);
	assert.ok(router.rail > 330);
	assert.match(router.path(a, b), /^M132,62H\d+Q.*V.*Q.*H302$/);
	assert.match(router.path(b, a, 1), /^M302,162H\d+Q.*V.*Q.*H132$/);
	const intervals = [{ low: 50, high: 90 }, { low: 10, high: 40 }, { low: 20, high: 70 }];
	assert.deepEqual(assignLanes(intervals), [0, 0, 1]);
	assert.equal(Math.max(...assignLanes(Array(1000).fill(intervals[0]))), 11);
});

test('same-side curves do not double back across the full width of a balanced map', () => {
	const a = { svgX: 150, svgY: 240, width: 120, height: 34 };
	const b = { svgX: 830, svgY: 325, width: 150, height: 34 };
	const middle = { svgX: 550, svgY: 280, width: 160, height: 100 };
	for (const layout of ['balanced', 'left', 'right', 'vertical', 'radial'] as const) {
		const path = new LinkRouter(layout, [a, b, middle], 990, 500).path(a, b);
		assert.match(path, /^M[\d.,]+C[\d., ]+$/);
		const args = path.slice(1).split(/[C ,]/).map(Number);
		assert.equal(args.length, 8);
		for (let i = 0; i < args.length; i += 2) assert.ok(args[i]! >= a.svgX - 62 && args[i]! <= b.svgX + 77, path);
	}
});

// Give the real navigation and view methods a synthetic canvas. No vault access is needed.
function linkView() {
	const doc = parseDoc('# AEO\n## Tools\n- Generator\n## Files\n- LLMs.txt\n');
	const [tools, files] = doc.root.children;
	const from = tools!.children[0]!, to = files!.children[0]!;
	const size = { width: 600, height: 400 };
	const ui = {
		createDiv() { return ui; }, createSpan() { return ui; }, createEl() { return ui; },
		empty() {}, toggleClass() {}, removeClass() {}, addEventListener() {}, focus() {}, getBoundingClientRect: () => size,
	} as unknown as HTMLElement;
	const nav = new CrossLinkNavigation(ui, ui, () => {});
	const offset = { x: 460, y: 200 };
	const viewport = {
		scale: .75, viewportToSvg: () => ({ ...offset }),
		centerOn(x: number, y: number) { offset.x = x; offset.y = y; },
	};
	const nodes = new Map([
		[from.id, { id: from.id, svgX: 420, svgY: 215 }], [to.id, { id: to.id, svgX: 415, svgY: 310 }],
	]);
	const saved: string[] = [];
	const view = Object.assign(Object.create(SproutMapView.prototype), {
		doc, revision: 0, accessVersion: 0, selectedId: from.id, linkNav: nav, viewportEl: ui, viewport, rendered: { nodes },
		undoStack: [], redoStack: [], collapsedIds: new Set<string>(), plugin: { getStyleForFile: () => ({ fontSize: 15 }) },
		requestSave() { saved.push(view.data); }, updateHistoryUi() {}, renderMap() {}, redrawAt() {}, revealNode() {},
		selectNode(id: string) { view.selectedId = id; },
	});
	return { view, nav, from, to, files: files!, saved, viewport, offset, size };
}

test('create, remove from the incoming end, undo and redo retain a single native block anchor', () => {
	const { view, from, to, saved } = linkView();
	view.startLink(from.id);
	view.finishLink(to.id);
	assert.equal(saved.length, 1);
	assert.match(saved[0]!, /\[\[#\^sm-[a-z0-9]+\|LLMs.txt\]\]/);
	const panel = { close() {}, open(options: unknown) { Object.assign(panel, options); } };
	view.linkPanel = panel;
	view.stylePanel = { close() {} };
	view.positionLinks = () => {};
	view.openLinks(to.id);
	const link = view.connections().neighbours.get(to.id).get(from.id).incoming;
	view.linkPanel.remove(link);
	assert.equal(view.connections().links.length, 0);
	assert.ok(saved[1]?.includes('LLMs.txt ^sm-'));
	view.undo();
	assert.equal(saved[2], saved[0]);
	view.undo();
	assert.equal(saved[3], '# AEO\n## Tools\n- Generator\n## Files\n- LLMs.txt\n');
	view.redo();
	assert.equal(saved[4], saved[0]);
	assert.equal(view.connections().links.length, 1);
});

test('a locked map can temporarily reveal a folded target, resize and return without a write', () => {
	const { view, nav, from, to, files, saved, viewport, offset, size } = linkView();
	view.locked = true;
	view.startLink(from.id);
	assert.equal(nav.source, undefined);
	view.collapsedIds.add(files.id);
	view.followLink(from.id, to.id);
	assert.equal(view.selectedId, to.id);
	assert.equal(view.collapsedIds.has(files.id), false);
	assert.equal(viewport.scale, 13 / 15);
	size.width = 330;
	view.rendered.nodes.get(from.id).svgX += 35;
	view.returnFromLink();
	assert.equal(view.selectedId, from.id);
	assert.equal(viewport.scale, .75);
	assert.deepEqual(offset, { x: 495, y: 200 });
	assert.equal(view.collapsedIds.has(files.id), true);
	view.followLink(from.id, to.id);
	nav.keepFold(files.id);
	view.returnFromLink();
	assert.equal(view.collapsedIds.has(files.id), false);
	assert.deepEqual(saved, []);
});

test('return history follows renamed topics and skips deleted destinations', async () => {
	const { view, from, to, nav } = linkView();
	view.followLink(from.id, to.id);
	await view.handleEditCommit(from.id, 'Changed', false, false, 'done');
	assert.equal(nav.pop()?.name, 'Changed');
	view.followLink(from.id, to.id);
	view.deleteNode(from.id);
	assert.equal(nav.pop(), undefined);
});

test('an inline edit cannot create a conflicting block ID', async () => {
	const { view, from, saved } = linkView();
	view.startLink(from.id);
	view.finishLink(view.doc.root.children[1].children[0].id);
	const id = [...view.connections().blocks.keys()][0];
	const files = view.doc.root.children[1];
	for (const suffix of ['', ' ##']) {
		await view.handleEditCommit(files.id, 'Files ^' + id + suffix, false, false, 'done');
		assert.equal(files.text, 'Files');
	}
	assert.equal(saved.length, 1);
	assert.equal(view.connections().links.length, 1);
});

test('copying a qualified path keeps the internal target local and the external one outside the copy', async () => {
	const { view } = linkView();
	const raw = '# P\n## A\n[[#P#A#B]] [[#Q#A#B]]\n### B\n# Q\n## A\n### B\n# C\n- target';
	view.doc = parseDoc(raw);
	const [p, q, c] = view.doc.root.children;
	const source = p.children[0], target = c.children[0];
	view.flashShareSuccess = () => {};
	let clip = '';
	const old = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
	Object.defineProperty(globalThis, 'navigator', {
		configurable: true, value: { clipboard: {
			writeText(value: string) { clip = value; }, readText() { return clip; },
		} },
	});
	try {
		await view.copyMarkdown(source.id);
		assert.equal(view.getViewData(), raw);
		await view.pasteFromClipboard(target.id);
		const copy = target.children[0];
		const linked = view.connections().neighbours.get(copy.id);
		assert.ok(linked.has(copy.children[0].id), clip);
		assert.ok(!linked.has(source.children[0].id));
		assert.ok(linked.has(q.children[0].children[0].id));
	} finally {
		if (old) Object.defineProperty(globalThis, 'navigator', old);
		else Reflect.deleteProperty(globalThis, 'navigator');
	}
});
