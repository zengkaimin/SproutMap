import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDoc } from '../src/model/parse';
import { SproutMapView } from '../src/view/sprout-map-view';
import { ViewportController } from '../src/view/viewport';
import { addHandleSpec, branchAxis, collapseGeometry, type AddHandleSpec } from '../src/render/pele-renderer';
import type { EditSessionOptions } from '../src/view/editor-overlay';

// Exercise the actual key and commit handlers with just the SVG and Obsidian host stubbed.
function keyboardView() {
	const doc = parseDoc('- Root\n\t- First\n');
	const first = doc.root.children[0]!;
	const counts = { renders: 0, saves: 0, canvasFocus: 0 };
	let session: EditSessionOptions;
	const view = Object.assign(Object.create(SproutMapView.prototype), {
		doc, selectedId: first.id, undoStack: [], redoStack: [], collapsedIds: new Set(), layoutAnimations: [],
		viewportEl: { focus: () => counts.canvasFocus++ },
		viewport: { scale: 1, finishAnimation() {}, ensureVisible() {}, svgToViewport: () => ({ x: 0, y: 0 }) },
		plugin: { getStyleForFile: () => ({ layout: 'right', fontSize: 15, maxNodeWidth: 250 }) },
		editor: { open: (options: EditSessionOptions) => { session = options; } },
		requestSave: () => counts.saves++,
		renderMap: () => counts.renders++,
		rendered: { nodes: { get: () => ({
			width: 80, height: 30, section: 0,
			el: { classList: { add() {}, remove() {}, contains: () => false } },
		}) } },
	});
	const key = (key: string) => view.handleKeydown({ key, preventDefault() {} });
	const commit = (value: string, action: 'done' | 'add-child' | 'add-sibling') =>
		session.onCommit(session.nodeId, value, action);
	return { view, counts, key, commit, session: () => session, first };
}

for (const action of ['add-child', 'add-sibling'] as const) {
	test(`Tab then ${action} only saves completed titles and preserves history`, () => {
		const { view, counts, key, commit, session } = keyboardView();
		key('Tab');
		const created = session().nodeId;
		assert.equal(counts.saves, 0);
		assert.equal(view.getViewData(), '- Root\n\t- First\n');
		commit('新主题', action);
		assert.notEqual(session().nodeId, created);
		assert.deepEqual(counts, { renders: 2, saves: 1, canvasFocus: 0 });
		commit('下一个', 'done');
		const final = view.getViewData();
		assert.equal(final, '- Root\n\t- First\n\t\t- 新主题\n' +
			(action === 'add-child' ? '\t' : '') + '\t\t- 下一个\n');
		view.undo();
		assert.equal(view.getViewData(), '- Root\n\t- First\n\t\t- 新主题\n');
		view.undo();
		assert.equal(view.getViewData(), '- Root\n\t- First\n');
		view.redo();
		view.redo();
		assert.equal(view.getViewData(), final);
	});
}

test('unchanged text skips rendering and cancelling the next draft preserves the edit', () => {
	const { view, counts, key, commit, session } = keyboardView();
	key('F2');
	commit('First', 'done');
	assert.deepEqual(counts, { renders: 0, saves: 0, canvasFocus: 1 });
	key('F2');
	commit('Edited', 'add-sibling');
	assert.deepEqual(counts, { renders: 1, saves: 1, canvasFocus: 1 });
	session().onCancel(session().nodeId, true);
	assert.equal(view.getViewData(), '- Root\n\t- Edited\n');
	view.undo();
	assert.equal(view.getViewData(), '- Root\n\t- First\n');
});

