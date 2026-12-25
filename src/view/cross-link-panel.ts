import { setIcon } from 'obsidian';
import { t, tCount } from '../i18n';
import type { CrossLink, CrossLinks } from '../model/cross-links';
import type { MapNode } from '../model/types';
import { ICONS } from '../ui/icons';
import { references } from './link-review';
import { topicPaths } from './topic-paths';
import { cyclePanelFocus, revealPanelRow } from './panel-focus';

interface PanelOptions {
	id: string;
	target?: string;
	folded: (id: string) => boolean;
	graph: CrossLinks;
	title: (node: MapNode) => string;
	preview: (target?: string) => void;
	jump: (target: string) => void;
	add?: () => void;
	remove?: (link: CrossLink) => void;
	onClose: () => void;
}

function iconButton(parent: HTMLElement, cls: string, label: string, icon: string, action: () => void) {
	const el = parent.createEl('button', { cls, attr: { type: 'button', 'aria-label': label } });
	setIcon(el, icon);
	el.addEventListener('click', () => { if (el.isConnected) action(); });
	return el;
}

/** Incoming and outgoing links share the same lightweight inspector, including in locked maps. */
export class CrossLinkPanel {
	private panel?: HTMLElement;
	private options?: PanelOptions;
	private fitList?: () => void;
	private readonly outside = (event: PointerEvent) => {
		if (!this.panel?.contains(event.targetNode)) this.close();
	};

	constructor(private host: HTMLElement) {}

	isOpen() { return !!this.panel; }
	get source() { return this.options?.id; }
	/** Skip the sheet's entrance animation when measuring the space above it. */
	sheetTop() {
		return this.panel ? this.host.getBoundingClientRect().top + this.panel.offsetTop : undefined;
	}

	close() {
		if (!this.panel) return;
		this.host.ownerDocument.removeEventListener('pointerdown', this.outside, true);
		this.fitList = undefined;
		this.panel.remove();
		this.panel = undefined;
		this.options?.onClose();
		this.options = undefined;
	}

