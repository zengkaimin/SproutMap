import { loadPrism, Modal, setIcon } from 'obsidian';
import type { App } from 'obsidian';
import { t } from '../i18n';
import { displayText } from '../model/inline';
import type { Preview } from '../model/previews';
import { previewTitle } from '../render/block-preview';
import type { NoteExcerpts } from './note-excerpts';

export class BlockPreviewModal extends Modal {
	constructor(app: App, private items: Preview[], private index: number, private notes: NoteExcerpts) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass('sprout-map-preview-modal');
		const body = this.contentEl.createDiv({ cls: 'sm-preview-content', attr: { tabindex: '0' } });
		const show = () => {
			const item = this.items[this.index]!;
			this.setTitle(previewTitle(item));
			body.empty();
			body.scrollTo(0, 0);
			this.showItem(body, item);
		};
		show();
		if (this.items.length <= 1) return;
		const pager = this.contentEl.createDiv({ cls: 'sm-preview-pager' });
		const button = (label: string, delta: number) => {
			const control = pager.createEl('button', { attr: { 'aria-label': label, type: 'button' } });
			setIcon(control, delta < 0 ? 'chevron-left' : 'chevron-right');
			control.addEventListener('click', () => {
				this.index = (this.index + delta + this.items.length) % this.items.length;
				counter.setText(`${this.index + 1} / ${this.items.length}`);
				show();
			});
		};
		button(t('previewPrevious'), -1);
		const counter = pager.createSpan({ text: `${this.index + 1} / ${this.items.length}`, attr: { 'aria-live': 'polite' } });
		button(t('previewNext'), 1);
	}

	private showItem(body: HTMLElement, item: Preview): void {
		if (item.kind === 'table') {
			const table = body.createEl('table');
			const head = table.createEl('thead');
			const data = table.createEl('tbody');
			item.rows.forEach((row, i) => {
				const tr = (i ? data : head).createEl('tr');
				item.align.forEach((align, j) => {
					tr.createEl(i ? 'td' : 'th', { text: displayText(row[j] ?? ''), cls: `sm-align-${align}` });
				});
			});
			return;
		}
		if (item.kind === 'code') {
			const code = body.createEl('pre').createEl('code', { text: item.lines.join('\n') || t('previewEmpty') });
			const language = item.language.toLowerCase();
			if (!/^[a-z0-9_-]+$/.test(language)) return;
			void loadPrism().then((prism: { languages: Record<string, unknown>; highlightElement: (el: HTMLElement) => void }) => {
				if (!code.isConnected || !Object.prototype.hasOwnProperty.call(prism.languages, language)) return;
				code.addClass(`language-${language}`);
				prism.highlightElement(code);
			}).catch(() => { /* Plain text remains available if Prism is unavailable. */ });
			return;
		}
		const note = body.createDiv({ cls: 'sm-preview-note-text', text: t('previewLoading') });
		void this.notes.read(item.target).then(text => {
			if (!note.isConnected) return;
			// Render text, not another Markdown view: no nested embeds, remote media or executable blocks.
			note.setText(text === null ? t('previewMissing') : text || t('previewEmpty'));
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
