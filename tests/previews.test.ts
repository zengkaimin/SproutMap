import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDoc } from '../src/model/parse';
import { serializeDoc } from '../src/model/serialize';
import { topicPreviews } from '../src/model/previews';
import { NoteExcerpts, excerptLines } from '../src/view/note-excerpts';
import type { App, TFile } from 'obsidian';

test('a missing target becomes available when metadata indexing catches up', async () => {
	const file = { extension: 'md', path: 'Docs/Plan.md', basename: 'Plan' } as TFile;
	let indexed = false;
	const source = new NoteExcerpts({
		metadataCache: { getFirstLinkpathDest: () => indexed ? file : null },
		vault: { cachedRead: async () => 'Ready' },
	} as unknown as App, () => null);
	const draws: string[] = [];
	source.queue('Docs/Plan', lines => draws.push(lines?.[0] ?? 'missing'));
	await source.refresh();
	indexed = true;
	await source.refresh(file);
	assert.deepEqual(draws, ['missing', 'Ready']);
});

test('remounts share a pending read but an edit supersedes its stale result', async () => {
	const file = { extension: 'md', path: 'Project.md' } as TFile;
	const finish: ((value: string) => void)[] = [];
	const source = new NoteExcerpts({
		metadataCache: { getFirstLinkpathDest: () => file },
		vault: { cachedRead: () => new Promise<string>(resolve => finish.push(resolve)) },
	} as unknown as App, () => null);
	const draws: string[] = [];
	source.queue('Project', () => draws.push('detached'));
	const first = source.refresh();
	source.beginRender();
	source.queue('Project', lines => draws.push(lines?.[0] ?? 'missing'));
	const second = source.refresh();
	assert.equal(finish.length, 1);
	finish[0]!('Initial');
	await Promise.all([first, second]);
	assert.deepEqual(draws, ['Initial']);
	const old = source.refresh(file);
	const next = source.refresh(file);
	finish[2]!('Latest');
	await next;
	finish[1]!('Stale');
	await old;
	assert.deepEqual(draws, ['Initial', 'Latest']);
});

test('one note change reads only that file, even with multiple subpaths and SVG remounts', async () => {
	const a = { extension: 'md', path: 'A.md' } as TFile;
	const b = { extension: 'md', path: 'B.md' } as TFile;
	const reads: string[] = [];
	let resolves = 0;
	let title = 'Old';
	const source = new NoteExcerpts({
		metadataCache: {
			getFirstLinkpathDest: (path: string) => { resolves++; return path === 'A' ? a : b; },
			getFileCache: () => ({ ranges: { '#Part': { start: { offset: 0 }, end: { offset: 3 } } } }),
		},
		vault: { cachedRead: async (file: TFile) => { reads.push(file.path); return file === a ? title : 'B'; } },
	} as unknown as App, () => null);
	const drawn: string[] = [];
	const mount = () => {
		for (const key of ['A', 'A#Part', 'B']) source.queue(key, lines => drawn.push(lines?.join('') ?? '?'));
	};
	mount();
	await source.refresh();
	assert.deepEqual(reads, ['A.md', 'B.md']);
	drawn.length = reads.length = resolves = 0;
	await source.refresh({ path: 'Unrelated.md' } as TFile);
	assert.equal(resolves, 0);
	title = 'New';
	await source.refresh(a);
	assert.deepEqual(reads, ['A.md']);
	assert.deepEqual(drawn, ['New', 'New']);
	source.beginRender();
	mount();
	drawn.length = reads.length = 0;
	await source.refresh();
	assert.deepEqual(reads, []);
	assert.deepEqual(drawn.sort(), ['B', 'New', 'New']);
});

test('an alias pipe after a table is not a data row, and note names can contain dots', () => {
	const doc = parseDoc('# Review\n| Name | ETA |\n| --- | --- |\n| Alpha | Wed |\n![[Project v1.2|Next]]\n');
	assert.deepEqual(topicPreviews(doc, doc.root), [
		{ kind: 'table', rows: [['Name', 'ETA'], ['Alpha', 'Wed']], align: ['left', 'left'] },
		{ kind: 'note', title: 'Next', target: 'Project v1.2' },
	]);
});

