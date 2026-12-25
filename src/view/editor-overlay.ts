import { setIcon } from 'obsidian';
import { t } from '../i18n';
import { ICONS } from '../ui/icons';

export type EditAction = 'done' | 'add-child' | 'add-sibling' | 'parent';

export interface EditSessionOptions {
	mobile?: { host: HTMLElement; root: boolean; virtual: boolean };
	nodeId: string;
	initialText: string;
	isNew: boolean;
	/** Select all existing text on open (false places caret at the end). */
	selectAll: boolean;
	x: number;
	y: number;
	minWidth: number;
	maxWidth: number;
	minHeight: number;
	radius: number;
	fontSize: number;
	fontWeight: string;
	accentColor: string;
	onCommit: (nodeId: string, value: string, action: EditAction) => void;
	onCancel: (nodeId: string, isNew: boolean) => void;
}

/**
 * Desktop edits in place. On touch devices the field stays beside the keyboard
 * while the selected topic remains visible on the map.
 */
export class TopicEditorOverlay {
	private hostEl: HTMLElement;
	private wrapEl: HTMLDivElement | null = null;
	private inputEl: HTMLTextAreaElement | null = null;
	private session: EditSessionOptions | null = null;
	private mirror: HTMLElement | null = null;
	private dock: HTMLElement | null = null;
	private actions: HTMLElement | null = null;
	private commitButtons = new Map<EditAction, HTMLButtonElement>();
	private continuing = false;
	private composing = false;
	private finished = false;
	private allowBlurCommit = false;
	private blurGuardTimer: number | null = null;
	private resize?: ResizeObserver;

	constructor(hostEl: HTMLElement) {
		this.hostEl = hostEl;
	}

	get activeNodeId(): string | null {
		return this.session?.nodeId ?? null;
	}

	get draftText(): string | undefined {
		return this.inputEl?.value;
	}

	retarget(nodeId: string): void {
		// Preserve the native input, caret, undo buffer and any ongoing IME composition.
		if (this.session) this.session.nodeId = nodeId;
	}

	isComposing(): boolean {
		return this.session !== null && this.composing;
	}

	isOpen(): boolean {
		return this.session !== null;
	}

	containsTarget(target: Node | null): boolean {
		return this.wrapEl?.contains(target) ?? false;
	}

	open(options: EditSessionOptions): void {
		if (!this.continuing) this.close(false);
		this.session = options;
		this.composing = false;
		this.finished = false;
		this.allowBlurCommit = false;
		if (this.blurGuardTimer !== null) {
			window.clearTimeout(this.blurGuardTimer);
		}
		this.blurGuardTimer = window.setTimeout(() => {
			this.allowBlurCommit = true;
			this.blurGuardTimer = null;
		}, 160);

		const fontPx = Math.max(12, Math.min(28, options.fontSize));
		const minW = Math.max(76, Math.round(options.minWidth));
		const maxW = Math.max(minW, Math.round(options.maxWidth));
		const minH = Math.max(28, Math.round(options.minHeight));
		const radius = Math.max(8, Math.min(24, Math.round(options.radius)));

		if (options.mobile && !this.dock) {
			this.dock = options.mobile.host.createDiv({ cls: 'sm-edit-dock' });
			// Tapping the space between actions must not blur and submit the field.
			this.dock.addEventListener('pointerdown', evt => {
				if (evt.target !== this.inputEl) evt.preventDefault();
			});
		}
		const wrap = this.wrapEl ?? (this.dock ?? this.hostEl).createDiv({ cls: 'sprout-map-inline-editor' });
		wrap.setCssProps({
			'--sm-edit-x': `${Math.round(options.x)}px`,
			'--sm-edit-y': `${Math.round(options.y)}px`,
			'--sm-edit-min-w': `${minW}px`,
			'--sm-edit-max-w': `${maxW}px`,
			'--sm-edit-min-h': `${minH}px`,
			'--sm-edit-radius': `${radius}px`,
			'--sm-edit-font': `${fontPx}px`,
			'--sm-edit-weight': options.fontWeight,
			'--sm-edit-accent': options.accentColor,
		});

		this.wrapEl = wrap;
		if (!options.mobile && typeof ResizeObserver !== 'undefined') {
			// The mirror grows while typing. Clamp the actual box, not the maximum width,
			// so short titles still sit exactly on top of their labels.
			this.resize = new ResizeObserver(([entry]) => {
				const box = entry?.borderBoxSize[0];
				if (!box || this.wrapEl !== wrap) return;
				wrap.setCssProps({
					'--sm-edit-inset-x': `${box.inlineSize / 2 + 8}px`,
					'--sm-edit-inset-y': `${box.blockSize / 2 + 4}px`,
				});
			});
			this.resize.observe(wrap, { box: 'border-box' });
		}
		const textarea = this.inputEl ?? this.createInput(wrap);
		this.inputEl = textarea;
		textarea.value = options.initialText;
		textarea.scrollTop = 0;
		if (this.dock && options.mobile) {
			textarea.placeholder = t(options.mobile.virtual ? 'mobileNamePlaceholder' : 'mobileTopicPlaceholder');
			textarea.setAttribute('aria-label', t(options.mobile.virtual ? 'mobileRename' : 'mobileEditBar'));
			this.showActions(this.dock, options.mobile);
		}
		this.autoSize();
		textarea.focus({ preventScroll: true });
		if (options.selectAll && options.initialText.length > 0) {
			textarea.select();
		} else {
			const len = textarea.value.length;
			textarea.setSelectionRange(len, len);
		}
	}

