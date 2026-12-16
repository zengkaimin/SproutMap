import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDoc, parseOutline } from '../src/model/parse';
import { serializeDoc } from '../src/model/serialize';
import { displayText, firstLink } from '../src/model/inline';
import { createNode } from '../src/model/parse';

const roundtrip = (text: string) => serializeDoc(parseDoc(text)).text;

test('canonical documents round-trip unchanged', () => {
	const docs = [
		'- Root\n\t- A\n\t\t- A1\n\t- B\n',
		'---\ntags: [x]\n---\n# Title\n\nIntro text.\n\n- One\n- Two\n  - Two.a\n\nAfter paragraph.\n',
		'1. First\n2. Second\n   1. Nested\n',
		'- [ ] todo\n- [x] done\n\t- child\n',
		'- item\n\n- loose item\n',
		'- item\n\tcontinued note\n\t```js\n\tcode\n\n\tmore\n\t```\n- next\n',
		'Just text, no list.\n',
		'',
		'- a\r\n- b\r\n',
		'```\n- not a list\n```\n\n- real\n',
	];
	for (const d of docs) assert.equal(roundtrip(d), d, JSON.stringify(d));
});

test('root mode', () => {
	assert.equal(parseDoc('- Root\n\t- A\n').mode, 'item');
	assert.equal(parseDoc('- A\n- B\n').mode, 'file');
	assert.equal(parseDoc('- Lonely\n').mode, 'file');
	assert.equal(parseDoc('No list').mode, 'file');
});

test('nesting by indentation', () => {
	const doc = parseDoc('- a\n    - b\n        - c\n    - d\n- e\n');
	assert.equal(doc.indent, '    ');
	const [a, e] = doc.root.children;
	assert.equal(a?.children.length, 2);
	assert.equal(a?.children[0]?.children[0]?.text, 'c');
	assert.equal(e?.text, 'e');
});

test('adding items to a note without a list', () => {
	const doc = parseDoc('# Title\n\nSome text\n');
	doc.root.children.push(createNode({ text: 'New' }));
	assert.equal(serializeDoc(doc).text, '# Title\n\nSome text\n\n- New\n');
	const empty = parseDoc('');
	empty.root.children.push(createNode({ text: 'First' }));
	assert.equal(serializeDoc(empty).text, '- First\n');
});

test('edits keep surrounding content and renumber ordered lists', () => {
	const doc = parseDoc('Intro\n\n1. a\n2. b\n\nOutro\n');
	doc.root.children.reverse();
	assert.equal(serializeDoc(doc).text, 'Intro\n\n1. b\n2. a\n\nOutro\n');
});

test('line map points at node lines', () => {
	const doc = parseDoc('# T\n\n- a\n\t- b\n');
	const s = serializeDoc(doc);
	assert.equal(doc.mode, 'item');
	const a = doc.root.children[0];
	const b = a?.children[0];
	assert.equal(s.lines.get(doc.root.id), 0);
	assert.equal(s.lines.get(a?.id ?? ''), 2);
	assert.equal(s.lines.get(b?.id ?? ''), 3);
});

test('paste outline parsing', () => {
	const nodes = parseOutline('Topic\n  - [ ] Sub\n    Deeper\nOther');
	assert.equal(nodes.length, 2);
	assert.equal(nodes[0]?.children[0]?.task, ' ');
	assert.equal(nodes[0]?.children[0]?.children[0]?.text, 'Deeper');
});

test('display text and links', () => {
	assert.equal(displayText('See [[Note|alias]] and [[Other#Head]]'), 'See alias and Other › Head');
	assert.equal(displayText('**bold** `code` [x](http://a.b)'), '**bold** code x');
	assert.deepEqual(firstLink('a [[Note]] b'), { linktext: 'Note' });
	assert.deepEqual(firstLink('go https://x.y/z now'), { url: 'https://x.y/z' });
});
