import { App, Modal } from 'obsidian';
import { type I18nKey, t } from '../i18n';
import { formatKeys, isAppleKeyboard } from './keys';

interface ShortcutRow {
	keys: string[];
	label: I18nKey;
}

interface ShortcutSection {
	titleKey: 'shortcutsNav' | 'shortcutsEdit' | 'shortcutsFocus' | 'shortcutsShare';
	rows: ShortcutRow[];
}

/**
 * Keyboard shortcuts cheat sheet modal (`?` or Command Palette),
 * matching the visual grid and `<kbd>` keycap craft of CSV Deck.
 */
export function openShortcutsModal(app: App): void {
	new ShortcutsModal(app).open();
}

class ShortcutsModal extends Modal {
	override onOpen(): void {
		this.titleEl.setText(t('keyboardShortcuts'));
		this.modalEl.addClass('sprout-map-shortcuts');
		this.contentEl.addClass('sprout-map-shortcuts-modal');

		const mod = formatKeys(['Mod']);
		const alt = formatKeys(['Alt']);
		const del = isAppleKeyboard() ? '⌫ / Del' : 'Backspace / Del';

		const sections: ShortcutSection[] = [
			{
				titleKey: 'shortcutsNav',
				rows: [
					{ keys: ['↑', '↓', '←', '→'], label: 'scMoveSelection' },
					{ keys: [mod, '0'], label: 'scFit' },
					{ keys: [mod, '+ / −'], label: 'scZoom' },
					{ keys: [mod, '.'], label: 'scFold' },
					{ keys: [mod, 'F'], label: 'scFind' },
					{ keys: [mod, 'Click'], label: 'scFollowLink' },
					{ keys: ['?'], label: 'scGuide' },
				],
			},
			{
				titleKey: 'shortcutsEdit',
				rows: [
					{ keys: ['Tab'], label: 'scAddChild' },
					{ keys: ['Enter'], label: 'scAddBelow' },
					{ keys: ['Shift', 'Enter'], label: 'scAddAbove' },
					{ keys: ['Space / F2'], label: 'scEdit' },
					{ keys: [alt, '↑ / ↓'], label: 'scMove' },
					{ keys: [del], label: 'scDelete' },
				],
			},
			{
				titleKey: 'shortcutsFocus',
				rows: [
					{ keys: [mod, 'Enter'], label: 'scTask' },
					{ keys: [mod, 'Shift', 'N'], label: 'scNote' },
					{ keys: [mod, 'Shift', 'F'], label: 'scFocus' },
					{ keys: ['Esc'], label: 'scEscape' },
				],
			},
			{
				titleKey: 'shortcutsShare',
				rows: [
					{ keys: [mod, 'Z'], label: 'scUndo' },
					{ keys: [mod, 'C / X'], label: 'scCopy' },
					{ keys: [mod, 'V'], label: 'scPaste' },
				],
			},
		];

		const grid = this.contentEl.createDiv({ cls: 'sprout-map-shortcuts-grid' });
		for (const section of sections) {
			const block = grid.createDiv({ cls: 'sprout-map-shortcuts-section' });
			block.createDiv({ cls: 'sprout-map-shortcuts-heading', text: t(section.titleKey) });
			const list = block.createDiv({ cls: 'sprout-map-shortcuts-list' });
			for (const row of section.rows) {
				const item = list.createDiv({ cls: 'sprout-map-shortcut-row' });
				item.createSpan({ cls: 'sprout-map-shortcut-desc', text: t(row.label) });
				const keysEl = item.createDiv({ cls: 'sprout-map-shortcut-keys' });
				for (const key of row.keys) {
					keysEl.createEl('kbd', { cls: 'sprout-map-kbd', text: key });
				}
			}
		}
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