	private autoSize(): void {
		if (!this.mirror || !this.inputEl) return;
		this.mirror.textContent = (this.inputEl.value || this.inputEl.placeholder) + '\u200b';
		for (const [action, button] of this.commitButtons) button.disabled = this.composing || !this.allows(action);
	}

	private allows(action: EditAction): boolean {
		const session = this.session;
		if (!session?.mobile || action === 'done') return true;
		if (session.mobile.virtual || (session.mobile.root && action !== 'add-child')) return false;
		return action === 'parent' || !session.isNew || !!this.inputEl?.value.trim();
	}

	private showActions(host: HTMLElement, { root, virtual }: NonNullable<EditSessionOptions['mobile']>): void {
		this.actions?.remove();
		this.commitButtons.clear();
		const bar = host.createDiv({ cls: 'sm-edit-actions', attr: { role: 'group', 'aria-label': t('mobileEditBar') } });
		this.actions = bar;
		const add = (action: EditAction | 'cancel', label: string, icon?: string) => {
			const button = bar.createEl('button', { attr: { type: 'button', 'data-edit': action } });
			if (icon) setIcon(button.createSpan({ cls: 'sm-edit-icon', attr: { 'aria-hidden': 'true' } }), icon);
			button.createSpan({ text: label });
			if (action !== 'cancel') this.commitButtons.set(action, button);
			// Preserve native click cancellation on swipes without transferring textarea focus.
			button.addEventListener('pointerdown', evt => evt.preventDefault());
			button.addEventListener('mousedown', evt => evt.preventDefault());
			button.addEventListener('click', () => {
				if (bar !== this.actions || button.disabled) return;
				if (action === 'cancel') this.finishCancel();
				else if (!this.composing) this.finishCommit(action);
			});
		};
		add('cancel', t('mobileCancel'));
		if (!root) {
			add('parent', t('mobileUp'), ICONS.arrowUp);
			add('add-sibling', t('mobileSibling'), ICONS.plus);
		}
		if (!virtual) add('add-child', t('mobileChild'), ICONS.child);
		add('done', t('mobileDone'));
	}