	open(options: PanelOptions) {
		this.close();
		const { graph, id, title, jump, preview, remove, add } = options;
		const node = graph.nodes.get(id);
		const related = graph.neighbours.get(id);
		if (!node || !related?.size) return;
		this.options = options;
		const labels = topicPaths(graph.doc.root, title);
		const uid = 'sm-links-' + id;
		const panel = this.panel = this.host.createDiv({
			cls: 'sm-links-panel',
			attr: { role: 'dialog', 'aria-labelledby': uid, tabindex: '-1' },
		});
		const head = panel.createDiv({ cls: 'sm-links-head' });
		setIcon(head.createSpan({ cls: 'sm-links-symbol' }), 'link');
		head.createSpan({ cls: 'sm-links-title', text: labels.get(id)!.name, attr: { id: uid, title: labels.get(id)!.full } });
		head.createSpan({ cls: 'sm-links-count', text: tCount(related.size, 'crossLinkCount', 'crossLinkCounts') });
		iconButton(head, 'sm-links-button', t('panelClose'), ICONS.close, () => this.close());
		const body = panel.createDiv({ cls: 'sm-links-body' });
		let selected: HTMLButtonElement | undefined;
		let focused: HTMLButtonElement | undefined;
		let hovered: HTMLButtonElement | undefined;
		let highlighted: HTMLButtonElement | undefined;
		const highlight = () => {
			const next = hovered ?? focused ?? selected;
			if (next === highlighted) return;
			highlighted?.removeClass('is-active');
			highlighted = next;
			next?.addClass('is-active');
			preview(next?.dataset.topicId);
		};
		for (const direction of ['outgoing', 'incoming'] as const) {
			const items = [...related.values()].filter(pair => pair[direction]);
			if (!items.length) continue;
			body.createDiv({ cls: 'sm-links-section', text: t(direction === 'outgoing' ? 'crossLinkOut' : 'crossLinkIn') });
			for (const item of items) {
				const link = item[direction]!;
				const { name, parent, full } = labels.get(item.id)!;
				const row = body.createDiv({ cls: 'sm-links-row' });
				const button = row.createEl('button', { cls: 'sm-links-target', attr: { type: 'button', 'data-topic-id': item.id } });
				if (item.id === options.target && !selected) selected = button;
				setIcon(button.createSpan(), direction === 'outgoing' ? 'arrow-up-right' : 'arrow-down-left');
				const copy = button.createSpan({ cls: 'sm-links-copy' });
				copy.createSpan({ text: name });
				if (parent) copy.createSpan({ cls: 'sm-links-path', text: parent });
				const details = [];
				if (link.spans.length > 1) details.push(references(link.spans.length));
				if (link.spans.some(s => s.where === 'title')) details.push(t('linkTitleRef'));
				if (options.folded(item.id)) details.push(t('linkFolded'));
				if (details.length) copy.createSpan({ cls: 'sm-links-detail', text: details.join(' · ') });
				button.title = full;
				button.addEventListener('click', () => {
					if (!button.isConnected) return;
					this.close();
					jump(item.id);
				});
				row.addEventListener('focusin', () => {
					focused = button;
					hovered = undefined;
					highlight();
				});
				row.addEventListener('focusout', () => { focused = undefined; highlight(); });
				row.addEventListener('pointerenter', () => { hovered = button; highlight(); });
				row.addEventListener('pointerleave', () => { hovered = undefined; highlight(); });
				if (remove) {
					const label = link.spans.length > 1 ? t('crossLinkRemoveMany') + ' (' + link.spans.length + ')' : t('crossLinkRemove');
					iconButton(row, 'sm-links-button sm-links-unlink', label + ' · ' + full, 'unlink', () => {
						this.close();
						remove(link);
					});
				}
			}
		}
		if (add) {
			const button = panel.createEl('button', { cls: 'sm-links-add', attr: { type: 'button' } });
			setIcon(button.createSpan(), ICONS.plus);
			button.createSpan({ text: t('crossLinkAdd') });
			button.addEventListener('click', () => {
				if (!button.isConnected) return;
				this.close();
				add();
			});
		}
		const first = body.querySelector<HTMLElement>('.sm-links-row')!;
		const reveal = () => {
			const active = panel.ownerDocument.activeElement;
			if (!active?.instanceOf(HTMLElement) || !panel.contains(active) || active === panel) return;
			const scroller = panel.hasClass('sm-links-scroll') ? panel : body;
			if (scroller.contains(active)) revealPanelRow(scroller, active, active.closest<HTMLElement>('.sm-links-row') ?? active);
		};
		panel.addEventListener('focusin', reveal);
		this.fitList = () => {
			// Measure the regular layout again after rotating. A compact sheet with one
			// link can be shorter than the space available even after the pane grows.
			const top = panel.scrollTop;
			panel.removeClass('sm-links-scroll');
			if (first.offsetTop - body.offsetTop + first.offsetHeight > body.clientHeight) {
				panel.addClass('sm-links-scroll');
				if (top) panel.scrollTop = top;
			}
			reveal();
		};
		panel.addEventListener('keydown', evt => {
			evt.stopPropagation();
			if (evt.key === 'Escape') {
				evt.preventDefault();
				this.close();
			}
			cyclePanelFocus(panel, evt);
		});
		this.host.ownerDocument.addEventListener('pointerdown', this.outside, true);
		(selected ?? panel).focus({ preventScroll: true });
		if (selected) {
			highlight();
			body.scrollTop = selected.offsetTop - body.offsetTop - (body.clientHeight - selected.offsetHeight) / 2;
		}
	}

	position(anchor: DOMRect, bottomInset: number, preferLeft: boolean, viewportTop: number, resized: boolean) {
		if (!this.panel) return;
		const bounds = this.host.getBoundingClientRect();
		const { offsetWidth: w, offsetHeight: h } = this.panel;
		const right = anchor.right - bounds.left + 12;
		const left = anchor.left - bounds.left - w - 12;
		const x = preferLeft && left >= 8 ? left : right + w + 8 < bounds.width ? right : left;
		const y = anchor.top - bounds.top + (anchor.height - h) / 2;
		const limit = Math.max(116, Math.floor(bounds.bottom - bottomInset - viewportTop - Math.min(124, anchor.height + 32))) + 'px';
		const fit = resized || this.panel.style.getPropertyValue('--sm-links-sheet-h') !== limit;
		this.panel.setCssProps({
			'--sm-links-x': Math.max(8, Math.min(x, bounds.width - w - 8)) + 'px',
			'--sm-links-y': Math.max(8, Math.min(y, bounds.height - h - bottomInset - 8)) + 'px',
			'--sm-status-clear': bottomInset + 'px',
			'--sm-links-sheet-h': limit,
		});
		if (fit) this.fitList?.();
	}
}