test('invalid operations on a file title and unavailable moves leave redo and full undo history untouched', () => {
	const { view, counts } = keyboardView();
	view.doc = parseDoc('- A\n- B');
	const { root } = view.doc;
	const undo = Array.from({ length: 80 }, (_, i) => i);
	view.undoStack = [...undo];
	view.redoStack = ['redo'];
	view.toggleTask(root.id, false);
	view.toggleTask(root.children[0].id, true);
	view.reorderNode(root.children[0].id, -1);
	view.deleteNode('missing');
	view.triggerAddChild('missing');
	assert.deepEqual(view.redoStack, ['redo']);
	assert.deepEqual(view.undoStack, undo);
	assert.equal(counts.saves, 0);
});

test('cancelling a draft restores the previous selection, folded state and history including the oldest entry', () => {
	const { view, first, session } = keyboardView();
	view.undoStack = Array.from({ length: 80 }, (_, i) => i);
	view.redoStack = ['redo'];
	view.collapsedIds.add(first.id);
	view.triggerAddChild(first.id);
	assert.equal(view.collapsedIds.has(first.id), false);
	session().onCancel(session().nodeId, true);
	assert.equal(view.selectedId, first.id);
	assert.equal(view.collapsedIds.has(first.id), true);
	assert.equal(view.undoStack.length, 80);
	assert.equal(view.undoStack[0], 0);
	assert.deepEqual(view.redoStack, ['redo']);
});

test('Parent on an empty sibling draft discards the draft and goes up one level', () => {
	const { view, first, session } = keyboardView();
	view.triggerAddSibling(first.id, false);
	view.selectNode = (id: string) => { view.selectedId = id; };
	session().onCommit(session().nodeId, '', 'parent');
	assert.equal(view.selectedId, view.doc.root.id);
	assert.equal(view.doc.root.children.length, 1);
	assert.equal(view.undoStack.length, 0);
});

test('cancelling an empty preview never writes and Shift+Tab can leave the canvas', () => {
	const { view, counts, key, session } = keyboardView();
	view.handleKeydown({ key: 'Tab', shiftKey: true, preventDefault() { assert.fail('trapped'); } });
	assert.equal(session(), undefined);
	key('Tab');
	session().onCancel(session().nodeId, true);
	assert.equal(counts.saves, 0);
	assert.equal(view.undoStack.length, 0);
});

test('a stale deletion prompt cannot undo later edits', () => {
	const { view, first } = keyboardView();
	let restore: () => void;
	view.mobile = { clearUndo() {}, showUndo(count: number, fn: () => void) {
		assert.equal(count, 1);
		restore = fn;
	} };
	view.deleteNode(first.id);
	view.pushUndo();
	restore!();
	assert.equal(view.undoStack.length, 2);
});

// Minimal SVG group stub: tracks attributes and which node group it is attached to.
test('saved Markdown and line ownership share a revision across redraws, never across edits', () => {
	const { view, first, key, commit } = keyboardView();
	const index = view.getLineIndex();
	const original = view.getViewData();
	assert.equal(view.getLineIndex(), index);
	assert.equal(view.committedRevision().serialized.lines, index.byId);
	key('Tab');
	assert.equal(view.getViewData(), original);
	assert.equal(view.getLineIndex().byId.has(view.selectedId), false, 'never expose the preview to a split editor');
	commit('Second', 'done');
	const second = view.selectedId;
	const edited = view.getLineIndex();
	assert.equal(edited.lines.join('\n'), view.getViewData());
	assert.equal(edited.owners.get(2), second);
	assert.notEqual(index, edited);
	view.toggleTask(first.id, false);
	assert.equal(view.getLineIndex().lines[1], '\t- [ ] First');
	assert.equal(view.getViewData(), view.getLineIndex().lines.join('\n'));
	view.undo();
	assert.equal(view.getLineIndex().lines[1], '\t- First');
	view.undo();
	assert.equal(view.getViewData(), original);
	assert.equal(view.getLineIndex().byId.has(second), false);
	view.redo();
	assert.equal(view.getLineIndex().byId.get(second), 2);
});

