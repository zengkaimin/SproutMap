import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDoc } from '../src/model/parse';
import { idRemapper } from '../src/model/remap';
import { findNode } from '../src/model/tree';
import type { MapDoc } from '../src/model/types';

const idOf = (doc: MapDoc, text: string): string => {
	const hit = [doc.root, ...doc.root.children.flatMap((c) => [c, ...c.children])].find((n) => n.text === text);
	assert.ok(hit, text);
	return hit.id;
};
const textOf = (doc: MapDoc, id: string | null) => (id ? findNode(doc.root, id)?.text ?? null : null);

const BEFORE = '# Plan\n\n- Alpha\n\t- a1\n\t- a2\n- Beta\n\t- b1\n- Gamma\n';

test('re-parsing the same note keeps every topic', () => {
	const a = parseDoc(BEFORE);
	const b = parseDoc(BEFORE);
	const remap = idRemapper(a.root, b.root);
	for (const text of ['Plan', 'Alpha', 'a1', 'Beta', 'b1', 'Gamma']) {
		const next = remap(idOf(a, text));
		assert.notEqual(next, idOf(a, text));
		assert.equal(textOf(b, next), text);
	}
});

test('a topic follows its text when lines are inserted above it', () => {
	const a = parseDoc(BEFORE);
	const b = parseDoc(BEFORE.replace('- Alpha', '- New\n- Alpha'));
	const remap = idRemapper(a.root, b.root);
	assert.equal(textOf(b, remap(idOf(a, 'Beta'))), 'Beta');
	assert.equal(textOf(b, remap(idOf(a, 'a2'))), 'a2');
});

test('an edited topic matches by position only when asked', () => {
	const a = parseDoc(BEFORE);
	const b = parseDoc(BEFORE.replace('- Beta', '- Beta edited'));
	const remap = idRemapper(a.root, b.root);
	assert.equal(remap(idOf(a, 'Beta')), null);
	assert.equal(textOf(b, remap(idOf(a, 'Beta'), true)), 'Beta edited');
});

test('duplicate text that moved is not guessed', () => {
	const a = parseDoc('- x\n- y\n- z\n');
	const b = parseDoc('- y\n- x\n- y\n- z\n');
	const remap = idRemapper(a.root, b.root);
	assert.equal(textOf(b, remap(idOf(a, 'z'))), 'z');
	assert.equal(remap(idOf(a, 'y')), null);
	assert.equal(remap('missing'), null);
});
