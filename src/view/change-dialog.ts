import { Modal, Notice, type App } from 'obsidian';
import { t } from '../i18n';

interface Choice {
	label: string;
	run: () => void;
	warning?: boolean;
}

/** Display only plain text from the note. Escape and outside clicks never accept a change. */
export function reviewChange(app: App, title: string, message: string, lines: string[], choices: Choice[], cancel?: () => void) {
	class Review extends Modal {
		private accepted = false;
		onOpen() {
			this.titleEl.setText(title);
			this.contentEl.createEl('p', { text: message });
			if (lines.length) this.contentEl.createEl('pre', { cls: 'sm-change-preview', text: lines.join('\n') });
			const actions = this.contentEl.createDiv({ cls: 'modal-button-container' });
			const close = actions.createEl('button', { text: t('crossLinkCancel') });
			close.addEventListener('click', () => this.close());
			for (const choice of choices) {
				const b = actions.createEl('button', { text: choice.label, cls: choice.warning ? 'mod-warning' : '' });
				b.addEventListener('click', () => {
					if (this.accepted || !b.isConnected) return;
					this.accepted = true;
					this.close();
					choice.run();
				});
			}
			close.focus();
		}
		onClose() {
			this.contentEl.empty();
			if (!this.accepted) cancel?.();
		}
	}
	new Review(app).open();
}

export function recoverDraft(app: App, value: string, message = t('draftConflict')) {
	const modal = new Modal(app);
	modal.titleEl.setText(t('draftTitle'));
	modal.contentEl.createEl('p', { text: message });
	const input = modal.contentEl.createEl('textarea', {
		cls: 'sm-draft-copy', attr: { readonly: '', rows: '5', 'aria-label': t('draftTitle') },
	});
	input.value = value;
	const buttons = modal.contentEl.createDiv({ cls: 'modal-button-container' });
	buttons.createEl('button', { text: t('panelClose') }).addEventListener('click', () => modal.close());
	const copy = buttons.createEl('button', { text: t('draftCopy'), cls: 'mod-cta' });
	copy.addEventListener('click', () => {
		input.select();
		void (async () => {
			try {
				await navigator.clipboard.writeText(value);
				new Notice(t('draftCopied'));
			} catch {
				new Notice(t('noticeWriteClipFailed'));
			}
		})();
	});
	modal.open();
	input.select();
}
