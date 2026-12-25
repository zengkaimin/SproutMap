import { setIcon } from 'obsidian';
import { t, tCount } from '../i18n';
import type { CrossLink, CrossLinks } from '../model/cross-links';
import type { MapNode } from '../model/types';
import { ICONS } from '../ui/icons';

interface PanelOptions {
	id: string;
	target?: string;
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
	private readonly outside = (event: PointerEvent) => {
		if (!this.panel?.contains(event.targetNode)) this.close();
	};

	constructor(private host: HTMLElement) {}

	isOpen() { return !!this.panel; }
	get source() { return this.options?.id; }

	close() {
		if (!this.panel) return;
		this.host.ownerDocument.removeEventListener('pointerdown', this.outside, true);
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
		const uid = 'sm-links-' + id;
		const panel = this.panel = this.host.createDiv({
			cls: 'sm-links-panel',
			attr: { role: 'dialog', 'aria-labelledby': uid, tabindex: '-1' },
		});
		const head = panel.createDiv({ cls: 'sm-links-head' });
		setIcon(head.createSpan({ cls: 'sm-links-symbol' }), 'link');
		head.createSpan({ cls: 'sm-links-title', text: title(node), attr: { id: uid } });
		head.createSpan({ cls: 'sm-links-count', text: tCount(related.size, 'crossLinkCount', 'crossLinkCounts') });
		iconButton(head, 'sm-links-button', t('panelClose'), ICONS.close, () => this.close());
		const body = panel.createDiv({ cls: 'sm-links-body' });
		let selected: HTMLButtonElement | undefined;
		for (const direction of ['outgoing', 'incoming'] as const) {
			const items = [...related.values()].filter(pair => pair[direction]);
			if (!items.length) continue;
			body.createDiv({ cls: 'sm-links-section', text: t(direction === 'outgoing' ? 'crossLinkOut' : 'crossLinkIn') });
			for (const item of items) {
				const link = item[direction]!;
				const name = title(graph.nodes.get(item.id)!);
				const row = body.createDiv({ cls: 'sm-links-row' });
				const button = row.createEl('button', { cls: 'sm-links-target', attr: { type: 'button' } });
				if (item.id === options.target && !selected) selected = button;
				setIcon(button.createSpan(), direction === 'outgoing' ? 'arrow-up-right' : 'arrow-down-left');
				const copy = button.createSpan({ cls: 'sm-links-copy' });
				copy.createSpan({ text: name });
				const path: string[] = [];
				for (let parent = graph.parents.get(item.id); parent; parent = graph.parents.get(parent)) {
					path.unshift(title(graph.nodes.get(parent)!));
				}
				if (path.length) copy.createSpan({ cls: 'sm-links-path', text: path.join(' › ') });
				button.addEventListener('click', () => {
					if (!button.isConnected) return;
					this.close();
					jump(item.id);
				});
				button.addEventListener('focus', () => preview(item.id));
				row.addEventListener('pointerenter', () => preview(item.id));
				row.addEventListener('pointerleave', () => preview());
				if (remove) {
					const label = link.spans.length > 1 ? t('crossLinkRemoveMany') + ' (' + link.spans.length + ')' : t('crossLinkRemove');
					iconButton(row, 'sm-links-button sm-links-unlink', label + ' · ' + name, 'unlink', () => {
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
		panel.addEventListener('keydown', evt => {
			evt.stopPropagation();
			if (evt.key === 'Escape') {
				evt.preventDefault();
				this.close();
			}
			if (evt.key === 'Tab') {
				const buttons = Array.from(panel.querySelectorAll('button'));
				const first = buttons[0], last = buttons[buttons.length - 1];
				if (evt.target === (evt.shiftKey ? first : last) || (evt.shiftKey && evt.target === panel)) {
					evt.preventDefault();
					(evt.shiftKey ? last : first)?.focus();
				}
			}
		});
		this.host.ownerDocument.addEventListener('pointerdown', this.outside, true);
		(selected ?? panel).focus({ preventScroll: true });
		if (selected) {
			selected.addClass('is-active');
			body.scrollTop = selected.offsetTop - body.offsetTop - (body.clientHeight - selected.offsetHeight) / 2;
		}
	}

	position(anchor: DOMRect, bottomInset: number, preferLeft: boolean) {
		if (!this.panel) return;
		const bounds = this.host.getBoundingClientRect();
		const { offsetWidth: w, offsetHeight: h } = this.panel;
		const right = anchor.right - bounds.left + 12;
		const left = anchor.left - bounds.left - w - 12;
		const x = preferLeft && left >= 8 ? left : right + w + 8 < bounds.width ? right : left;
		const y = anchor.top - bounds.top + (anchor.height - h) / 2;
		this.panel.setCssProps({
			'--sm-links-x': Math.max(8, Math.min(x, bounds.width - w - 8)) + 'px',
			'--sm-links-y': Math.max(8, Math.min(y, bounds.height - h - bottomInset - 8)) + 'px',
			'--sm-status-clear': bottomInset + 'px',
		});
	}
}
