import { setIcon } from 'obsidian';
import { t } from '../i18n';
import { ICONS } from '../ui/icons';
import { withKeys } from '../ui/keys';

export interface MapSearchHost {
	onQuery(query: string): void;
	onStep(delta: 1 | -1): void;
	onClose(): void;
}

/** The find-in-map field. It takes the tag bar's place in the header while open. */
export class MapSearchBar {
	readonly el: HTMLDivElement;
	private inputEl: HTMLInputElement;
	private countEl: HTMLSpanElement;
	private composing = false;

	constructor(parent: HTMLElement, before: HTMLElement | null, private host: MapSearchHost) {
		this.el = createDiv({ cls: 'sprout-map-search is-hidden', attr: { role: 'search' } });
		parent.insertBefore(this.el, before);

		const field = this.el.createDiv({ cls: 'sprout-map-search-field' });
		setIcon(field.createSpan({ cls: 'sprout-map-search-icon' }), ICONS.search);
		// Use a native label so Obsidian does not show a tooltip over the search field.
		const label = field.createEl('label', { cls: 'sm-search-label' });
		label.createSpan({ cls: 'sm-reader-text', text: t('searchPlaceholder') });
		this.inputEl = label.createEl('input', {
			cls: 'sprout-map-search-input',
			attr: { type: 'text', placeholder: t('searchPlaceholder'), spellcheck: 'false', enterkeyhint: 'search' },
		});
		this.countEl = field.createSpan({ cls: 'sprout-map-search-count', attr: { 'aria-live': 'polite' } });

		const button = (icon: string, label: string, onClick: () => void) => {
			const btn = this.el.createEl('button', {
				cls: 'sprout-map-search-btn clickable-icon',
				attr: { type: 'button', 'aria-label': label },
			});
			setIcon(btn, icon);
			// Keep focus in the field so Enter keeps stepping after a click.
			btn.addEventListener('pointerdown', (evt) => evt.preventDefault());
			btn.addEventListener('click', (evt) => {
				evt.stopPropagation();
				if (!this.composing) onClick();
			});
			return btn;
		};
		button(ICONS.arrowUp, withKeys(t('searchPrev'), ['Shift', 'Enter']), () => this.host.onStep(-1));
		button(ICONS.arrowDown, withKeys(t('searchNext'), ['Enter']), () => this.host.onStep(1));
		button(ICONS.close, withKeys(t('searchClose'), ['Esc']), () => this.host.onClose());

		this.inputEl.addEventListener('compositionstart', () => {
			this.composing = true;
		});
		this.inputEl.addEventListener('compositionend', () => {
			this.composing = false;
			this.host.onQuery(this.inputEl.value);
		});
		this.inputEl.addEventListener('input', () => {
			if (!this.composing) this.host.onQuery(this.inputEl.value);
		});
		this.inputEl.addEventListener('keydown', (evt) => {
			evt.stopPropagation();
			if (this.composing || evt.isComposing || evt.key === 'Process') return;
			if (evt.key === 'Enter') {
				evt.preventDefault();
				this.host.onStep(evt.shiftKey ? -1 : 1);
			} else if (evt.key === 'Escape') {
				evt.preventDefault();
				this.host.onClose();
			} else if ((evt.metaKey || evt.ctrlKey) && evt.key.toLowerCase() === 'f') {
				evt.preventDefault();
				this.inputEl.select();
			}
		});
	}

	isOpen(): boolean {
		return !this.el.hasClass('is-hidden');
	}

	get query(): string {
		return this.inputEl.value;
	}

	open(): void {
		this.el.removeClass('is-hidden');
		this.inputEl.focus({ preventScroll: true });
		this.inputEl.select();
	}

	close(): void {
		this.composing = false;
		this.el.addClass('is-hidden');
	}

	containsTarget(target: Node | null): boolean {
		return !!target && this.el.contains(target);
	}

	/** `current` is the 0-based hit that is selected, or -1 when the selection is elsewhere. */
	setCount(current: number, total: number): void {
		const hasQuery = this.inputEl.value.trim() !== '';
		this.el.toggleClass('is-empty', hasQuery && total === 0);
		this.countEl.setText(!hasQuery ? '' : total === 0 ? t('searchNoResults') : `${current >= 0 ? current + 1 : '–'}/${total}`);
	}
}
