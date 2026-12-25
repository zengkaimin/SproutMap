import { Platform, setIcon } from 'obsidian';
import { t } from '../i18n';
import { normalizeNoteLines } from '../model/inline';
import { ICONS } from '../ui/icons';
import { formatKeys } from '../ui/keys';

/** The topic's horizontal centre and vertical extent, in host coordinates. */
export interface NoteAnchor {
	x: number;
	top: number;
	bottom: number;
}

const NOTE_GAP = 12;
const NOTE_MARGIN = 12;

export interface NotePopoverOptions {
	nodeId: string;
	title: string;
	notes: string[];
	preserveSpacing?: boolean;
	tail?: boolean;
	readOnly?: boolean;
	anchor: NoteAnchor;
	/** Space at the bottom of the host covered by other chrome (e.g. the status bar). */
	bottomInset: number;
	accentColor: string;
	/** Follows Obsidian's own spellcheck setting. */
	spellcheck?: boolean;
	onSave: (nodeId: string, notes: string[]) => void;
	onClose: () => void;
}

/**
 * Lightweight MindNode-style note popover anchored near the active topic.
 * Edits standard Markdown indented continuation lines with zero extra syntax.
 */
export class NotePopover {
	private hostEl: HTMLElement;
	private wrapEl: HTMLDivElement | null = null;
	private textareaEl: HTMLTextAreaElement | null = null;
	private session: NotePopoverOptions | null = null;
	private composing = false;
	private finished = false;
	private allowBlur = false;
	private blurGuardTimer: number | null = null;
	private placeAbove = false;

	constructor(hostEl: HTMLElement) {
		this.hostEl = hostEl;
	}

	get activeNodeId(): string | null {
		return this.session?.nodeId ?? null;
	}

	get editingTail(): boolean {
		return !!this.session?.tail;
	}

	get draftText(): string | undefined {
		return this.textareaEl?.value;
	}

