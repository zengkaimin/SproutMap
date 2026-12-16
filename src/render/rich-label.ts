import type { MathResolver } from 'pele/core';
import { t } from '../i18n';
import { previewPart, type QueueExcerpt } from './block-preview';
import type { Preview } from '../model/previews';
import { quoteSummary, topicInline, tagColorIndex } from '../model/inline';
import type { InlineFormat, InlineStyle, NodeImage } from '../model/inline';
import type { MapNode } from '../model/types';

interface Part {
	width: number;
	height: number;
	draw: (group: SVGGElement) => void;
}

const NS = 'http://www.w3.org/2000/svg';

function append(group: SVGGElement, name: 'rect' | 'text' | 'image', attrs: Record<string, string | number>) {
	const element = group.ownerDocument.createElementNS(NS, name);
	for (const [attr, value] of Object.entries(attrs)) element.setAttribute(attr, String(value));
	group.appendChild(element);
	return element;
}

/**
 * Pele's inline resolver reserves measured boxes in all six layouts. Only numeric
 * placeholders pass through the SVG parser. Attach note text and URLs via DOM APIs.
 */
export class RichLabels {
	private readonly parts = new Map<string, Part>();
	private canvas?: CanvasRenderingContext2D | null;

	constructor(
		private doc: Document,
		private prefix: string,
		private size: number,
		private family: string,
		private maxWidth: number,
		private math?: MathResolver,
		private refs?: ReadonlyMap<string, string>,
	) {}

	private token(part: Part): string {
		const key = this.prefix.replace(/[^a-zA-Z0-9-]/g, '') + 'part' + this.parts.size;
		this.parts.set(key, part);
		return '$$' + key + '$$';
	}

	get resolver(): MathResolver | undefined {
		if (!this.parts.size) return this.math;
		return (tex, size) => {
			const part = this.parts.get(tex);
			if (!part) return this.math?.(tex, size) ?? null;
			return { svg: `<g data-sm-part="${tex}"/>`, width: part.width, height: part.height };
		};
	}

	mount(svg: SVGSVGElement): void {
		if (!this.parts.size) return;
		svg.querySelectorAll<SVGGElement>('g[data-sm-part]').forEach((group) => {
			this.parts.get(group.getAttribute('data-sm-part') ?? '')?.draw(group);
			group.removeAttribute('data-sm-part');
		});
	}

	withPreviews(label: string, previews: Preview[], queue?: QueueExcerpt): string {
		const parts = label ? [label] : [];
		const counts = new Map<Preview['kind'], number>();
		for (const item of previews) counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
		for (const [index, item] of previews.entries()) {
			const count = counts.get(item.kind);
			if (!count) continue;
			counts.delete(item.kind);
			parts.push(this.token(previewPart(item, index, count, this.maxWidth, this.size,
				(value, font, mono) => this.measure(value, font, mono), queue)));
		}
		return parts.join('\n');
	}

	label(node: MapNode, image: NodeImage | null, src?: string): string {
		let label = topicInline(node, this.refs).label((kind, text, format) => this.span(kind, text, format)) || t('topicPlaceholder');
		if (image && src) {
			const width = Math.min(156, this.maxWidth - 20);
			const height = Math.round(width * 0.62);
			label += '\n' + this.token({ width, height, draw: (g) => {
				g.setAttribute('data-action', 'preview-image');
				append(g, 'image', {
					class: 'sm-thumbnail', width, height, preserveAspectRatio: 'xMidYMid meet',
					'aria-label': image.alt, href: src,
				});
			} });
		}
		const opening = node.notes.length ? quoteSummary(node.notes) : null;
		const quote = opening ?? (node.section?.tail.length ? quoteSummary(node.section.tail) : null);
		if (quote && (quote.title || quote.body)) {
			const font = Math.max(11, this.size - 2);
			const rows = [quote.title, quote.body].filter(Boolean).map((value) => this.clip(value, font));
			const width = Math.ceil(Math.max(...rows.map((value) => this.measure(value, font))) + 20);
			const height = rows.length * (font + 4) + 4;
			label += '\n' + this.token({ width, height, draw: (g) => {
				g.setAttribute('class', 'sm-quote');
				g.setAttribute('data-callout', quote.type);
				g.setAttribute('data-action', 'edit-note');
				g.setAttribute('data-id', node.id);
				if (!opening) g.setAttribute('data-tail', 'true');
				append(g, 'rect', { width, height, fill: 'transparent' });
				append(g, 'rect', { width: 3, height, rx: 1.5, fill: 'var(--sm-quote-color, #6186c7)' });
				rows.forEach((text, i) => {
					const title = quote.title && !i;
					append(g, 'text', {
						x: 9, y: (i + 1) * (font + 4) - 2, 'font-size': font,
						'font-weight': title ? 600 : 400, fill: title ? 'var(--sm-quote-color, #6186c7)' : 'var(--pele-muted)',
					}).textContent = text;
				});
			} });
		}
		return label;
	}

