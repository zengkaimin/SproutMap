import { MarkdownView, Notice, Platform, Plugin, TFile, WorkspaceLeaf } from 'obsidian';
import { registerCommands, toggleActiveLeafMindMap } from './commands';
import { t } from './i18n';
import { moveNotePreferences, setNoteAccess } from './map-access';
import { moveReadingPositions } from './view/reading-position';
import { hasOwnStyle, loadSettingsData, setNoteStyle, styleFor } from './map-style';
import { MapStyle, SproutMapSettingTab, SproutMapSettings } from './settings';
import { ICONS, registerSproutIcons } from './ui/icons';
import { editorLinkExtension } from './view/editor-link';
import { SPROUT_VIEW_TYPE, SproutMapView } from './view/sprout-map-view';

export default class SproutMapPlugin extends Plugin {
	settings!: SproutMapSettings;
	private statusBarEl: HTMLElement | null = null;

	async onload(): Promise<void> {
		await this.loadSettings();
		registerSproutIcons();

		this.registerView(SPROUT_VIEW_TYPE, (leaf) => new SproutMapView(leaf, this));

		this.registerHoverLinkSource(SPROUT_VIEW_TYPE, {
			display: 'Sprout Map',
			defaultMod: true,
		});

		if (!Platform.isMobile) {
			this.statusBarEl = this.addStatusBarItem();
			this.statusBarEl.addClass('sprout-map-statusbar-item', 'is-hidden');
			this.registerEvent(
				this.app.workspace.on('active-leaf-change', () => {
					this.syncActiveStatusBar();
				}),
			);
		}

		this.addRibbonIcon(ICONS.logo, t('cmdToggleMindMap'), () => {
			void toggleActiveLeafMindMap(this);
		});

		registerCommands(this);

		// Split view: the map follows the Markdown cursor and highlights the selected topic's line.
		this.registerEditorExtension(editorLinkExtension({
			onEditorCursor: (path, line, lineText) => {
				for (const view of this.mapViewsOf(path)) view.followEditorLine(line, lineText);
			},
			onEditorReloaded: (path) => {
				for (const view of this.mapViewsOf(path)) view.syncLinkedEditor(true);
			},
		}));

		this.registerEvent(
			this.app.workspace.on('file-menu', (menu, file, _source, leaf) => {
				if (!(file instanceof TFile) || file.extension !== 'md') return;
				menu.addItem((item) =>
					item
						.setTitle(t('menuOpenMindMap'))
						.setIcon(ICONS.logo)
						.onClick(() => {
							const targetLeaf =
								leaf && leaf.view instanceof MarkdownView && leaf.view.file?.path === file.path
									? leaf
									: this.app.workspace.getLeaf(false);
							void this.openFileAsMindMap(file, targetLeaf);
						}),
				);
				menu.addItem((item) =>
					item
						.setTitle(t('menuOpenBeside'))
						.setIcon(ICONS.split)
						.onClick(() => {
							const splitLeaf = this.app.workspace.getLeaf('split', 'vertical');
							void this.openFileAsMindMap(file, splitLeaf);
						}),
				);
			}),
		);

		this.registerEvent(
			this.app.workspace.on('editor-menu', (menu, _editor, info) => {
				const file = info.file;
				if (!file) return;
				menu.addItem((item) =>
					item
						.setTitle(t('menuOpenMindMap'))
						.setIcon(ICONS.logo)
						.onClick(() => {
							const mdView = this.app.workspace.getActiveViewOfType(MarkdownView);
							const leaf = mdView?.leaf ?? this.app.workspace.getLeaf(false);
							void this.openFileAsMindMap(file, leaf);
						}),
				);
			}),
		);

		this.registerEvent(
			this.app.vault.on('rename', (file, oldPath) => {
				moveReadingPositions(this.app, oldPath, file.path);
				if (moveNotePreferences(this.settings, oldPath, file.path)) void this.saveSettings();
			}),
		);

		this.registerEvent(
			this.app.vault.on('delete', (file) => {
				moveReadingPositions(this.app, file.path);
				if (moveNotePreferences(this.settings, file.path)) void this.saveSettings();
			}),
		);

		this.addSettingTab(new SproutMapSettingTab(this.app, this));
	}

