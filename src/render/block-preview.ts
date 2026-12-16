import { t } from '../i18n';
import { displayText } from '../model/inline';
import type { Preview } from '../model/previews';

export type QueueExcerpt = (target: string, draw: (lines: string[] | null) => void) => void;

const ICON = {
	code: 'M5 3 1 7l4 4m6-8 4 4-4 4M9 1 7 13',
	table: 'M1 2h14v11H1zM1 6h14M6 6v7',
	note: 'M3 1h7l3 3v9H3zM6 7h4M6 10h3',
};

export function previewTitle(item: Preview): string {
	if (item.kind === 'note') return item.title || t('previewNote');
	if (item.kind === 'code') return item.language || t('previewCode');
	return `${t('previewTable')} · ${item.rows.length - 1} × ${item.align.length}`;
}

function svg(g: SVGGElement, tag: 'path' | 'rect' | 'text' | 'g', attrs: Record<string, string | number>) {
	const el = g.ownerDocument.createElementNS('http://www.w3.org/2000/svg', tag);
	for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
	g.appendChild(el);
	return el;
}

export function previewPart(
	item: Preview, index: number, count: number, maxWidth: number, size: number,
	measure: (text: string, size: number, mono: boolean) => number, queue?: QueueExcerpt,
) {
	const width = Math.min(214, maxWidth - 22);
	const font = Math.max(11, size - 2);
	const step = font + 5;
	const height = 10 + step * (item.kind === 'table' ? 1 + Math.min(3, item.rows.length) : 3);
	const clip = (value: string, limit: number, mono = false) => {
		const chars = Array.from(value.slice(0, 128));
		if (chars.length === value.length && measure(value, font, mono) <= limit) return value;
		let lo = 0, hi = chars.length;
		while (lo < hi) {
			const mid = Math.ceil((lo + hi) / 2);
			if (measure(chars.slice(0, mid).join('') + '…', font, mono) <= limit) lo = mid;
			else hi = mid - 1;
		}
		return chars.slice(0, lo).join('') + '…';
	};
	return { width, height, draw: (group: SVGGElement) => {
		const title = previewTitle(item);
		group.setAttribute('class', 'sm-preview sm-preview-' + item.kind);
		group.setAttribute('data-action', 'preview-block');
		group.setAttribute('data-index', String(index));
		group.setAttribute('role', 'button');
		group.setAttribute('tabindex', '0');
		group.setAttribute('aria-label', `${t('previewOpen')}: ${title}`);
		group.setAttribute('fill', 'var(--pele-fg)');
		group.setAttribute('font-size', String(font));
		group.setAttribute('text-anchor', 'start');
		svg(group, 'rect', { class: 'sm-preview-bg', width, height, rx: 6, 'fill-opacity': 0.055 });
		const header = svg(group, 'g', { class: 'sm-preview-heading' });
		svg(header, 'path', { d: ICON[item.kind], transform: `translate(8 ${step / 2 - 2})`,
			stroke: 'var(--pele-fg)', 'stroke-width': 1.3, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', fill: 'none' });
		const more = count > 1 ? ` +${count - 1}` : '';
		svg(header, 'text', { x: 30, y: step, 'font-weight': 600 }).textContent =
			clip(title, width - 54 - measure(more, font, false)) + more;
		svg(header, 'path', { class: 'sm-preview-arrow', d: `M${width - 14} ${step - 9}l4 4-4 4`,
			'stroke-linecap': 'round', 'stroke-linejoin': 'round', fill: 'none', stroke: 'var(--pele-muted)', 'stroke-width': 1.5 });
		if (item.kind === 'table') {
			const cols = Math.min(item.align.length, width < 160 ? 2 : 3);
			const cell = (width - 12) / cols;
			for (let c = 1; c < cols; c++) svg(group, 'rect', { x: 6 + cell * c, y: step + 7, width: 1, height: height - step - 14, opacity: 0.13 });
			svg(group, 'rect', { x: 7, y: step * 2 + 5, width: width - 14, height: 1, opacity: 0.13 });
			item.rows.slice(0, 3).forEach((row, r) => {
				for (let c = 0; c < cols; c++) {
					const value = displayText(row[c] ?? '');
					svg(group, 'text', { x: 10 + c * cell, y: (r + 2) * step, 'font-weight': r ? 400 : 600 })
						.textContent = clip(value, cell - 10);
				}
			});
			return;
		}
		const mono = item.kind === 'code';
		const body = svg(group, 'g', { class: mono ? 'sm-code-lines' : 'sm-embed-excerpt' });
		if (mono) body.setAttribute('font-family', 'monospace');
		const rows = [0, 1].map(i => svg(body, 'text', { x: 9, y: step * (i + 2), 'xml:space': 'preserve' }));
		const fill = (lines: string[] | null) => {
			const values = lines === null ? [t('previewMissing')] : lines.length ? [...lines] : [t('previewEmpty')];
			if (!mono && values.length === 1) {
				const first = values[0] ?? '';
				const short = clip(first, width - 18);
				if (short !== first && short.length > 1) {
					values[0] = short.slice(0, -1);
					values.push(first.slice(short.length - 1).trimStart());
				}
			}
			rows.forEach((row, i) => { row.textContent = clip((values[i] ?? '').replace(/\t/g, '  '), width - 18, mono); });
		};
		if (item.kind === 'code') fill(item.lines);
		else {
			fill([t('previewLoading')]);
			queue?.(item.target, fill);
		}
	} };
}