function svgStub(log: string[] = []) {
	const attrs = new Map<string, string>();
	const children: { attrs: Map<string, string> }[] = [];
	const el = {
		attrs, parent: null as unknown,
		setAttribute: (k: string, v: string) => attrs.set(k, String(v)),
		getAttribute: (k: string) => attrs.get(k) ?? null,
		querySelector: (sel: string): unknown =>
			children.find((c) => sel.endsWith(`.${c.attrs.get('class') ?? ''}`)) ?? null,
		appendChild: (child: { attrs: Map<string, string> }) => { children.push(child); },
		remove: () => { el.parent = null; log.push('removed'); },
	};
	return el;
}

function selectionNode(
	id: string, side: number, classes: Set<string>, handles: Map<string, ReturnType<typeof svgStub>>,
	extra: { section?: number; addHandle?: AddHandleSpec } = {},
) {
	const el = {
		classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c),
			contains: (c: string) => classes.has(c) },
		ownerDocument: {
			createElementNS: (_ns: string, tag: string) => {
				const created = svgStub();
				created.setAttribute('tag', tag);
				return created;
			},
		},
		querySelector: (sel: string) => {
			const h = handles.get(sel);
			return h && h.parent === el ? h : null;
		},
		appendChild: (child: { attrs?: Map<string, string>; parent?: unknown }) => {
			child.parent = el;
			const cls = child.attrs?.get('class');
			if (cls) handles.set(`g.${cls}`, child as ReturnType<typeof svgStub>);
		},
	};
	return { id, side, x: side * 100, y: 0, width: 80, height: 30, section: extra.section ?? -1, addHandle: extra.addHandle, el };
}

test('arrow navigation reuses the SVG, moving the existing add handle to the selected node', () => {
	const { view, first, counts, key } = keyboardView();
	const handles = new Map<string, ReturnType<typeof svgStub>>();
	const classes = new Set(['sm-selected']);
	const rootClasses = new Set<string>(['sm-is-root']);
	const rootId = view.doc.root.id;
	const childNode = selectionNode(first.id, 1, classes, handles);
	const addHandle = svgStub();
	addHandle.setAttribute('class', 'sm-add-btn');
	childNode.el.appendChild(addHandle);
	view.rendered.nodes = new Map([
		[rootId, selectionNode(rootId, 0, rootClasses, handles)], [first.id, childNode],
	]);
	key('ArrowLeft');
	assert.equal(view.selectedId, rootId);
	assert.equal(handles.get('g.sm-add-btn'), addHandle);
	assert.equal(addHandle.parent, view.rendered.nodes.get(rootId).el);
	assert.equal(addHandle.attrs.get('data-id'), rootId);
	assert.equal(classes.has('sm-selected'), false);
	assert.equal(rootClasses.has('sm-is-root'), true);
	assert.equal(rootClasses.has('sm-selected'), true);
	assert.equal(counts.renders, 0);
	assert.equal(counts.saves, 0);
});

test('selection draws only the + handle, in the branch color at the spot computed at render', () => {
	const { view, first, key } = keyboardView();
	const handles = new Map<string, ReturnType<typeof svgStub>>();
	const rootId = view.doc.root.id;
	view.selectedId = rootId;
	const spec: AddHandleSpec = { x: 63, y: 0, hit: 16, stub: [-23, 0, -10.5, 0] };
	view.rendered.nodes = new Map([
		[rootId, selectionNode(rootId, 0, new Set(['sm-is-root', 'sm-selected']), handles)],
		[first.id, selectionNode(first.id, 1, new Set(), handles, { section: 2, addHandle: spec })],
	]);
	key('ArrowRight');
	assert.equal(view.selectedId, first.id);
	assert.equal(handles.has('g.sm-delete-btn'), false, 'no on-canvas delete handle');
	const add = handles.get('g.sm-add-btn')!;
	assert.equal(add.parent, view.rendered.nodes.get(first.id).el);
	assert.equal(add.attrs.get('transform'), 'translate(63,0)');
	assert.equal(add.attrs.get('color'), 'var(--pele-series-3)');
	const hit = add.querySelector('circle.sm-hit-area') as { attrs: Map<string, string> };
	assert.equal(hit.attrs.get('r'), '16');
	const stub = add.querySelector('line.sm-add-stub') as { attrs: Map<string, string> };
	assert.deepEqual(['x1', 'y1', 'x2', 'y2'].map((k) => stub.attrs.get(k)), ['-23', '0', '-10.5', '0']);
	assert.equal(stub.attrs.get('visibility'), 'visible');
	key('ArrowLeft');
	assert.equal(add.attrs.get('color'), 'var(--interactive-accent)', 'the central topic uses the accent');
});