	mapViewsOf(path: string): SproutMapView[] {
		return this.app.workspace
			.getLeavesOfType(SPROUT_VIEW_TYPE)
			.map((leaf) => leaf.view)
			.filter((view): view is SproutMapView => view instanceof SproutMapView && view.file?.path === path);
	}

	private canLockViews(views: SproutMapView[]): boolean {
		if (views.every(view => view.canLock(views.length > 1))) return true;
		new Notice(t('finishBeforeLock'));
		return false;
	}

	canLockDefault(mobile: boolean): boolean {
		if (mobile !== Platform.isMobile) return true;
		const paths = new Set(this.app.workspace.getLeavesOfType(SPROUT_VIEW_TYPE)
			.map(leaf => leaf.view instanceof SproutMapView ? leaf.view.file?.path : undefined));
		for (const path of paths) {
			if (!path || this.settings.noteAccess[path]?.[mobile ? 'mobile' : 'desktop'] !== undefined) continue;
			if (!this.canLockViews(this.mapViewsOf(path))) return false;
		}
		return true;
	}

	async setReadOnly(path: string, locked: boolean | null): Promise<void> {
		const views = this.mapViewsOf(path);
		const next = locked ?? (Platform.isMobile ? this.settings.readOnlyMobile : this.settings.readOnlyDesktop);
		if (next && !this.canLockViews(views)) return;
		setNoteAccess(this.settings, path, Platform.isMobile, locked);
		for (const view of views) view.refreshAccess();
		try {
			await this.saveSettings();
		} catch {
			new Notice(t('readOnlySaveError'));
		}
	}

	getStyleForFile(path: string | undefined): MapStyle {
		return styleFor(this.settings, path);
	}

	hasOwnStyle(path: string | undefined): boolean {
		return hasOwnStyle(this.settings, path);
	}

	/** Changes how one note's map looks; a null patch returns it to the defaults. */
	async setStyleForFile(path: string | undefined, patch: Partial<MapStyle> | null, persist = true): Promise<void> {
		if (!path) return;
		if (patch) setNoteStyle(this.settings, path, patch);
		else delete this.settings.noteStyles[path];
		for (const view of this.mapViewsOf(path)) view.refreshFromSettings();
		this.syncActiveStatusBar();
		if (persist) await this.saveSettings();
	}

	async openFileAsMindMap(file: TFile, leaf: WorkspaceLeaf): Promise<void> {
		if (leaf.view instanceof MarkdownView && leaf.view.file?.path === file.path) {
			await leaf.view.save();
		}
		await leaf.setViewState({
			type: SPROUT_VIEW_TYPE,
			active: true,
			state: { file: file.path },
		});
		await this.app.workspace.revealLeaf(leaf);
		if (leaf.view instanceof SproutMapView) {
			leaf.view.focusCanvas();
		}
	}

	refreshOpenViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(SPROUT_VIEW_TYPE)) {
			if (leaf.view instanceof SproutMapView) {
				leaf.view.refreshFromSettings();
			}
		}
		this.syncActiveStatusBar();
	}

	syncActiveStatusBar(): void {
		const el = this.statusBarEl;
		if (!el) return;
		const view = this.app.workspace.getActiveViewOfType(SproutMapView);
		if (!view) {
			el.empty();
			el.addClass('is-hidden');
			return;
		}
		el.removeClass('is-hidden');
		view.renderStatusBar(el);
	}

	async loadSettings(): Promise<void> {
		this.settings = loadSettingsData(await this.loadData());
	}

	async saveSettings(): Promise<void> {
		await this.saveData(this.settings);
	}
}
