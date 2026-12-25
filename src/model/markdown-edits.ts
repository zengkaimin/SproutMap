import { contentLines } from './blocks';
import { parseRevision } from './edit-revision';
import { matchListItem } from './parse';
import { headingLevel, headingSuffix } from './sections';
import { serializeDoc, topLevelItems } from './serialize';
import { cloneTree, findNode } from './tree';
import type { MapDoc, MapNode } from './types';

/** A sentinel would disappear if a newly opened block swallowed the rest of the file. */
export function closedBlocks(lines: readonly string[]): boolean {
	for (const [i] of contentLines([...lines, 'end'])) if (i === lines.length) return true;
	return false;
}

/** Direct typing edits a title. Commands control task state and structural edits. */
export function stableTitle(node: MapNode, value: string): string {
	if (!value) return value;
	if (node.task === null && /^\[.\](?:\s|$)/.test(value)) value = '\\' + value;
	if (headingLevel(node)) {
		if (node.task !== null && /^#+$/.test(value)) value = '\\' + value;
		const suffix = !node.section?.suffix.trim() && headingSuffix(value);
		if (suffix) value = value.slice(0, -suffix.length) + suffix.replace('#', '\\#');
	} else if (node.task === null && !matchListItem(node.marker + ' ' + value)) value = '\\' + value;
	if (!/%%|<!--|^(?:\x60{3}|~{3}|\$\$)/.test(value)) return value;
	if (closedBlocks([node.marker + ' ' + value, ...node.notes])) return value;
	return value.replace(/^(\x60{3,}|~{3,}|\$\$)/, '\\$1').replace(/\\.|%{2,}|<!--/g,
		s => s.startsWith('\\') ? s : s.startsWith('%') ? '\\%'.repeat(s.length) : '\\' + s);
}

/** Real top-level topics have the same parent whether the file root is present or not.
 * During a note conversion only the edited topic may gain new descendants. */
function checkTopics(candidate: MapDoc, parsed: MapDoc, converting?: string) {
	const expected = new Map<string, { parent?: string; node: MapNode }>();
	const record = (node: MapNode, parent?: string) => {
		expected.set(node.id, { parent, node });
		for (const child of node.children) record(child, node.id);
	};
	for (const node of topLevelItems(candidate)) record(node);
	let count = 0;
	let safe = true;
	const compare = (node: MapNode, parent?: string, inside = false) => {
		const old = expected.get(node.id);
		if (old) {
			if (old.parent !== parent || old.node.text !== node.text || old.node.task !== node.task) safe = false;
			expected.delete(node.id);
		} else {
			count++;
			if (!inside || headingLevel(node)) safe = false;
		}
		for (const child of node.children) compare(child, node.id, node.id === converting || (!old && inside));
	};
	for (const node of topLevelItems(parsed)) compare(node);
	return { safe: safe && !expected.size, count };
}

/** Reparse risky edits only. A former closing delimiter can become an opener even
 * when the replacement is plain text. Validate both the block and its actual neighbours. */
export function safeTitleChange(doc: MapDoc, node: MapNode, previous: string): boolean {
	const markers = /%%|<!--|\x60{3}|~{3}|\$\$/;
	if (!headingLevel(node) && !markers.test(previous) && !markers.test(node.text) &&
		!node.notes.some(line => markers.test(line))) return true;
	if (!closedBlocks([node.marker + ' ' + node.text, ...node.notes])) return false;
	return preservesOutline(doc);
}

/** Check edits that can join separate fragments into new Markdown syntax. */
export function preservesOutline(doc: MapDoc): boolean {
	return checkTopics(doc, parseRevision(doc, serializeDoc(doc))).safe;
}

interface NotePlan {
	text?: MapDoc;
	topics?: MapDoc;
	count: number;
}

/** Resolve using the actual Markdown writer, including interleaved continuation lines.
 * Never commit a conversion which loses or reparents an existing topic. */
export function planNote(doc: MapDoc, id: string, tail: boolean, lines: string[]): NotePlan {
	const rejected = { count: 0 };
	const candidate = { ...doc, root: cloneTree(doc.root) };
	const node = findNode(candidate.root, id);
	if (!node || (tail && !node.section)) return rejected;
	const preview = (notes: string[]) => {
		if (tail && node.section) node.section = { ...node.section, tail: notes };
		else node.notes = notes;
		const written = serializeDoc(candidate);
		const parsed = parseRevision(candidate, written);
		const { safe, count } = checkTopics(candidate, parsed, id);
		const closed = closedBlocks(tail ? notes : [node.marker + ' ' + node.text, ...notes]);
		return { doc: safe && closed ? parsed : undefined, count };
	};
	const raw = preview(lines);
	if (raw.count === 0) return { text: raw.doc, count: 0 };
	const literal = lines.slice();
	for (const [i, line] of contentLines(lines)) {
		if (matchListItem(line) || /^ {0,3}#{1,6}(\s|$)/.test(line)) {
			literal[i] = line.replace(/^(\s*\d*)([-+*#.)])/, '$1\\$2');
		}
	}
	const plain = preview(literal);
	return { text: !plain.count ? plain.doc : undefined, topics: raw.doc, count: raw.count };
}
