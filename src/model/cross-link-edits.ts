import { contentLines } from './blocks';
import { blockId, CrossLinks, editableTitle, linkAlias, linkLines, type CrossLink, type LinkLocation, type LinkSpan, type SameFile } from './cross-links';
import { headingLevel } from './sections';
import { serializeDoc } from './serialize';
import { cloneTree } from './tree';
import { preservesOutline } from './markdown-edits';
import { createNode } from './parse';
import type { MapDoc, MapNode } from './types';

/** IDs are native Obsidian anchors. Only the Markdown editor edits an existing anchor. */
export function preserveBlockId(previous: string, value: string): string {
	const suffix = previous.slice(editableTitle(previous).length);
	if (suffix && !editableTitle(value).trim()) return previous;
	return suffix ? editableTitle(value) + suffix : value;
}

function unusedBlockId(taken: Set<string>) {
	let id: string;
	do {
		id = 'sm-' + Math.random().toString(36).slice(2, 10);
	} while (taken.has(id));
	taken.add(id);
	return id;
}

function usedBlocks(doc: MapDoc) {
	return new Set(Array.from(serializeDoc(doc).text.matchAll(/\^([a-zA-Z0-9-]+)/g), m => m[1]!));
}

/** Rebuild source positions rather than moving mixed-indent notes or mutating undo snapshots. */
function spliceNotes(node: MapNode, index: number, count: number, ...insert: string[]) {
	const raw = node.sourceNotes;
	if (raw) {
		const positions = [...raw.positions], lines = [...raw.lines], notes = [...raw.notes];
		positions.splice(index, count, ...insert.map(() => 0));
		lines.splice(index, count, ...insert.map(() => ''));
		notes.splice(index, count, ...insert.map(() => ''));
		node.sourceNotes = { ...raw, positions, lines, notes };
	}
	node.notes.splice(index, count, ...insert);
}

export type LinkProblem = 'crossLinkInvalid' | 'crossLinkDuplicate' | 'crossLinkAmbiguous';

export function addCrossLink(doc: MapDoc, graph: CrossLinks, from: string, to: string): LinkProblem | null {
	const source = graph.nodes.get(from);
	const target = graph.nodes.get(to);
	if (!source || !target || source === target || !target.text.trim()) return 'crossLinkInvalid';
	if (graph.neighbours.get(from)?.has(to)) return 'crossLinkDuplicate';
	const anchor = blockId(target.text);
	if (anchor && graph.blocks.get(anchor) !== to) return 'crossLinkAmbiguous';
	const heading = !anchor && headingLevel(target) ? graph.headingTarget(to) : undefined;
	if (!anchor && headingLevel(target) && !heading) return 'crossLinkAmbiguous';
	const block = heading ? undefined : anchor ?? unusedBlockId(usedBlocks(doc));
	const ref = heading ?? '^' + block;
	const label = linkAlias(target, doc.references);
	const line = '[[#' + ref + (label && label !== ref ? '|' + label : '') + ']]';

	// Insert before note content so a trailing code block or comment cannot swallow a link.
	// Reject an item that itself opens a literal region, rather than injecting text into it.
	const probe = { ...source, notes: [line] };
	if (!isVisibleNote(probe)) return 'crossLinkInvalid';
	if (block && !anchor && !isVisibleNote({ ...target, notes: [line] })) return 'crossLinkInvalid';
	if (block && !anchor) target.text += ' ^' + block;
	spliceNotes(source, 0, 0, line);
	return null;
}

function isVisibleNote(node: MapNode): boolean {
	for (const [i] of contentLines([node.text, ...node.notes])) if (i === 1) return true;
	return false;
}

interface Edit {
	span: LinkSpan;
	replacement: string;
}