	private measure(text: string, font: number, mono = false, format?: InlineFormat): number {
		if (this.canvas === undefined) this.canvas = this.doc.createElement('canvas').getContext('2d');
		if (!this.canvas) return text.length * font;
		this.canvas.font = `${format?.italic ? 'italic ' : ''}${format?.bold ? 700 : 500} ${font}px ${mono ? 'monospace' : this.family}`;
		return this.canvas.measureText(text).width;
	}

	private clip(value: string, font: number): string {
		const chars = Array.from(value.slice(0, 100));
		while (chars.length && this.measure(chars.join(''), font) > this.maxWidth - 46) chars.pop();
		const result = chars.join('');
		return result === value ? value : result + '…';
	}

	private tagChip(text: string): string {
		const font = Math.max(11, this.size - 2);
		const height = this.size + 3;
		const width = Math.ceil(this.measure(text, font)) + 12;
		const color = `var(--pele-series-${tagColorIndex(text.slice(1)) + 1})`;
		return this.token({ width, height, draw: (g) => {
			g.setAttribute('class', 'sm-inline sm-tag');
			g.setAttribute('data-action', 'highlight-tag');
			g.setAttribute('data-tag', text.slice(1));
			g.setAttribute('color', color);
			append(g, 'rect', { class: 'sm-tag-chip', x: 1, width: width - 2, height, rx: height / 2 });
			const label = append(g, 'text', {
				x: width / 2, y: height / 2 + font * 0.35, 'font-size': font, 'font-weight': 500,
				'text-anchor': 'middle', fill: 'currentColor',
			});
			label.textContent = text;
		} });
	}

	private span(kind: InlineStyle, text: string, format: InlineFormat): string {
		if (kind === 'tag') return this.tagChip(text);
		const mono = kind === 'code';
		const inset = mono || format.mark ? 4 : 0;
		const font = mono ? this.size - 1 : this.size;
		const height = this.size + 5;
		const chunks: string[] = [];
		const fullWidth = this.measure(text, font, mono, format);
		if (fullWidth <= this.maxWidth - 20) chunks.push(text);
		else {
			let chunk = '';
			for (const char of text) {
				if (chunk && this.measure(chunk + char, font, mono, format) > this.maxWidth - 20) {
					chunks.push(chunk);
					chunk = '';
				}
				chunk += char;
			}
			chunks.push(chunk);
		}
		return chunks.map((value) => {
			const width = Math.ceil(value === text ? fullWidth : this.measure(value, font, mono, format)) + inset * 2;
			return this.token({ width, height, draw: (g) => {
				g.setAttribute('class', 'sm-inline sm-' + kind);
				if (format.linkIndex !== undefined) g.setAttribute('data-sm-link', String(format.linkIndex));
				if (format.mark || mono) append(g, 'rect', {
					width: width - 2, x: 1, height, rx: 4,
					fill: mono ? 'var(--code-background, var(--pele-surface))' : 'var(--text-highlight-bg, #e7b63d66)',
				});
				const label = append(g, 'text', { x: inset, y: height / 2 + font * 0.35, 'font-size': font, fill: 'var(--pele-fg)' });
				if (mono) label.setAttribute('font-family', 'monospace');
				if (format.bold) label.setAttribute('font-weight', '700');
				if (format.italic) label.setAttribute('font-style', 'italic');
				if (format.strike || kind === 'link') label.setAttribute('text-decoration', format.strike ? 'line-through' : 'underline');
				label.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
				label.textContent = value;
			} });
		}).join('\n');
	}
}
