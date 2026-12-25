import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SproutMapView } from '../src/view/sprout-map-view';
import { parseDoc, parseOutline } from '../src/model/parse';
import { CrossLinks } from '../src/model/cross-links';
import { remapPastedBlocks } from '../src/model/cross-link-edits';
import { pasteSubtree } from '../src/view/map-operations';
import { displayText } from '../src/model/inline';
import { planNote, stableTitle } from '../src/model/markdown-edits';
import { matchEditingTopic } from '../src/model/edit-revision';
import { serializeDoc } from '../src/model/serialize';

function setup(text = '# Map\n- A\n  - Leaf\n- B') {
	const doc = parseDoc(text);
	const [a, b] = doc.root.children;
	const saved: string[] = [];
	const view = Object.assign(Object.create(SproutMapView.prototype), {
		doc, selectedId: a!.id, collapsedIds: new Set(), undoStack: [], redoStack: [], accessVersion: 1, revision: 0,
		lastSavedText: text, plugin: { getStyleForFile: () => ({ layout: 'compact' }) },
		viewportEl: { focus() {} }, requestSave() { saved.push(view.data); },
		redrawAt() {}, flashShareSuccess() {}, revealNode() {}, updateHistoryUi() {},
	});
	return { view, doc, saved, a: a!, b: b! };
}

test('external edits preserve a unique subject but never guess the destination of unsaved text', () => {
	const { doc, a } = setup('# Map\n- A\n  first note\n- B');
	const next = parseDoc('# Map\n- B2\n- A\n  other note');
	assert.equal(matchEditingTopic(doc, next, a.id, 'title')?.text, 'A');
	assert.equal(matchEditingTopic(doc, next, a.id, 'notes'), undefined);
	assert.equal(matchEditingTopic(doc, parseDoc('# Map\n- Z\n- B'), a.id, 'title'), undefined);
	assert.equal(matchEditingTopic(doc, parseDoc('# Map\n- A\n- A'), a.id, 'title'), undefined);
});

test('typing literal Markdown markers does not hide following branches or turn a title into a checkbox', () => {
	for (const title of ['%%%', 'foo %%%', '---', '\x60\x60\x60js', '%%', 'cost $$', '$$', '<!--', '~~~', '[x] Done', 'A %% test']) {
		const { doc, a } = setup();
		a.text = stableTitle(a, title);
		const copy = parseDoc(serializeDoc(doc).text);
		assert.equal(copy.root.children.length, 2, title);
		assert.equal(copy.root.children[0]?.children[0]?.text, 'Leaf', title);
		assert.equal(copy.root.children[0]?.task, null);
		assert.equal(displayText(copy.root.children[0]!.text), title);
	}
});

test('removing task syntax cannot expose a second checkbox or turn a title into a rule', () => {
	for (const title of ['[ ] Literal', '---', '***']) {
		const { view, a, saved } = setup('# Map\n- [x] ' + title + '\n- End');
		view.toggleTask(a.id, false);
		const fresh = parseDoc(saved[0]!);
		assert.equal(fresh.root.children.length, 2);
		assert.equal(fresh.root.children[0]?.task, null);
		assert.equal(displayText(fresh.root.children[0]!.text), title);
		view.undo();
		assert.equal(view.getViewData(), '# Map\n- [x] ' + title + '\n- End');
	}
});

test('a list in notes has separate literal and structural outcomes, with no mutation before the choice', () => {
	const { doc, a } = setup();
	const notes = ['Example', '- One', '1. Two', '\x60\x60\x60', '- code', '\x60\x60\x60'];
	const plan = planNote(doc, a.id, false, notes);
	assert.equal(plan.count, 2);
	assert.deepEqual(plan.text?.root.children[0]?.notes, ['Example', '\\- One', '1\\. Two', ...notes.slice(3)]);
	assert.deepEqual(plan.topics?.root.children[0]?.children.map(n=>n.text), ['One', 'Two', 'Leaf']);
	assert.deepEqual(a.notes, []);
	assert.equal(planNote(doc, a.id, false, ['\x60\x60\x60']).text, undefined);
	assert.equal(planNote(doc, a.id, false, ['%%']).text, undefined);
	assert.equal(planNote(doc, a.id, false, ['notes only']).count, 0);
});

