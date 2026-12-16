import { test } from 'node:test';
import assert from 'node:assert/strict';
import { quoteSummary, styledLabel, topicImage } from '../src/model/inline';
import { parseDoc, parseOutline } from '../src/model/parse';
import { serializeDoc } from '../src/model/serialize';
import { cloneTree, descendantTaskStats, taskState } from '../src/model/tree';
import { addChildNode, addSiblingNode, cycleNodeTask, moveNodeAmongSiblings, pasteSubtree, reparentNode } from '../src/view/map-operations';

test('mixed sections preserve code, properties, prose, blank lines, skips, trailing hashes and CRLF', () => {
	const lines = [
		'---', '# property', '---', 'Preface', '#  Main  #', '', 'Body', '~~~md', '# example', '- example', '~~~',
		'### A', 'Intro', '- [/] Task', '  > [!tip] Details', '  > Read it', '  - Child', '', 'After', '', '- extra block',
		'## B ##', '%%', '# ignored', '%%', '###### C', '#tag', '',
	];
	const doc = parseDoc(lines.join('\r\n'));
	assert.equal(doc.root.text, 'Main');
	assert.deepEqual(doc.root.children.map(n => n.text), ['A', 'B']);
	assert.equal(doc.root.children[0]?.children[0]?.task, '/');
	assert.equal(doc.root.children[1]?.children[0]?.marker, '######');
	doc.root.children[1]!.text = 'new';
	lines[21] = '## new ##';
	const result = serializeDoc(doc);
	assert.equal(result.text, lines.join('\r\n'));
	assert.equal(result.lines.get(doc.root.children[1]!.id), 21);
});

test('list-first documents retain their map and following headings', () => {
	const input = '- Root\n  - Child\n\n## After\n- unrelated\n';
	const doc = parseDoc(input);
	assert.equal(doc.mode, 'file');
	assert.deepEqual(doc.root.children.map(n => n.text), ['Root', 'After']);
	assert.equal(doc.root.children[0]?.children[0]?.text, 'Child');
	assert.equal(doc.root.children[1]?.children[0]?.text, 'unrelated');
	assert.equal(serializeDoc(doc).text, input);
});

test('heading depth during insert, reorder and reparent stays representable in Markdown', () => {
	const doc = parseDoc('# R\n### A\n## B\n');
	const [a, b] = doc.root.children;
	assert.ok(moveNodeAmongSiblings(doc, b!.id, -1));
	assert.equal(serializeDoc(doc).text, '# R\n## B\n## A\n');
	assert.ok(reparentNode(doc, a!.id, b!.id));
	const sibling = addSiblingNode(doc, a!.id, false, 'C')!;
	assert.equal(sibling.marker, '###');
	assert.equal(addChildNode(doc, sibling.id, 'D')?.marker, '####');
	assert.equal(serializeDoc(doc).text, '# R\n## B\n### A\n### C\n#### D\n');
	const deep = parseDoc('###### Six');
	assert.equal(addChildNode(deep, deep.root.id, 'Seven')?.marker, '-');
	assert.equal(serializeDoc(deep).text, '###### Six\n- Seven');
});

test('multiple top headings and mixed lists keep logical parents after drag', () => {
	const doc = parseDoc('# A\n- one\n  - sub\n    > [!note] body\n# B\n- two\n\t- sub2\n## Heading\n');
	const [a, b] = doc.root.children;
	assert.equal(doc.mode, 'file');
	assert.equal(moveNodeAmongSiblings(doc, b!.children[0]!.id, 1), false);
	assert.equal(reparentNode(doc, b!.children[1]!.id, b!.children[0]!.id), false);
	assert.ok(reparentNode(doc, a!.children[0]!.id, b!.id));
	assert.equal(serializeDoc(doc).text, '# A\n# B\n- two\n\t- sub2\n- one\n\t- sub\n\t\t> [!note] body\n## Heading\n');
});

