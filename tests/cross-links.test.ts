import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CrossLinks, blockId, editableTitle } from '../src/model/cross-links';
import { addCrossLink, preserveBlockId, refreshHeadingLinks, remapPastedBlocks, removeCrossLink } from '../src/model/cross-link-edits';
import { displayText } from '../src/model/inline';
import { parseDoc, parseOutline } from '../src/model/parse';
import { serializeDoc } from '../src/model/serialize';
import { cloneTree } from '../src/model/tree';
import { pasteSubtree, reparentNode } from '../src/view/map-operations';

test('handwritten captions survive unlink and cannot become Markdown structure', () => {
	for (const alias of ['---', '\x60\x60\x60', '***', '# Next', '1. Next', '%%', '~~~', '___',
		'备注 <!--', '备注 %%', '备注 ^y', '备注 \\<!--', '备注 \\%%']) {
		const doc = parseDoc('- [[#^dest|' + alias + ']]\n  [[#^dest|核对原始数据]]\n- Target ^dest\n');
		const graph = new CrossLinks(doc);
		assert.ok(graph.links.length, alias);
		const { from, to } = graph.links[0]!;
		assert.ok(removeCrossLink(graph, from, to));
		const copy = parseDoc(serializeDoc(doc).text);
		assert.equal(copy.root.children.length, 2, alias);
		assert.equal(displayText(copy.root.children[0]!.text), alias, alias);
		assert.deepEqual(copy.root.children[0]?.notes, ['核对原始数据']);
		assert.equal(new CrossLinks(copy).links.length, 0);
	}
	assert.equal(preserveBlockId('B ^x', ''), 'B ^x');
});

test('adjacent text cannot join a caption to open a comment or introduce a new block ID', () => {
	for (const text of ['[[#^x|50%]]%', '[[#^x|a <]]!--', '[[#^x|a ^]]y', '<[[#^x|!--]]']) {
		const doc = parseDoc('- ' + text + '\n- B ^x\n- C ^y');
		const graph = new CrossLinks(doc);
		const link = graph.links[0]!;
		assert.ok(removeCrossLink(graph, link.from, link.to));
		const fresh = parseDoc(serializeDoc(doc).text);
		assert.equal(fresh.root.children.length, 3, text);
		assert.equal(blockId(fresh.root.children[0]!.text), undefined);
	}
});

test('updating the target of a link inside a heading preserves upstream references to that heading', () => {
	const doc = parseDoc('# S\n# Index [[#B]]\n# B');
	const [s, index, b] = doc.root.children;
	assert.equal(addCrossLink(doc, new CrossLinks(doc), s!.id, index!.id), null);
	const graph = new CrossLinks(doc);
	assert.equal(graph.links.length, 2);
	b!.text = 'C';
	assert.ok(refreshHeadingLinks(doc, graph));
	const saved = parseDoc(serializeDoc(doc).text);
	assert.equal(new CrossLinks(saved).links.length, 2);
	assert.ok(removeCrossLink(new CrossLinks(doc), index!.id, b!.id));
	assert.equal(new CrossLinks(parseDoc(serializeDoc(doc).text)).links.length, 1);
});

test('emphasis, code and literal underscores in heading destinations stay distinct', () => {
	const doc = parseDoc('# S\n[[#api__name]] [[#apiname]] [[#Introduction]] [[#Example]]\n# api__name\n# apiname\n# *Introduction*\n# \x60Example\x60');
	const graph = new CrossLinks(doc);
	assert.equal(graph.links.length, 4);
	assert.notEqual(graph.resolve('api__name'), graph.resolve('apiname'));
});

test('pasted headings refer to their own copy after qualification or conversion to a list', () => {
	for (const bullet of [true, false]) {
		const branch = '## A\n[[#B]]\n### B';
		const doc = parseDoc('# P\n' + branch + '\n# C\n' + (bullet ? '- target' : ''));
		const previous = new CrossLinks(doc);
		const parent = doc.root.children[1]!;
		const incoming = parseOutline(branch);
		remapPastedBlocks(doc, incoming);
		const a = pasteSubtree(doc, bullet ? parent.children[0]!.id : parent.id, incoming)!;
		assert.ok(refreshHeadingLinks(doc, previous));
		const graph = new CrossLinks(doc);
		assert.equal(graph.links.length, 2, serializeDoc(doc).text);
		assert.equal(graph.neighbours.get(a.id)?.get(a.children[0]!.id)?.outgoing?.from, a.id, serializeDoc(doc).text);
		assert.equal(new CrossLinks(parseDoc(serializeDoc(doc).text)).links.length, 2);
	}
});

