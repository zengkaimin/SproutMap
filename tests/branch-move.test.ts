import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDoc } from '../src/model/parse';
import { serializeDoc } from '../src/model/serialize';
import { walk } from '../src/model/tree';
import { BranchDrag, chooseDestination, edgeVelocity, moveTargets } from '../src/view/branch-move';
import { reparentNode } from '../src/view/map-operations';
import { SproutMapView } from '../src/view/sprout-map-view';
import { ViewportController } from '../src/view/viewport';

for (const source of [
	'- A\n    - B\n        - C\n    - D\n- E',
	'# A\n## B\n- C\n### D\n# E\n##### F\n###### G',
]) {
	test(`drag and picker only offer valid destinations for ${source[0]} branches`, () => {
		const doc = parseDoc(source);
		const before = serializeDoc(doc).text;
		walk(doc.root, node => {
			const targets = moveTargets(doc, node.id);
			walk(doc.root, parent => {
				assert.equal(targets.has(parent.id), reparentNode(structuredClone(doc), node.id, parent.id),
					`${node.text} → ${parent.text}`);
			});
		});
		assert.equal(serializeDoc(doc).text, before);
	});
}

test('the destination picker filters duplicate names by ancestor and returns a stable id', () => {
	const doc = parseDoc('- A\n    - Inbox\n- B\n    - Inbox\n- C');
	const [a, b, c] = doc.root.children;
	let chosen = '';
	const modal = chooseDestination({} as never, doc, 'List', moveTargets(doc, c!.id), id => chosen = id);
	assert.deepEqual(modal.getSuggestions('inbox'), [a!.children[0]!.id, b!.children[0]!.id]);
	const [target] = modal.getSuggestions('b › inbox') as string[];
	modal.onChooseSuggestion(target!, {} as MouseEvent);
	assert.equal(chosen, b!.children[0]!.id);
});

test('identical sibling destinations have numbered paths in document order', () => {
	const doc = parseDoc('- A\n- A\n- C');
	const modal = chooseDestination({} as never, doc, 'List', moveTargets(doc, doc.root.children[2]!.id), () => {});
	const names: string[] = [];
	for (const id of modal.getSuggestions('A') as string[]) {
		modal.renderSuggestion(id, { setText: (name: string) => names.push(name) } as unknown as HTMLElement);
	}
	assert.deepEqual(names, ['List › A (1)', 'List › A (2)']);
});

test('a key press during a drag cannot delete the moving branch', () => {
	const view = Object.assign(Object.create(SproutMapView.prototype), {
		drag: { active: true }, doc: parseDoc('- A\n- B'), deleteNode: () => assert.fail('removed source'),
	});
	let prevented = false;
	view.handleKeydown({ key: 'Delete', preventDefault() { prevented = true; } });
	assert.equal(prevented, true);
});

test('centering before a pending resize does not count the keyboard or toolbar twice', () => {
	const size = { width: 390, height: 660 };
	const view = new ViewportController({ getBoundingClientRect: () => size } as HTMLElement,
		{ setCssProps() {} } as unknown as HTMLElement, () => {});
	view.setSize({ width: 390, height: 590 });
	view.centerOn(240, 128, false);
	view.setSize(size, true);
	assert.deepEqual(view.svgToViewport(240, 128), { x: 195, y: 330 });
});

test('edge pan accelerates toward the edge, stops outside and respects map limits', () => {
	assert.equal(edgeVelocity(160, 320, -120, 800), 0);
	assert.equal(edgeVelocity(59, 320, 0, 800), 0);
	assert.equal(edgeVelocity(-1, 320, -120, 800), 0);
	assert.equal(edgeVelocity(321, 320, -120, 800), 0);
	assert.equal(edgeVelocity(2, 320, 65, 800), 0);
	assert.equal(edgeVelocity(318, 320, -560, 800), 0);
	assert.ok(edgeVelocity(2, 320, -120, 800) > edgeVelocity(25, 320, -120, 800));
	assert.equal(edgeVelocity(2, 320, -120, 800), -edgeVelocity(318, 320, -120, 800));
});

test('hover rechecks its target and cancellation clears pending timers and scrolling', () => {
	let timer: (() => void) | undefined;
	let frame: FrameRequestCallback | undefined;
	let hit = 'a';
	const host = {
		getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 300 }),
		win: {
			setTimeout(fn: () => void) { timer = fn; return 1; }, clearTimeout() { timer = undefined; },
			requestAnimationFrame(fn: FrameRequestCallback) { frame = fn; return 2; },
			cancelAnimationFrame() { frame = undefined; },
		},
	} as unknown as HTMLElement;
	const view = { scale: 1, tx: 0, ty: 0, panBy(dx: number, dy: number) { view.tx += dx; view.ty += dy; } } as ViewportController;
	const opened = new Set<string>();
	const drag = new BranchDrag(host, view, () => ({ width: 800, height: 800 }), () => hit,
		id => !opened.has(id), id => { opened.add(id); view.panBy(-2, 4); });
	drag.move(100, 100);
	hit = 'b';
	timer!();
	assert.equal(opened.size, 0);
	drag.move(120, 100);
	timer!();
	assert.deepEqual([...opened], ['b']);
	hit = 'a';
	drag.move(120, 100);
	assert.ok(timer);
	drag.move(299, 100);
	assert.ok(frame);
	assert.equal(timer, undefined);
	drag.stop();
	assert.equal(frame, undefined);
	view.panBy(-45, 0);
	drag.restorePosition();
	assert.deepEqual([view.tx, view.ty], [-45, 0]);
});

test('moving into a hidden destination reveals the entire path and saves once', () => {
	const doc = parseDoc('- A\n    - Task\n- B\n    - C\n        - D');
	const [a, b] = doc.root.children;
	const source = a!.children[0]!, c = b!.children[0]!;
	let saves = 0;
	const view = Object.assign(Object.create(SproutMapView.prototype), {
		doc, selectedId: source.id, undoStack: [], redoStack: [], collapsedIds: new Set([b!.id, c.id]),
		requestSave: () => saves++, redrawAt() {}, revealNode() {},
	});
	assert.equal(view.moveBranch(source.id, a!.id), false);
	assert.equal(view.moveBranch(source.id, c.id), true);
	assert.equal(view.collapsedIds.size, 0);
	assert.equal(view.selectedId, source.id);
	assert.equal(view.undoStack.length, 1);
	assert.equal(saves, 1);
	view.undo();
	assert.equal(view.doc.root.children[0].children[0].id, source.id);
	view.redo();
	assert.equal(view.doc.root.children[1].children[0].children[1].id, source.id);
});