test('branch controls start on the edge where child branches leave the topic', () => {
	const at = (layout: Parameters<typeof branchAxis>[0], depth: number, pos: { x: number; y: number }, side: -1 | 0 | 1) =>
		branchAxis(layout, depth, pos, 80, 30, side);
	assert.deepEqual(at('right', 1, { x: 150, y: 20 }, 1), { ux: 1, uy: 0, px: 40, py: 0 });
	assert.deepEqual(at('balanced', 1, { x: -150, y: 20 }, -1), { ux: -1, uy: 0, px: -40, py: 0 });
	assert.deepEqual(at('left', 0, { x: 0, y: 0 }, 0), { ux: -1, uy: 0, px: -40, py: 0 });
	assert.deepEqual(at('vertical', 1, { x: 90, y: 120 }, 1), { ux: 0, uy: 1, px: 0, py: 15 });
	assert.deepEqual(at('compact', 2, { x: 90, y: 120 }, 1), { ux: 1, uy: 0, px: 40, py: 0 });
	const radial = at('radial', 1, { x: 0, y: -200 }, 1);
	assert.ok(Math.abs(radial.ux) < 1e-9 && radial.uy === -1 && Math.abs(radial.px) < 1e-9 && radial.py === -15);
});

// Children start 25-46 units past the edge depending on layout and spacing (36 at normal).
const layouts = ['right', 'left', 'balanced', 'vertical', 'compact', 'radial'] as const;
const states = [
	{ name: 'leaf', count: undefined, reach: Infinity },
	{ name: 'expanded, children at 25', count: null, reach: 25 },
	{ name: 'expanded, children at 36', count: null, reach: 36 },
	{ name: 'expanded, children at 46', count: null, reach: 46 },
	{ name: 'collapsed 3', count: 3, reach: Infinity },
	{ name: 'collapsed 12', count: 12, reach: Infinity },
	{ name: 'collapsed 150', count: 150, reach: Infinity },
] as const;
for (const layout of layouts) {
	for (const state of states) {
		test(`${layout}, ${state.name}: + sits past the collapse control and short of the children`, () => {
			const axis = branchAxis(layout, 1, { x: 120, y: -90 }, 80, 30, 1);
			const geo = state.count === undefined ? null : collapseGeometry(axis, state.count);
			const inFan = state.count === null && layout !== 'compact';
			const reach = layout === 'compact' || layout === 'radial' ? Infinity : state.reach;
			const spec = addHandleSpec(axis, geo?.tail ?? 0, geo?.tailHit ?? 0, reach, inFan);
			const along = (spec.x - axis.px) * axis.ux + (spec.y - axis.py) * axis.uy;
			const across = Math.abs((spec.x - axis.px) * axis.uy - (spec.y - axis.py) * axis.ux);
			assert.ok(across < 0.05, 'the + stays on the branch line');
			if (geo) {
				// The dot is centered on the branch start; the badge begins 3 units past it.
				if (geo.badge) assert.equal(geo.at - (geo.tail - geo.at), 3);
				else assert.equal(geo.at, 0);
				// Nearest point of the collapse control lies outside the + hit area and visible circle.
				assert.ok(along - geo.tail >= spec.hit, `+ hit ${spec.hit} covers the control (${along - geo.tail})`);
				assert.ok(geo.hit >= 9, 'collapse control keeps a hit area');
			}
			assert.ok(spec.hit >= 10, 'the + keeps a hit area');
			// Visible + (r = 9) never reaches the first child.
			assert.ok(along + 9 <= reach, `+ reaches children at ${along + 9}`);
			if (!inFan) assert.ok(along - 9 - (geo?.tail ?? 0) >= 12, 'a visible ghost stub leads to the +');
		});
	}
}
test('deleting a topic is undoable and never deletes the central topic', () => {
	const doc = parseDoc('- Root\n\t- First\n\t\t- Child\n\t- Second\n');
	const { view, counts } = keyboardView();
	view.doc = doc;
	const [first, second] = doc.root.children;
	view.selectedId = second!.id;
	view.deleteNode(first!.id);
	assert.equal(view.getViewData(), '- Root\n\t- Second\n');
	assert.equal(view.selectedId, second!.id);
	assert.equal(counts.saves, 1);
	view.deleteNode(doc.root.id);
	assert.equal(view.undoStack.length, 1);
	view.deleteNode('missing');
	assert.equal(view.undoStack.length, 1);
	view.undo();
	assert.equal(view.getViewData(), '- Root\n\t- First\n\t\t- Child\n\t- Second\n');
});

