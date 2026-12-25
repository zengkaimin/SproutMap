import { contentLines } from './blocks';
import { displayText, topicInline } from './inline';
import { inlineTokens } from './inline-tokens';
import { headingLevel } from './sections';
import { frontmatterEnd } from './parse';
import type { MapDoc, MapNode } from './types';
import { walk } from './tree';

export type LinkLocation = 'title' | 'notes' | 'tail' | number;
export interface LinkSpan {
	where: LinkLocation;
	line: number;
	start: number;
	end: number;
	raw: string;
	label: string;
	target: string;
	destination?: { start: number; end: number };
}
export interface CrossLink {
	from: string;
	to: string;
	spans: LinkSpan[];
}

/** One entry per neighbour, even if the text mentions it several times or in both directions. */
export interface Connection {
	id: string;
	outgoing?: CrossLink;
	incoming?: CrossLink;
}

export type SameFile = (path: string) => boolean;

const BLOCK = /[ \t]+\^([a-zA-Z0-9-]+)$/;
export function blockId(text: string): string | undefined {
	return BLOCK.exec(text)?.[1];
}

export function editableTitle(text: string): string {
	return text.replace(BLOCK, '');
}

export function linkAlias(node: MapNode, refs: MapDoc['references']) {
	return displayText(node.text, refs).replace(/[[\]|\\]/g, '').trim();
}

const key = (value: string) => value.trim().replace(/\s+/g, ' ').normalize('NFC').toLowerCase();
// Keep literal punctuation in identifiers such as api__name. Matched emphasis
// around words is optional when an author writes a heading link.
const headingName = (node: MapNode, doc: MapDoc) => topicInline(node, doc.references).label()
	.replace(/(^|[^\p{L}\p{N}])(\*{1,3}|_{1,3})(?=\S)(.*?\S)\2(?=$|[^\p{L}\p{N}])/gu, '$1$3').trim();

function register(map: Map<string, string | null>, name: string, id: string) {
	// Never attach to an arbitrary topic if several headings or pasted block IDs match.
	map.set(name, map.has(name) ? null : id);
}

export function linkLines(node: MapNode, where: LinkLocation): readonly string[] {
	if (where === 'title') return [node.text];
	if (where === 'notes') return node.notes;
	if (where === 'tail') return node.section?.tail ?? [];
	return node.separators?.[where] ?? [];
}

/** Index only explicit links between topics in this outline. No vault read or text similarity. */
export class CrossLinks {
	readonly nodes = new Map<string, MapNode>();
	readonly parents = new Map<string, string>();
	readonly blocks = new Map<string, string | null>();
	/** Non-topic block definitions reserve a name but cannot be a map endpoint. */
	readonly proseBlocks = new Set<string>();
	readonly duplicateBlocks = new Set<string>();
	readonly headings = new Map<string, string | null>();
	readonly links: CrossLink[] = [];
	readonly unresolved = new Map<string, LinkSpan[]>();
	private pairs = 0;
	// Body anchors are valid references but have no endpoint to draw on the map.
	private readonly bodyLinks: CrossLink[] = [];
	readonly neighbours = new Map<string, Map<string, Connection>>();
	private readonly paths = new Map<string, string[]>();

	constructor(readonly doc: MapDoc, sameFile?: SameFile) {
		const sources: MapNode[] = [];
		const owners = new Map<string, string>();
		const reserve = (lines: readonly string[], owner?: string, start = 0, title = false) => {
			if (!lines.some(l => l.includes('^'))) return;
			for (const [i, line] of contentLines(lines, start)) {
				if ((title && !i) || /^(?: {4}|\t)/.test(line)) continue;
				const name = /(?:^|[ \t])\^([a-zA-Z0-9-]+)[ \t]*$/.exec(line)?.[1];
				if (!name) continue;
				if (this.blocks.has(name)) this.duplicateBlocks.add(name);
				this.proseBlocks.add(name);
				if (owner) owners.set(name, owner);
				this.blocks.set(name, null);
			}
		};
		reserve(doc.beforeLines, undefined, frontmatterEnd(doc.beforeLines));
		reserve(doc.afterLines);
		const visit = (node: MapNode, ancestors: string[]) => {
			const virtual = node === doc.root && doc.mode === 'file';
			const owner = virtual ? undefined : node.id;
			if (node.notes.length) reserve([node.text, ...node.notes], owner, 0, true);
			if (node.section?.tail.length) reserve(node.section.tail, owner);
			for (const lines of node.separators ?? []) reserve(lines, owner);
			if (!virtual) {
				this.nodes.set(node.id, node);
				const block = blockId(node.text);
				if (block) {
					if (this.blocks.has(block)) this.duplicateBlocks.add(block);
					register(this.blocks, block, node.id);
				}
				if (headingLevel(node)) {
					ancestors = [...ancestors, headingName(node, doc)];
					this.paths.set(node.id, ancestors);
					for (let i = 0; i < ancestors.length; i++) {
						register(this.headings, ancestors.slice(i).map(key).join('#'), node.id);
					}
				}
				const possible = (s: string) => s.includes('[');
				if (possible(node.text) || node.notes.some(possible) || node.section?.tail.some(possible) ||
					node.separators?.some(lines => lines.some(possible))) sources.push(node);
			}
			for (const child of node.children) {
				if (!virtual) this.parents.set(child.id, node.id);
				visit(child, ancestors);
			}
		};
		visit(doc.root, []);
		for (const node of sources) {
			for (const span of linkSpans(node, doc.references)) {
				const hash = span.target.indexOf('#');
				if (hash < 0 || (hash && !sameFile?.(span.target.slice(0, hash)))) continue;
				const fragment = span.target.slice(hash + 1);
				const target = this.resolve(fragment);
				if (target && target !== node.id) this.connect(node.id, target, span);
				else if (fragment.startsWith('^') && this.proseBlocks.has(fragment.slice(1)) && !this.duplicateBlocks.has(fragment.slice(1))) {
					const to = owners.get(fragment.slice(1));
					if (to && to !== node.id) this.bodyLinks.push({ from: node.id, to, spans: [span] });
				} else if (!target && fragment.trim()) {
					const missing = this.unresolved.get(node.id) ?? [];
					missing.push(span);
					this.unresolved.set(node.id, missing);
				}
			}
		}
	}

