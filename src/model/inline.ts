import { contentLines } from './blocks';
import { inlineTokens } from './inline-tokens';
import type { InlineToken, NodeImage, NodeLink } from './inline-tokens';
import type { MapDoc } from './types';
export type { NodeImage, NodeLink } from './inline-tokens';

export function normalizeLatexForPele(text: string): string {
	return text.replace(/\$\$[^\n]+?\$\$|\\\$|\$((?:\\.|[^$\n\\])+)\$/g, (raw, body?: string) =>
		body && body.trim() === body && !/^\d+(?:[.,]\d+)?$/.test(body) ? '$$' + body + '$$' : raw);
}

export function hasLatex(md: string): boolean {
	return md.includes('$') && inlineTokens(md).some(t => t.kind === 'math');
}

export function extractTags(md: string): string[] {
	return md.includes('#') ? tagsOf(inlineTokens(md)) : [];
}

function tagsOf(tokens: readonly InlineToken[]): string[] {
	const names = new Map<string, string>();
	for (const token of tokens) {
		if (token.kind !== 'tag') continue;
		const name = token.text.slice(1);
		if (!names.has(name.toLowerCase())) names.set(name.toLowerCase(), name);
	}
	return [...names.values()];
}

export function firstImage(md: string, refs?: MapDoc['references']): NodeImage | null {
	return md.includes('![') ? inlineTokens(md, refs).find(t => t.image)?.image ?? null : null;
}

export function linkAt(md: string, index = 0, refs?: MapDoc['references']): NodeLink | null {
	return inlineTokens(md, refs).filter(t => t.link)[index]?.link ?? null;
}

export function firstLink(md: string, refs?: MapDoc['references']): NodeLink | null {
	return linkAt(md, 0, refs);
}

export type InlineStyle = 'mark' | 'strike' | 'code' | 'tag' | 'literal' | 'link';
export interface InlineFormat {
	bold: boolean;
	italic: boolean;
	strike: boolean;
	mark: boolean;
	linkIndex?: number;
}

type Span = (kind: InlineStyle, value: string, style: InlineFormat) => string;

function prepareLabel(tokens: readonly InlineToken[]): (span?: Span) => string {
	if (tokens.length === 1 && tokens[0]?.kind === 'text') {
		const plain = tokens[0].text.trim();
		return () => plain;
	}
	const multiple = tokens.filter(t => t.link).length > 1;
	const parts = tokens.flatMap(t => {
		if (t.kind !== 'text' || !/[*_]/.test(t.text)) return [t];
		return t.text.split(/(\*{1,3}|_{1,3})/).filter(Boolean).map((text, i, all): InlineToken => {
			const word = text.startsWith('_') && /\p{L}$/u.test(all[i - 1] ?? '') && /^\p{L}/u.test(all[i + 1] ?? '');
			return { kind: !word && /^[*_]+$/.test(text) ? 'delimiter' : 'text', text };
		});
	});
	// Leave ordinary emphasis to Pele. Only take over pairs that enclose or sit inside custom SVG parts.
	const pending = new Map<string, { index: number; special: number }>();
	const toggle = new Set<number>();
	let special = 0;
	for (const [i, part] of parts.entries()) {
		const { text, kind } = part;
		if (kind !== 'delimiter') {
			if (kind === 'code' || kind === 'literal' || kind === 'tag' || (multiple && part.link)) special++;
			continue;
		}
		const custom = text === '==' || text === '~~';
		if (custom) special++;
		const open = pending.get(text);
		if (!open) {
			if (!/^\s/.test(parts[i + 1]?.text ?? '')) pending.set(text, { index: i, special });
		} else if (!/\s$/.test(parts[i - 1]?.text ?? '')) {
			if (custom || special !== open.special || pending.has('==') || pending.has('~~')) {
				toggle.add(open.index);
				toggle.add(i);
			}
			pending.delete(text);
		}
	}
	const runs: (string | { kind: InlineStyle; text: string; style: InlineFormat })[] = [];
	let index = 0;
	const active = new Set<string>();
	for (const [i, t] of parts.entries()) {
		if (toggle.has(i)) {
			if (!active.delete(t.text)) active.add(t.text);
			continue;
		}
		const style: InlineFormat = {
			bold: active.has('**') || active.has('__') || active.has('***') || active.has('___'),
			italic: active.has('*') || active.has('_') || active.has('***') || active.has('___'),
			strike: active.has('~~'), mark: active.has('=='),
		};
		if (multiple && t.link) style.linkIndex = index++;
		const kind = t.kind === 'code' || t.kind === 'literal' || t.kind === 'tag' ? t.kind :
			style.linkIndex !== undefined ? 'link' : style.mark ? 'mark' : style.strike ? 'strike' :
				style.bold || style.italic ? 'literal' : null;
		runs.push(kind && t.kind !== 'math' ? { kind, text: t.text, style } : t.text);
	}
	return span => {
		let result = '';
		for (const run of runs) {
			result += typeof run === 'string' ? run : span ? span(run.kind, run.text, run.style) : run.text;
		}
		return result.trim();
	};
}

