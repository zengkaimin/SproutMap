import { t } from '../i18n';

export interface EditSessionOptions {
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
	onCommit: (nodeId: string, value: string, action: 'done' | 'add-child' | 'add-sibling') => void;
	onCancel: (nodeId: string, isNew: boolean) => void;
}

/**
 * MindNode-style in-place topic editor that cleanly replaces the underlying SVG node
 * without overlapping frames, auto-sizes smoothly as you type, and handles CJK IME.
 */
export class TopicEditorOverlay {
	private hostEl: HTMLElement;
	private wrapEl: HTMLDivElement | null = null;
	private inputEl: HTMLTextAreaElement | null = null;
	private session: EditSessionOptions | null = null;
	private composing = false;
	private finished = false;
	private allowBlurCommit = false;
	private blurGuardTimer: number | null = null;

	constructor(hostEl: HTMLElement) {
		this.hostEl = hostEl;
	}

	get activeNodeId(): string | null {
		return this.session?.nodeId ?? null;
	}

	isOpen(): boolean {
		return this.session !== null;
	}

	containsTarget(target: Node | null): boolean {
		return this.wrapEl?.contains(target) ?? false;
	}

	open(options: EditSessionOptions): void {
		this.close(false);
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

		const wrap = this.hostEl.createDiv({ cls: 'sprout-map-inline-editor' });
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

		// Let the grid size both elements together, without forcing layout on each keystroke.
		const mirror = wrap.createSpan({ cls: 'sprout-map-inline-mirror' });

		// No aria-label on textarea — Obsidian renders aria-label as a floating black tooltip.
		const textarea = wrap.createEl('textarea', {
			cls: 'sprout-map-inline-input',
			attr: {
				rows: '1',
				spellcheck: 'false',
				placeholder: t('topicPlaceholder'),
			},
		});
		textarea.value = options.initialText;

		const autoSize = () => {
			mirror.textContent = (textarea.value || textarea.placeholder) + ' ';
		};

		textarea.addEventListener('compositionstart', () => {
			this.composing = true;
		});
		textarea.addEventListener('compositionend', () => {
			this.composing = false;
			autoSize();
		});
		textarea.addEventListener('input', autoSize);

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

		this.wrapEl = wrap;
		this.inputEl = textarea;

		autoSize();
		textarea.focus({ preventScroll: true });
		if (options.selectAll && options.initialText.length > 0) {
			textarea.select();
		} else {
			const len = textarea.value.length;
			textarea.setSelectionRange(len, len);
		}
	}

	reposition(x: number, y: number): void {
		if (!this.wrapEl) return;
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
		if (this.wrapEl) {
			this.wrapEl.remove();
			this.wrapEl = null;
		}
		if (restoreFocus) {
			this.hostEl.focus({ preventScroll: true });
		}
	}

	private finishCommit(action: 'done' | 'add-child' | 'add-sibling'): void {
		const session = this.session;
		const value = (this.inputEl?.value ?? '').replace(/\r?\n+/g, ' ').trim();
		if (!session || this.finished) return;
		this.finished = true;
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
