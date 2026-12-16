import { ButtonComponent, Keymap, MarkdownView, Menu, Notice, Platform, Scope, TFile, TextFileView, WorkspaceLeaf, setIcon } from 'obsidian';
import { t, tCount } from '../i18n';
import { displayText, topicInline, topicImage, type NodeImage, linkAt } from '../model/inline';
import { buildLineIndex, topicAtLine, type LineIndex } from '../model/line-index';
import { linkDefinitions, parseDoc, parseOutline } from '../model/parse';
import { idRemapper } from '../model/remap';
import { findTopics } from '../model/search';
import { serializeDoc, writeList } from '../model/serialize';
import { cloneTree, collectMapTags, descendantTaskStats, taskState, findNode, pathTo, walk } from '../model/tree';
import { MapDoc, MapNode, RootMode } from '../model/types';
import { buildStandaloneSvg, copyPngBlobToClipboard, svgToPngBlob } from '../render/export';
import { deliverExport } from './export-delivery';
import { ensureMathJaxLoaded, isMathJaxReady, resolveObsidianMath } from '../render/math';
import { RenderedMap, renderMindmapInto, updateFocus, updateSelection, updateTask } from '../render/pele-renderer';
import { hasStaleLabelBoxes, labelTextDrift } from '../render/text-check';
import { forgetTextWidths } from 'pele/core';
import { LabelWidths } from '../render/label-widths';
import type SproutMapPlugin from '../main';
import { ALL_LAYOUTS, ALL_NODE_STYLES, ALL_PALETTES, LAYOUT_LABEL_KEYS, LayoutId, MapStyle } from '../settings';
import { ICONS } from '../ui/icons';
import { formatKeys, isAppleKeyboard, withKeys } from '../ui/keys';
import { openShortcutsModal } from '../ui/shortcuts-modal';
import { hasLinkedEditor, showLinkedLine } from './editor-link';
import { TopicEditorOverlay } from './editor-overlay';
import { ImagePreviewPopover } from './image-preview';
import { topicPreviews } from '../model/previews';
import { BlockPreviewModal } from './block-preview-modal';
import { NoteExcerpts } from './note-excerpts';
import { NoteAnchor, NotePopover } from './note-popover';
import {
	NavDirection,
	addChildNode,
	addSiblingNode,
	cycleNodeTask,
	deleteNodeById,
	findSpatialNeighbor,
	moveNodeAmongSiblings,
	pasteSubtree,
	reparentNode,
} from './map-operations';
import { registerMapGestures } from './map-gestures';
import { MapSearchBar } from './map-search';
import { StylePanel } from './style-panel';
import { ViewportController } from './viewport';

export const SPROUT_VIEW_TYPE = 'sprout-map-view';

interface Snapshot {
	root: MapNode;
	mode: RootMode;
	selectedId: string | null;
}

interface DragState {
	nodeId: string;
	previewIndex?: number;
	pointerId: number;
	pointerType: string;
	startX: number;
	startY: number;
	lastX: number;
	lastY: number;
	active: boolean;
	canDrag: boolean;
	editOnRelease: boolean;
	selectAllOnRelease: boolean;
	longPressFired: boolean;
	longPressTimer: number | null;
	dropTargetId: string | null;
	ghostEl: HTMLDivElement | null;
}

export class SproutMapView extends TextFileView {
	private plugin: SproutMapPlugin;
	private doc: MapDoc = parseDoc('');
	private lastSavedText = '';
	private selectedId: string | null = null;
	private collapsedIds = new Set<string>();
	private focusMode = false;
	private activeTag: string | null = null;
	private undoStack: Snapshot[] = [];
	private redoStack: Snapshot[] = [];

	private viewportEl!: HTMLDivElement;
	private stageEl!: HTMLDivElement;
	private headerBarEl!: HTMLDivElement;
	private toolbarEl!: HTMLDivElement;
	private zoomChipEl!: HTMLButtonElement;
	private zoomLabelEl!: HTMLSpanElement;
	private foldBtn!: ButtonComponent;
	private moreBtnEl!: HTMLButtonElement;
	private focusBtnEl!: HTMLButtonElement;
	private styleBtnEl!: HTMLButtonElement;
	private stylePanel!: StylePanel;
	private undoBtnEl!: HTMLButtonElement;
	private shareBtnEl!: HTMLButtonElement;
	private shareFlashTimer: number | null = null;
	private mobileBarEl!: HTMLDivElement;
	private mobileDeleteBtnEl?: HTMLButtonElement;
	private focusBannerEl!: HTMLDivElement;
	private focusBannerLabelEl!: HTMLSpanElement;
	private tagBarEl!: HTMLDivElement;
	private hintEl!: HTMLDivElement;
	private emptyStateEl!: HTMLDivElement;

	private viewport!: ViewportController;
	private editor!: TopicEditorOverlay;
	private notePopover!: NotePopover;
	private imagePreview!: ImagePreviewPopover;
	private excerpts!: NoteExcerpts;
	private blockModal?: BlockPreviewModal;
	private rendered: RenderedMap | null = null;
	private needsFit = true;
	private openingFit: { tx: number; ty: number; scale: number } | null = null;
	private fontFamily: string | null = null;
	private widths = new LabelWidths();
	private textCheckFrame: number | null = null;
	private textFixAttempts = 0;
	private statusOverlap = 0;
	private previewedUrls = new Set<string>();
	private renderPrefix = `sm-${Math.random().toString(36).slice(2, 7)}`;
	private drag: DragState | null = null;
	private lastNodeTap: { id: string; time: number } | null = null;
	private resizeObserver: ResizeObserver | null = null;
	private searchBar: MapSearchBar | null = null;
	private searchHits: string[] = [];
	private searchIndex = -1;
	/** Folded branches the search opened to reach a match; they fold again once it moves on. */
	private searchUnfolded = new Set<string>();
	private lineIndex: LineIndex | null = null;
	/** What the linked Markdown editors were last told, so only real selection changes scroll them. */
	private linkedSent: { id: string | null; line: number | null } | null = null;

	constructor(leaf: WorkspaceLeaf, plugin: SproutMapPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return SPROUT_VIEW_TYPE;
	}

	getDisplayText(): string {
		return this.file ? this.file.basename : 'Sprout Map';
	}

	getIcon(): string {
		return ICONS.logo;
	}

	async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.addClass('sprout-map-container');
		if (Platform.isMobile) this.contentEl.addClass('sm-is-mobile');
		this.applyAppearanceClasses();

		// Phones expose these actions in the native pane menu without crowding the title.
		if (!Platform.isPhone) {
			this.addAction(ICONS.markdown, t('menuSwitchMarkdown'), () => this.switchToMarkdown());
			this.addAction(ICONS.split, t('menuOpenMarkdownBeside'), () => this.openMarkdownBeside());
		}

		// Obsidian binds Mod+F to "Search current file", which does nothing here. A view scope wins
		// over global hotkeys while this map is the active pane.
		this.scope = new Scope(this.app.scope);
		this.scope.register(['Mod'], 'f', () => {
			this.openSearch();
			return false;
		});

		this.headerBarEl = this.contentEl.createDiv({ cls: 'sprout-map-header' });
		this.viewportEl = this.contentEl.createDiv({
			cls: 'sprout-map-viewport',
			attr: { tabindex: '0', role: 'application' },
		});
		const surface = this.viewportEl.createDiv({ cls: 'sprout-map-surface' });
		this.stageEl = surface.createDiv({ cls: 'sprout-map-stage' });
		registerMapGestures(this, this.contentEl, surface);
		this.emptyStateEl = this.viewportEl.createDiv({ cls: 'sprout-map-empty-cta is-hidden' });
		this.buildEmptyCta();

		this.editor = new TopicEditorOverlay(this.viewportEl);
		this.notePopover = new NotePopover(this.viewportEl);
		this.imagePreview = new ImagePreviewPopover(this.viewportEl);
		this.excerpts = new NoteExcerpts(this.app, () => this.file);
		this.registerEvent(this.app.metadataCache.on('changed', file => void this.excerpts.refresh(file)));
		const rebind = () => {
			if (!this.renderedWhileHidden) void this.excerpts.refresh();
		};
		this.registerEvent(this.app.vault.on('delete', rebind));
		this.registerEvent(this.app.vault.on('create', rebind));
		this.registerEvent(this.app.vault.on('rename', rebind));
		this.stylePanel = new StylePanel(this.contentEl, {
			style: () => this.style(),
			hasOwnStyle: () => this.plugin.hasOwnStyle(this.file?.path),
			apply: (patch) => void this.applyStyle(patch),
			onToggle: (open) => {
				this.styleBtnEl?.toggleClass('is-active', open);
				this.styleBtnEl?.setAttribute('aria-expanded', String(open));
				this.updateMobileBarVisibility();
			},
		});
		this.viewport = new ViewportController(this.viewportEl, this.stageEl, (state) => {
			this.updateZoomLabel(state.scale);
			this.syncEditorPosition();
		});

		this.tagBarEl = this.headerBarEl.createDiv({ cls: 'sprout-map-tag-bar is-hidden' });
		this.searchBar = new MapSearchBar(this.headerBarEl, this.tagBarEl, {
			onQuery: (query) => this.runSearch(query),
			onStep: (delta) => this.stepSearch(delta),
			onClose: () => this.closeSearch(),
		});
		this.buildFocusBanner();
		this.buildToolbar();
		this.buildMobileActionBar();
		this.buildHintBar();
		this.bindEvents();

		this.resizeObserver = new ResizeObserver((entries) => {
			this.updateStatusBarClearance();
			const entry = entries.find((item) => item.target === this.viewportEl);
			if (!entry) return;
			this.scheduleTextCheck();
			const refit = (this.needsFit || this.isUntouchedFit()) && !this.editor.isOpen();
			this.viewport.setSize(entry.contentRect, !refit && !this.editor.isOpen());
			if (Platform.isMobile && this.editor.activeNodeId) {
				const node = this.rendered?.nodes.get(this.editor.activeNodeId);
				if (node) this.viewport.centerInUpperHalf(node.svgX, node.svgY);
			}
			if (refit && this.rendered && entry.contentRect.width > 0 && entry.contentRect.height > 0) {
				this.fitInitialView();
			}
		});
		this.resizeObserver.observe(this.viewportEl);
		// Obsidian's desktop status bar floats over the bottom-right of the workspace and its width
		// follows its text, so the bottom hints re-measure whenever it changes size.
		const statusBar = this.contentEl.doc.querySelector<HTMLElement>('.status-bar');
		if (statusBar) this.resizeObserver.observe(statusBar);
		const fontsChanged = () => {
			// A theme or font change alters text metrics, so measure and lay out again.
			this.fontFamily = null;
			this.textFixAttempts = 0;
			this.widths.clear();
			forgetTextWidths();
			if (this.rendered) this.renderMap();
		};
		this.registerEvent(this.app.workspace.on('css-change', fontsChanged));
		const fonts = this.viewportEl.ownerDocument.fonts;
		fonts.addEventListener('loadingdone', fontsChanged);
		this.register(() => fonts.removeEventListener('loadingdone', fontsChanged));

