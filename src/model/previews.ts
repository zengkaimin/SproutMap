import { contentLines } from './blocks';
import { inlineTokens } from './inline-tokens';
import { topicInline } from './inline';
import { frontmatterEnd } from './parse';
import type { MapDoc, MapNode } from './types';

export type Preview =
	| { kind: 'table'; rows: string[][]; align: ('left' | 'right' | 'center')[] }
	| { kind: 'code'; language: string; lines: string[] }
	| { kind: 'note'; title: string; target: string };

function cells(line: string): string[] {
	const result: string[] = [];
	let cell = '';
	const trimmed = line.trim();
	let wiki = false;
	let hasSeparator = false;
	for (let i = 0; i < trimmed.length; i++) {
		const ch = trimmed[i];
		if (ch === '\\' && trimmed[i + 1] === '|') {
			cell += '|';
			i++;
			continue;
		}
		if (trimmed.startsWith('[[', i)) wiki = true;
		if (trimmed.startsWith(']]', i)) wiki = false;
		if (ch === '|' && !wiki) {
			hasSeparator = true;
			if (i) result.push(cell.trim());
			cell = '';
		} else cell += ch;
	}
	if (cell || !trimmed.endsWith('|')) result.push(cell.trim());
	return hasSeparator ? result : [];
}

function scan(lines: readonly string[], refs: MapDoc['references'], out: Preview[], start = 0, topic?: MapNode): void {
	const code = new Map<number, Extract<Preview, { kind: 'code' }>>();
	const visible = new Set<number>();
	for (const [i] of contentLines(lines, start, (first, end, info) => {
		const indent = lines[first]?.match(/^\s*/)?.[0].length ?? 0;
		const body = lines.slice(first + 1, end).map(line => line.slice(Math.min(indent, line.search(/\S|$/))));
		code.set(first, { kind: 'code', language: info.split(/\s+/)[0] ?? '', lines: body });
	})) visible.add(i);
	for (let i = start; i < lines.length; i++) {
		const block = code.get(i);
		if (block) out.push(block);
		if (!visible.has(i)) continue;
		const line = lines[i] ?? '';
		if (/^(?: {4}|\t)/.test(line) && (i === start || !lines[i - 1]?.trim())) {
			const body: string[] = [];
			while (i < lines.length && /^(?: {4}|\t|\s*$)/.test(lines[i] ?? '')) {
				body.push((lines[i++] ?? '').replace(/^(?: {4}|\t)/, ''));
			}
			i--;
			while (body.length && !body[body.length - 1]?.trim()) body.pop();
			if (body.length) out.push({ kind: 'code', language: '', lines: body });
			continue;
		}
		if (line.includes('|') && visible.has(i + 1) && /^[\s|:-]+$/.test(lines[i + 1] ?? '')) {
			const header = cells(line);
			const dividers = cells(lines[i + 1] ?? '');
			if (header.length && header.length === dividers.length && dividers.every(s => /^:?-+:?$/.test(s))) {
				const rows = [header];
				i++;
				while (visible.has(i + 1) && lines[i + 1]?.includes('|')) {
					const row = cells(lines[i + 1] ?? '');
					if (!row.length) break;
					rows.push(row.slice(0, header.length));
					i++;
				}
				out.push({ kind: 'table', rows, align: dividers.map(s => s.endsWith(':') ? s.startsWith(':') ? 'center' : 'right' : 'left') });
				continue;
			}
		}
		if (!line.includes('![')) continue;
		const tokens = i === 0 && topic ? topicInline(topic, refs).tokens : inlineTokens(line, refs);
		for (const token of tokens) {
			if (token.noteTarget) out.push({ kind: 'note', target: token.noteTarget, title: token.text.replace(/^ › /, '') });
		}
	}
}

export function topicPreviews(doc: MapDoc, node: MapNode): Preview[] {
	const result: Preview[] = [];
	const root = node === doc.root;
	if (root && doc.beforeLines.length) scan(doc.beforeLines, doc.references, result, frontmatterEnd(doc.beforeLines));
	if (node.notes.length || node.text.includes('![') || /^(`{3,}|~{3,})/.test(node.text)) {
		scan([node.text, ...node.notes], doc.references, result, 0, node);
	}
	for (const lines of node.separators ?? []) scan(lines, doc.references, result);
	if (node.section?.tail.length) scan(node.section.tail, doc.references, result);
	if (root && doc.afterLines.length) scan(doc.afterLines, doc.references, result);
	return result;
}
