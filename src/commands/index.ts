import { MarkdownView, Notice, TFile, TFolder } from 'obsidian';
import { t } from '../i18n';
import type SproutMapPlugin from '../main';
import { openShortcutsModal } from '../ui/shortcuts-modal';
import { createStarterMarkdown } from '../view/map-operations';
import { SPROUT_VIEW_TYPE, SproutMapView } from '../view/sprout-map-view';

function uniqueNotePath(plugin: SproutMapPlugin, folder: TFolder | null, base: string): string {
	const dir = folder && folder.path && folder.path !== '/' ? `${folder.path}/` : '';
	let candidate = `${dir}${base}.md`;
	let i = 1;
	while (plugin.app.vault.getAbstractFileByPath(candidate)) {
		candidate = `${dir}${base} ${i}.md`;
		i += 1;
	}
	return candidate;
}

export function registerCommands(plugin: SproutMapPlugin): void {
	plugin.addCommand({
		id: 'toggle-mind-map',
		name: t('cmdToggleMindMap'),
		checkCallback: (checking) => {
			const activeSprout = plugin.app.workspace.getActiveViewOfType(SproutMapView);
			if (activeSprout) {
				if (!checking) void activeSprout.switchToMarkdown();
				return true;
			}
			const activeMd = plugin.app.workspace.getActiveViewOfType(MarkdownView);
			if (activeMd?.file) {
				if (!checking) void plugin.openFileAsMindMap(activeMd.file, activeMd.leaf);
				return true;
			}
			return false;
		},
	});

	plugin.addCommand({
		id: 'open-mind-map-beside',
		name: t('cmdOpenBeside'),
		checkCallback: (checking) => {
			const activeMd = plugin.app.workspace.getActiveViewOfType(MarkdownView);
			if (activeMd?.file) {
				if (!checking) {
					const leaf = plugin.app.workspace.getLeaf('split', 'vertical');
					void plugin.openFileAsMindMap(activeMd.file, leaf);
				}
				return true;
			}
			const activeSprout = plugin.app.workspace.getActiveViewOfType(SproutMapView);
			if (activeSprout?.file) {
				if (!checking) void activeSprout.openMarkdownBeside();
				return true;
			}
			return false;
		},
	});

	plugin.addCommand({
		id: 'create-mind-map',
		name: t('cmdCreateMindMap'),
		callback: async () => {
			const activeFile = plugin.app.workspace.getActiveFile();
			const parent = activeFile?.parent ?? plugin.app.vault.getRoot();
			const path = uniqueNotePath(plugin, parent, t('untitledNote'));
			const basename = path.split('/').pop()?.replace(/\.md$/, '') ?? t('topicPlaceholder');
			const content = createStarterMarkdown(basename);
			const file: TFile = await plugin.app.vault.create(path, content);
			const leaf = plugin.app.workspace.getLeaf(false);
			await plugin.openFileAsMindMap(file, leaf);
		},
	});

	plugin.addCommand({
		id: 'copy-mind-map-markdown',
		name: t('cmdCopyMarkdown'),
		checkCallback: (checking) => {
			const view = plugin.app.workspace.getActiveViewOfType(SproutMapView);
			if (!view) return false;
			if (!checking) void view.copyMarkdown();
			return true;
		},
	});

	plugin.addCommand({
		id: 'copy-mind-map-image',
		name: t('cmdCopyImage'),
		checkCallback: (checking) => {
			const view = plugin.app.workspace.getActiveViewOfType(SproutMapView);
			if (!view) return false;
			if (!checking) void view.copyAsImage();
			return true;
		},
	});

	plugin.addCommand({
		id: 'export-mind-map-png',
		name: t('cmdExportPng'),
		checkCallback: (checking) => {
			const view = plugin.app.workspace.getActiveViewOfType(SproutMapView);
			if (!view) return false;
			if (!checking) void view.exportAsPng();
			return true;
		},
	});

	plugin.addCommand({
		id: 'export-mind-map-svg',
		name: t('cmdExportSvg'),
		checkCallback: (checking) => {
			const view = plugin.app.workspace.getActiveViewOfType(SproutMapView);
			if (!view) return false;
			if (!checking) void view.exportAsSvg();
			return true;
		},
	});

	plugin.addCommand({
		id: 'fit-mind-map',
		name: t('cmdFitView'),
		checkCallback: (checking) => {
			const view = plugin.app.workspace.getActiveViewOfType(SproutMapView);
			if (!view) return false;
			if (!checking) view.fitToView(true);
			return true;
		},
	});

	plugin.addCommand({
		id: 'toggle-read-only',
		name: t('toggleReadOnly'),
		checkCallback: (checking) => {
			const view = plugin.app.workspace.getActiveViewOfType(SproutMapView);
			if (!view?.file) return false;
			if (!checking) view.toggleReadOnly();
			return true;
		},
	});

	plugin.addCommand({
		id: 'toggle-focus-mode',
		name: t('cmdToggleFocus'),
		checkCallback: (checking) => {
			const view = plugin.app.workspace.getActiveViewOfType(SproutMapView);
			if (!view) return false;
			if (!checking) view.toggleFocusMode();
			return true;
		},
	});

	plugin.addCommand({
		id: 'find-in-mind-map',
		name: t('cmdFind'),
		checkCallback: (checking) => {
			const view = plugin.app.workspace.getActiveViewOfType(SproutMapView);
			if (!view) return false;
			if (!checking) view.openSearch();
			return true;
		},
	});

	plugin.addCommand({
		id: 'cycle-mind-map-layout',
		name: t('cmdCycleLayout'),
		checkCallback: (checking) => {
			const view = plugin.app.workspace.getActiveViewOfType(SproutMapView);
			if (!view || view.isReadOnly()) return false;
			if (!checking) void view.cycleLayout();
			return true;
		},
	});

	plugin.addCommand({
		id: 'edit-topic-note',
		name: t('cmdEditNote'),
		checkCallback: (checking) => {
			const view = plugin.app.workspace.getActiveViewOfType(SproutMapView);
			if (!view || view.isReadOnly()) return false;
			if (!checking) view.openNoteForSelected();
			return true;
		},
	});

	plugin.addCommand({
		id: 'switch-to-markdown',
		name: t('cmdSwitchMarkdown'),
		checkCallback: (checking) => {
			const view = plugin.app.workspace.getActiveViewOfType(SproutMapView);
			if (!view) return false;
			if (!checking) void view.switchToMarkdown();
			return true;
		},
	});

	plugin.addCommand({
		id: 'open-keyboard-shortcuts',
		name: t('cmdShortcuts'),
		callback: () => {
			openShortcutsModal(plugin.app);
		},
	});
}

export async function toggleActiveLeafMindMap(plugin: SproutMapPlugin): Promise<void> {
	const activeSprout = plugin.app.workspace.getActiveViewOfType(SproutMapView);
	if (activeSprout) {
		await activeSprout.switchToMarkdown();
		return;
	}
	const activeMd = plugin.app.workspace.getActiveViewOfType(MarkdownView);
	if (activeMd?.file) {
		await plugin.openFileAsMindMap(activeMd.file, activeMd.leaf);
		return;
	}
	const file = plugin.app.workspace.getActiveFile();
	if (file && file.extension === 'md') {
		await plugin.openFileAsMindMap(file, plugin.app.workspace.getLeaf(false));
		return;
	}
	new Notice(t('noticeOpenMdFirst'));
}

export { SPROUT_VIEW_TYPE };