		this.registerEvent(
			this.app.workspace.on('active-leaf-change', (leaf) => {
				if (leaf === this.leaf && !this.editor?.isOpen() && !this.notePopover?.isOpen()) {
					this.focusCanvas();
					this.scheduleTextCheck();
				}
			}),
		);
	}

	onPaneMenu(menu: Menu, source: string): void {
		super.onPaneMenu(menu, source);
		menu.addSeparator();
		this.addMapActions(menu);
	}

	focusCanvas(): void {
		window.requestAnimationFrame(() => {
			if (this.editor?.isOpen() || this.notePopover?.isOpen()) return;
			// The click that activated this pane may have landed in one of its text fields (find).
			const active = this.contentEl.doc.activeElement;
			if (active && this.contentEl.contains(active) && active.matches('input, textarea, [contenteditable="true"]')) return;
			this.viewportEl?.focus({ preventScroll: true });
		});
	}

	/** Lifts bottom-anchored chrome above the part of the status bar that overlaps it. */
	private updateStatusBarClearance(): void {
		if (!this.viewportEl) return;
		const bar = this.contentEl.doc.querySelector<HTMLElement>('.status-bar');
		const bounds = this.viewportEl.getBoundingClientRect();
		const barRect = bar?.isShown() ? bar.getBoundingClientRect() : null;
		const covers = !!barRect && barRect.height > 0 && barRect.top < bounds.bottom && barRect.bottom > bounds.top;
		this.statusOverlap = covers && barRect ? Math.max(0, Math.ceil(bounds.bottom - barRect.top)) : 0;
		for (const el of [this.hintEl, this.emptyStateEl]) {
			if (!el) continue;
			let clear = 0;
			if (covers && barRect) {
				const rect = el.getBoundingClientRect();
				// The hint chip widens on hover, so test the width it opens to.
				const peek = el.querySelector('.sprout-map-hints-track')?.scrollWidth ?? 0;
				// A hidden element has no box yet. Reserve the space so it never appears underneath.
				const overlapsX = rect.width === 0 || (barRect.left < rect.right + peek && barRect.right > rect.left);
				if (overlapsX) clear = Math.max(0, Math.ceil(bounds.bottom - barRect.top));
			}
			el.setCssProps({ '--sm-status-clear': `${clear}px` });
		}
	}

	/** Re-renders once the pane is visible if the drawn labels no longer match their measured boxes. */
	private scheduleTextCheck(): void {
		if (this.textCheckFrame !== null) return;
		this.textCheckFrame = window.requestAnimationFrame(() => {
			this.textCheckFrame = null;
			const svg = this.rendered?.svg;
			if (!svg?.isConnected || !this.viewportEl.isShown() || this.editor.isOpen()) return;
			const drift = labelTextDrift(svg);
			const stale = this.renderedWhileHidden || hasStaleLabelBoxes(this.rendered!.nodes.values());
			if ((drift === null || drift < 0.02) && !stale) {
				this.textFixAttempts = 0;
				return;
			}
			if (this.textFixAttempts >= 2) return;
			this.textFixAttempts++;
			const refit = this.isUntouchedFit();
			this.widths.clear();
			forgetTextWidths();
			this.renderMap();
			if (refit) this.fitInitialView();
		});
	}

	async onClose(): Promise<void> {
		this.blockModal?.close();
		if (this.textCheckFrame !== null) {
			window.cancelAnimationFrame(this.textCheckFrame);
			this.textCheckFrame = null;
		}
		if (this.shareFlashTimer !== null) {
			window.clearTimeout(this.shareFlashTimer);
			this.shareFlashTimer = null;
		}
		this.editor?.commitAndClose();
		this.notePopover?.saveAndClose();
		this.imagePreview?.close(false);
		this.stylePanel?.close(false);
		this.excerpts?.reset();
		this.endDrag(true);
		this.resizeObserver?.disconnect();
		this.resizeObserver = null;
		if (this.file) this.releaseLinkedEditors(this.file.path);
		this.viewport?.destroy();
		this.contentEl.empty();
		this.plugin.syncActiveStatusBar();
	}

	async onUnloadFile(file: TFile): Promise<void> {
		this.widths.clear();
		this.excerpts?.reset();
		this.blockModal?.close();
		this.releaseLinkedEditors(file.path);
		this.linkedSent = null;
		this.searchUnfolded.clear();
		this.closeSearch(false);
		await super.onUnloadFile(file);
	}

	getViewData(): string {
		const serialized = serializeDoc(this.doc);
		this.lastSavedText = serialized.text;
		return serialized.text;
	}

	setViewData(data: string, clear: boolean): void {
		if (!clear && data === this.lastSavedText) {
			return;
		}
		this.blockModal?.close();
		this.editor?.close(false);
		this.notePopover?.close(false);
		this.imagePreview?.close(false);
		this.updateMobileBarVisibility();
		this.lastSavedText = data;
		this.previewedUrls.clear();
		const previous = this.doc;
		this.doc = parseDoc(data);
		this.lineIndex = null;

		if (clear) {
			this.undoStack = [];
			this.redoStack = [];
			this.collapsedIds.clear();
			this.searchUnfolded.clear();
			this.focusMode = false;
			this.activeTag = null;
			this.updateFocusUi();
			// Each note keeps its own palette and topic style.
			this.applyAppearanceClasses();
			this.stylePanel?.refresh();
			this.updateHistoryUi();
			this.selectedId = this.doc.root.id;
			this.needsFit = true;
			this.openingFit = null;
		} else {
			this.carryOverState(previous);
		}

		this.renderMap();
		if (clear && this.app.workspace.getActiveViewOfType(SproutMapView) === this) {
			this.focusCanvas();
		}
	}

	clear(): void {
		this.excerpts?.reset();
		this.blockModal?.close();
		this.editor?.close(false);
		this.notePopover?.close(false);
		this.imagePreview?.close(false);
		this.searchUnfolded.clear();
		this.closeSearch(false);
		this.doc = parseDoc('');
		this.lineIndex = null;
		this.lastSavedText = '';
		this.selectedId = null;
		this.collapsedIds.clear();
		this.focusMode = false;
		this.activeTag = null;
		this.updateFocusUi();
		this.tagBarEl?.empty();
		this.tagBarEl?.addClass('is-hidden');
		this.undoStack = [];
		this.redoStack = [];
		this.updateHistoryUi();
		this.updateMobileBarVisibility();
		this.stageEl?.empty();
		this.rendered = null;
	}

	refreshFromSettings(): void {
		this.fontFamily = null;
		this.applyAppearanceClasses();
		this.stylePanel?.refresh();
		this.hintEl?.toggleClass('is-hidden', !this.plugin.settings.showShortcutHints);
		this.updateStatusBarClearance();
		this.renderMap();
	}

	/** Public actions used by commands and menus. */
	async switchToMarkdown(targetLine?: number): Promise<void> {
		this.editor?.commitAndClose();
		this.notePopover?.saveAndClose();
		await this.save();
		const file = this.file;
		if (!file) return;
		await this.leaf.setViewState({
			type: 'markdown',
			state: { file: file.path },
		});
		if (targetLine !== undefined) {
			const mdView = this.leaf.view;
			if (mdView instanceof MarkdownView) {
				mdView.editor.setCursor({ line: targetLine, ch: 0 });
				mdView.editor.scrollIntoView({ from: { line: targetLine, ch: 0 }, to: { line: targetLine, ch: 0 } }, true);
			}
		}
	}

	async openMarkdownBeside(): Promise<void> {
		this.editor?.commitAndClose();
		this.notePopover?.saveAndClose();
		await this.save();
		const file = this.file;
		if (!file) return;
		const newLeaf = this.app.workspace.getLeaf('split', 'vertical');
		// Editing mode even when new tabs default to Reading: only an editor can follow the map.
		await newLeaf.setViewState({ type: 'markdown', state: { file: file.path, mode: 'source' } });
		const index = this.getLineIndex();
		const line = this.selectedId ? (index.byId.get(this.selectedId) ?? null) : null;
		showLinkedLine(file.path, line, line === null ? null : (index.lines[line] ?? null), true);
		this.linkedSent = { id: this.selectedId, line };
		// Phones open a tab instead of a split; going back to the map would hide it.
		if (Platform.isPhone || newLeaf.parent === this.leaf.parent) {
			this.app.workspace.setActiveLeaf(newLeaf, { focus: true });
			return;
		}
		// Stay on the map so arrow keys keep walking the outline beside it.
		this.app.workspace.setActiveLeaf(this.leaf, { focus: true });
		this.focusCanvas();
	}

	/** True until the user pans, zooms or the view follows a selection after the opening fit. */
	private isUntouchedFit(): boolean {
		const fit = this.openingFit;
		const { tx, ty, scale } = this.viewport;
		return !!fit && fit.tx === tx && fit.ty === ty && fit.scale === scale;
	}

	private fitInitialView(): void {
		if (!this.rendered) return;
		this.needsFit = false;
		this.openingFit = null;
		this.fitToView(false);
		// Opening a wide map at full extent can shrink labels to just a few pixels on a phone.
		// Keep the central topic readable. The explicit Fit action still shows the whole map.
		const root = this.rendered.nodes.get(this.doc.root.id);
		const readableScale = Math.min(1, 12 / this.style().fontSize);
		if (Platform.isMobile && root && this.viewport.scale < readableScale) {
			this.viewport.showAt(readableScale, this.rendered.width, this.rendered.height, {
				x: root.svgX,
				y: root.svgY,
				width: root.width,
				height: root.height,
			});
		}
		const { tx, ty, scale } = this.viewport;
		this.openingFit = { tx, ty, scale };
	}

	fitToView(animate = true): void {
		if (!this.rendered) return;
		this.viewport.fit(this.rendered.width, this.rendered.height, animate);
	}

	expandAll(): void {
		if (this.collapsedIds.size === 0) return;
		this.collapsedIds.clear();
		this.renderMap();
		this.fitToView(true);
	}

	collapseAllBranches(): void {
		this.collapsedIds.clear();
		for (const child of this.doc.root.children) {
			if (child.children.length > 0) this.collapsedIds.add(child.id);
		}
		if (this.selectedId && this.isHiddenByCollapse(this.selectedId)) {
			this.selectedId = this.doc.root.id;
		}
		this.renderMap();
		this.fitToView(true);
	}

	async copyMarkdown(nodeId?: string): Promise<void> {
		let text: string;
		if (nodeId && nodeId !== this.doc.root.id) {
			const target = findNode(this.doc.root, nodeId);
			if (!target) return;
			const lines: string[] = [];
			writeList([target], this.doc.indent, lines);
			text = lines.join(this.doc.eol);
		} else {
			text = serializeDoc(this.doc).text;
		}
		await navigator.clipboard.writeText(text);
		this.flashShareSuccess();
		new Notice(nodeId && nodeId !== this.doc.root.id ? t('noticeBranchCopied') : t('noticeMapCopied'));
	}

	async copyAsImage(): Promise<void> {
		if (!this.rendered) return;
		try {
			const { svg, width, height } = buildStandaloneSvg(
				this.rendered.svg,
				this.contentEl,
				this.style().nodeStyle,
			);
			const blob = await svgToPngBlob(svg, width, height, 2);
			await copyPngBlobToClipboard(blob);
			this.flashShareSuccess();
			new Notice(t('noticeImageCopied'));
		} catch {
			new Notice(t('noticeImageCopyFailed'));
		}
	}

	private flashShareSuccess(): void {
		if (!this.shareBtnEl) return;
		if (this.shareFlashTimer !== null) window.clearTimeout(this.shareFlashTimer);
		this.shareBtnEl.empty();
		setIcon(this.shareBtnEl, ICONS.check);
		this.shareBtnEl.addClass('is-copied');
		this.shareFlashTimer = window.setTimeout(() => {
			this.shareFlashTimer = null;
			if (!this.shareBtnEl?.isConnected) return;
			this.shareBtnEl.removeClass('is-copied');
			this.shareBtnEl.empty();
			setIcon(this.shareBtnEl, ICONS.share);
		}, 1200);
	}

	renderStatusBar(el: HTMLElement): void {
		el.empty();
		let totalNodes = 0;
		walk(this.doc.root, (_n, depth) => {
			if (depth === 0 && this.doc.mode === 'file') return;
			totalNodes += 1;
		});
		const selfTask =
			this.doc.mode === 'item' && this.doc.root.task !== null && taskState(this.doc.root.task) !== 'cancelled'
				? { done: taskState(this.doc.root.task) === 'done' ? 1 : 0, total: 1 }
				: { done: 0, total: 0 };
		const desc = descendantTaskStats(this.doc.root);
		const tasksDone = selfTask.done + desc.done;
		const tasksTotal = selfTask.total + desc.total;

		el.createSpan({ cls: 'sprout-map-status-count', text: tCount(totalNodes, 'statusTopic', 'statusTopics') });
		if (tasksTotal > 0) {
			el.createSpan({ cls: 'sprout-map-status-sep', text: '·' });
			el.createSpan({ cls: 'sprout-map-status-accent', text: `${tasksDone}/${tCount(tasksTotal, 'statusTask', 'statusTasks')}` });
		}
		el.createSpan({ cls: 'sprout-map-status-sep', text: '·' });
		el.createSpan({ text: t(LAYOUT_LABEL_KEYS[this.getCurrentLayout()]) });
	}

	async exportAsPng(): Promise<void> {
		if (!this.rendered) return;
		try {
			const { svg, width, height } = buildStandaloneSvg(
				this.rendered.svg,
				this.contentEl,
				this.style().nodeStyle,
			);
			const blob = await svgToPngBlob(svg, width, height, 2);
			await this.deliver(blob, 'png', t('noticePngExported'));
		} catch {
			new Notice(t('noticeExportFailed'));
		}
	}

	async exportAsSvg(): Promise<void> {
		if (!this.rendered) return;
		try {
			const { svg } = buildStandaloneSvg(
				this.rendered.svg,
				this.contentEl,
				this.style().nodeStyle,
			);
			const blob = new Blob([svg], { type: 'image/svg+xml' });
			await this.deliver(blob, 'svg', t('noticeSvgExported'));
		} catch {
			new Notice(t('noticeExportFailed'));
		}
	}

	/** Desktop downloads; mobile opens the share sheet, or saves into the vault where sharing is unavailable. */
	private async deliver(blob: Blob, ext: 'png' | 'svg', downloadedNotice: string): Promise<void> {
		const name = `${this.file?.basename ?? 'sprout-map'}.${ext}`;
		const result = await deliverExport(this.app, blob, name, this.file?.path ?? '');
		if (result.kind === 'downloaded') {
			new Notice(downloadedNotice);
		} else if (result.kind === 'saved') {
			const { file } = result;
			const notice = new Notice(`${t('noticeSavedTo')} ${file.path}`, 8000);
			notice.messageEl.addClass('sm-clickable-notice');
			notice.messageEl.addEventListener('click', () => {
				void this.app.workspace.getLeaf('tab').openFile(file);
				notice.hide();
			});
		}
	}

	toggleFocusMode(force?: boolean): void {
		const next = force !== undefined ? force : !this.focusMode;
		if (next === this.focusMode) return;
		this.focusMode = next;
		if (next) this.activeTag = null;
		this.refreshFocus();
	}

	toggleTagHighlight(tag: string | null): void {
		const next = tag && this.activeTag?.toLowerCase() === tag.toLowerCase() ? null : tag;
		this.activeTag = next;
		if (next) this.focusMode = false;
		this.refreshFocus();
	}

	private refreshFocus(): void {
		this.updateFocusUi();
		if (this.rendered) updateFocus(this.rendered, this.computeFocusedIds());
		const tag = this.activeTag?.toLowerCase();
		this.tagBarEl.querySelectorAll<HTMLElement>('.sprout-map-tag-pill').forEach(pill => {
			pill.toggleClass('is-active', pill.dataset.tag === tag);
		});
	}

	/** How this note's map looks: its own settings over the plugin defaults. */
	private style(): MapStyle {
		return this.plugin.getStyleForFile(this.file?.path);
	}

	getCurrentLayout(): LayoutId {
		return this.style().layout;
	}

	/** Changes this note's style; a null patch returns it to the defaults. */
	async applyStyle(patch: Partial<MapStyle> | null): Promise<void> {
		const before = this.getCurrentLayout();
		await this.plugin.setStyleForFile(this.file?.path, patch);
		if (this.getCurrentLayout() !== before) this.fitToView(true);
	}

	async setLayout(layout: LayoutId): Promise<void> {
		if (layout === this.getCurrentLayout()) return;
		await this.applyStyle({ layout });
	}

	async cycleLayout(): Promise<void> {
		const current = this.getCurrentLayout();
		const idx = ALL_LAYOUTS.indexOf(current);
		const next = ALL_LAYOUTS[(idx + 1) % ALL_LAYOUTS.length] ?? 'balanced';
		await this.setLayout(next);
		new Notice(t(LAYOUT_LABEL_KEYS[next]));
	}

	openNoteForSelected(): void {
		const id = this.selectedId ?? this.doc.root.id;
		this.openNotePopover(id);
	}

	private applyAppearanceClasses(): void {
		const { palette, nodeStyle } = this.style();
		for (const p of ALL_PALETTES) this.contentEl.toggleClass(`sm-palette-${p}`, p === palette);
		for (const s of ALL_NODE_STYLES) this.contentEl.toggleClass(`sm-style-${s}`, s === nodeStyle);
	}

	private buildFocusBanner(): void {
		this.focusBannerEl = this.headerBarEl.createDiv({ cls: 'sprout-map-focus-banner is-hidden' });
		this.focusBannerLabelEl = this.focusBannerEl.createSpan({ text: t('focusModeLabel') });
		const exitBtn = this.focusBannerEl.createEl('button', {
			cls: 'sprout-map-focus-exit',
			text: t('exitBtn'),
			attr: { type: 'button' },
		});
		exitBtn.addEventListener('click', (evt) => {
			evt.stopPropagation();
			this.focusMode = false;
			this.activeTag = null;
			this.refreshFocus();
			this.viewportEl.focus({ preventScroll: true });
		});
	}

	private updateFocusUi(): void {
		this.focusBtnEl?.toggleClass('is-active', this.focusMode);
		this.focusBtnEl?.setAttribute('aria-pressed', String(this.focusMode));
		const showBanner = this.focusMode || this.activeTag !== null;
		this.focusBannerEl?.toggleClass('is-hidden', !showBanner);
		if (this.focusBannerLabelEl) {
			this.focusBannerLabelEl.setText(
				this.activeTag ? `${t('tagFilterPrefix')}: #${this.activeTag}` : t('focusModeLabel'),
			);
		}
	}

	private buildEmptyCta(): void {
		this.emptyStateEl.empty();
		this.emptyStateEl.createSpan({ text: t('emptyPrompt') });
		const btn = new ButtonComponent(this.emptyStateEl)
			.setCta().setClass('sprout-map-empty-btn').setButtonText(t('emptyAddBtn')).buttonEl;
		btn.addEventListener('pointerdown', (evt) => {
			evt.preventDefault();
			evt.stopPropagation();
		});
		btn.addEventListener('click', (evt) => {
			evt.stopPropagation();
			this.triggerAddChild(this.doc.root.id);
		});
	}

	private buildToolbar(): void {
		this.toolbarEl = this.headerBarEl.createDiv({ cls: 'sprout-map-toolbar' });

		// sm-tool-wide and sm-tool-mid drop out as the pane narrows; openMoreMenu() offers whatever is hidden.
		const makeBtn = (
			icon: string,
			label: string,
			onClick: (evt: MouseEvent) => void,
			extraCls?: string,
		): ButtonComponent => {
			const button = new ButtonComponent(this.toolbarEl)
				.setClass('sprout-map-tool-btn').setIcon(icon).setTooltip(label);
			if (extraCls) button.buttonEl.addClass(...extraCls.split(' '));
			button.onClick((evt) => {
				evt.stopPropagation();
				this.viewportEl.focus({ preventScroll: true });
				onClick(evt);
			});
			return button;
		};
		const separator = () => this.toolbarEl.createDiv({ cls: 'sprout-map-tool-sep sm-tool-wide' });

		makeBtn(ICONS.search, withKeys(t('toolSearch'), ['Mod', 'F']), () => this.openSearch());
		this.undoBtnEl = makeBtn(ICONS.undo, t('toolUndo'), () => this.undo()).buttonEl;
		this.undoBtnEl.disabled = true;

		separator();

		const zoom = new ButtonComponent(this.toolbarEl).setClass('sprout-map-zoom-chip');
		this.zoomChipEl = zoom.buttonEl;
		this.zoomChipEl.addClass('sm-tool-wide');
		this.zoomChipEl.setAttribute('aria-haspopup', 'menu');
		this.zoomLabelEl = this.zoomChipEl.createSpan({ cls: 'sprout-map-zoom-value', text: '100%' });
		this.zoomChipEl.createSpan({ cls: 'sprout-map-chevron' });
		zoom.setTooltip(`${t('toolZoom')} 100%`);
		zoom.onClick((evt) => {
			evt.stopPropagation();
			this.viewportEl.focus({ preventScroll: true });
			this.openZoomMenu();
		});

		this.focusBtnEl = makeBtn(ICONS.focus, withKeys(t('toolFocusMode'), ['Mod', 'Shift', 'F']), () => this.toggleFocusMode(), 'sm-tool-mid').buttonEl;
		this.foldBtn = makeBtn(ICONS.collapse, t('toolCollapseAll'), () => this.toggleAllBranches(), 'sm-tool-mid');
		this.styleBtnEl = makeBtn(ICONS.brush, t('toolStyle'), () => this.stylePanel.toggle(this.styleBtnEl)).buttonEl;
		this.styleBtnEl.setAttribute('aria-haspopup', 'dialog');
		this.styleBtnEl.setAttribute('aria-expanded', 'false');

		separator();

		this.shareBtnEl = makeBtn(ICONS.share, t('toolExport'), () => this.openExportMenu(), 'sm-tool-wide').buttonEl;
		this.shareBtnEl.setAttribute('aria-haspopup', 'menu');
		this.moreBtnEl = makeBtn(ICONS.more, t('toolMapActions'), () => this.openMoreMenu()).buttonEl;
		this.moreBtnEl.setAttribute('aria-haspopup', 'menu');
		this.updateFoldUi();
	}

	private hasCollapsedBranch(): boolean {
		if (this.collapsedIds.size === 0) return false;
		let found = false;
		walk(this.doc.root, (n) => {
			if (!found && n.children.length > 0 && this.collapsedIds.has(n.id)) found = true;
		});
		return found;
	}

	toggleAllBranches(): void {
		if (this.hasCollapsedBranch()) this.expandAll();
		else this.collapseAllBranches();
	}

	/** One button folds the map or unfolds it, whichever is possible now. */
	private updateFoldUi(): void {
		const el = this.foldBtn?.buttonEl;
		if (!el) return;
		const expand = this.hasCollapsedBranch();
		const state = expand ? 'expand' : 'collapse';
		if (el.dataset.fold !== state) {
			const swapped = el.dataset.fold !== undefined;
			el.dataset.fold = state;
			this.foldBtn.setIcon(expand ? ICONS.expand : ICONS.collapse);
			const icon = el.querySelector('svg');
			if (swapped && icon && !el.win.matchMedia('(prefers-reduced-motion: reduce)').matches) {
				icon.animate(
					[{ opacity: 0, transform: 'scale(0.6)' }, { opacity: 1, transform: 'scale(1)' }],
					{ duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
				);
			}
		}
		this.foldBtn.setTooltip(t(expand ? 'toolExpandAll' : 'toolCollapseAll'));
		el.disabled = !expand && !this.doc.root.children.some((c) => c.children.length > 0);
	}

	private showMenuBelow(menu: Menu, anchor: HTMLElement): void {
		const rect = anchor.getBoundingClientRect();
		const openLeft = rect.left + rect.width / 2 > anchor.win.innerWidth / 2;
		menu.showAtPosition({ x: openLeft ? rect.right : rect.left, y: rect.bottom + 4, left: openLeft }, anchor.doc);
	}

	private openZoomMenu(): void {
		const menu = new Menu();
		this.addZoomItems(menu);
		this.showMenuBelow(menu, this.zoomChipEl);
	}

	private openMoreMenu(): void {
		const menu = new Menu();
		const hidden = (el: HTMLElement | undefined) => !!el && !el.isShown();
		const sections: ((m: Menu) => void)[] = [];
		if (hidden(this.zoomChipEl)) sections.push((m) => this.addZoomItems(m));
		if (hidden(this.foldBtn?.buttonEl)) {
			sections.push((m) => {
				this.addFocusItem(m);
				this.addFoldItem(m);
			});
		}
		if (hidden(this.shareBtnEl)) sections.push((m) => this.addExportItems(m));
		sections.push((m) => this.addMarkdownItems(m));
		sections.push((m) => this.addHelpItems(m, !Platform.isMobile));
		sections.forEach((add, i) => {
			if (i > 0) menu.addSeparator();
			add(menu);
		});
		this.showMenuBelow(menu, this.moreBtnEl);
	}
	private buildMobileActionBar(): void {
		this.mobileBarEl = this.contentEl.createDiv({ cls: 'sprout-map-mobile-bar' });

		const addActionBtn = (icon: string, label: string, onClick: (evt: MouseEvent) => void): HTMLButtonElement => {
			const button = new ButtonComponent(this.mobileBarEl).setClass('sprout-map-mobile-btn');
			const btn = button.buttonEl;
			btn.setAttribute('aria-label', label);
			const iconEl = btn.createSpan({ cls: 'sprout-map-mobile-btn-icon' });
			setIcon(iconEl, icon);
			btn.createSpan({ cls: 'sprout-map-mobile-btn-label', text: label });
			btn.addEventListener('pointerdown', (evt) => {
				evt.preventDefault();
				evt.stopPropagation();
			});
			button.onClick((evt) => {
				evt.stopPropagation();
				onClick(evt);
			});
			return btn;
		};

		addActionBtn(ICONS.edit, t('mobileEdit'), () => {
			const id = this.selectedId ?? this.doc.root.id;
			this.openInlineEditor(id, false);
		});
		addActionBtn(ICONS.child, t('mobileChild'), () => {
			const id = this.selectedId ?? this.doc.root.id;
			this.triggerAddChild(id);
		});
		addActionBtn(ICONS.plus, t('mobileSibling'), () => {
			const id = this.selectedId ?? this.doc.root.id;
			this.triggerAddSibling(id, false);
		});
		addActionBtn(ICONS.task, t('mobileTask'), () => {
			const id = this.selectedId ?? this.doc.root.id;
			this.toggleTask(id, false);
		}).addClass('sm-secondary-action');
		addActionBtn(ICONS.note, t('mobileNote'), () => {
			const id = this.selectedId ?? this.doc.root.id;
			this.openNotePopover(id);
		}).addClass('sm-secondary-action');
		this.mobileDeleteBtnEl = addActionBtn(ICONS.trash, t('mobileDelete'), () => {
			if (this.selectedId) this.deleteNode(this.selectedId);
		});
		this.updateMobileDeleteState();
		addActionBtn(ICONS.more, t('mobileMore'), (evt) => {
			const id = this.selectedId ?? this.doc.root.id;
			this.openContextMenu(evt, id);
		});
	}


	/** Set when the last render measured boxes while the pane was hidden; re-render on show. */
	private renderedWhileHidden = false;

	private updateHistoryUi(): void {
		if (this.undoBtnEl) {
			this.undoBtnEl.disabled = this.undoStack.length === 0;
		}
	}

	/** The central topic cannot be deleted. */
	private updateMobileDeleteState(): void {
		if (!this.mobileDeleteBtnEl) return;
		this.mobileDeleteBtnEl.disabled = !this.selectedId || this.selectedId === this.doc.root.id;
	}

	private updateMobileBarVisibility(): void {
		if (!this.mobileBarEl) return;
		const busy = this.editor.isOpen() || this.notePopover.isOpen() || this.imagePreview.isOpen() || this.stylePanel.isOpen();
		this.mobileBarEl.toggleClass('is-hidden', busy);
		this.contentEl.toggleClass('sm-overlay-open', busy);
		this.updateStatusBarClearance();
	}


	private openExportMenu(): void {
		const menu = new Menu();
		this.addExportItems(menu);
		this.showMenuBelow(menu, this.shareBtnEl);
	}

	private buildHintBar(): void {
		this.hintEl = this.contentEl.createDiv({ cls: 'sprout-map-hints' });
		this.hintEl.toggleClass('is-hidden', !this.plugin.settings.showShortcutHints);

		const trigger = this.hintEl.createEl('button', {
			cls: 'sprout-map-hints-trigger',
			attr: { type: 'button', 'aria-haspopup': 'dialog' },
		});
		trigger.createEl('kbd', { cls: 'sprout-map-kbd', text: '?' });
		trigger.createSpan({ text: t('hintsLabel') });
		trigger.addEventListener('pointerdown', (evt) => evt.stopPropagation());
		trigger.addEventListener('click', (evt) => {
			evt.stopPropagation();
			openShortcutsModal(this.app);
		});

		// The full list stays one click away in the modal; this peek repeats its most used keys.
		const track = this.hintEl
			.createDiv({ cls: 'sprout-map-hints-peek', attr: { 'aria-hidden': 'true' } })
			.createDiv({ cls: 'sprout-map-hints-track' });
		const hints: [string, string][] = [
			['Tab', t('hintChild')],
			['Enter', t('hintSibling')],
			[isAppleKeyboard() ? '⌫' : 'Del', t('hintDelete')],
			[formatKeys(['Mod', 'Enter']), t('hintTask')],
			[formatKeys(['Mod', 'Shift', 'N']), t('hintNote')],
			[formatKeys(['Mod', 'Shift', 'F']), t('hintFocus')],
		];
		for (const [key, label] of hints) {
			const item = track.createSpan({ cls: 'sprout-map-hint-item' });
			item.createEl('kbd', { cls: 'sprout-map-kbd', text: key });
			item.createSpan({ text: label });
		}
	}
	private bindEvents(): void {
		const win = this.viewportEl.win;
		// Wheel: smooth pan & pinch/Cmd-zoom.
		this.registerDomEvent(
			this.viewportEl,
			'wheel',
			(evt: WheelEvent) => {
				if (
					this.editor.isOpen() ||
					this.notePopover.containsTarget(evt.targetNode) ||
					this.imagePreview.containsTarget(evt.targetNode)
				) {
					return;
				}
				this.viewport.handleWheel(evt);
			},
			{ passive: false },
		);

		// Pointer down: handle quick actions, task toggle, link click, node drag, or canvas pan.
		this.registerDomEvent(this.viewportEl, 'pointerdown', (evt: PointerEvent) => {
			const rawTarget = evt.targetNode;
			let target = rawTarget?.instanceOf(Element) ? rawTarget : rawTarget?.parentElement;
			if (evt.pointerType === 'touch') {
				// Chromium retargets a finger-sized contact to a nearby control (e.g. + instead of the
				// collapse badge right above it). Trust the control under the contact centre instead.
				const exact = this.viewportEl.ownerDocument.elementFromPoint(evt.clientX, evt.clientY);
				if (exact && this.viewportEl.contains(exact) && exact.closest('[data-action]')) target = exact;
			}
			if (!target) return;
			if (this.emptyStateEl.contains(target)) return;

			if (evt.pointerType === 'touch' && target.closest('.sprout-map-surface')) {
				evt.stopPropagation();
				// Keep the stream alive if selection or editing replaces the original SVG target.
				try {
					this.viewportEl.setPointerCapture(evt.pointerId);
				} catch {
					// The browser may have already cancelled this pointer.
				}
				// A second finger may land on a node or action. Pinching takes priority over tapping it.
				if (this.viewport.hasPointers) {
					this.viewport.startPan(evt);
					return;
				}
			}
			if (evt.pointerType === 'touch' && this.drag?.pointerType === 'touch' && this.drag.pointerId !== evt.pointerId) {
				const first = this.drag;
				this.endDrag(true);
				this.viewport.handoffPinch(first.pointerId, first.lastX, first.lastY, evt);
				return;
			}

			// Image preview popover: clicking outside closes cleanly and lets the click continue.
			if (this.imagePreview.isOpen()) {
				if (this.imagePreview.containsTarget(target)) return;
				this.imagePreview.close(false);
			}

			// Let the note popover handle clicks inside itself; clicking outside saves & closes cleanly.
			if (this.notePopover.isOpen()) {
				if (this.notePopover.containsTarget(target)) return;
				const pendingNoteId = target.closest('[data-action="edit-note"]')?.getAttribute('data-id') ?? null;
				const pendingNodeId = target.closest('g.pele-node')?.getAttribute('data-id') ?? null;
				this.notePopover.saveAndClose();
				if (evt.button !== 0) return;
				evt.preventDefault();
				if (pendingNoteId) {
					evt.stopPropagation();
					this.openNotePopover(pendingNoteId);
					return;
				}
				if (pendingNodeId) {
					evt.stopPropagation();
					this.selectNode(pendingNodeId, false);
					this.lastNodeTap = { id: pendingNodeId, time: performance.now() };
					return;
				}
				this.viewportEl.focus({ preventScroll: true });
				this.viewport.startPan(evt);
				return;
			}

			// Let the inline editor handle clicks inside itself normally.
			if (this.editor.isOpen()) {
				if (this.editor.containsTarget(target)) return;
				// Capture clicked element info before committing (commit may re-render the SVG).
				const pendingAddId = target.closest('[data-action="add-child"]')?.getAttribute('data-id') ?? null;
				const pendingCollapseId = target.closest('[data-action="toggle-collapse"]')?.getAttribute('data-id') ?? null;
				const pendingNodeId = target.closest('g.pele-node')?.getAttribute('data-id') ?? null;
				this.editor.commitAndClose();
				if (evt.button !== 0) return;
				evt.preventDefault();
				if (pendingAddId) {
					evt.stopPropagation();
					this.triggerAddChild(pendingAddId);
					return;
				}
				if (pendingCollapseId) {
					evt.stopPropagation();
					this.toggleCollapse(pendingCollapseId);
					return;
				}
				if (pendingNodeId) {
					evt.stopPropagation();
					this.selectNode(pendingNodeId, false);
					this.lastNodeTap = { id: pendingNodeId, time: performance.now() };
					return;
				}
				this.viewportEl.focus({ preventScroll: true });
				this.viewport.startPan(evt);
				return;
			}

			this.viewportEl.focus({ preventScroll: true });

			// Middle button always pans.
			if (evt.button === 1) {
				evt.preventDefault();
				this.viewport.startPan(evt);
				return;
			}
			if (evt.button !== 0) return;

			// Quick '+' add child button.
			const addBtn = target.closest('[data-action="add-child"]');
			if (addBtn) {
				evt.preventDefault();
				evt.stopPropagation();
				const id = addBtn.getAttribute('data-id');
				if (id) this.triggerAddChild(id);
				return;
			}

			// Note indicator badge.
			const noteBtn = target.closest('[data-action="edit-note"]');
			if (noteBtn) {
				evt.preventDefault();
				evt.stopPropagation();
				const id = noteBtn.getAttribute('data-id');
				if (id) {
					this.selectNode(id, false);
					this.openNotePopover(id, noteBtn.hasAttribute('data-tail'));
				}
				return;
			}

			// Visual tag dot toggles Tag Highlight Mode.
			const tagDot = target.closest('[data-action="highlight-tag"]');
			if (tagDot) {
				evt.preventDefault();
				evt.stopPropagation();
				const tag = tagDot.getAttribute('data-tag');
				if (tag) this.toggleTagHighlight(tag);
				return;
			}

			// Clicking an image icon opens the floating image preview.
			const imgIcon = target.closest('svg.pele-icon[data-icon="image"], [data-action="preview-image"]');
			if (imgIcon) {
				const nodeEl = imgIcon.closest('g.pele-node');
				const id = nodeEl?.getAttribute('data-id');
				if (id) {
					evt.preventDefault();
					evt.stopPropagation();
					this.selectNode(id, false);
					this.openImagePreview(id);
					return;
				}
			}

			// Collapse / expand badge.
			const collapseBtn = target.closest('[data-action="toggle-collapse"]');
			if (collapseBtn) {
				evt.preventDefault();
				evt.stopPropagation();
				const id = collapseBtn.getAttribute('data-id');
				if (id) this.toggleCollapse(id);
				return;
			}

			// Clicking a task icon toggles [ ] <-> [x] directly.
			const taskIcon = target.closest('svg.pele-icon[data-icon^="task-"]');
			if (taskIcon) {
				const nodeEl = taskIcon.closest('g.pele-node');
				const id = nodeEl?.getAttribute('data-id');
				if (id) {
					evt.preventDefault();
					evt.stopPropagation();
					this.selectNode(id, false);
					this.toggleTask(id, true);
					return;
				}
			}

			const nodeEl = target.closest('g.pele-node');
			if (nodeEl) {
				const id = nodeEl.getAttribute('data-id');
				if (!id) return;
				evt.preventDefault();
				evt.stopPropagation();

				// Cmd/Ctrl + Click follows internal wikilinks or external URLs.
				if (evt.metaKey || evt.ctrlKey) {
					const node = findNode(this.doc.root, id);
					if (node && this.openNodeLink(node, evt)) return;
				}

				const alreadySelected = this.selectedId === id;
				if (evt.pointerType !== 'touch') this.selectNode(id, false);
				let longPressTimer: number | null = null;
				if (evt.pointerType === 'touch') {
					const cx = evt.clientX;
					const cy = evt.clientY;
					longPressTimer = window.setTimeout(() => {
						if (!this.drag || this.drag.nodeId !== id || this.drag.active) return;
						this.drag.longPressFired = true;
						this.drag.longPressTimer = null;
						this.selectNode(id, false);
						this.openContextMenuAt(cx, cy, id);
					}, 460);
				}
				this.drag = {
					nodeId: id,
					previewIndex: this.previewIndex(target),
					pointerId: evt.pointerId,
					pointerType: evt.pointerType,
					startX: evt.clientX,
					startY: evt.clientY,
					lastX: evt.clientX,
					lastY: evt.clientY,
					active: false,
					canDrag: id !== this.doc.root.id && (evt.pointerType !== 'touch' || alreadySelected),
					editOnRelease: alreadySelected,
					selectAllOnRelease: evt.detail >= 2,
					longPressFired: false,
					longPressTimer,
					dropTargetId: null,
					ghostEl: null,
				};
				return;
			}

			// Background drag -> pan canvas.
			this.lastNodeTap = null;
			this.viewport.startPan(evt);
		});

		const trackPointer = (evt: PointerEvent) => {
			if (this.drag?.pointerId === evt.pointerId) {
				if (evt.type === 'pointermove') this.handleDragMove(evt);
				else this.endDrag(evt.type !== 'pointerup');
			} else if (evt.type === 'pointermove') {
				this.viewport.movePan(evt);
			} else {
				this.viewport.endPan(evt);
			}
		};
		for (const type of ['pointermove', 'pointerup', 'pointercancel'] as const) {
			this.registerDomEvent(this.viewportEl, type, (evt) => {
				if (evt.pointerType !== 'touch') return;
				evt.stopPropagation();
				trackPointer(evt);
			});
			this.registerDomEvent(win, type, trackPointer);
		}
		this.registerDomEvent(this.viewportEl, 'lostpointercapture', (evt) => {
			if (evt.target === this.viewportEl) trackPointer(evt);
		});
		this.registerDomEvent(win, 'blur', () => {
			this.endDrag(true);
			this.viewport.resetPointers();
		});

		// Double-click: edit topic on node (using live hit-testing across SVG re-renders), or fit to view on empty canvas.
		this.registerDomEvent(this.viewportEl, 'dblclick', (evt: MouseEvent) => {
			if (this.editor.isOpen() || this.notePopover.isOpen()) return;
			const liveTarget =
				this.viewportEl.ownerDocument.elementFromPoint(evt.clientX, evt.clientY) ??
				(evt.targetNode?.instanceOf(Element) ? evt.targetNode : null);
			if (!liveTarget) return;
			if (liveTarget.closest('[data-action]')) return;
			const nodeEl = liveTarget.closest('g.pele-node');
			if (nodeEl) {
				const id = nodeEl.getAttribute('data-id');
				if (id) {
					evt.preventDefault();
					evt.stopPropagation();
					this.selectNode(id, false);
					this.openInlineEditor(id, false, { selectAll: true });
				}
				return;
			}
			this.fitToView(true);
		});

		// Context menu (native Obsidian Menu).
		this.registerDomEvent(this.viewportEl, 'contextmenu', (evt: MouseEvent) => {
			if (this.editor.containsTarget(evt.targetNode) || this.notePopover.containsTarget(evt.targetNode)) return;
			evt.preventDefault();
			if (this.drag?.pointerType === 'touch') return;
			const target = evt.target as Element | null;
			const nodeEl = target?.closest('g.pele-node');
			const nodeId = nodeEl?.getAttribute('data-id') ?? null;
			if (nodeId) this.selectNode(nodeId, false);
			this.openContextMenu(evt, nodeId);
		});

		// Native Obsidian hover preview for wikilinks inside topics.
		this.registerDomEvent(this.viewportEl, 'mouseover', (evt: MouseEvent) => {
			const target = evt.target as Element | null;
			if (target?.closest('.sm-preview')) return;
			const nodeEl = target?.closest('g.pele-node.sm-has-link');
			if (!nodeEl || !this.file) return;
			const id = nodeEl.getAttribute('data-id');
			if (!id) return;
			const node = findNode(this.doc.root, id);
			const link = node ? this.eventLink(node, evt) : null;
			if (!link?.linktext) return;
			this.app.workspace.trigger('hover-link', {
				event: evt,
				source: SPROUT_VIEW_TYPE,
				hoverParent: this,
				targetEl: target?.closest('[data-sm-link]') ?? nodeEl,
				linktext: link.linktext,
				sourcePath: this.file.path,
			});
		});

		// MindNode keyboard navigation & editing shortcuts (both directly on viewportEl and when this leaf is active).
		this.registerDomEvent(this.viewportEl, 'keydown', (evt: KeyboardEvent) => {
			if (this.editor.isOpen() || this.notePopover.isOpen() || evt.targetNode?.instanceOf(HTMLButtonElement)) return;
			const target = evt.targetNode;
			if (target?.instanceOf(Element) && (evt.key === 'Enter' || evt.key === ' ')) {
				const index = this.previewIndex(target);
				const id = target.closest('g.pele-node')?.getAttribute('data-id');
				if (id && index !== undefined) {
					evt.preventDefault();
					evt.stopPropagation();
					this.openBlockPreview(id, index);
					return;
				}
			}
			this.handleKeydown(evt);
		});

		this.registerDomEvent(win, 'keydown', (evt: KeyboardEvent) => {
			if (evt.defaultPrevented) return;
			if (this.editor.isOpen() || this.notePopover.isOpen()) return;
			if (this.app.workspace.getActiveViewOfType(SproutMapView) !== this) return;
			if (this.viewportEl.contains(evt.targetNode)) return;
			if (this.contentEl.ownerDocument.querySelector('.modal-container, .menu, .prompt')) return;

			const activeEl = this.containerEl.ownerDocument.activeElement;
			if (
				activeEl?.instanceOf(HTMLInputElement) ||
				activeEl?.instanceOf(HTMLTextAreaElement) ||
				(activeEl?.instanceOf(HTMLElement) &&
					(activeEl.isContentEditable ||
						activeEl.closest('button, .clickable-icon, .modal-container, .prompt, .menu, .suggestion-container') !== null))
			) {
				return;
			}
			this.viewportEl.focus({ preventScroll: true });
			this.handleKeydown(evt);
		});
	}

	private handleKeydown(evt: KeyboardEvent): void {
		const mod = evt.metaKey || evt.ctrlKey;
		const key = evt.key;
		const validSelected =
			this.selectedId && findNode(this.doc.root, this.selectedId) ? this.selectedId : this.doc.root.id;
		this.selectedId = validSelected;
		const currentId = validSelected;

		// Escape closes image preview, Tag Highlight Mode, or Focus Mode.
		if (key === 'Escape' && !mod) {
			if (this.imagePreview.isOpen()) {
				evt.preventDefault();
				this.imagePreview.close(true);
				return;
			}
			if (this.searchBar?.isOpen()) {
				evt.preventDefault();
				this.closeSearch();
				return;
			}
			if (this.activeTag !== null) {
				evt.preventDefault();
				this.toggleTagHighlight(null);
				return;
			}
			if (this.focusMode) {
				evt.preventDefault();
				this.toggleFocusMode(false);
				return;
			}
		}

		if (mod && !evt.shiftKey && !evt.altKey && key.toLowerCase() === 'f') {
			evt.preventDefault();
			this.openSearch();
			return;
		}

		// Focus Mode (Cmd/Ctrl + Shift + F).
		if (mod && evt.shiftKey && key.toLowerCase() === 'f') {
			evt.preventDefault();
			this.toggleFocusMode();
			return;
		}

		// Topic Note Popover (Cmd/Ctrl + Shift + N or Alt + Enter).
		if ((mod && evt.shiftKey && key.toLowerCase() === 'n') || (evt.altKey && !mod && key === 'Enter')) {
			evt.preventDefault();
			this.openNotePopover(currentId);
			return;
		}

		// Undo / Redo.
		if (mod && key.toLowerCase() === 'z') {
			evt.preventDefault();
			if (evt.shiftKey) this.redo();
			else this.undo();
			return;
		}
		if (mod && key.toLowerCase() === 'y') {
			evt.preventDefault();
			this.redo();
			return;
		}

		// Zoom shortcuts.
		if (mod && key === '0') {
			evt.preventDefault();
			this.fitToView(true);
			return;
		}
		if (mod && (key === '=' || key === '+')) {
			evt.preventDefault();
			this.viewport.zoomBy(1.18, true);
			return;
		}
		if (mod && key === '-') {
			evt.preventDefault();
			this.viewport.zoomBy(0.84, true);
			return;
		}

		// Copy / Cut / Paste as Markdown.
		if (mod && key.toLowerCase() === 'c') {
			evt.preventDefault();
			void this.copyMarkdown(currentId);
			return;
		}
		if (mod && key.toLowerCase() === 'x') {
			evt.preventDefault();
			if (currentId !== this.doc.root.id) {
				void this.copyMarkdown(currentId);
				this.deleteSelected();
			}
			return;
		}
		if (mod && key.toLowerCase() === 'v') {
			evt.preventDefault();
			void this.pasteFromClipboard(currentId);
			return;
		}

		// Fold / Unfold.
		if ((mod && key === '.') || (!mod && key === '/')) {
			evt.preventDefault();
			this.toggleCollapse(currentId);
			return;
		}

		// Toggle task checkbox.
		if (mod && key === 'Enter') {
			evt.preventDefault();
			this.toggleTask(currentId, false);
			return;
		}

		// Spatial navigation or Alt+Arrow reordering.
		const arrowMap: Record<string, NavDirection> = {
			ArrowUp: 'up',
			ArrowDown: 'down',
			ArrowLeft: 'left',
			ArrowRight: 'right',
		};
		const dir = arrowMap[key];
		if (dir) {
			evt.preventDefault();
			if (evt.altKey && (dir === 'up' || dir === 'down')) {
				this.reorderNode(currentId, dir === 'up' ? -1 : 1);
				return;
			}
			if (this.rendered) {
				const next = findSpatialNeighbor(
					this.doc,
					this.rendered.nodes,
					currentId,
					dir,
					this.collapsedIds,
					this.getCurrentLayout(),
				);
				if (next) this.selectNode(next, true);
			}
			return;
		}

		// Add child (Tab) / sibling (Enter).
		if (key === 'Tab' && !mod) {
			evt.preventDefault();
			this.triggerAddChild(currentId);
			return;
		}
		if (key === 'Enter' && !mod) {
			evt.preventDefault();
			this.triggerAddSibling(currentId, evt.shiftKey);
			return;
		}

		// Edit selected topic (Space, F2, or Cmd/Ctrl + E).
		if (((key === ' ' || key === 'F2') && !mod) || (mod && !evt.shiftKey && key.toLowerCase() === 'e')) {
			evt.preventDefault();
			this.openInlineEditor(currentId, false, { selectAll: key === 'F2' || mod });
			return;
		}

		// '?' opens the Keyboard Shortcuts Cheat Sheet Modal (same family UX as CSV Deck).
		if (!mod && !evt.altKey && key === '?') {
			evt.preventDefault();
			openShortcutsModal(this.app);
			return;
		}

		// Delete selected topic.
		if ((key === 'Backspace' || key === 'Delete') && !mod) {
			evt.preventDefault();
			this.deleteSelected();
			return;
		}

		// MindNode-style direct type-to-edit (printable character or CJK IME start).
		if (!mod && !evt.altKey) {
			if (key === 'Process' || evt.isComposing) {
				this.openInlineEditor(currentId, false, { seedText: '', selectAll: false });
				return;
			}
			if (key.length === 1 && key !== ' ' && key !== '/') {
				evt.preventDefault();
				this.openInlineEditor(currentId, false, { seedText: key, selectAll: false });
			}
		}
	}

	private renderMap(): void {
		if (!this.stageEl) return;
		this.lineIndex = null;
		// Avoid forcing a style flush between closing the editor and replacing the SVG.
		this.fontFamily ??= getComputedStyle(this.viewportEl).fontFamily || 'sans-serif';

		let needsMath = false;
		walk(this.doc.root, (n) => {
			if (!needsMath && n.text.includes('$') && topicInline(n, this.doc.references).tokens.some(t => t.kind === 'math')) needsMath = true;
		});
		if (needsMath && !isMathJaxReady()) {
			void ensureMathJaxLoaded().then((loaded) => {
				if (loaded && this.stageEl?.isConnected) {
					this.renderMap();
				}
			});
		}

		const style = this.style();
		this.renderedWhileHidden = !this.viewportEl.isShown();
		this.excerpts.beginRender();
		this.rendered = renderMindmapInto(this.stageEl, {
			doc: this.doc,
			fileTitle: this.file?.basename ?? t('untitledNote'),
			selectedId: this.selectedId,
			collapsedIds: this.collapsedIds,
			focusedIds: this.computeFocusedIds(),
			layout: style.layout,
			nodeStyle: style.nodeStyle,
			branchStyle: style.branchStyle,
			branchShape: style.branchShape,
			spacing: style.spacing,
			imageSource: (img) => this.imageSource(img),
			queueExcerpt: this.excerpts.queue,
			math: needsMath ? resolveObsidianMath : undefined,
			fontFamily: this.fontFamily,
			widths: this.widths,
			fontSize: style.fontSize,
			maxNodeWidth: style.maxNodeWidth,
			idPrefix: this.renderPrefix,
		});

		if (!this.renderedWhileHidden) void this.excerpts.refresh();
		this.renderTagBar();
		this.updateFoldUi();
		this.updateMobileDeleteState();
		this.refreshSearch();
		this.syncLinkedEditor();
		this.plugin.syncActiveStatusBar();

		const isEmpty = this.doc.mode === 'file' && this.doc.root.children.length === 0 && !this.stageEl.querySelector('.sm-preview');
		const wasHidden = this.emptyStateEl.hasClass('is-hidden');
		this.emptyStateEl.toggleClass('is-hidden', !isEmpty);
		if (wasHidden && isEmpty) this.updateStatusBarClearance();

		const editingId = this.editor.activeNodeId;
		if (editingId) {
			this.rendered.nodes.get(editingId)?.el.classList.add('sm-editing');
		}

		if (this.needsFit) {
			const rect = this.viewportEl.getBoundingClientRect();
			if (rect.width > 0 && rect.height > 0) {
				this.fitInitialView();
			}
		}
		this.scheduleTextCheck();
	}

	private renderTagBar(): void {
		if (!this.tagBarEl) return;
		const tags = collectMapTags(this.doc.root, this.doc.references);
		if (
			this.activeTag &&
			!tags.some((item) => item.tag.toLowerCase() === this.activeTag?.toLowerCase())
		) {
			this.activeTag = null;
			this.updateFocusUi();
		}

		this.tagBarEl.empty();
		if (tags.length === 0) {
			this.tagBarEl.addClass('is-hidden');
			return;
		}
		this.tagBarEl.removeClass('is-hidden');

		for (const item of tags) {
			const isActive = this.activeTag?.toLowerCase() === item.tag.toLowerCase();
			const pill = this.tagBarEl.createEl('button', {
				cls: isActive ? 'sprout-map-tag-pill is-active' : 'sprout-map-tag-pill',
				attr: { type: 'button', 'data-tag': item.tag.toLowerCase() },
			});
			pill.setCssProps({ '--sm-tag-color': `var(--pele-series-${item.colorIndex + 1})` });
			pill.createSpan({ cls: 'sprout-map-tag-dot' });
			pill.createSpan({ cls: 'sprout-map-tag-name', text: `#${item.tag}` });
			if (item.count > 1) {
				pill.createSpan({ cls: 'sprout-map-tag-count', text: String(item.count) });
			}
			pill.addEventListener('click', (evt) => {
				evt.stopPropagation();
				this.toggleTagHighlight(item.tag);
				this.viewportEl.focus({ preventScroll: true });
			});
		}
	}

	private computeFocusedIds(): Set<string> | null {
		// Tag Highlight Mode: spotlight every node with the active tag + paths back to root.
		if (this.activeTag) {
			const want = this.activeTag.toLowerCase();
			const ids = new Set<string>();
			const visit = (node: MapNode): boolean => {
				let hit = node.text.includes('#') && topicInline(node, this.doc.references).tags.some(tag => tag.toLowerCase() === want);
				for (const child of node.children) if (visit(child)) hit = true;
				if (hit) ids.add(node.id);
				return hit;
			};
			visit(this.doc.root);
			if (ids.size === 0) return null;
			return ids;
		}

		if (!this.focusMode) return null;
		const targetId = this.selectedId ?? this.doc.root.id;
		if (targetId === this.doc.root.id) return null;
		const chain = pathTo(this.doc.root, targetId);
		if (!chain) return null;
		const ids = new Set<string>();
		for (const ancestor of chain) ids.add(ancestor.id);
		const target = chain[chain.length - 1];
		if (target) {
			walk(target, (n) => ids.add(n.id));
		}
		return ids;
	}

	private imageSource(img: NodeImage): string | undefined {
		if (img.url) return this.previewedUrls.has(img.url) ? img.url : undefined;
		if (!img.linkpath || !this.file) return;
		const dest = this.app.metadataCache.getFirstLinkpathDest(img.linkpath, this.file.path);
		return dest ? this.app.vault.getResourcePath(dest) : undefined;
	}

	private previewIndex(target: Element): number | undefined {
		const part = target.closest('[data-action="preview-block"]');
		return part ? Number(part.getAttribute('data-index')) : undefined;
	}

	private openBlockPreview(id: string, index: number): void {
		const node = findNode(this.doc.root, id);
		if (!node) return;
		const items = topicPreviews(this.doc, node);
		if (!items[index]) return;
		this.blockModal?.close();
		this.blockModal = new BlockPreviewModal(this.app, items, index, this.excerpts);
		this.blockModal.open();
	}

	private openImagePreview(nodeId: string): void {
		const node = findNode(this.doc.root, nodeId);
		const layout = this.rendered?.nodes.get(nodeId);
		if (!node || !layout) return;
		const img = topicImage(node, this.doc.references);
		if (!img) return;

		const src = img.url ?? this.imageSource(img);
		if (!src) {
			new Notice(t('noticeImageNotFound'));
			return;
		}

		this.editor.commitAndClose();
		this.notePopover.saveAndClose();
		if (img.url && !this.previewedUrls.has(img.url)) {
			this.previewedUrls.add(img.url);
			this.renderMap();
			this.revealNode(nodeId);
		}
		const anchor = this.rendered?.nodes.get(nodeId) ?? layout;
		const pos = this.viewport.svgToViewport(anchor.svgX, anchor.svgY);
		this.imagePreview.open({
			src,
			alt: img.alt,
			anchorX: pos.x,
			anchorY: pos.y + (anchor.height * this.viewport.scale) / 2,
			onClose: () => {
				this.updateMobileBarVisibility();
			},
		});
		this.updateMobileBarVisibility();
	}

	private openNotePopover(nodeId: string, tail = false): void {
		if (this.doc.mode === 'file' && nodeId === this.doc.root.id) {
			new Notice(t('noticeSelectBranchNote'));
			return;
		}
		const node = findNode(this.doc.root, nodeId);
		const layout = this.rendered?.nodes.get(nodeId);
		if (!node || !layout) return;

		this.editor.commitAndClose();
		this.revealNode(nodeId);
		const anchor = this.noteAnchor(nodeId);
		if (!anchor) return;
		this.updateStatusBarClearance();
		const accentColor =
			layout.section >= 0 ? `var(--pele-series-${layout.section + 1})` : 'var(--interactive-accent)';

		const editTail = !!node.section && (tail || (!node.notes.some((l) => l.trim()) && node.section.tail.some((l) => l.trim())));
		const notes = editTail && node.section ? [...node.section.tail] : node.notes;
		this.notePopover.open({
			nodeId,
			title: displayText(node.text, this.doc.references) || t('topicPlaceholder'),
			notes,
			preserveSpacing: !!node.section || !!node.sourceNotes,
			anchor,
			bottomInset: this.statusOverlap,
			accentColor,
			spellcheck: this.obsidianSpellcheck(),
			onSave: (id, nextNotes) => {
				const target = findNode(this.doc.root, id);
				if (!target) return;
				const changed =
					notes.length !== nextNotes.length ||
					notes.some((line, idx) => line !== nextNotes[idx]);
				if (changed) {
					this.pushUndo();
					if (editTail && target.section) target.section = { ...target.section, tail: nextNotes };
					else target.notes = nextNotes;
					this.commitChange();
				}
			},
			onClose: () => {
				this.updateMobileBarVisibility();
				this.viewportEl.focus({ preventScroll: true });
			},
		});
		this.updateMobileBarVisibility();
		if (Platform.isMobile) this.keepTopicBelowNoteSheet(nodeId);
	}

	/**
	 * On a phone the note opens as a sheet over the top of the map, above the soft keyboard.
	 * Slide its topic to just below the sheet so the user can still see what they annotate.
	 * Waits two frames so the hidden header and the resulting resize have settled first.
	 */
	private keepTopicBelowNoteSheet(nodeId: string): void {
		const win = this.viewportEl.win;
		win.requestAnimationFrame(() => win.requestAnimationFrame(() => {
			if (this.notePopover.activeNodeId !== nodeId) return;
			const sheet = this.notePopover.bounds();
			const topic = this.noteAnchor(nodeId);
			if (!sheet || !topic) return;
			const dy = sheet.bottom + 16 - topic.top;
			if (Math.abs(dy) > 1) this.viewport.panBy(0, dy, true);
		}));
	}

	private selectNode(id: string, ensureVisible: boolean): void {
		if (this.selectedId === id) {
			if (ensureVisible) this.revealNode(id);
			return;
		}
		const previousId = this.selectedId;
		this.selectedId = id;
		if (this.rendered) {
			updateSelection(this.rendered, previousId, id, this.getCurrentLayout(),
				this.focusMode ? this.computeFocusedIds() : undefined);
		}
		if (ensureVisible) this.revealNode(id);
		this.updateSearchCount();
		this.syncLinkedEditor();
		this.updateMobileDeleteState();
	}

	private revealNode(id: string, animate = true): void {
		const layout = this.rendered?.nodes.get(id);
		if (!layout) return;
		this.viewport.ensureVisible(layout.svgX, layout.svgY, layout.width, layout.height, animate);
	}

	private pushUndo(): void {
		this.undoStack.push({
			root: cloneTree(this.doc.root),
			mode: this.doc.mode,
			selectedId: this.selectedId,
		});
		if (this.undoStack.length > 80) this.undoStack.shift();
		this.redoStack = [];
		this.updateHistoryUi();
	}

	private commitChange(task?: { id: string; previous: string | null }): void {
		const serialized = serializeDoc(this.doc);
		this.doc.references = serialized.text.includes(']:') ? linkDefinitions(serialized.text.split(this.doc.eol)) : undefined;
		this.data = serialized.text;
		this.lastSavedText = serialized.text;
		this.requestSave();
		this.updateHistoryUi();
		if (task && this.rendered && updateTask(this.rendered, this.doc.root, task.id, task.previous)) {
			this.lineIndex = null;
			this.syncLinkedEditor();
			this.plugin.syncActiveStatusBar();
			return;
		}
		this.renderMap();
	}

	private undo(): void {
		const snap = this.undoStack.pop();
		if (!snap) return;
		this.redoStack.push({
			root: cloneTree(this.doc.root),
			mode: this.doc.mode,
			selectedId: this.selectedId,
		});
		this.doc.root = snap.root;
		this.doc.mode = snap.mode;
		this.selectedId = snap.selectedId ?? this.doc.root.id;
		this.commitChange();
	}

	private redo(): void {
		const snap = this.redoStack.pop();
		if (!snap) return;
		this.undoStack.push({
			root: cloneTree(this.doc.root),
			mode: this.doc.mode,
			selectedId: this.selectedId,
		});
		this.doc.root = snap.root;
		this.doc.mode = snap.mode;
		this.selectedId = snap.selectedId ?? this.doc.root.id;
		this.commitChange();
	}

	private triggerAddChild(parentId: string): void {
		this.pushUndo();
		this.collapsedIds.delete(parentId);
		const created = addChildNode(this.doc, parentId, '');
		if (!created) return;
		this.selectedId = created.id;
		this.commitChange();
		this.openInlineEditor(created.id, true);
	}

	private triggerAddSibling(targetId: string, before: boolean): void {
		this.pushUndo();
		const created = addSiblingNode(this.doc, targetId, before, '');
		if (!created) return;
		this.selectedId = created.id;
		this.commitChange();
		this.openInlineEditor(created.id, true);
	}

	private deleteSelected(): void {
		if (this.selectedId) this.deleteNode(this.selectedId);
	}

	private deleteNode(id: string): void {
		if (id === this.doc.root.id) return;
		this.pushUndo();
		const { deleted, nextSelectedId } = deleteNodeById(this.doc, id);
		if (!deleted) {
			this.undoStack.pop();
			return;
		}
		this.collapsedIds.delete(id);
		this.selectedId = nextSelectedId;
		this.commitChange();
		this.revealNode(nextSelectedId);
	}

	private reorderNode(id: string, delta: -1 | 1): void {
		this.pushUndo();
		if (!moveNodeAmongSiblings(this.doc, id, delta)) {
			this.undoStack.pop();
			return;
		}
		this.commitChange();
		this.revealNode(id);
	}

	private toggleTask(id: string, checkboxClickOnly: boolean): void {
		const previous = findNode(this.doc.root, id)?.task ?? null;
		this.pushUndo();
		if (!cycleNodeTask(this.doc, id, checkboxClickOnly)) {
			this.undoStack.pop();
			return;
		}
		this.commitChange({ id, previous });
	}

	private toggleCollapse(id: string): void {
		if (id === this.doc.root.id) return;
		const node = findNode(this.doc.root, id);
		if (!node || node.children.length === 0) return;
		if (this.collapsedIds.has(id)) {
			this.collapsedIds.delete(id);
		} else {
			this.collapsedIds.add(id);
		}
		this.searchUnfolded.delete(id);
		this.renderMap();
		this.revealNode(id);
	}

	private async pasteFromClipboard(targetId: string): Promise<void> {
		let clip = '';
		try {
			clip = await navigator.clipboard.readText();
		} catch {
			new Notice(t('noticeReadClipFailed'));
			return;
		}
		const incoming = parseOutline(clip);
		if (incoming.length === 0) return;
		this.pushUndo();
		this.collapsedIds.delete(targetId);
		const first = pasteSubtree(this.doc, targetId, incoming);
		if (first) this.selectedId = first.id;
		this.commitChange();
		if (first) this.revealNode(first.id);
	}

	private openInlineEditor(
		nodeId: string,
		isNew: boolean,
		opts?: { seedText?: string; selectAll?: boolean },
	): void {
		const node = findNode(this.doc.root, nodeId);
		const layout = this.rendered?.nodes.get(nodeId);
		if (!node || !layout) return;

		// On mobile, shift the node into the upper third before focusing so the soft keyboard doesn't cover it.
		if (Platform.isMobile) {
			this.viewport.centerInUpperHalf(layout.svgX, layout.svgY, false);
		} else {
			if (isNew) this.revealNode(nodeId, false);
			// The editor is outside the transformed SVG. Settle any previous keyboard pan first.
			this.viewport.finishAnimation();
		}

		const isVirtualRoot = this.doc.mode === 'file' && nodeId === this.doc.root.id;
		const existingText = isVirtualRoot ? (this.file?.basename ?? '') : node.text;
		const initialText = opts?.seedText !== undefined ? opts.seedText : existingText;
		const scale = this.viewport.scale;
		const pos = this.viewport.svgToViewport(layout.svgX, layout.svgY);
		const isRoot = nodeId === this.doc.root.id;
		const accentColor =
			layout.section >= 0 ? `var(--pele-series-${layout.section + 1})` : 'var(--interactive-accent)';

		// Hide the underlying SVG node so there is only ONE clean frame while editing.
		layout.el.classList.add('sm-editing');

		this.editor.open({
			nodeId,
			initialText,
			isNew,
			selectAll: opts?.selectAll ?? false,
			x: pos.x,
			y: pos.y,
			minWidth: layout.width * scale,
			maxWidth: Math.max(layout.width, this.style().maxNodeWidth + 48) * scale,
			minHeight: layout.height * scale,
			radius: (isRoot ? layout.height / 2 : Math.min(layout.height / 2, 16)) * scale,
			fontSize: this.style().fontSize * scale,
			fontWeight: isRoot ? '650' : layout.el.classList.contains('sm-depth-1') ? '560' : '400',
			accentColor,
			onCommit: (id, value, action) => {
				this.updateMobileBarVisibility();
				void this.handleEditCommit(id, value, isNew, isVirtualRoot, action);
			},
			onCancel: (id, created) => {
				this.rendered?.nodes.get(id)?.el.classList.remove('sm-editing');
				this.updateMobileBarVisibility();
				if (created) {
					const { nextSelectedId } = deleteNodeById(this.doc, id);
					this.undoStack.pop();
					this.selectedId = nextSelectedId;
					this.commitChange();
				}
			},
		});
		this.updateMobileBarVisibility();
	}

	private async handleEditCommit(
		nodeId: string,
		value: string,
		isNew: boolean,
		isVirtualRoot: boolean,
		action: 'done' | 'add-child' | 'add-sibling',
	): Promise<void> {
		if (isVirtualRoot) {
			if (value && this.file && value !== this.file.basename) {
				const folder = this.file.parent?.path;
				const nextPath = folder && folder !== '/' ? `${folder}/${value}.md` : `${value}.md`;
				try {
					await this.app.fileManager.renameFile(this.file, nextPath);
				} catch {
					new Notice(t('noticeRenameFailed'));
				}
			}
			if (action !== 'done') {
				this.triggerAddChild(this.doc.root.id);
			} else {
				this.renderMap();
				this.viewportEl.focus({ preventScroll: true });
			}
			return;
		}

		const node = findNode(this.doc.root, nodeId);
		if (!node) return;

		if (isNew && value === '') {
			const { nextSelectedId } = deleteNodeById(this.doc, nodeId);
			this.undoStack.pop();
			this.selectedId = nextSelectedId;
			this.commitChange();
			this.viewportEl.focus({ preventScroll: true });
			return;
		}

		const changed = value !== node.text;
		if (changed) {
			if (!isNew) this.pushUndo();
			node.text = value;
		}

		// Snapshot the edited text before inserting the next node, but publish both changes once.
		if (action === 'add-child') {
			this.triggerAddChild(nodeId);
		} else if (action === 'add-sibling') {
			this.triggerAddSibling(nodeId, false);
		} else {
			if (changed) this.commitChange();
			else this.rendered?.nodes.get(nodeId)?.el.classList.remove('sm-editing');
			this.viewportEl.focus({ preventScroll: true });
		}
	}

	private syncEditorPosition(): void {
		const activeId = this.editor.activeNodeId;
		const layout = activeId ? this.rendered?.nodes.get(activeId) : undefined;
		if (layout) {
			const pos = this.viewport.svgToViewport(layout.svgX, layout.svgY);
			this.editor.reposition(pos.x, pos.y);
		}
		const noteId = this.notePopover.activeNodeId;
		const anchor = noteId ? this.noteAnchor(noteId) : null;
		if (anchor) this.notePopover.reposition(anchor);
	}

	private noteAnchor(nodeId: string): NoteAnchor | null {
		const layout = this.rendered?.nodes.get(nodeId);
		if (!layout) return null;
		const pos = this.viewport.svgToViewport(layout.svgX, layout.svgY);
		const half = (layout.height * this.viewport.scale) / 2;
		return { x: pos.x, top: pos.y - half, bottom: pos.y + half };
	}

	private handleDragMove(evt: PointerEvent): void {
		const drag = this.drag;
		if (!drag || drag.longPressFired) return;
		drag.lastX = evt.clientX;
		drag.lastY = evt.clientY;
		const dist = Math.hypot(evt.clientX - drag.startX, evt.clientY - drag.startY);
		if (dist >= 8 && drag.longPressTimer !== null) {
			window.clearTimeout(drag.longPressTimer);
			drag.longPressTimer = null;
		}
		if (!drag.canDrag) {
			if (drag.pointerType === 'touch' && dist >= 8) {
				this.endDrag(true);
				this.lastNodeTap = null;
				this.viewport.startPan(evt, drag.startX, drag.startY);
				this.viewport.movePan(evt);
			}
			return;
		}
		const threshold = drag.pointerType === 'touch' ? 14 : 8;
		if (!drag.active) {
			if (dist < threshold) return;
			drag.active = true;
			const draggedNode = findNode(this.doc.root, drag.nodeId);
			const ghost = this.viewportEl.createDiv({
				cls: 'sprout-map-drag-ghost',
				text: (draggedNode && displayText(draggedNode.text)) || t('topicPlaceholder'),
			});
			drag.ghostEl = ghost;
			this.rendered?.nodes.get(drag.nodeId)?.el.classList.add('sm-dragging');
		}

		const rect = this.viewportEl.getBoundingClientRect();
		drag.ghostEl?.setCssProps({
			'--sm-ghost-x': `${Math.round(evt.clientX - rect.left + 12)}px`,
			'--sm-ghost-y': `${Math.round(evt.clientY - rect.top - 14)}px`,
		});

		// Hit-test target node under pointer.
		const hit = this.findDropTarget(evt.clientX, evt.clientY, drag.nodeId);
		if (hit !== drag.dropTargetId) {
			if (drag.dropTargetId) {
				this.rendered?.nodes.get(drag.dropTargetId)?.el.classList.remove('sm-drop-target');
			}
			drag.dropTargetId = hit;
			if (hit) {
				this.rendered?.nodes.get(hit)?.el.classList.add('sm-drop-target');
			}
		}
	}

	private findDropTarget(clientX: number, clientY: number, dragId: string): string | null {
		const el = this.viewportEl.ownerDocument.elementFromPoint(clientX, clientY);
		const nodeEl = el?.closest('g.pele-node');
		const targetId = nodeEl?.getAttribute('data-id');
		if (!targetId || targetId === dragId) return null;
		const dragged = findNode(this.doc.root, dragId);
		if (!dragged) return null;
		// Disallow dropping onto own descendant.
		let descendant = false;
		walk(dragged, (n) => {
			if (n.id === targetId) descendant = true;
		});
		return descendant ? null : targetId;
	}

	private endDrag(cancelled: boolean): void {
		const drag = this.drag;
		if (!drag) return;
		this.drag = null;

		if (drag.longPressTimer !== null) {
			window.clearTimeout(drag.longPressTimer);
			drag.longPressTimer = null;
		}

		drag.ghostEl?.remove();
		this.rendered?.nodes.get(drag.nodeId)?.el.classList.remove('sm-dragging');
		if (drag.dropTargetId) {
			this.rendered?.nodes.get(drag.dropTargetId)?.el.classList.remove('sm-drop-target');
		}

		if (drag.longPressFired) return;

		if (!cancelled && drag.active && drag.dropTargetId) {
			this.pushUndo();
			if (reparentNode(this.doc, drag.nodeId, drag.dropTargetId)) {
				this.collapsedIds.delete(drag.dropTargetId);
				this.selectedId = drag.nodeId;
				this.commitChange();
				this.revealNode(drag.nodeId);
			} else {
				this.undoStack.pop();
				this.updateHistoryUi();
			}
			return;
		}

		// Tap/click release on a node (rapid double-click on unselected node OR second click on selected node).
		if (!cancelled && !drag.active) {
			if (drag.pointerType === 'touch') this.selectNode(drag.nodeId, false);
			if (drag.previewIndex !== undefined) {
				this.lastNodeTap = null;
				this.openBlockPreview(drag.nodeId, drag.previewIndex);
				return;
			}
			const now = performance.now();
			const isDoubleTap =
				this.lastNodeTap !== null &&
				this.lastNodeTap.id === drag.nodeId &&
				now - this.lastNodeTap.time < 420;
			if (isDoubleTap || drag.editOnRelease) {
				this.lastNodeTap = null;
				this.openInlineEditor(drag.nodeId, false, {
					selectAll: isDoubleTap || drag.selectAllOnRelease,
				});
			} else {
				this.lastNodeTap = { id: drag.nodeId, time: now };
			}
		}
	}

	private eventLink(node: MapNode, evt?: MouseEvent) {
		const part = (evt?.target as Element | null)?.closest?.('[data-sm-link]');
		return linkAt(node.text, Number(part?.getAttribute('data-sm-link') ?? 0), this.doc.references);
	}

	private openNodeLink(node: MapNode, evt?: MouseEvent): boolean {
		const link = this.eventLink(node, evt);
		if (!link) return false;
		if (link.linktext && this.file) {
			void this.app.workspace.openLinkText(link.linktext, this.file.path, evt ? Keymap.isModEvent(evt) : false);
			return true;
		}
		if (link.url) {
			window.open(link.url, '_blank', 'noopener');
			return true;
		}
		return false;
	}

	private openContextMenu(evt: MouseEvent, nodeId: string | null): void {
		const menu = this.buildContextMenu(nodeId, evt);
		menu.showAtMouseEvent(evt);
	}

	private openContextMenuAt(x: number, y: number, nodeId: string | null): void {
		const menu = this.buildContextMenu(nodeId);
		menu.showAtPosition({ x, y });
	}

	private deferAfterMenu(fn: () => void): void {
		window.setTimeout(() => {
			if (this.stageEl?.isConnected) fn();
		}, 24);
	}

	private buildContextMenu(nodeId: string | null, evt?: MouseEvent): Menu {
		const menu = new Menu();

		if (nodeId) {
			const node = findNode(this.doc.root, nodeId);
			const isRoot = nodeId === this.doc.root.id;
			const isVirtualRoot = this.doc.mode === 'file' && isRoot;
			const link = node && !isVirtualRoot ? this.eventLink(node, evt) : null;
			const img = node && !isVirtualRoot ? topicImage(node, this.doc.references) : null;
			const nodeTags = node && !isVirtualRoot ? topicInline(node, this.doc.references).tags : [];

			menu.addItem((item) =>
				item
					.setTitle(isVirtualRoot ? t('ctxRenameNote') : t('ctxEditTopic'))
					.setIcon(ICONS.edit)
					.onClick(() => this.deferAfterMenu(() => this.openInlineEditor(nodeId, false))),
			);
			menu.addItem((item) =>
				item
					.setTitle(t('ctxAddChild'))
					.setIcon(ICONS.child)
					.onClick(() => this.deferAfterMenu(() => this.triggerAddChild(nodeId))),
			);
			if (!isRoot) {
				menu.addItem((item) =>
					item
						.setTitle(t('ctxAddSibling'))
						.setIcon(ICONS.plus)
						.onClick(() => this.deferAfterMenu(() => this.triggerAddSibling(nodeId, false))),
				);
			}

			if (!isVirtualRoot) {
				menu.addSeparator();
				menu.addItem((item) =>
					item
						.setTitle(node && (node.notes.some((l) => l.trim()) || node.section?.tail.some((l) => l.trim())) ? t('ctxEditNote') : t('ctxAddNote'))
						.setIcon(ICONS.note)
						.onClick(() => this.deferAfterMenu(() => this.openNotePopover(nodeId))),
				);
				menu.addItem((item) =>
					item
						.setTitle(node?.task === null ? t('ctxConvertTask') : t('ctxCycleTask'))
						.setIcon(ICONS.task)
						.onClick(() => this.toggleTask(nodeId, false)),
				);
			}

			if (!isRoot) {
				menu.addItem((item) =>
					item
						.setTitle(this.focusMode ? t('ctxExitFocus') : t('ctxFocusBranch'))
						.setIcon(ICONS.focus)
						.onClick(() => this.toggleFocusMode()),
				);
			}

			if (nodeTags.length > 0) {
				const primaryTag = nodeTags[0];
				if (primaryTag) {
					menu.addItem((item) =>
						item
							.setTitle(`${t('ctxHighlightTag')} #${primaryTag}`)
							.setIcon(ICONS.tag)
							.onClick(() => this.toggleTagHighlight(primaryTag)),
					);
				}
			}

			if (!isRoot && node && node.children.length > 0) {
				const collapsed = this.collapsedIds.has(nodeId);
				menu.addItem((item) =>
					item
						.setTitle(collapsed ? t('ctxExpandBranch') : t('ctxCollapseBranch'))
						.setIcon(collapsed ? ICONS.expand : ICONS.collapse)
						.onClick(() => this.toggleCollapse(nodeId)),
				);
			}

			if (!isRoot) {
				menu.addItem((item) =>
					item
						.setTitle(t('ctxMoveUp'))
						.setIcon(ICONS.arrowUp)
						.onClick(() => this.reorderNode(nodeId, -1)),
				);
				menu.addItem((item) =>
					item
						.setTitle(t('ctxMoveDown'))
						.setIcon(ICONS.arrowDown)
						.onClick(() => this.reorderNode(nodeId, 1)),
				);
			}

			const previews = node && topicPreviews(this.doc, node);
			if (img || link || previews?.length) {
				menu.addSeparator();
				if (previews?.length) {
					const index = evt?.targetNode?.instanceOf(Element) ? this.previewIndex(evt.targetNode) : undefined;
					menu.addItem(item => item.setTitle(t('previewOpen')).setIcon('scan-eye')
						.onClick(() => this.openBlockPreview(nodeId, index ?? 0)));
				}
				if (img) {
					menu.addItem((item) =>
						item
							.setTitle(t('ctxPreviewImage'))
							.setIcon(ICONS.image)
							.onClick(() => this.openImagePreview(nodeId)),
					);
				}
				if (link) {
					menu.addItem((item) =>
						item
							.setTitle(t('ctxOpenLink'))
							.setIcon(ICONS.external)
							.onClick(() => {
								if (node) this.openNodeLink(node, evt);
							}),
					);
				}
			}

			menu.addSeparator();
			menu.addItem((item) =>
				item
					.setTitle(t('ctxCopyBranchMd'))
					.setIcon(ICONS.copy)
					.onClick(() => {
						void this.copyMarkdown(nodeId);
					}),
			);

			if (!isVirtualRoot) {
				const line = serializeDoc(this.doc).lines.get(nodeId);
				menu.addItem((item) =>
					item
						.setTitle(t('ctxJumpMarkdown'))
						.setIcon(ICONS.markdown)
						.onClick(() => {
							void this.switchToMarkdown(line);
						}),
				);
			}

			if (!isRoot) {
				menu.addSeparator();
				menu.addItem((item) =>
					item
						.setTitle(t('ctxDeleteTopic'))
						.setIcon(ICONS.trash)
						.onClick(() => {
							this.selectedId = nodeId;
							this.deleteSelected();
						}),
				);
			}
		} else {
			this.addMapActions(menu);
		}
		return menu;
	}

	private addMapActions(menu: Menu): void {
		menu.addItem((item) =>
			item
				.setTitle(t('ctxAddMainBranch'))
				.setIcon(ICONS.plus)
				.onClick(() => this.deferAfterMenu(() => this.triggerAddChild(this.doc.root.id))),
		);
		menu.addSeparator();
		this.addZoomItems(menu);
		menu.addSeparator();
		this.addFocusItem(menu);
		this.addFoldItem(menu);
		menu.addSeparator();
		this.addExportItems(menu);
		menu.addSeparator();
		this.addMarkdownItems(menu);
		menu.addSeparator();
		this.addHelpItems(menu, false);
	}

	private addZoomItems(menu: Menu): void {
		menu.addItem((item) => item.setTitle(t('toolZoomIn')).setIcon(ICONS.plus)
			.onClick(() => this.viewport.zoomBy(1.18, true)));
		menu.addItem((item) => item.setTitle(t('toolZoomOut')).setIcon(ICONS.minus)
			.onClick(() => this.viewport.zoomBy(0.84, true)));
		menu.addItem((item) => item.setTitle(t('ctxFitView')).setIcon(ICONS.fit)
			.onClick(() => this.fitToView(true)));
		menu.addItem((item) => item.setTitle(t('zoomActual')).setIcon(ICONS.actualSize)
			.onClick(() => this.viewport.zoomTo(1, true)));
	}

	private addFocusItem(menu: Menu): void {
		menu.addItem((item) =>
			item
				.setTitle(this.focusMode ? t('ctxExitFocus') : t('ctxEnterFocus'))
				.setIcon(ICONS.focus)
				.onClick(() => this.toggleFocusMode()),
		);
	}

	private addFoldItem(menu: Menu): void {
		const expand = this.hasCollapsedBranch();
		if (!expand && !this.doc.root.children.some((c) => c.children.length > 0)) return;
		menu.addItem((item) =>
			item
				.setTitle(expand ? t('ctxExpandAll') : t('ctxCollapseAll'))
				.setIcon(expand ? ICONS.expand : ICONS.collapse)
				.onClick(() => this.toggleAllBranches()),
		);
	}

	private addExportItems(menu: Menu): void {
		menu.addItem((item) =>
			item
				.setTitle(t('ctxCopyMapMd'))
				.setIcon(ICONS.copy)
				.onClick(() => {
					void this.copyMarkdown();
				}),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('ctxCopyImage'))
				.setIcon(ICONS.image)
				.onClick(() => {
					void this.copyAsImage();
				}),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('ctxExportPng'))
				.setIcon(ICONS.download)
				.onClick(() => {
					void this.exportAsPng();
				}),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('ctxExportSvg'))
				.setIcon(ICONS.svgCode)
				.onClick(() => {
					void this.exportAsSvg();
				}),
		);
	}

	private addMarkdownItems(menu: Menu): void {
		menu.addItem((item) =>
			item
				.setTitle(t('menuOpenMarkdownBeside'))
				.setIcon(ICONS.split)
				.onClick(() => {
					void this.openMarkdownBeside();
				}),
		);
		menu.addItem((item) =>
			item
				.setTitle(t('menuSwitchMarkdown'))
				.setIcon(ICONS.markdown)
				.onClick(() => {
					void this.switchToMarkdown();
				}),
		);
	}

	private addHelpItems(menu: Menu, withHintsToggle: boolean): void {
		menu.addItem((item) =>
			item
				.setTitle(t('cmdShortcuts'))
				.setIcon(ICONS.help)
				.onClick(() => openShortcutsModal(this.app)),
		);
		if (!withHintsToggle) return;
		menu.addItem((item) =>
			item
				.setTitle(t('menuShowHints'))
				.setChecked(this.plugin.settings.showShortcutHints)
				.onClick(() => {
					this.plugin.settings.showShortcutHints = !this.plugin.settings.showShortcutHints;
					this.plugin.refreshOpenViews();
					void this.plugin.saveSettings();
				}),
		);
	}

	private updateZoomLabel(scale: number): void {
		const text = `${Math.round(scale * 100)}%`;
		if (this.zoomLabelEl && this.zoomLabelEl.textContent !== text) {
			this.zoomLabelEl.setText(text);
			this.zoomChipEl.setAttribute('aria-label', `${t('toolZoom')} ${text}`);
		}
	}
	private obsidianSpellcheck(): boolean {
		// Not in the public typings, but it is how Obsidian exposes Editor → Spellcheck.
		const vault = this.app.vault as unknown as { getConfig?: (key: string) => unknown };
		return vault.getConfig?.('spellcheck') !== false;
	}

	// Find in map

	openSearch(): void {
		if (!this.searchBar) return;
		this.editor.commitAndClose();
		this.notePopover.saveAndClose();
		const wasOpen = this.searchBar.isOpen();
		this.headerBarEl.addClass('is-searching');
		this.searchBar.open();
		if (!wasOpen && this.searchBar.query.trim()) this.runSearch(this.searchBar.query);
	}

	private closeSearch(restoreFocus = true): void {
		if (!this.searchBar?.isOpen()) return;
		this.searchBar.close();
		this.headerBarEl.removeClass('is-searching');
		this.searchHits = [];
		this.searchIndex = -1;
		// The branch leading to where the search stopped stays open; the others fold again.
		if (this.refoldSearch(this.selectedId)) this.renderMap();
		else this.paintSearchHits();
		if (restoreFocus) this.viewportEl.focus({ preventScroll: true });
	}

	private runSearch(query: string): void {
		const previous = this.searchHits[this.searchIndex];
		this.searchHits = findTopics(this.doc, query);
		this.searchIndex = -1;
		if (this.searchHits.length === 0) {
			if (this.refoldSearch(this.selectedId)) this.renderMap();
			else this.paintSearchHits();
			return;
		}
		// Typing more letters keeps the current match while it still matches.
		this.goToHit(Math.max(0, previous ? this.searchHits.indexOf(previous) : 0));
	}

	private stepSearch(delta: 1 | -1): void {
		const total = this.searchHits.length;
		if (total === 0) return;
		const from = this.searchHits[this.searchIndex] === this.selectedId ? this.searchIndex : -1;
		const next = from < 0 ? (delta > 0 ? 0 : total - 1) : (from + delta + total) % total;
		this.goToHit(next);
	}

	private goToHit(index: number): void {
		const id = this.searchHits[index];
		if (!id) return;
		this.searchIndex = index;
		let changed = this.refoldSearch(id);
		for (const node of (pathTo(this.doc.root, id) ?? []).slice(0, -1)) {
			if (this.collapsedIds.delete(node.id)) {
				this.searchUnfolded.add(node.id);
				changed = true;
			}
		}
		if (changed) this.renderMap();
		else this.paintSearchHits();
		this.selectNode(id, true);
	}

	/** Folds the branches the search opened again, except those leading to `keepId`. */
	private refoldSearch(keepId: string | null): boolean {
		if (this.searchUnfolded.size === 0) return false;
		const keep = new Set((keepId ? pathTo(this.doc.root, keepId) ?? [] : []).map((n) => n.id));
		let changed = false;
		for (const id of [...this.searchUnfolded]) {
			if (keep.has(id)) continue;
			this.searchUnfolded.delete(id);
			if (findNode(this.doc.root, id)) {
				this.collapsedIds.add(id);
				changed = true;
			}
		}
		return changed;
	}

	/** Re-runs the open search after the map changes, keeping the current match when it survives. */
	private refreshSearch(): void {
		if (!this.searchBar?.isOpen()) return;
		const current = this.searchHits[this.searchIndex];
		this.searchHits = findTopics(this.doc, this.searchBar.query);
		this.searchIndex = current ? this.searchHits.indexOf(current) : -1;
		this.paintSearchHits();
	}

	private paintSearchHits(): void {
		if (this.rendered) {
			const hits = new Set(this.searchHits);
			for (const node of this.rendered.nodes.values()) {
				node.el.classList.toggle('sm-search-hit', hits.has(node.id));
			}
		}
		this.updateSearchCount();
	}

	private updateSearchCount(): void {
		if (!this.searchBar?.isOpen()) return;
		const current = this.searchIndex >= 0 && this.searchHits[this.searchIndex] === this.selectedId ? this.searchIndex : -1;
		this.searchBar.setCount(current, this.searchHits.length);
	}

	// Markdown editors showing the same note

	private getLineIndex(): LineIndex {
		this.lineIndex ??= buildLineIndex(this.doc);
		return this.lineIndex;
	}

	/** Selects the topic under the cursor of a Markdown editor showing this note. */
	followEditorLine(line: number, lineText: string): void {
		if (this.editor.isOpen() || this.notePopover.isOpen() || this.drag?.active) return;
		const id = topicAtLine(this.getLineIndex(), line, lineText);
		if (!id) return;
		// A topic inside a folded branch is shown by the folded topic that hides it.
		let target = id;
		for (const node of (pathTo(this.doc.root, id) ?? []).slice(0, -1)) {
			if (this.collapsedIds.has(node.id)) {
				target = node.id;
				break;
			}
		}
		this.selectNode(target, this.viewportEl.isShown());
	}

	/**
	 * Re-parsing the note gives every topic a new id. Moves the selection, folds, the current
	 * match and what linked editors were told over to the matching new topics, so a note edited
	 * beside the map (or synced from another device) does not reset the map.
	 */
	private carryOverState(previous: MapDoc): void {
		const remap = idRemapper(previous.root, this.doc.root);
		const folded = new Set<string>();
		for (const id of this.collapsedIds) {
			const next = remap(id, true);
			if (next && (findNode(this.doc.root, next)?.children.length ?? 0) > 0) folded.add(next);
		}
		this.collapsedIds = folded;
		const opened = new Set<string>();
		for (const id of this.searchUnfolded) {
			const next = remap(id);
			if (next) opened.add(next);
		}
		this.searchUnfolded = opened;
		const hit = this.searchHits[this.searchIndex];
		const nextHit = hit ? remap(hit, true) : null;
		this.searchHits = nextHit ? [nextHit] : [];
		this.searchIndex = nextHit ? 0 : -1;
		this.selectedId = (this.selectedId ? remap(this.selectedId, true) : null) ?? this.doc.root.id;
		if (this.linkedSent?.id) this.linkedSent.id = remap(this.linkedSent.id, true);
	}

	/** Clears this view's highlight in the note's editors, leaving other maps of the note theirs. */
	private releaseLinkedEditors(path: string): void {
		showLinkedLine(path, null, null, false);
		for (const view of this.plugin.mapViewsOf(path)) {
			if (view !== this) view.syncLinkedEditor(true);
		}
	}

	/** Highlights the selected topic's line in linked editors; `force` re-applies after they reload. */
	syncLinkedEditor(force = false): void {
		const path = this.file?.path;
		if (!path || !hasLinkedEditor(path)) {
			this.linkedSent = null;
			return;
		}
		const id = this.selectedId;
		const index = this.getLineIndex();
		const line = id ? (index.byId.get(id) ?? null) : null;
		const sent = this.linkedSent;
		if (!force && sent && sent.id === id && sent.line === line) return;
		// Only a new selection scrolls the editor; opening the map or reloading the note never does.
		const scroll = !!sent && sent.id !== id;
		showLinkedLine(path, line, line === null ? null : (index.lines[line] ?? null), scroll);
		this.linkedSent = { id, line };
	}

	private isHiddenByCollapse(nodeId: string): boolean {
		let cur: MapNode | null = findNode(this.doc.root, nodeId);
		if (!cur) return true;
		const seen = new Set<string>();
		walk(this.doc.root, (n) => {
			if (n.id === this.doc.root.id) return;
			if (this.collapsedIds.has(n.id)) {
				for (const c of n.children) {
					walk(c, (desc) => seen.add(desc.id));
				}
			}
		});
		return seen.has(nodeId);
	}
}
