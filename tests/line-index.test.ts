import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDoc } from '../src/model/parse';
import { buildLineIndex, topicAtLine } from '../src/model/line-index';
import { findTopics } from '../src/model/search';
import { findNode } from '../src/model/tree';
import type { MapDoc } from '../src/model/types';

const NOTE = '---\ntags: [x]\n---\n# Title\n\nIntro text.\n\n- One\n\tnote for one\n- Two #tag\n\t- Two.a [[Link|Alias]]\n\nAfter paragraph.\n';

const textOf = (doc: MapDoc, id: string | null) => (id ? findNode(doc.root, id)?.text ?? null : null);

test('every note line maps to the topic that owns it', () => {
	const doc = parseDoc(NOTE);
	const index = buildLineIndex(doc);
	const owners = index.lines.map((line, i) => textOf(doc, topicAtLine(index, i, line)));
	assert.deepEqual(owners, [
		null, null, null, // front matter
		'Title', 'Title', 'Title', 'Title', // the heading owns its section prose
		'One', 'One', // a list item owns its indented note
		'Two #tag',
		'Two.a [[Link|Alias]]',
		null, 'Title', null, // nonblank section tail belongs to the heading
	]);
});

test('a parent continuation after a child and an inter-list link keep their real owner', () => {
	const doc = parseDoc('# Map\n- Parent\n  - Child\n  [[#^dest]]\n\nInfo\n\n- Dest ^dest');
	const index = buildLineIndex(doc);
	assert.equal(textOf(doc, topicAtLine(index, 3)), 'Parent');
	assert.equal(textOf(doc, topicAtLine(index, 5)), 'Map');
	assert.equal(topicAtLine(index, 4), null);
	assert.equal(topicAtLine(index, 3, 'changed'), null);
});

test('topic lines round-trip through byId', () => {
	const doc = parseDoc(NOTE);
	const index = buildLineIndex(doc);
	for (const [id, line] of index.byId) assert.equal(topicAtLine(index, line, index.lines[line]), id);
});

test('blank lines between sections belong to no list item', () => {
	const doc = parseDoc('# Plan\n\n## Phase A\n\nSome prose\n\n- task a\n\n## Phase B\n\n- task b\n');
	const index = buildLineIndex(doc);
	assert.equal(textOf(doc, topicAtLine(index, 4)), 'Phase A');
	assert.equal(topicAtLine(index, 7), null);
	assert.equal(textOf(doc, topicAtLine(index, 9)), 'Phase B');
});

test('an editor line that differs from the map is not matched', () => {
	const doc = parseDoc(NOTE);
	const index = buildLineIndex(doc);
	assert.equal(textOf(doc, topicAtLine(index, 7, '- One')), 'One');
	assert.equal(topicAtLine(index, 7, '- One edited'), null);
	assert.equal(topicAtLine(index, -1), null);
	assert.equal(topicAtLine(index, 999), null);
});

test('find matches display text and raw Markdown, case-insensitively', () => {
	const doc = parseDoc(NOTE);
	const find = (q: string) => findTopics(doc, q).map((id) => textOf(doc, id));
	assert.deepEqual(find('two'), ['Two #tag', 'Two.a [[Link|Alias]]']);
	assert.deepEqual(find('TAG'), ['Two #tag']);
	assert.deepEqual(find('#tag'), ['Two #tag']);
	assert.deepEqual(find('alias'), ['Two.a [[Link|Alias]]']);
	assert.deepEqual(find('[[link'), ['Two.a [[Link|Alias]]']);
	assert.deepEqual(find('   '), []);
	assert.deepEqual(find('zzz'), []);
});

test('find skips the virtual root of a plain list note', () => {
	const doc = parseDoc('- Alpha\n- Beta\n');
	assert.equal(doc.mode, 'file');
	const hits = findTopics(doc, 'a');
	assert.ok(!hits.includes(doc.root.id));
	assert.deepEqual(hits.map((id) => textOf(doc, id)), ['Alpha', 'Beta']);
});
