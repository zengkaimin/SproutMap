import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDoc } from '../src/model/parse';
import { CrossLinks } from '../src/model/cross-links';
import { removeCrossLink } from '../src/model/cross-link-edits';
import { serializeDoc } from '../src/model/serialize';
import { buildLineIndex, referenceLine } from '../src/model/line-index';
import { SproutMapView } from '../src/view/sprout-map-view';
import { linkStatus } from '../src/view/link-overview';
import { topicPaths } from '../src/view/topic-paths';

interface StubElement {
	text: string;
	children: StubElement[];
	click(): void;
}

function fixture(text: string) {
	const doc = parseDoc(text);
	const saves: string[] = [];
	let body: StubElement;
	const view = Object.assign(Object.create(SproutMapView.prototype), {
		doc, selectedId: doc.root.children[0]!.id, undoStack: [], redoStack: [],
		revision: 0, accessVersion: 0, collapsedIds: new Set(),
		app: { onModalOpen: (modal: { contentEl: StubElement }) => { body = modal.contentEl; } },
		plugin: { getStyleForFile: () => ({ layout: 'compact' }) }, stylePanel: { close() {} },
		rendered: { nodes: new Map(doc.root.children.map(node => [node.id, node])) }, viewportEl: { focus() {} },
		linkPanel: { close() {}, open(opts: object) { Object.assign(this, opts); } },
		requestSave() { saves.push(view.data); }, selectNode() {}, positionLinks() {},
		redrawAt() {}, updateHistoryUi() {}, revealNode() {},
	});
	const choice = (index: number) => body.children.at(-1)!.children[index]!.click();
	return { view, doc, saves, choice, preview: () => body.children[1]?.text };
}

test('unlinking from the incoming end previews every occurrence, preserves the reverse link and undoes once', () => {
	const text = '# Map\n- First [[#^b|title]] ^a\n  See [[#^b|text]].\n  [[#^b|Second]]\n  ' +
		'\x60[[#^b|code]]\x60\n- Second ^b\n  [[#^a|reverse]]';
	const { view, doc, saves, choice, preview } = fixture(text);
	const [first, second] = doc.root.children;
	const graph = view.connections() as CrossLinks;
	assert.equal(graph.pairCount, 1);
	assert.equal(graph.links.length, 2);
	const remove = () => {
		view.openLinks(second!.id);
		view.linkPanel.remove(graph.neighbours.get(second!.id)?.get(first!.id)?.incoming);
	};
	remove();
	assert.match(preview()!, /title.*\n.*text.*\n.*Second/);
	assert.equal(saves.length, 0);
	choice(0);
	assert.equal(view.undoStack.length, 0);
	remove();
	choice(1);
	assert.equal(saves[0], '# Map\n- First title ^a\n  See text.\n  \x60[[#^b|code]]\x60\n- Second ^b\n  [[#^a|reverse]]');
	assert.equal(view.undoStack.length, 1);
	view.undo();
	assert.equal(saves[1], text);
});

test('unlinking cannot combine a preceding caret with a caption to steal an existing block ID', () => {
	for (const source of ['- A ^[[#^dest|x]]', '- A\n  See ^[[#^dest|x]]', '- A\n  ^[[#^dest|x]]']) {
		const doc = parseDoc(source + '\n- B ^dest\n- C ^x\n- D [[#^x]]');
		const graph = new CrossLinks(doc);
		const link = graph.links[0]!;
		assert.ok(removeCrossLink(graph, link.from, link.to));
		const text = serializeDoc(doc).text;
		assert.match(text, /\\\^x/);
		const next = new CrossLinks(parseDoc(text));
		assert.equal(next.duplicateBlocks.size, 0);
		assert.equal(next.links.length, 1);
		assert.equal(next.nodes.get(next.links[0]!.to)?.text, 'C ^x');
	}
});

test('unlink refuses to turn a sentence into a new child list', () => {
	const text = '# Map\n- A\n  1[[#^b|. ]]Example\n- B ^b\n- C';
	const doc = parseDoc(text);
	const graph = new CrossLinks(doc);
	const link = graph.links[0]!;
	assert.equal(removeCrossLink(graph, link.from, link.to), false);
	assert.equal(serializeDoc(doc).text, text);
});

test('a renamed qualified target updates standalone automatic labels only', async () => {
	const text = '# Source\n[[#P#Name|Name]]\nSee [[#P#Name|Name]]\n[[#P#Name|Custom]]\n# P\n## Name\n# Q\n## Name';
	const { view, doc, saves } = fixture(text);
	const id = doc.root.children[1]!.children[0]!.id;
	await view.handleEditCommit(id, 'Updated', false, false, 'done');
	assert.match(saves[0]!, /Source\n\[\[#Updated\]\]\nSee \[\[#Updated\|Name\]\]\n\[\[#Updated\|Custom\]\]/);
	view.undo();
	assert.equal(saves[1], text);
});

test('deleting a branch lists outside references only and rechecks the version on confirmation', () => {
	const text = '# Map\n- Parent\n  - Child ^c\n  - Peer\n    [[#^c|Child]]\n- Other\n  [[#^c|Child]]\n  Also [[#^c|Child]]';
	const { view, doc, choice, saves, preview } = fixture(text);
	const id = doc.root.children[0]!.id;
	view.deleteNode(id);
	assert.match(preview()!, /Other.*→.*Child.*2 references/);
	assert.doesNotMatch(preview()!, /Peer/);
	choice(0);
	assert.equal(view.getViewData(), text);
	view.deleteNode(id);
	view.revision++;
	choice(1);
	assert.equal(saves.length, 0);
	view.deleteNode(id);
	choice(1);
	assert.equal(saves[0], '# Map\n- Other\n  [[#^c|Child]]\n  Also [[#^c|Child]]');
	const current = view.connections() as CrossLinks;
	assert.equal(current.unresolved.get(doc.root.children[0]!.id)?.length, 2);
	view.undo();
	assert.equal(saves[1], text);
});

test('missing and ambiguous targets have repair lines even after children, but other notes and prose blocks stay out', () => {
	const doc = parseDoc('# Map\n- A [[#^y]]\n  - Leaf\n  [[#^y]]\n  [[#^x]]\n  [[Else#^p]]\n  [[#^p]]\n- B ^x\n  Body ^p\n- C ^x');
	const graph = new CrossLinks(doc);
	const node = doc.root.children[0]!;
	const index = buildLineIndex(doc);
	assert.deepEqual(graph.unresolved.get(node.id)?.map(span => referenceLine(index, node, span)), [1, 3, 4]);
	assert.equal(graph.pairCount, 0);
});

test('smart, folded, overview and locked states are distinct, and identical topic paths get consistent labels', () => {
	const doc = parseDoc('# Map\n- From\n  [[#^x|Item]]\n  [[#^y|Item]]\n- Item ^x\n- Item ^y');
	const graph = new CrossLinks(doc);
	const labels = topicPaths(doc.root, node => node.text.split(' ^')[0]!);
	assert.deepEqual(doc.root.children.map(n => labels.get(n.id)?.name), ['From', 'Item (1)', 'Item (2)']);
	const status = { graph, mode: 'smart' as const, selected: doc.root.id, overview: true, expanded: 1, locked: true };
	const { title, info } = linkStatus(status);
	assert.match(title, /\(2\)/);
	for (const fragment of ['Smart', 'Overview', 'folded', 'No links', 'Unlock']) {
		assert.ok(info.some(line => line.includes(fragment)), fragment);
	}
	const hidden = linkStatus({ ...status, mode: 'hidden' });
	assert.equal(hidden.info.some(s => s.includes('Overview')), false);
});