	retarget(nodeId: string): void {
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

	open(options: NotePopoverOptions): void {
		this.close(false);
		this.session = options;
		this.composing = false;
		this.finished = false;
		this.allowBlur = false;
		if (this.blurGuardTimer !== null) {
			window.clearTimeout(this.blurGuardTimer);
		}
		this.blurGuardTimer = window.setTimeout(() => {
			this.allowBlur = true;
			this.blurGuardTimer = null;
		}, 160);

		const popW = Math.min(310, Math.max(220, this.hostEl.clientWidth - 32));
		const wrap = this.hostEl.createDiv({ cls: 'sprout-map-note-popover' });
		wrap.setCssProps({
			'--sm-note-w': `${popW}px`,
			'--sm-note-accent': options.accentColor,
		});

		const header = wrap.createDiv({ cls: 'sprout-map-note-header' });
		if (Platform.isMobile && !options.readOnly) {
			const cancel = header.createEl('button', { cls: 'sm-note-cancel', text: t('noteDiscard'), attr: { type: 'button' } });
			cancel.addEventListener('pointerdown', evt => evt.preventDefault());
			cancel.addEventListener('click', () => this.cancelAndClose());
		}
		header.createSpan({ cls: 'sprout-map-note-title', text: options.title || t('hintNote') });
		const closeBtn = header.createEl('button', {
			cls: 'sprout-map-note-close',
			attr: { type: 'button', 'aria-label': t(options.readOnly ? 'searchClose' : 'noteCloseLabel') },
		});
		setIcon(closeBtn, Platform.isMobile && !options.readOnly ? ICONS.check : ICONS.close);
		closeBtn.addEventListener('click', (evt) => {
			evt.stopPropagation();
			this.saveAndClose();
		});

		if (options.readOnly) {
			const body = wrap.createDiv({ cls: 'sm-note-reader', text: options.notes.join('\n'),
				attr: { tabindex: '0', role: 'region', 'aria-label': options.title || t('hintNote') } });
			this.wrapEl = wrap;
			this.placeAbove = options.anchor.top > this.hostEl.clientHeight - options.anchor.bottom;
			this.reposition(options.anchor);
			wrap.addEventListener('keydown', evt => {
				if (evt.key !== 'Escape') return;
				evt.preventDefault();
				evt.stopPropagation();
				this.cancelAndClose();
			});
			body.focus({ preventScroll: true });
			return;
		}

		const textarea = wrap.createEl('textarea', {
			cls: 'sprout-map-note-input',
			attr: {
				rows: '4',
				'aria-label': options.title || t('hintNote'),
				placeholder: t('notePlaceholder'),
			},
		});
		textarea.spellcheck = options.spellcheck ?? true;
		textarea.value = options.notes.join('\n');

		const autoHeight = () => {
			textarea.setCssProps({ '--sm-note-h': 'auto' });
			textarea.setCssProps({ '--sm-note-h': `${Math.min(260, Math.max(88, textarea.scrollHeight))}px` });
		};

		textarea.addEventListener('compositionstart', () => {
			this.composing = true;
		});
		textarea.addEventListener('compositionend', () => {
			this.composing = false;
		});
		textarea.addEventListener('input', autoHeight);
		textarea.addEventListener('keydown', (evt: KeyboardEvent) => {
			evt.stopPropagation();
			if (this.composing || evt.isComposing || evt.key === 'Process') return;
			if (evt.key === 'Escape') {
				evt.preventDefault();
				this.cancelAndClose();
				return;
			}
			if (evt.key === 'Enter' && (evt.metaKey || evt.ctrlKey)) {
				evt.preventDefault();
				this.saveAndClose();
			}
		});

		textarea.addEventListener('blur', () => {
			if (!this.finished && !this.allowBlur && textarea.isConnected) {
				window.requestAnimationFrame(() => {
					if (!this.finished && this.textareaEl === textarea && textarea.isConnected) {
						textarea.focus({ preventScroll: true });
					}
				});
			}
		});

		const footer = wrap.createDiv({ cls: 'sprout-map-note-footer' });
		footer.createSpan({ cls: 'sprout-map-note-hint', text: `${formatKeys(['Mod', 'Enter'])} ${t('noteSave')} · Esc ${t('noteCancel')}` });

		this.wrapEl = wrap;
		this.textareaEl = textarea;

		autoHeight();
		// Pick a side once with the real height, so panning never flips the popover across its topic.
		const spaceBelow = this.hostEl.clientHeight - options.bottomInset - options.anchor.bottom;
		this.placeAbove = spaceBelow < wrap.offsetHeight + NOTE_GAP + NOTE_MARGIN && options.anchor.top > spaceBelow;
		this.reposition(options.anchor);
		textarea.focus({ preventScroll: true });
		const len = textarea.value.length;
		textarea.setSelectionRange(len, len);
	}

	/** The popover's laid-out box in host coordinates, ignoring its entrance animation. */
	bounds(): { top: number; bottom: number } | null {
		const wrap = this.wrapEl;
		if (!wrap) return null;
		return { top: wrap.offsetTop, bottom: wrap.offsetTop + wrap.offsetHeight };
	}

	/** Keeps the popover attached to its topic while the map pans or zooms. */
	reposition(anchor: NoteAnchor): void {
		const wrap = this.wrapEl;
		const session = this.session;
		if (!wrap || !session) return;
		const hostW = this.hostEl.clientWidth;
		const hostH = this.hostEl.clientHeight - session.bottomInset;
		const popW = wrap.offsetWidth;
		const popH = wrap.offsetHeight;
		const left = Math.max(NOTE_MARGIN, Math.min(hostW - popW - NOTE_MARGIN, anchor.x - popW / 2));
		const preferred = this.placeAbove ? anchor.top - NOTE_GAP - popH : anchor.bottom + NOTE_GAP;
		const top = Math.max(NOTE_MARGIN, Math.min(hostH - popH - NOTE_MARGIN, preferred));
		wrap.setCssProps({
			'--sm-note-x': `${Math.round(left)}px`,
			'--sm-note-y': `${Math.round(top)}px`,
		});
	}

	saveAndClose(): void {
		const session = this.session;
		if (!session || this.finished) return;
		if (session.readOnly) return this.cancelAndClose();
		const raw = this.textareaEl?.value ?? '';
		const lines = raw === session.notes.join('\n') ? session.notes :
			session.preserveSpacing && raw ? raw.split('\n') : normalizeNoteLines(raw);
		this.finished = true;
		this.close(false);
		session.onClose();
		session.onSave(session.nodeId, lines);
	}

	cancelAndClose(): void {
		const session = this.session;
		if (!session || this.finished) return;
		this.finished = true;
		this.close(true);
		session.onClose();
	}

	close(restoreFocus = false): void {
		this.finished = true;
		this.allowBlur = false;
		if (this.blurGuardTimer !== null) {
			window.clearTimeout(this.blurGuardTimer);
			this.blurGuardTimer = null;
		}
		this.session = null;
		this.textareaEl = null;
		if (this.wrapEl) {
			this.wrapEl.remove();
			this.wrapEl = null;
		}
		if (restoreFocus) {
			this.hostEl.focus({ preventScroll: true });
		}
	}
}