function plainLabel(span: LinkSpan) {
	const label = span.raw.startsWith('[[') && !span.raw.includes('|') ? span.label.replace(/^\s*›\s*/, '') : span.label;
	// Outside the link, a caption can open a comment, introduce a block anchor,
	// change the next topic into literal code, or become a new list or heading.
	return label.replace(/\\|[\x60[\]<%^]/g, '\\$&')
		.replace(/^(\s*)(?=[-+*#!>_~$])/, '$1\\').replace(/^(\s*\d+)([.)])(?=\s)/, '$1\\$2');
}

function writeLines(node: MapNode, where: LinkLocation, lines: string[]) {
	if (where === 'title') node.text = lines[0] ?? '';
	else if (where === 'notes') node.notes = lines;
	else if (where === 'tail' && node.section) node.section = { ...node.section, tail: lines };
	else if (typeof where === 'number') {
		node.separators = node.separators?.map((old, i) => i === where ? lines : old);
	}
}

/** Work right to left; identical links inside inline code must never match these offsets. */
function applyEdits(node: MapNode, edits: Edit[], unlink = false) {
	const groups = new Map<LinkLocation, Edit[]>();
	for (const edit of edits) {
		const list = groups.get(edit.span.where) ?? [];
		list.push(edit);
		groups.set(edit.span.where, list);
	}
	for (const [where, group] of groups) {
		const lines = [...linkLines(node, where)];
		group.sort((a, b) => b.span.line - a.span.line || b.span.start - a.span.start);
		for (const { span, replacement } of group) {
			const { line, start, end, raw } = span;
			const current = lines[line];
			if (current?.slice(start, end) !== raw) continue;
			if (!replacement && where !== 'title' && current.trim() === raw) {
				if (where === 'notes') spliceNotes(node, line, 1);
				lines.splice(line, 1);
			} else {
				// Unlink existing prose in place, keeping the visible label and surrounding text.
				let text = current.slice(0, start) + (replacement || plainLabel(span)) + current.slice(end);
				if (unlink) {
					// A caret outside the reference can join its caption and become a new ID.
					const anchor = /(^|[ \t])(\^[a-zA-Z0-9-]+)(?=[ \t]*$)/;
					const id = anchor.exec(text)?.[2];
					if (id && anchor.exec(current)?.[2] !== id) text = text.replace(anchor, '$1\\$2');
				}
				lines[line] = text;
			}
		}
		writeLines(node, where, lines);
	}
}

/** Update standalone canonical references only. Inline prose, file-qualified references
 * and authored captions that differ from the previous topic name are never rewritten. */
export function refreshReferenceLabels(previous: CrossLinks, renamed: MapNode, oldText: string) {
	const block = blockId(oldText);
	if (block !== blockId(renamed.text) || (!block && !headingLevel(renamed))) return;
	const old = linkAlias({ ...renamed, text: oldText }, previous.doc.references);
	const next = linkAlias(renamed, previous.doc.references);
	if (!old || old === next) return;
	for (const pair of previous.neighbours.get(renamed.id)?.values() ?? []) {
		const source = previous.nodes.get(pair.id);
		if (!source || !pair.incoming) continue;
		for (const span of pair.incoming.spans) {
			if (span.where !== 'notes' || !span.target.startsWith('#') ||
				span.raw !== '[[' + span.target + '|' + old + ']]') continue;
			const line = source.notes[span.line];
			if (!line) continue;
			// A qualified heading may have just been shortened by refreshHeadingLinks.
			const current = line.trim();
			const suffix = '|' + old + ']]';
			if (!current.startsWith('[[#') || !current.endsWith(suffix)) continue;
			const target = current.slice(3, -suffix.length);
			if (!target || /[[\]|]/.test(target)) continue;
			const replacement = '[[#' + target + (next && next !== target ? '|' + next : '') + ']]';
			source.notes[span.line] = line.replace(current, () => replacement);
		}
	}
}

/** Remove this direction only. Keep block IDs: other notes can reference the same target. */
export function removeCrossLink(graph: CrossLinks, from: string, to: string): boolean {
	const link = graph.neighbours.get(from)?.get(to)?.outgoing;
	const node = graph.nodes.get(from);
	if (!node || !link) return false;
	if (link.spans.some(s => linkLines(node, s.where)[s.line]?.slice(s.start, s.end) !== s.raw)) return false;
	const before = { ...node, notes: [...node.notes] };
	const heading = headingLevel(node) && link.spans.some(s => s.where === 'title');
	applyEdits(node, link.spans.map(span => ({
		span, replacement: graph.canonical(span, to) ? '' : plainLabel(span),
	})), true);
	// Joining the surrounding text with a former caption can form a fresh list marker.
	if (blockId(before.text) !== blockId(node.text) || !preservesOutline(graph.doc) ||
		[...new CrossLinks(graph.doc).duplicateBlocks].some(id => !graph.duplicateBlocks.has(id)) ||
		(heading && !refreshHeadingLinks(graph.doc, graph))) {
		Object.assign(node, before);
		return false;
	}
	return true;
}

function retarget(span: LinkSpan, path: string, copyLabel?: string): string | undefined {
	const dest = span.destination;
	if (!dest) {
		// A reference definition may also have users outside the pasted branch.
		// Expand only this copy, leaving the definition and its other uses alone.
		const end = span.raw.indexOf('][');
		return copyLabel !== undefined && end >= 0 ? span.raw.slice(0, end + 1) + '(#' + path + ')' : undefined;
	}
	const hash = span.raw.indexOf('#', dest.start);
	if (hash < 0 || hash >= dest.end) return;
	const value = span.raw.startsWith('[[') ? path :
		encodeURI(path).replace(/\)/g, '%29').replace(/\(/g, '%28');
	const alias = copyLabel && span.raw.slice(dest.end) === ']]' ? '|' + copyLabel : '';
	return span.raw.slice(0, hash + 1) + value + alias + span.raw.slice(dest.end);
}

function headingEdits(next: CrossLinks, previous: CrossLinks) {
	const pending = new Map<MapNode, Edit[]>();
	for (const { from, to, spans } of previous.links) {
		const node = next.nodes.get(from);
		if (!node) continue;
		for (const span of spans) {
			const fragment = span.target.slice(span.target.indexOf('#') + 1);
			if (fragment.startsWith('^') || next.resolve(fragment) === to) continue;
			const path = next.headingTarget(to);
			if (!path) return false;
			// A shared reference definition can be used outside this map. Do not rewrite it.
			const replacement = retarget(span, path);
			if (!replacement) return false;
			const edits = pending.get(node) ?? [];
			edits.push({ span, replacement });
			pending.set(node, edits);
		}
	}
	return pending;
}

/** A heading may itself contain a link to another renamed heading. Resolve the
 * dependent titles first, then update prose once. Never save a partial cycle. */
export function refreshHeadingLinks(doc: MapDoc, previous: CrossLinks): boolean {
	if (!previous.links.some(l => l.spans.some(s => !s.target.includes('#^')))) return true;
	const titles = new Map<MapNode, string>();
	for (let pass = 0; pass <= Math.min(16, previous.links.length); pass++) {
		const pending = headingEdits(new CrossLinks(doc), previous);
		if (!pending) break;
		let changed = false;
		for (const [node, edits] of pending) {
			if (!headingLevel(node) || !edits.some(e => e.span.where === 'title')) continue;
			if (!titles.has(node)) titles.set(node, node.text);
		}
		for (const [node, initial] of titles) {
			const current = node.text;
			node.text = initial;
			applyEdits(node, (pending.get(node) ?? []).filter(e => e.span.where === 'title'));
			if (node.text !== current) changed = true;
		}
		if (changed) continue;
		for (const [node, edits] of pending) {
			applyEdits(node, titles.has(node) ? edits.filter(e => e.span.where !== 'title') : edits);
		}
		return true;
	}
	for (const [node, initial] of titles) node.text = initial;
	return false;
}

/** Only the original map knows which qualified links belong to the copied
 * branch. A link into another branch with the same heading names stays intact. */
export function branchForClipboard(graph: CrossLinks, branch: MapNode): MapNode {
	if (!graph.links.some(link => link.spans.some(span => span.target.split('#').length > 2))) return branch;
	const root = cloneTree(branch);
	const local = new CrossLinks({ ...graph.doc, mode: 'item', root });
	const lost: CrossLink[] = [];
	for (const link of graph.links) {
		if (!local.nodes.has(link.from) || !local.nodes.has(link.to)) continue;
		const spans = link.spans.filter(s => local.resolve(s.target.slice(s.target.indexOf('#') + 1)) !== link.to);
		if (spans.length) lost.push({ ...link, spans });
	}
	if (!lost.length) return branch;
	return anchorCopiedLinks(local, lost, usedBlocks(graph.doc)) ? root : branch;
}

/** Anchor internal references before a pasted heading can be demoted to a bullet
 * or shadowed by the original. No source file or shared definition is modified. */
export function remapPastedBlocks(doc: MapDoc, incoming: MapNode[], sameFile?: SameFile): boolean {
	const copy = new CrossLinks({ ...doc, mode: 'file', beforeLines: [], afterLines: [], root: createNode({ children: incoming }) }, sameFile);
	if (copy.duplicateBlocks.size) return false;
	if (!copy.blocks.size && !copy.links.length) return true;
	const taken = usedBlocks(doc);
	const existing = new CrossLinks(doc).blocks;
	for (const id of copy.blocks.keys()) taken.add(id);
	// Never rewrite ordinary paragraphs or guess which definition a pasted reference meant.
	for (const id of copy.proseBlocks) if (existing.has(id)) return false;
	for (const [id, owner] of copy.blocks) {
		if (!owner) continue;
		if (existing.has(id)) {
			const node = copy.nodes.get(owner)!;
			node.text = node.text.slice(0, -id.length) + unusedBlockId(taken);
		}
	}
	return anchorCopiedLinks(copy, copy.links, taken);
}

function anchorCopiedLinks(copy: CrossLinks, links: CrossLink[], taken: Set<string>): boolean {
	const pending = new Map<MapNode, Edit[]>();
	for (const { from, to, spans } of links) {
		const source = copy.nodes.get(from)!, target = copy.nodes.get(to)!;
		let anchor = blockId(target.text);
		if (!anchor) {
			anchor = unusedBlockId(taken);
			target.text += ' ^' + anchor;
		}
		const edits = pending.get(source) ?? [];
		for (const span of spans) {
			if (span.target.endsWith('#^' + anchor)) continue;
			const replacement = retarget(span, '^' + anchor, linkAlias(target, copy.doc.references));
			if (!replacement) return false;
			edits.push({ span, replacement });
		}
		pending.set(source, edits);
	}
	for (const [node, edits] of pending) applyEdits(node, edits);
	return true;
}
