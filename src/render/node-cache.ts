import { inlineTokens } from '../model/inline-tokens';
import type { MapNode } from '../model/types';
import type { BoxSize } from './layout';
import type { LabelWidths } from './label-widths';
import type { RenderedMap } from './pele-renderer';

export interface MeasuredBox extends BoxSize {
	rx: number;
	hasRect: boolean;
}

export interface CachedTopic {
	key: string;
	box: MeasuredBox;
	/** Outline spacing is computed from Pele's row, before enlarging the hit area. */
	row?: BoxSize;
}

/** A note dot is static. A quote can paint its body and edit either the opening or trailing prose. */
export function hasQuotedLabel(node: MapNode): boolean {
	const quoted = (line: string) => /^\s*>/.test(line);
	return node.notes.some(quoted) || !!node.section?.tail.some(quoted);
}

/** Pele still owns placement. Reuse the painted group, but rebuild controls facing the new children. */
export function reuseTopics(svg: SVGSVGElement, previous: RenderedMap, keys: ReadonlyMap<string, string>): Map<string, MeasuredBox> {
	const boxes = new Map<string, MeasuredBox>();
	for (const group of Array.from(svg.querySelectorAll<SVGGElement>('g.pele-node'))) {
		const id = group.dataset.id;
		if (!id) continue;
		const old = previous.nodes.get(id);
		if (!old?.cache || old.cache.key !== keys.get(id)) continue;
		// Section colors are embedded in Pele's shapes as well as in our icons and underlines.
		const section = group.closest('g.pele-branch')?.getAttribute('class')?.match(/pele-section-(\d+)/)?.[1];
		if ((section === undefined ? -1 : Number(section) % 8) !== old.section) continue;
		const el = old.el;
		group.replaceWith(el);
		el.setAttribute('transform', group.getAttribute('transform') ?? '');
		el.setAttribute('class', group.getAttribute('class') ?? '');
		el.querySelector(':scope > .sm-add-btn')?.remove();
		el.querySelector(':scope > .sm-collapse-btn')?.remove();
		boxes.set(id, old.cache.box);
	}
	return boxes;
}

// Restrict the direct patch to a literal single run. Markdown, wrapped text, dynamic previews
// and changes to glyph geometry always go through the normal layout path.
// Keep the same break opportunities, including whitespace and CJK/Latin boundaries.
const runShape = (value: string) => value.replace(/\p{Script=Han}/gu, '汉').replace(/[a-zA-Z]/g, 'a').replace(/[0-9]/g, '0');

export function literalReplacement(previous: string, value: string, old: string, trailing: boolean): string | null {
	if (!old || !previous.endsWith(old) || previous.includes('%%') || previous.includes('<!--')) return null;
	const prefix = previous.slice(0, -old.length);
	if (!value.startsWith(prefix)) return null;
	const next = value.slice(prefix.length);
	if (!/^ ?[\p{Script=Han}a-zA-Z0-9][\p{Script=Han}a-zA-Z0-9 ,，。-]*$/u.test(old) ||
		runShape(old) !== runShape(next) || next.endsWith(' ') || next.includes('  ')) return null;
	if (!trailing) return prefix ? null : next;
	// Only the complete literal after a real tag is independently placed. Suffix matching
	// alone can confuse a wrapped line, link caption or hidden comment with the visible run.
	const tokens = inlineTokens(previous);
	const last = tokens[tokens.length - 1];
	return old.startsWith(' ') && last?.kind === 'text' && last.text === old && tokens[tokens.length - 2]?.kind === 'tag'
		? next : null;
}

export function patchPlainLabel(map: RenderedMap, node: MapNode, previous: string, widths: LabelWidths, size: number, family: string, maxWidth: number): boolean {
	const topic = map.nodes.get(node.id);
	if (!topic?.cache || !topic.el.isConnected) return false;
	const text = topic.el.querySelector<SVGTextElement>(':scope > text.pele-label');
	if (!text || text.nextElementSibling?.matches('text.pele-label')) return false;
	const label = text.childElementCount ? text.querySelector<SVGTSpanElement>('tspan:last-child') : text;
	const old = label?.textContent;
	if (!label || !old || label.hasAttribute('font-weight') || label.hasAttribute('font-style')) return false;
	const next = literalReplacement(previous, node.text, old, label !== text);
	if (next === null || topic.width > maxWidth) return false;
	const weight = topic.side === 0 ? 650 : topic.el.classList.contains('sm-depth-1') ? 560 : 400;
	if (!widths.sameMetrics(topic.el.ownerDocument, family, size, weight, old, next)) return false;
	label.textContent = next;
	topic.el.classList.remove('sm-editing');
	// The group now contains different text. Never match an undo against the old key.
	topic.cache.key = '';
	return true;
}