	private createInput(wrap: HTMLElement): HTMLTextAreaElement {
		this.mirror = wrap.createSpan({ cls: 'sprout-map-inline-mirror', attr: { 'aria-hidden': 'true' } });
		const textarea = wrap.createEl('textarea', {
			cls: 'sprout-map-inline-input',
			attr: { rows: '1', spellcheck: 'false', placeholder: t('topicPlaceholder'), enterkeyhint: 'done' },
		});
		textarea.addEventListener('compositionstart', () => {
			this.composing = true;
			this.autoSize();
		});
		textarea.addEventListener('compositionend', () => {
			this.composing = false;
			this.autoSize();
		});
		textarea.addEventListener('input', () => this.autoSize());
		// Some soft keyboards emit beforeinput without a usable Enter keydown.
		textarea.addEventListener('beforeinput', evt => {
			if (!this.session?.mobile || this.composing || evt.isComposing) return;
			if (evt.inputType === 'insertLineBreak' || evt.inputType === 'insertParagraph') {
				evt.preventDefault();
				this.finishCommit('done');
			}
		});

		textarea.addEventListener('keydown', (evt: KeyboardEvent) => {
			evt.stopPropagation();
			if (this.composing || evt.isComposing || evt.key === 'Process') return;

			if (evt.key === 'Escape') {
				evt.preventDefault();
				this.finishCancel();
				return;
			}
			if (evt.key === 'Tab') {
				evt.preventDefault();
				this.finishCommit('add-child');
				return;
			}
			if (evt.key === 'Enter') {
				evt.preventDefault();
				if (evt.shiftKey || evt.metaKey || evt.ctrlKey) {
					this.finishCommit('add-sibling');
				} else {
					this.finishCommit('done');
				}
			}
		});

		textarea.addEventListener('blur', () => {
			if (this.finished) return;
			// Guard against browser mouseup focus settlement or Obsidian Menu close stealing focus right after open().
			if (!this.allowBlurCommit && textarea.isConnected) {
				window.requestAnimationFrame(() => {
					if (!this.finished && this.inputEl === textarea && textarea.isConnected) {
						textarea.focus({ preventScroll: true });
					}
				});
				return;
			}
			this.finishCommit('done');
		});

		return textarea;
	}

	reposition(x: number, y: number): void {
		if (!this.wrapEl || this.dock) return;
		this.wrapEl.setCssProps({
			'--sm-edit-x': `${Math.round(x)}px`,
			'--sm-edit-y': `${Math.round(y)}px`,
		});
	}

	commitAndClose(): void {
		if (this.session && !this.finished) {
			this.finishCommit('done');
		}
	}

	close(restoreFocus = false): void {
		this.finished = true;
		this.allowBlurCommit = false;
		if (this.blurGuardTimer !== null) {
			window.clearTimeout(this.blurGuardTimer);
			this.blurGuardTimer = null;
		}
		this.session = null;
		this.inputEl = null;
		this.mirror = null;
		this.resize?.disconnect();
		this.resize = undefined;
		this.dock?.remove();
		this.dock = null;
		this.actions = null;
		this.commitButtons.clear();
		if (this.wrapEl) {
			this.wrapEl.remove();
			this.wrapEl = null;
		}
		if (restoreFocus) {
			this.hostEl.focus({ preventScroll: true });
		}
	}

	private finishCommit(action: EditAction): void {
		const session = this.session;
		const value = (this.inputEl?.value ?? '').replace(/\r?\n+/g, ' ').trim();
		if (!session || this.finished) return;
		if (!this.allows(action)) return;
		this.finished = true;
		if (session.mobile && (action === 'add-child' || action === 'add-sibling')) {
			// The next draft opens synchronously. Keep the same focused DOM input across the handoff.
			this.continuing = true;
			this.session = null;
			try {
				session.onCommit(session.nodeId, value, action);
			} finally {
				this.continuing = false;
				if (!this.session) this.close();
			}
			return;
		}
		this.close(false);
		session.onCommit(session.nodeId, value, action);
	}

	private finishCancel(): void {
		const session = this.session;
		if (!session || this.finished) return;
		this.finished = true;
		this.close(true);
		session.onCancel(session.nodeId, session.isNew);
	}
}
