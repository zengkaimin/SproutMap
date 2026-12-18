import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readOnlyFor, moveNotePreferences, setNoteAccess } from '../src/map-access';
import { loadSettingsData } from '../src/map-style';
import { parseDoc } from '../src/model/parse';
import { SproutMapView } from '../src/view/sprout-map-view';

const path = 'Topics/Plan.md';

test('mobile opens locked and desktop opens editable with both old and malformed settings', () => {
	for (const raw of [{}, { readOnlyMobile: 'false', readOnlyDesktop: 1, noteAccess: { [path]: { desktop: 'yes', mobile: null } } }]) {
		const settings = loadSettingsData(raw);
		assert.equal(readOnlyFor(settings, path, true), true);
		assert.equal(readOnlyFor(settings, path, false), false);
		assert.deepEqual(settings.noteAccess, {});
	}
});

test('explicit lock and unlock persist across reloads independently of platform defaults', () => {
	const settings = loadSettingsData({});
	setNoteAccess(settings, path, true, false);
	setNoteAccess(settings, path, false, true);
	const saved = loadSettingsData(JSON.parse(JSON.stringify(settings)));
	assert.equal(readOnlyFor(saved, path, true), false);
	assert.equal(readOnlyFor(saved, path, false), true);
	assert.equal(readOnlyFor(saved, 'Other.md', true), true);
	setNoteAccess(saved, path, true, null);
	assert.equal(readOnlyFor(saved, path, true), true);
	saved.readOnlyMobile = false;
	assert.equal(readOnlyFor(saved, path, true), false);
	assert.equal(readOnlyFor(saved, path, false), true);
	setNoteAccess(saved, path, false, null);
	assert.deepEqual(saved.noteAccess, {});
});

test('a file renamed to an uppercase Markdown extension keeps its preference after reload', () => {
	const settings = loadSettingsData({});
	setNoteAccess(settings, path, false, true);
	moveNotePreferences(settings, path, 'Plan.MD');
	assert.equal(readOnlyFor(loadSettingsData(settings), 'Plan.MD', false), true);
});

test('rename, folder moves and deletion preserve unrelated settings and remove stale locks', () => {
	const s = loadSettingsData({ noteStyles: { [path]: { layout: 'right' } } });
	setNoteAccess(s, path, true, false);
	setNoteAccess(s, 'Topics2/Plan.md', false, true);
	assert.equal(moveNotePreferences(s, path, 'Topics/A.md'), true);
	assert.equal(moveNotePreferences(s, 'Topics', 'Archive'), true);
	assert.equal(readOnlyFor(s, 'Archive/A.md', true), false);
	assert.equal(s.noteStyles['Archive/A.md']?.layout, 'right');
	assert.equal(moveNotePreferences(s, 'Topics'), false);
	assert.equal(moveNotePreferences(s, 'Archive'), true);
	assert.deepEqual(s.noteAccess, { 'Topics2/Plan.md': { desktop: true } });
	assert.deepEqual(s.noteStyles, {});
});

function lockedView() {
	const source = '- Parent\r\n    - [ ] A\r\n    - B\r\n- Other\r\n';
	const doc = parseDoc(source);
	const first = doc.root.children[0]!.children[0]!;
	const view = Object.assign(Object.create(SproutMapView.prototype), {
		doc, selectedId: first.id, lastSavedText: source, locked: true, accessVersion: 1,
		undoStack: ['undo'], redoStack: ['redo'], collapsedIds: new Set(),
		requestSave() { assert.fail('read-only interaction tried to write'); },
		copyMarkdown() { assert.fail('cut modified the clipboard'); },
		redrawAt() {},
	});
	return { view, first, doc, source };
}

test('locking never commits an unfinished second pane or IME composition', () => {
	const { view } = lockedView();
	view.locked = false;
	view.editor = { isOpen: () => true, isComposing: () => false };
	assert.equal(view.canLock(true), false);
	assert.equal(view.canLock(false), true);
	view.editor.isComposing = () => true;
	assert.equal(view.canLock(false), false);
	view.editor = null;
	view.notePopover = { isOpen: () => true, isComposing: () => false };
	assert.equal(view.canLock(true), false);
	view.notePopover.isOpen = () => false;
	assert.equal(view.canLock(true), true);
});

test('read-only key paths, including IME, reorder, paste and history, leave both trees intact', () => {
	const { view, doc, source } = lockedView();
	const before = structuredClone(doc);
	for (const key of ['Enter', 'Tab', 'Delete', 'Backspace', 'F2', 'a', ' ', 'Process']) {
		view.handleKeydown({ key, preventDefault() {} });
	}
	for (const key of ['z', 'y', 'v', 'x', 'e', 'Enter']) view.handleKeydown({ key, ctrlKey: true, preventDefault() {} });
	view.handleKeydown({ key: 'ArrowDown', altKey: true, preventDefault() {} });
	assert.deepEqual(doc, before);
	assert.equal(view.getViewData(), source);
	assert.deepEqual(view.undoStack, ['undo']);
	assert.deepEqual(view.redoStack, ['redo']);
});

test('stale edit, task, menu, drag and draft callbacks cannot write after locking', async () => {
	const { view, doc, first } = lockedView();
	const before = structuredClone(doc);
	view.triggerAddChild(first.id);
	view.triggerAddSibling(first.id, false);
	view.openInlineEditor(first.id, false);
	view.toggleTask(first.id, true);
	view.deleteNode(first.id);
	view.reorderNode(first.id, 1);
	view.runMobileAction('remove', {});
	assert.equal(view.moveBranch(first.id, doc.root.children[1]!.id), false);
	await view.handleEditCommit(first.id, 'stale text', false, false, 'add-child');
	await view.handleEditCommit(doc.root.id, 'rename', false, true, 'done');
	assert.deepEqual(doc, before);
});

test('a paste started before a lock and unlock cannot finish in the next editing session', async () => {
	const { view, doc, first } = lockedView();
	const before = structuredClone(doc);
	view.locked = false;
	const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
	try {
		Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { readText: async () => '- Late' } } });
		const pending = view.pasteFromClipboard(first.id);
		view.accessVersion += 2;
		await pending;
		assert.deepEqual(doc, before);
	} finally {
		if (original) Object.defineProperty(globalThis, 'navigator', original);
		else Reflect.deleteProperty(globalThis, 'navigator');
	}
});

test('locked maps still fold, select a visible ancestor, and expand without a write', () => {
	const { view, doc, source } = lockedView();
	const parent = doc.root.children[0]!;
	view.searchUnfolded = new Set();
	view.toggleCollapse(parent.id);
	assert.equal(view.selectedId, parent.id);
	assert.ok(view.collapsedIds.has(parent.id));
	view.toggleCollapse(parent.id);
	assert.equal(view.collapsedIds.size, 0);
	assert.equal(view.getViewData(), source);
});