export function styledLabel(md: string, span: Span, refs?: MapDoc['references']): string {
	return prepareLabel(inlineTokens(md, refs))(span);
}

export function displayText(md: string, refs?: MapDoc['references']): string {
	return prepareLabel(inlineTokens(md, refs))();
}

interface TopicInline {
	text: string;
	refs: MapDoc['references'];
	tokens: readonly InlineToken[];
	tags: string[];
	label: (span?: Span) => string;
}

// Keep semantic runs, not SVG placeholders: each render owns its own part IDs.
const topics = new WeakMap<{ text: string }, TopicInline>();

export function topicInline(node: { text: string }, refs?: MapDoc['references']): TopicInline {
	const cached = topics.get(node);
	if (cached && cached.text === node.text && cached.refs === refs) return cached;
	const tokens = inlineTokens(node.text, refs);
	const info = {
		text: node.text, refs, tokens, tags: node.text.includes('#') ? tagsOf(tokens) : [], label: prepareLabel(tokens),
	};
	topics.set(node, info);
	return info;
}

/** Deterministic 0..7 palette index for a tag name. */
export function tagColorIndex(tag: string): number {
	let h = 2166136261;
	const lower = tag.toLowerCase();
	for (let i = 0; i < lower.length; i++) {
		h ^= lower.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return Math.abs(h) % 8;
}

/**
 * Normalizes multi-line note text into clean Markdown continuation lines.
 * Empty / whitespace-only notes become `[]`.
 */
export function normalizeNoteLines(raw: string): string[] {
	const lines = raw.replace(/\r\n/g, '\n').split('\n');
	while (lines.length > 0 && (lines[lines.length - 1] ?? '').trim() === '') {
		lines.pop();
	}
	while (lines.length > 0 && (lines[0] ?? '').trim() === '') {
		lines.shift();
	}
	return lines;
}

export interface QuoteSummary {
	type: string;
	title: string;
	body: string;
}

/** Only actual quoted lines, never examples inside fenced code. */
export function quoteSummary(lines: readonly string[]): QuoteSummary | null {
	for (const [index, line] of contentLines(lines)) {
		const quote = /^\s*>\s?(.*)/.exec(line);
		if (!quote) continue;
		const first = quote[1] ?? '';
		const callout = /^\[!([\w-]+)\][+-]?\s*(.*)$/i.exec(first);
		const type = callout?.[1]?.toLowerCase() ?? 'quote';
		const title = callout ? callout[2] || type : '';
		const body = callout ? [] : [first];
		for (let i = index + 1; i < lines.length && body.length < 4; i++) {
			const next = /^\s*>\s?(.*)/.exec(lines[i] ?? '');
			if (!next) break;
			if (next[1]) body.push(next[1]);
		}
		return { type, title: displayText(title), body: displayText(body.join(' ')) };
	}
	return null;
}

export function topicImage(node: { text: string; notes: string[]; section?: { tail: readonly string[] } }, refs?: MapDoc['references']): NodeImage | null {
	const direct = node.text.includes('![') && topicInline(node, refs).tokens.find(t => t.image)?.image;
	if (direct) return direct;
	if (!node.notes.length && !node.section?.tail.length) return null;
	for (const [, line] of contentLines(node.section?.tail.length ? [...node.notes, ...node.section.tail] : node.notes)) {
		if (line.includes('![')) {
			const image = firstImage(line, refs);
			if (image) return image;
		}
	}
	return null;
}
