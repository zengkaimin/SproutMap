import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDoc, parseOutline } from '../src/model/parse';
import { serializeDoc } from '../src/model/serialize';
import { addSiblingNode, cycleNodeTask, deleteNodeById, pasteSubtree, reparentNode } from '../src/view/map-operations';

test('a drag between equally deep branches adopts the target sibling indentation', () => {
	const doc = parseDoc('- Root\n  - A\n      - X  \n        note\n  - B\n    - Y\n');
	const [a, b] = doc.root.children;
	assert.ok(reparentNode(doc, a!.children[0]!.id, b!.id));
	const out = serializeDoc(doc).text;
	assert.equal(out, '- Root\n  - A\n  - B\n    - Y\n    - X  \n      note\n');
	assert.deepEqual(parseDoc(out).root.children[1]?.children.map(n => n.text), ['Y', 'X']);
});

test('pasting lists and sections preserves intervening paragraphs in place', () => {
	for (const title of ['', '# H\n']) {
		const doc = parseDoc('- Root\n  - First\n');
		pasteSubtree(doc, doc.root.id, parseOutline(title + '- A\n\nImportant\n\n- B'));
		const saved = serializeDoc(doc).text;
		assert.match(saved, /- A\n\n +Important\n\n +- B/);
		assert.equal(saved.split('Important').length, 2);
	}
});

test('crossing a decimal boundary shifts nested content but not its relative indentation', () => {
	const doc = parseDoc('8. A\n9. B\n   more\n   - child\n     - nested\n');
	addSiblingNode(doc, doc.root.children[0]!.id, false, 'New');
	assert.equal(serializeDoc(doc).text, '8. A\n9. New\n10. B\n    more\n    - child\n      - nested\n');
});

test('a multiline comment opened mid-topic does not swallow later topics', () => {
	const chained = parseDoc('- A %% one\n  %% and %% two\n  - fake\n  %%\n- B');
	assert.deepEqual(chained.root.children.map(n => n.text), ['A %% one', 'B']);
	for (const [start, end] of [['%%', '%%'], ['<!--', '-->']]) {
		const md = `- A ${start} comment\n  - example\n  ${end}\n- B\n`;
		const doc = parseDoc(md);
		assert.equal(doc.root.children[1]?.text, 'B');
		assert.equal(doc.root.children[0]?.children.length, 0);
		assert.equal(serializeDoc(doc).text, md);
	}
});

test('code, math and comments never supply example nodes or swallow the next section', () => {
	for (const block of [
		'$$\na\n- b\n$$', '<!--\n- hidden\n-->', '%%\n- hidden\n%%',
		'  %%\n  - hidden\n  %%', '  $$\n  - hidden\n  $$', '  <!--\n  - hidden\n  -->',
		'  ```md\n  - sample\n  ```', '\n      - indented code\n      - also code',
		'~~~~md\n- sample\n~~~\n## sample\n~~~~',
	]) {
		const md = '# R\n- Start\n' + block + '\n- Real\n## Next\n- End\n';
		const doc = parseDoc(md);
		const children = doc.root.children;
		assert.deepEqual(children.map(n => n.text), ['Start', 'Real', 'Next'], block);
		assert.equal(children[0]!.children.length, 0, block);
		children[1]!.text = 'Edited';
		assert.equal(serializeDoc(doc).text, md.replace('Real', 'Edited'));
	}
	const md = '# R\n- ```md\n  - sample\n  ```\n- Real\n## Next\n- End\n';
	const doc = parseDoc(md);
	assert.deepEqual(doc.root.children.map(n => n.text), ['```md', 'Real', 'Next']);
	assert.equal(doc.root.children[0]?.children.length, 0);
	assert.equal(serializeDoc(doc).text, md);
});

test('all list blocks are editable without moving the prose between them', () => {
	for (const prefix of ['', '# Title\nIntro\n']) {
		const md = prefix + '5. A\n6. B\n\nText\n\n3. C\n\n---\n\n- D\n\nTail\n';
		const doc = parseDoc(md);
		const list = doc.root.children;
		assert.deepEqual(list.map(n => n.text), ['A', 'B', 'C', 'D']);
		assert.equal(serializeDoc(doc).text, md);
		list[3]!.text = 'Edited';
		addSiblingNode(doc, list[0]!.id, false, 'New');
		const expected = md.replace('6. B', '6. New\n7. B').replace('- D', '- Edited');
		const saved = serializeDoc(doc);
		assert.equal(saved.text, expected);
		assert.equal(saved.lines.get(list[4]!.id), expected.split('\n').indexOf('- Edited'));
		deleteNodeById(doc, list[3]!.id);
		assert.equal(serializeDoc(doc).text, expected.replace('3. C\n', ''));
	}
});

test('numbering keeps the original start and never crosses into a different list', () => {
	const md = '5. A\n6. B\n- split\n1. C\n1. D\n8) E\n9) F\n';
	const doc = parseDoc(md);
	const a = doc.root.children[0]!;
	addSiblingNode(doc, a.id, false, 'New');
	assert.equal(serializeDoc(doc).text, md.replace('6. B', '6. New\n7. B'));
	deleteNodeById(doc, a.id);
	assert.equal(serializeDoc(doc).text, md.replace('A', 'New'));
});

test('editing a note or inserting a sibling respects the local continuation column', () => {
	for (const pad of ['  ', '\t']) {
		const md = '- A\n' + ['```py', 'if ok:', '  foo()', '```'].map(s => pad + s + '\n').join('') + '- B\n';
		const doc = parseDoc(md);
		const item = doc.root.children[0]!;
		assert.equal(item.notes[2], '  foo()');
		item.notes.push('Added');
		assert.equal(serializeDoc(doc).text, md.replace('- B', pad + 'Added\n- B'));
	}
	const doc = parseDoc('- Root\n  1. Plan\n     - A\n     - B\n');
	const first = doc.root.children[0]!.children[0]!;
	addSiblingNode(doc, first.id, false, 'New');
	assert.equal(serializeDoc(doc).text, '- Root\n  1. Plan\n     - A\n     - New\n     - B\n');
});

test('renaming or checking a topic changes only its content, including in a mixed-indent list', () => {
	const md = '- Root\n  1. Plan\n     -   [ ]   A  \n       more\n     - B\n  2. Other\n';
	const doc = parseDoc(md);
	const item = doc.root.children[0]!.children[0]!;
	item.text = 'Renamed';
	cycleNodeTask(doc, item.id, true);
	const saved = serializeDoc(doc).text;
	assert.equal(saved, md.replace('[ ]   A', '[x]   Renamed'));
	assert.deepEqual(parseDoc(saved).root.children[0]?.children.map(n => n.text), ['Renamed', 'B']);
	const title = '# Title\n## [x]   Task ##\n';
	assert.equal(serializeDoc(parseDoc(title)).text, title);
});