test('note excerpts retain underscores, include code-only notes and ignore private comments', () => {
	assert.deepEqual(excerptLines('```js\nconst item_id = 2;\nreturn item_id;\n```'), ['const item_id = 2;', 'return item_id;']);
	assert.deepEqual(excerptLines('%%\nhidden\n%%\n**Item** item_id\nline_2'), ['Item item_id', 'line_2']);
});

test('embedded previews read only Markdown and narrow to headings or blocks, never the whole note on a miss', async () => {
	const file = { extension: 'md', path: 'Project.md' } as TFile;
	const note = '---\nprivate: true\n---\n# Part\nLine\nSecond\n# Other\nOutside';
	let reads = 0;
	const app = {
		metadataCache: {
			getFirstLinkpathDest: (path: string) => path === 'Project' ? file : { extension: 'pdf' },
			getFileCache: () => ({ ranges: {
				'#Part': { start: { offset: note.indexOf('# Part') }, end: { offset: note.indexOf('# Other') } },
				'#^item': { start: { offset: note.indexOf('Line') }, end: { offset: note.indexOf('Second') } },
			} }),
		},
		vault: { cachedRead: async () => { reads++; return note; } },
	} as unknown as App;
	const source = new NoteExcerpts(app, () => file);
	assert.equal(await source.read('Doc.pdf'), null);
	assert.equal(reads, 0);
	assert.equal(await source.read('Project#Missing'), null);
	assert.equal(await source.read('Project#Part'), '# Part\nLine\nSecond');
	assert.equal(await source.read('#^item'), 'Line');
	assert.equal(await source.read('Project'), '# Part\nLine\nSecond\n# Other\nOutside');
	assert.deepEqual(excerptLines('%% hidden %%\n\nFirst\nSecond\nThird'), ['First', 'Second']);
	const results: (string[] | null)[] = [];
	for (let i = 0; i < 2; i++) source.queue('Project', lines => results.push(lines));
	const before = reads;
	await source.refresh();
	assert.equal(reads, before + 1);
	assert.deepEqual(results, [['Part', 'Line'], ['Part', 'Line']]);
	const stale = source.refresh(file);
	source.reset();
	await stale;
	assert.equal(results.length, 2);
});

test('tables, code and note embeds respect Markdown boundaries without changing source', () => {
	const md = ['---', 'name: ![[property]]', '---', '# Project', 'A | B', ':--- | ---:', 'foo\\|bar | 12', 'z | 3',
		'- Task', '  ````python', '  if ok:', '    print("![[example]]")', '  ```', '  ````',
		'  `![[ignored]]` ![[image.png]] ![[Doc#Section|Alias]]', '  %% ![[private]] %%',
		'  ![[Report.pdf]] ![[#^item]]', '  $$', '  ![[math]]', '  $$', ''].join('\r\n');
	const doc = parseDoc(md);
	assert.deepEqual(topicPreviews(doc, doc.root), [{
		kind: 'table', rows: [['A', 'B'], ['foo|bar', '12'], ['z', '3']], align: ['left', 'right'],
	}]);
	assert.deepEqual(topicPreviews(doc, doc.root.children[0]!), [
		{ kind: 'code', language: 'python', lines: ['if ok:', '  print("![[example]]")', '```'] },
		{ kind: 'note', target: 'Doc#Section', title: 'Alias' },
		{ kind: 'note', target: '#^item', title: 'item' },
	]);
	assert.equal(serializeDoc(doc).text, md);
});

test('previews cover standalone blocks, separators and list-marker fences', () => {
	const standalone = parseDoc('| A | B |\n| - | - |\n| 1 | 2 |\n\n~~~ts\nx()\n~~~');
	assert.deepEqual(topicPreviews(standalone, standalone.root).map(p => p.kind), ['table', 'code']);
	const doc = parseDoc('- ```js\n  alert(1)\n  ```\n- B\n\n![[C]]\n\n- D\n');
	assert.deepEqual(topicPreviews(doc, doc.root.children[0]!), [{ kind: 'code', language: 'js', lines: ['alert(1)'] }]);
	assert.deepEqual(topicPreviews(doc, doc.root), [{ kind: 'note', target: 'C', title: 'C' }]);
});