test('list continuation headings and quotes after child items stay in their original positions', () => {
	for (const input of [
		'# R\n- parent\n  ## embedded\n  - child\n- next\n',
		'# R\n- [ ] Task\n  continued\n  - child\n    next\n\n  > [!note] Tip\n  > body\n## After\n',
		'# R\n- parent\n  - A\n\n  after A\n  - B\n  after B\n',
	]) {
		const doc = parseDoc(input);
		doc.root = cloneTree(doc.root);
		doc.root.text = 'Renamed';
		assert.equal(serializeDoc(doc).text, input.replace('# R', '# Renamed'));
	}
});

test('paste preserves section structure and nested bullet fallback including trailing prose', () => {
	const doc = parseDoc('# R\n## Section\n');
	const incoming = parseOutline('# Topic\n### Subtopic');
	pasteSubtree(doc, doc.root.id, incoming);
	assert.equal(serializeDoc(doc).text, '# R\n## Section\n## Topic\n### Subtopic\n');
	const list = parseDoc('- Root\n  - A\n');
	pasteSubtree(list, list.root.id, parseOutline('## Copied\nIntro\n- Item 1\n\nOutro'));
	assert.equal(serializeDoc(list).text, '- Root\n  - A\n  - Copied\n    Intro\n    - Item 1\n\n    Outro\n');
});

test('custom statuses survive unrelated edits, only X and x complete tasks, cancelled tasks are excluded', () => {
	const input = '# Work\n- [!] priority\n- [/] progress\n- [-] cancelled\n- [>] later\n- [ ] open\n- [x] done\n- [X] done\n';
	const doc = parseDoc(input);
	assert.deepEqual(descendantTaskStats(doc.root), { done: 2, total: 6 });
	assert.equal(taskState('!'), 'custom');
	assert.equal(taskState('-'), 'cancelled');
	assert.ok(cycleNodeTask(doc, doc.root.children[1]!.id, true));
	assert.equal(serializeDoc(doc).text, input.replace('[/]', '[x]'));
});

test('styled spans keep code literals intact alongside aliases, math and emphasis', () => {
	const md = '**bold** ==[[note|标题]]== ~~old~~ `<x> ==a== $b$` $x+y$';
	assert.equal(styledLabel(md, (kind, value) => '{' + kind + ':' + value + '}'),
		'**bold** {mark:标题} {strike:old} {code:<x> ==a== $b$} $$x+y$$');
});

test('tags become chips, but never inside links, URLs, code, words, numbers or colours', () => {
	const md = 'Ship #roadmap [[Note#Part|Alias]] [x](https://x.dev/#frag) https://y.dev/#hash `#code` a#b #123 #fff (#中文/子)';
	const out = styledLabel(md, (kind, value) => '{' + kind + ':' + value + '}');
	assert.equal(out.match(/\{tag:/g)?.length, 2, out);
	assert.ok(out.includes('{tag:#roadmap}'), out);
	assert.ok(out.includes('({tag:#中文/子})'), out);
	assert.ok(out.includes('{code:#code}'), out);
});

test('topic image and quote summaries ignore fenced examples and preserve raw Markdown', () => {
	const input = '# A\n```md\n![[fake.png]]\n> fake\n```\n> [!warning]- Danger\n> [[Note|Read]]\n![[real.png|200]]\n';
	const doc = parseDoc(input);
	assert.deepEqual(topicImage(doc.root)?.linkpath, 'real.png');
	assert.deepEqual(quoteSummary(doc.root.notes), { type: 'warning', title: 'Danger', body: 'Read' });
	assert.equal(serializeDoc(doc).text, input);
	assert.deepEqual(quoteSummary(['> line', '> two']), { type: 'quote', title: '', body: 'line two' });
	assert.equal(topicImage({ text: '`![[fake.png]]` ![test](my%20image.jpg)', notes: [] })?.linkpath, 'my image.jpg');
});

test('editing a heading leaves hard breaks, repeated list numbers, custom spacing and blank lines intact', () => {
	const input = '# Title\n1.   first  \n1. second\n\n\n1. [!]   spaced\n\n## End\n-\n';
	const doc = parseDoc(input);
	doc.root.text = 'Edited';
	assert.equal(serializeDoc(doc).text, input.replace('Title', 'Edited'));
});