	get pairCount(): number { return this.pairs; }

	/** Ignore links whose source will leave with the branch. */
	referencesInto(branch: MapNode): CrossLink[] {
		if (!this.links.length && !this.bodyLinks.length) return [];
		const ids = new Set<string>();
		walk(branch, n => ids.add(n.id));
		return [...this.links, ...this.bodyLinks].filter(link => ids.has(link.to) && !ids.has(link.from));
	}

	/** Leave custom link captions and surrounding prose available as ordinary topic notes. */
	canonical(span: LinkSpan, to: string): boolean {
		const target = this.nodes.get(to);
		if (!target) return false;
		return span.raw === '[[' + span.target + ']]' ||
			span.raw === '[[' + span.target + '|' + linkAlias(target, this.doc.references) + ']]';
	}

	/** A reference already represented by a badge does not need a second note button. */
	onlyReferences(node: MapNode): boolean {
		let remaining = 0;
		for (const line of node.notes) if (line.trim()) remaining++;
		for (const line of node.section?.tail ?? []) if (line.trim()) remaining++;
		if (!remaining) return false;
		for (const { outgoing } of this.neighbours.get(node.id)?.values() ?? []) {
			if (!outgoing) continue;
			for (const span of outgoing.spans) {
				if (span.where !== 'notes' && span.where !== 'tail') continue;
				if (linkLines(node, span.where)[span.line]?.trim() === span.raw && this.canonical(span, outgoing.to)) remaining--;
			}
		}
		return remaining === 0;
	}

	resolve(fragment: string): string | null | undefined {
		if (fragment.startsWith('^')) return this.blocks.get(fragment.slice(1));
		if (!fragment.trim()) return;
		return this.headings.get(fragment.split('#').map(key).join('#'));
	}

	/** Prefer the shortest unambiguous native heading path. */
	headingTarget(id: string): string | undefined {
		const names = this.paths.get(id);
		if (!names) return;
		for (let i = names.length - 1; i >= 0; i--) {
			const suffix = names.slice(i);
			if (suffix.some(n => !n || /[#|^[\]\\]/.test(n))) return;
			const path = suffix.join('#');
			if (this.resolve(path) === id) return path;
		}
		return undefined;
	}

	private pair(from: string, to: string): Connection {
		let list = this.neighbours.get(from);
		if (!list) this.neighbours.set(from, list = new Map<string, Connection>());
		let pair = list.get(to);
		if (!pair) list.set(to, pair = { id: to });
		return pair;
	}

	private connect(from: string, to: string, span: LinkSpan) {
		const pair = this.pair(from, to);
		if (!pair.outgoing) {
			const link = { from, to, spans: [] };
			this.links.push(link);
			if (!pair.incoming) this.pairs++;
			pair.outgoing = link;
			this.pair(to, from).incoming = link;
		}
		pair.outgoing.spans.push(span);
	}
}

/** Use the same literal, comment, formula, code and embed boundaries as the label renderer. */
export function* linkSpans(node: MapNode, refs: MapDoc['references']): Generator<LinkSpan> {
	function* scan(lines: readonly string[], where: LinkLocation): Generator<LinkSpan> {
		for (const [index, text] of contentLines(lines)) {
			if (!text.includes('[')) continue;
			const title = where === 'notes' && index === 0;
			if (!title && /^(?: {4}|\t| {0,3}\[[^\]]+\]:\s)/.test(text)) continue;
			const tokens = title ? topicInline(node, refs).tokens : inlineTokens(text, refs);
			for (const token of tokens) {
				const target = token.link?.linktext;
				if (!token.range || !target?.includes('#')) continue;
				const { start, end } = token.range;
				yield {
					where: title ? 'title' : where,
					line: where === 'notes' && !title ? index - 1 : index,
					start, end, raw: text.slice(start, end), label: token.text, target, destination: token.range.destination,
				};
			}
		}
	}
	yield* scan([node.text, ...node.notes], 'notes');
	if (node.section?.tail.length) yield* scan(node.section.tail, 'tail');
	for (const [index, lines] of node.separators?.entries() ?? []) yield* scan(lines, index);
}
