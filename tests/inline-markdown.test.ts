import { test } from 'node:test';
import assert from 'node:assert/strict';
import { displayText, extractTags, firstImage, firstLink, hasLatex, styledLabel, topicInline } from '../src/model/inline';
import { parseDoc } from '../src/model/parse';
import { serializeDoc } from '../src/model/serialize';

test('topic display reuses Markdown until the label or link definitions change', () => {
	const node = { text: '==Plan== #work [Label][id]' };
	const refs = new Map([['id', 'A.md']]);
	const first = topicInline(node, refs);
	assert.equal(first.label((kind, value) => `${kind}:${value}`), 'mark:Plan tag:#work Label');
	assert.deepEqual(first.tags, ['work']);
	assert.equal(first.tokens.find(t => t.link)?.link?.linktext, 'A.md');
	assert.equal(topicInline(node, refs), first);
	const changed = topicInline(node, new Map([['id', 'B.md']]));
	assert.equal(changed.tokens.find(t => t.link)?.link?.linktext, 'B.md');
	node.text = '%% hidden %%';
	assert.equal(topicInline(node, refs).label(), '');
	node.text = 'New #项目';
	assert.deepEqual(topicInline(node, refs).tags, ['项目']);
});

test('wrapping emphasis never leaks into a URL or prevents tag recognition', () => {
	assert.deepEqual(firstLink('**https://example.org/a** [[B]]'), { url: 'https://example.org/a' });
	assert.deepEqual(firstLink('[A](https://example.org/?q=a%252F) [[B]]'), { url: 'https://example.org/?q=a%252F' });
	assert.deepEqual(extractTags('*#todo* _#work_'), ['todo', 'work']);
});

test('explicit reference links use the document definition and keep source notation', () => {
	const md = '# R\n```\n[id]: wrong.md\n```\n- [Alias][ID]\n- ![cover][pic]\n\n[id]: Note%20A.md#Heading "text"\n[pic]: assets/a(2).png\n';
	const doc = parseDoc(md);
	const [link, img] = doc.root.children;
	assert.deepEqual(firstLink(link!.text, doc.references), { linktext: 'Note A.md#Heading' });
	assert.equal(displayText(link!.text, doc.references), 'Alias');
	assert.deepEqual(firstImage(img!.text, doc.references), { linkpath: 'assets/a(2).png', alt: 'cover' });
	assert.equal(serializeDoc(doc).text, md);
});

test('nested formatting, escaped emphasis and multiple links produce independent label spans', () => {
	const spans: string[] = [];
	const md = '==**hot**== ~~_old_~~ **==strong==** \\*literal\\* [[A|One]] [Two](https://example.org)';
	const label = styledLabel(md, (kind, value, style) => {
		spans.push(`${kind}:${value}:${style?.bold ? 'bold' : style?.italic ? 'italic' : style?.linkIndex ?? ''}`);
		return '{span}';
	});
	assert.deepEqual(spans, ['mark:hot:bold', 'strike:old:italic', 'mark:strong:bold', 'literal:*:', 'literal:*:', 'link:One:0', 'link:Two:1']);
	assert.equal(label, '{span} {span} {span} {span}literal{span} {span} {span}');
});

test('links and images consume balanced destinations, titles, escapes and URL punctuation', () => {
	const link = '[Wiki](https://example.org/A_(B) "Title")';
	assert.equal(displayText(link), 'Wiki');
	assert.deepEqual(firstLink(link), { url: 'https://example.org/A_(B)' });
	assert.deepEqual(firstLink('[Note](Note%20A\\(2\\).md#H)'), { linktext: 'Note A(2).md#H' });
	assert.deepEqual(firstLink('See (https://example.org/A_(B)).'), { url: 'https://example.org/A_(B)' });
	assert.deepEqual(firstImage('![photo](dir/x(2).png)'), { linkpath: 'dir/x(2).png', alt: 'photo' });
	assert.equal(firstLink('![photo](https://example.org/a(1).png)'), null);
	assert.equal(displayText('<https://example.org/x>'), 'https://example.org/x');
});

test('display, navigation and tags agree on code, escaped markup, math and hidden content', () => {
	const md = '`[[Code]] #ignore` %% [[Hidden]] #secret %% <!-- [[Comment]] --> $x #math$ [[Real|Alias]] #abc #feed #项目/开发';
	assert.deepEqual(firstLink(md), { linktext: 'Real' });
	assert.deepEqual(extractTags(md), ['abc', 'feed', '项目/开发']);
	assert.equal(firstLink('\\[[N]]'), null);
	assert.equal(firstImage('\\![[hidden.png]]'), null);
	assert.equal(hasLatex('`$ignored$` %% $hidden$ %%'), false);
	assert.equal(displayText('\\*literal\\* and \\==text\\=='), '*literal* and ==text==');
	assert.equal(displayText('%% [[Hidden]] %% [[Real]]'), 'Real');
	const shown = styledLabel(md, (kind, value) => `{${kind}:${value}}`);
	assert.ok(shown.includes('{tag:#abc} {tag:#feed} {tag:#项目/开发}'));
	assert.doesNotMatch(shown, /Hidden|Comment|secret|tag:#math/);
});