test('only the copy expands a shared reference definition that targets a copied block', () => {
	const branch = '- P\n  - A [看][ref]\n  - B ^x';
	const doc = parseDoc(branch + '\n- C\n\n[ref]: #^x');
	const incoming = parseOutline(branch);
	remapPastedBlocks(doc, incoming);
	const copy = pasteSubtree(doc, doc.root.children[1]!.id, incoming)!;
	const [a,b] = copy.children;
	assert.equal(new CrossLinks(doc).neighbours.get(a!.id)?.get(b!.id)?.outgoing?.from, a!.id, serializeDoc(doc).text);
	assert.match(serializeDoc(doc).text, /\[ref\]: #\^x$/);
	assert.equal(doc.root.children[0]?.children[0]?.text, 'A [看][ref]');
});

test('a heading rename preserves angle brackets, spaces, parentheses and optional Markdown titles', () => {
	const doc = parseDoc('# Start\n[See](<#Old title> "keep") [other](#Old%20title)\n# Old title\n');
	const graph = new CrossLinks(doc);
	doc.root.children[1]!.text = 'New (2026)';
	assert.equal(refreshHeadingLinks(doc, graph), true);
	const copy = serializeDoc(doc).text;
	assert.equal(copy, '# Start\n[See](<#New%20%282026%29> "keep") [other](#New%20%282026%29)\n# New (2026)\n');
	assert.equal(new CrossLinks(parseDoc(copy)).links[0]?.spans.length, 2);
});

test('ambiguous heading renames are rejected before any incoming references are changed', () => {
	const doc = parseDoc('# Start\n[[#B]]\n# B\n# C\n');
	const graph = new CrossLinks(doc);
	doc.root.children[1]!.text = 'C';
	assert.equal(refreshHeadingLinks(doc, graph), false);
	assert.deepEqual(doc.root.children[0]?.notes, ['[[#B]]']);
});

test('pasting a linked subtree preserves original links and only retargets links within the copy', () => {
	const branch = '- Tools\n  - A\n    [[#^b|B]] [[#^external]] [[Other#^b]]\n  - B ^b';
	const doc = parseDoc(branch + '\n- External ^external\n- Copy here\n');
	const incoming = parseOutline(branch);
	remapPastedBlocks(doc, incoming);
	pasteSubtree(doc, doc.root.children[2]!.id, incoming);
	const md = serializeDoc(doc).text;
	assert.equal(md.split('[[Other#^b]]').length, 3);
	const graph = new CrossLinks(parseDoc(md));
	assert.equal(graph.links.length, 4);
	assert.equal(graph.neighbours.get(graph.blocks.get('external')!)?.size, 2);
	assert.equal(graph.neighbours.get(graph.blocks.get('b')!)?.size, 1);
	assert.equal(graph.blocks.size, 3);
});

test('explicit references only, with unique neighbours and directed, deduplicated spans', () => {
	const doc = parseDoc('# AEO\n## Tools\n- From [[#^file|there]] [it](#^file) ^src\n  [[AEO#^file]]\n  ![[#^file]] [[Other#^file]] [[#^src]]\n  %% [[#^file]] %% \x60[[#^file]]\x60\n  $$\n  [[#^file]]\n  $$\n  \x60\x60\x60\n  [[#^file]]\n  \x60\x60\x60\n  <!--\n  [[#^file]]\n  -->\n## 基建\n- LLMs.txt ^file\n  [[#^src]]');
	const graph = new CrossLinks(doc, path => path === 'AEO');
	const from = graph.blocks.get('src')!;
	const file = graph.blocks.get('file')!;
	assert.equal(graph.links.length, 2);
	assert.equal(graph.neighbours.get(from)?.size, 1);
	const pair = graph.neighbours.get(from)!.get(file)!;
	assert.deepEqual(pair.outgoing?.spans.map(s => s.raw), ['[[#^file|there]]','[it](#^file)','[[AEO#^file]]']);
	assert.equal(pair.incoming?.spans.length, 1);
	assert.equal(graph.neighbours.get(file)?.get(from)?.outgoing, pair.incoming);
	assert.equal(graph.nodes.size, 5);
});

test('headings resolve by name or qualified path, skip ambiguous targets and preserve aliases on rename', () => {
	const doc = parseDoc('# A\n## Topic\n# B\n## Topic\n# C\n[[#Topic]] [[#A#Topic|first]] [other](#B#Topic)\n');
	const graph = new CrossLinks(doc);
	assert.equal(graph.links.length, 2);
	const target = doc.root.children[0]!.children[0]!;
	assert.equal(graph.headingTarget(target.id), 'A#Topic');
	target.text = 'New title';
	refreshHeadingLinks(doc, graph);
	assert.match(serializeDoc(doc).text, /\[\[#Topic\]\] \[\[#New title\|first\]\] \[other\]\(#B#Topic\)/);
});

test('adding a relation preserves task markers, continuation whitespace and raw post-child notes', () => {
	const raw = '---\r\ntags: [demo]\r\n---\r\n- [ ] Generator  \r\n  note  \r\n  - Child\r\n  after\r\n- File ^existing\r\n';
	const doc = parseDoc(raw);
	const [from, to] = doc.root.children;
	const snapshot = cloneTree(doc.root);
	assert.equal(addCrossLink(doc, new CrossLinks(doc), from!.id, to!.id), null);
	const added = serializeDoc(doc).text;
	assert.equal(added, raw.replace('  note', '  [[#^existing|File]]\r\n  note'));
	assert.equal(serializeDoc({ ...doc, root: snapshot }).text, raw);
	const copy = parseDoc(added);
	const graph = new CrossLinks(copy);
	const link = graph.links[0]!;
	assert.equal(addCrossLink(copy, graph, link.to, link.from), 'crossLinkDuplicate');
	assert.equal(removeCrossLink(graph, link.from, link.to), true);
	assert.equal(serializeDoc(copy).text, raw);
});

test('list target anchor survives rename, moving, serializing, reparsing and removing the last local reference', () => {
	const doc = parseDoc('- Tools\n  - LLMs generator\n- AEO\n  - LLMs.txt\n');
	const from = doc.root.children[0]!.children[0]!;
	const to = doc.root.children[1]!.children[0]!;
	assert.equal(addCrossLink(doc, new CrossLinks(doc), from.id, to.id), null);
	assert.match(blockId(to.text)!, /^sm-[a-z0-9]+$/);
	assert.equal(displayText(to.text), 'LLMs.txt');
	assert.equal(editableTitle(to.text), 'LLMs.txt');
	to.text = preserveBlockId(to.text, 'New');
	assert.ok(reparentNode(doc, to.id, doc.root.children[0]!.id));
	const saved = serializeDoc(doc).text;
	const graph = new CrossLinks(parseDoc(saved));
	assert.equal(graph.links.length, 1);
	assert.equal(removeCrossLink(new CrossLinks(doc), from.id, to.id), true);
	assert.match(serializeDoc(doc).text, /- New \^sm-/);
	assert.equal(new CrossLinks(doc).links.length, 0);
});

test('unlink preserves surrounding prose, code and labels, not just the first identical substring', () => {
	const text = '- See [[#^dest|this]] and \x60[[#^dest|this]]\x60\n  more [here](#^dest)\n- Target ^dest';
	const doc = parseDoc(text);
	const graph = new CrossLinks(doc);
	const { from, to } = graph.links[0]!;
	assert.ok(removeCrossLink(graph, from, to));
	assert.equal(serializeDoc(doc).text, '- See this and \x60[[#^dest|this]]\x60\n  more here\n- Target ^dest');
	assert.ok(!removeCrossLink(graph, from, to));
});

test('no guessing duplicate anchors, no virtual topics or self links, no writes inside code fences', () => {
	const raw = '- Source [[#^x]]\n- Dest ^x\n- Also ^x\n- \x60\x60\x60js\n  [[#^x]]\n  \x60\x60\x60';
	const doc = parseDoc(raw);
	const graph = new CrossLinks(doc);
	const [a, b, , d] = doc.root.children;
	assert.ok(!graph.links.length);
	assert.ok(!graph.nodes.has(doc.root.id));
	assert.ok(addCrossLink(doc, graph, a!.id, b!.id));
	assert.ok(addCrossLink(doc, graph, d!.id, a!.id));
	assert.ok(addCrossLink(doc, graph, a!.id, a!.id));
	assert.equal(serializeDoc(doc).text, raw);
});