test('folding a parent selects it and keeps its screen position when the layout shifts', () => {
	const { view } = keyboardView();
	const doc = parseDoc('- Root\n\t- Branch\n\t\t- Child\n');
	const branch = doc.root.children[0]!;
	view.doc = doc;
	view.selectedId = branch.children[0]!.id;
	view.searchUnfolded = new Set();
	const viewport = new ViewportController({} as HTMLElement, { setCssProps() {} } as unknown as HTMLElement, () => {});
	viewport.scale = 1.5;
	viewport.setSize({ width: 1000, height: 800 });
	view.viewport = viewport;
	const node = { svgX: 300, svgY: 200, width: 100, height: 42 };
	view.rendered.nodes = new Map([[branch.id, node]]);
	view.renderMap = () => { view.rendered.nodes.set(branch.id, { ...node, svgX: 200, svgY: 350 }); };
	view.toggleCollapse(branch.id);
	assert.equal(view.selectedId, branch.id);
	assert.deepEqual(viewport.svgToViewport(200, 350), { x: 450, y: 300 });
});

test('external changes invalidate old undo and redo trees but keep the visible folded selection', () => {
	const { view } = keyboardView();
	view.doc = parseDoc('- Parent\n\t- [ ] Task\n- Other');
	const branch = view.doc.root.children[0];
	view.selectedId = branch.children[0].id;
	view.collapsedIds.add(branch.id);
	view.searchUnfolded = new Set();
	view.searchHits = [];
	view.previewedUrls = new Set();
	view.editor = null;
	view.updateMobileBarVisibility = () => {};
	view.pushUndo();
	view.redoStack.push(view.undoStack[0]);
	view.setViewData('- Parent\n\t- [x] Task\n- Other\n- External', false);
	view.undo();
	view.redo();
	assert.equal(view.undoStack.length + view.redoStack.length, 0);
	assert.ok(view.getViewData().includes('External'));
	assert.equal(view.selectedId, view.doc.root.children[0].id);
	assert.ok(view.collapsedIds.has(view.selectedId));
});

test('revealing a new node uses observed viewport size without reflow or animation', () => {
	const stage = { setCssProps() {} } as unknown as HTMLElement;
	const viewport = new ViewportController({} as HTMLElement, stage, () => {});
	viewport.setSize({ width: 500, height: 400 });
	viewport.ensureVisible(600, 200, 80, 30, false);
	assert.deepEqual(viewport.svgToViewport(600, 200), { x: 388, y: 200 });
});