test('renaming a multiline opener cannot hide a later sibling or publish a broken draft', async () => {
	for (const open of ['%%', '\x60\x60\x60', '~~~', '$$']) {
		const text = '- ' + open + '\n  - literal\n  ' + open + '\n- B';
		const { view, a, saved } = setup(text);
		await view.handleEditCommit(a.id, 'New title', false, false, 'done');
		assert.equal(view.getViewData(), text, open);
		assert.equal(saved.length, 0);
		assert.equal(view.undoStack.length, 0);
	}
});

test('a sibling draft cannot silently become a child, but a first child in notes may change the virtual root', () => {
	const doc = parseDoc('- A\n  - child\n- B');
	const only = parseDoc('- A\n  - child');
	assert.equal(matchEditingTopic(doc, only, doc.root.children[0]!.id, 'sibling'), undefined);
	const sole = parseDoc('- A');
	const plan = planNote(sole, sole.root.children[0]!.id, false, ['- child']);
	assert.equal(plan.topics?.mode, 'item');
	assert.equal(plan.topics?.root.text, 'A');
	assert.equal(plan.topics?.root.children[0]?.text, 'child');
});

test('a referenced prose block participates in branch removal warnings without becoming a topic', () => {
	const { doc, b } = setup('- A [[#^p]]\n- B\n  Text ^p');
	const graph = new CrossLinks(doc);
	assert.equal(graph.links.length, 0);
	assert.equal(graph.unresolved.size, 0);
	assert.equal(graph.referencesInto(b).length, 1);
});

test('failed and delayed cuts can never delete a stale branch', async () => {
	const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
	try {
		for (const event of ['fail', 'reload', 'lock', 'edit', 'selection', 'ok']) {
			const { view, saved, a, b } = setup();
			let done!: () => void;
			let clip = '';
			Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: {
				writeText(text: string) {
					clip = text;
					if (event === 'fail') return Promise.reject(new Error('denied'));
					return new Promise<void>(resolve => { done = resolve; });
				},
			} } });
			const pending = view.cutBranch(a.id);
			assert.equal(saved.length, 0);
			assert.equal(clip, '- A\n  - Leaf');
			if (event === 'reload') view.doc = parseDoc(view.lastSavedText);
			if (event === 'lock') view.accessVersion++;
			if (event === 'selection') view.selectedId = b.id;
			if (event === 'edit') await view.handleEditCommit(a.id, 'New A', false, false, 'done');
			done?.();
			await pending;
			if (event === 'ok') {
				assert.deepEqual(saved, ['# Map\n- B']);
				view.undo();
				assert.equal(saved[1], '# Map\n- A\n  - Leaf\n- B');
			} else {
				assert.ok(view.getViewData().includes('Leaf'), event);
				assert.equal(saved.length, Number(event === 'edit'), event);
			}
		}
	} finally {
		if (descriptor) Object.defineProperty(globalThis, 'navigator', descriptor);
		else Reflect.deleteProperty(globalThis, 'navigator');
	}
});

test('paste and references respect IDs in prose and notes but ignore literals and frontmatter', () => {
	for (const body of ['Text ^note\n\n- Target', '- Target\n  Text ^note', '# T\n- Target\n\nText ^note']) {
		const d = parseDoc(body);
		const raw = parseOutline('- b ^note\n- c [[#^note]]');
		assert.ok(remapPastedBlocks(d, raw));
		pasteSubtree(d, d.root.id, raw);
		const text = serializeDoc(d).text;
		assert.match(text, /b \^sm-/);
		assert.equal(new CrossLinks(parseDoc(text)).links.length, 1);
	}
	for (const raw of ['---\nalias: ^id\n---', '~~~\ncode ^id\n~~~', '%%\nfoo ^id\n%%', '    code ^id']) {
		const doc = parseDoc(raw + '\n- source [[#^id]]\n- Target ^id');
		assert.equal(new CrossLinks(doc).links.length, 1);
	}
	assert.equal(new CrossLinks(parseDoc('Text ^id\n\n- source [[#^id]]\n- Target ^id')).links.length, 0);
});

test('reducing to one parent and deleting its last child update the root without a reload', () => {
	const { view, a, b } = setup('- A\n  - Leaf\n- B');
	view.deleteNode(b.id);
	assert.equal(view.doc.mode, 'item');
	assert.equal(view.doc.root.id, a.id);
	view.deleteNode(a.children[0]!.id);
	assert.equal(view.doc.mode, 'file');
	assert.equal(view.getViewData(), '- A');
	view.undo();
	assert.equal(view.doc.root.text, 'A');
	view.undo();
	assert.equal(view.doc.mode, 'file');
	assert.equal(view.getViewData(), '- A\n  - Leaf\n- B');
});
