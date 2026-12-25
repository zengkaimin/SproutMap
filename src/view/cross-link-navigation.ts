import { setIcon } from 'obsidian';
import { t } from '../i18n';
import type { NodeLayout } from '../render/pele-renderer';
import type { ViewportController } from './viewport';
import { ICONS } from '../ui/icons';

interface Origin {
	id: string;
	name: string;
	dx: number;
	dy: number;
	scale: number;
	opened: Set<string>;
	tag: string | null;
}

/** Keep the original topic's offset from the viewport centre across folds and window resizes. */
export class CrossLinkNavigation {
	private readonly stack: Origin[] = [];
	private readonly bar: HTMLElement;
	source?: string;

	constructor(host: HTMLElement, private viewport: HTMLElement, private back: () => void, private onPickChange?: () => void) {
		this.bar = host.createDiv({ cls: 'sm-link-nav is-hidden' });
	}

	start(source: string, search: () => void) {
		this.source = source;
		this.onPickChange?.();
		this.bar.empty();
		this.bar.removeClass('is-hidden');
		this.bar.createSpan({ text: t('crossLinkPick'), attr: { role: 'status' } });
		this.button(ICONS.search, t('toolSearch'), search);
		this.button(ICONS.close, t('crossLinkCancel'), () => this.cancel());
		this.viewport.focus({ preventScroll: true });
	}

	cancel() {
		if (!this.source) return;
		this.source = undefined;
		this.onPickChange?.();
		this.refresh();
		this.viewport.focus({ preventScroll: true });
	}

	remember(node: NodeLayout, name: string, view: ViewportController, opened: Set<string>, tag: string | null = null) {
		const { width, height } = this.viewport.getBoundingClientRect();
		const center = view.viewportToSvg(width / 2, height / 2);
		this.stack.push({ id: node.id, name, dx: center.x - node.svgX, dy: center.y - node.svgY, scale: view.scale, opened, tag });
		if (this.stack.length > 40) this.stack.shift();
		this.refresh();
	}

	pop() {
		const item = this.stack.pop();
		this.refresh();
		return item;
	}

	/** A map edit can rename or remove a return destination while its button is visible. */
	reconcile(title: (id: string) => string | undefined) {
		let changed = false;
		for (let i = this.stack.length - 1; i >= 0; i--) {
			const entry = this.stack[i]!;
			const name = title(entry.id);
			if (name === entry.name) continue;
			if (name === undefined) this.stack.splice(i, 1);
			else entry.name = name;
			changed = true;
		}
		if (changed && !this.source) this.refresh();
	}

	/** Explicit folding decisions outlive a temporary reveal. */
	keepFold(id?: string) {
		for (const entry of this.stack) {
			if (id) entry.opened.delete(id);
			else entry.opened.clear();
		}
	}

	forgetTags() {
		for (const entry of this.stack) entry.tag = null;
	}

	reset() {
		const picking = !!this.source;
		this.source = undefined;
		if (picking) this.onPickChange?.();
		this.stack.length = 0;
		this.refresh();
	}

	private refresh() {
		this.bar.empty();
		const item = this.stack[this.stack.length - 1];
		this.bar.toggleClass('is-hidden', !item);
		if (item) this.button('arrow-left', t('crossLinkBack') + ' ' + item.name, this.back);
	}

	private button(icon: string, name: string, fn: () => void) {
		const btn = this.bar.createEl('button', { attr: { type: 'button' } });
		setIcon(btn.createSpan(), icon);
		btn.createSpan({ text: name });
		btn.addEventListener('click', () => { if (btn.isConnected) fn(); });
	}
}
