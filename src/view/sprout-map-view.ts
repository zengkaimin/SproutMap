import { ButtonComponent, Keymap, MarkdownView, Menu, Notice, Platform, Scope, TFile, TextFileView, WorkspaceLeaf, setIcon } from 'obsidian';
import { t, tCount } from '../i18n';
import { blockId, CrossLinks, editableTitle } from '../model/cross-links';
import { addCrossLink, branchForClipboard, preserveBlockId, refreshReferenceLabels, refreshHeadingLinks, remapPastedBlocks, removeCrossLink } from '../model/cross-link-edits';
import { headingSuffix } from '../model/sections';
import { displayText, topicInline, topicImage, type NodeImage, linkAt } from '../model/inline';
import { writeRevision, topicAtLine, type LineIndex } from '../model/line-index';
import { linkDefinitions, parseDoc, parseOutline } from '../model/parse';
import { idRemapper } from '../model/remap';
import { findTopics } from '../model/search';
import { writeList } from '../model/serialize';
import { cloneTree, collectMapTags, indexSubtrees, taskState, findNode, pathTo, parentOf, countDescendants, walk } from '../model/tree';
import { MapDoc, MapNode } from '../model/types';
import { matchEditingTopic, needsNewRoot, parseRevision } from '../model/edit-revision';
import { buildStandaloneSvg, copyPngBlobToClipboard, mapToPng, PngSizeError } from '../render/export';
import { CrossLinkLayer } from '../render/cross-link-layer';
import { needsMapRender } from '../map-style';
import { readOnlyFor } from '../map-access';
import { deliverExport } from './export-delivery';
import { ensureMathJaxLoaded, isMathJaxReady, resolveObsidianMath } from '../render/math';
import { RenderedMap, renderMindmapInto, updateFocus, updateSelection, updateTask } from '../render/pele-renderer';
import { hasStaleLabelBoxes, labelTextDrift } from '../render/text-check';
import { forgetTextWidths } from 'pele/core';
import { LabelWidths } from '../render/label-widths';
import { patchPlainLabel } from '../render/node-cache';
import { animateLayout } from '../render/layout-motion';
import type SproutMapPlugin from '../main';
import { ALL_LAYOUTS, ALL_NODE_STYLES, ALL_PALETTES, LAYOUT_LABEL_KEYS, LayoutId, MapStyle } from '../settings';
import { ICONS } from '../ui/icons';
import { formatKeys, isAppleKeyboard, withKeys } from '../ui/keys';
import { openShortcutsModal } from '../ui/shortcuts-modal';
import { hasLinkedEditor, showLinkedLine } from './editor-link';
import { TopicEditorOverlay, type EditAction } from './editor-overlay';
import { recoverDraft, reviewChange } from './change-dialog';
import { closedBlocks, planNote, preservesOutline, safeTitleChange, stableTitle } from '../model/markdown-edits';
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
import { TAP_SLOP, TouchAction, touchIntent, touchTarget } from './touch-actions';
import { MapSearchBar } from './map-search';
import { MobileActions, type MobileAction } from './mobile-actions';
import { StylePanel } from './style-panel';
import { BranchDrag, chooseDestination, moveTargets } from './branch-move';
import { CrossLinkPanel } from './cross-link-panel';
import { reviewBranchRemoval, reviewUnlink } from './link-review';
import { linkStatus, openLinkOverview } from './link-overview';
import { CrossLinkNavigation } from './cross-link-navigation';
import { ViewportController } from './viewport';
import { MapControls } from './map-controls';
import { rememberOutline, resumeOutline } from './reading-position';

export const SPROUT_VIEW_TYPE = 'sprout-map-view';

interface Snapshot extends MapDoc {
	selectedId: string | null;
}

interface DragState {
	tracker?: BranchDrag;
	nodeId: string;
	previewIndex?: number;
	pointerId: number;
	pointerType: string;
	started: number;
	moved: boolean;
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
	private locked = false;
	private lockBtn?: ButtonComponent;
	private accessVersion = 0;
	private revision = 0;
	private cancelPress?: () => void;
	private focusOrigin?: { x: number; y: number; scale: number };
	private destination?: ReturnType<typeof chooseDestination>;
	private exporting = false;
	private exportLinks?: boolean;
	private graph?: CrossLinks;
	private linkLayer?: CrossLinkLayer;
	private linkPanel?: CrossLinkPanel;
	private restoreSheetPan?: () => void;
	private linkNav?: CrossLinkNavigation;
	private activeTag: string | null = null;
	private undoStack: Snapshot[] = [];
	private redoStack: Snapshot[] = [];

	private viewportEl!: HTMLDivElement;
	private mapControls?: MapControls;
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
	private mobile?: MobileActions;
	private redoBtnEl?: HTMLButtonElement;
	private draft?: { id: string; before: Snapshot; anchor: string; siblingBefore?: boolean; folded?: string };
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
	private renderedStyle?: MapStyle;
	private layoutAnimations: Animation[] = [];
	private balancedSplit?: number;
	private renderPending = false;
	private deferredAnchor?: { svgX: number; svgY: number };
	private needsFit = true;
	private resumeOnOpen = false;
	private readingStored = false;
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
	private written?: ReturnType<typeof writeRevision>;
	/** What the linked Markdown editors were last told, so only real selection changes scroll them. */
	private linkedSent: { id: string | null; line: number | null; related: string } | null = null;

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
		this.emptyStateEl = this.viewportEl.createDiv({ cls: 'sprout-map-empty-cta is-hidden' });
		this.buildEmptyCta();
		const actions = this.viewportEl.createDiv({ cls: 'sm-map-actions' });
		this.linkNav = new CrossLinkNavigation(actions, this.viewportEl, () => this.returnFromLink(), () => this.updateMobileBarVisibility());
		this.mapControls = new MapControls(this.viewportEl, actions, this.renderPrefix,
			() => !this.viewport.hasPointers && !this.drag,
			() => this.fitToView(),
			() => {
				if (this.selectedId && !this.linkNav?.source) this.openLinks(this.selectedId);
			});

		this.editor = new TopicEditorOverlay(this.viewportEl);
		this.notePopover = new NotePopover(this.viewportEl);
		this.imagePreview = new ImagePreviewPopover(this.viewportEl);
		this.excerpts = new NoteExcerpts(this.app, () => this.file);
		this.registerEvent(this.app.metadataCache.on('changed', file => void this.excerpts.refresh(file)));
		const rebind = () => {
			if (!this.renderPending) void this.excerpts.refresh();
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
			this.updateOverviewButton();
			this.syncEditorPosition();
		});

		this.tagBarEl = this.headerBarEl.createDiv({ cls: 'sprout-map-tag-bar is-hidden' });
		this.searchBar = new MapSearchBar(this.headerBarEl, this.tagBarEl, {
			onQuery: (query) => this.runSearch(query),
			onStep: (delta) => this.stepSearch(delta),
			onClose: () => this.closeSearch(),
		});
		this.buildFocusBanner();
		this.linkPanel = new CrossLinkPanel(this.contentEl);
		this.buildToolbar();
		this.buildMobileActionBar();
		this.buildHintBar();
		this.bindEvents(registerMapGestures(this, this.contentEl, surface));
		this.refreshAccess();

		this.resizeObserver = new ResizeObserver((entries) => {
			this.updateStatusBarClearance();
			// Resize the underlying reading position, then reserve space for the new sheet height.
			this.restoreSheetPan?.();
			this.restoreSheetPan = undefined;
			const pane = entries.find(item => item.target === this.contentEl)?.contentRect;
			if (pane && Platform.isMobile) {
				this.contentEl.toggleClass('sm-short', pane.width >= 640 && pane.height <= 440);
				this.contentEl.toggleClass('sm-edit-wide', pane.width >= 560 && pane.height <= 260);
				this.contentEl.toggleClass('sm-edit-tight', pane.height < 136);
				this.syncKeyboardInset();
			}
			const entry = entries.find((item) => item.target === this.viewportEl);
			if (!entry) {
				this.positionLinks(true);
				return;
			}
			this.scheduleTextCheck();
			const refit = (this.needsFit || this.isUntouchedFit()) && !this.editor.isOpen();
			const overview = !refit && this.rendered && this.viewport.isFitted(this.rendered.width, this.rendered.height, 0.5);
			this.viewport.setSize(entry.contentRect, !refit && !overview && !this.editor.isOpen());
			if (overview) {
				this.fitToView(false);
			} else if (Platform.isMobile && this.editor.activeNodeId) {
				const node = this.rendered?.nodes.get(this.editor.activeNodeId);
				if (node) this.viewport.keepEditingTopicVisible(node.svgX, node.svgY, node.width, node.height);
			}
			if (refit && this.rendered && entry.contentRect.width > 0 && entry.contentRect.height > 0) {
				this.fitInitialView();
			}
			this.updateOverviewButton();
			this.positionLinks(true);
		});
		this.resizeObserver.observe(this.viewportEl);
		if (Platform.isMobile) this.resizeObserver.observe(this.contentEl);
		const visual = this.contentEl.win.visualViewport;
		if (Platform.isMobile && visual) {
			const syncKeyboard = () => this.syncKeyboardInset();
			visual.addEventListener('resize', syncKeyboard);
			visual.addEventListener('scroll', syncKeyboard);
			this.register(() => {
				visual.removeEventListener('resize', syncKeyboard);
				visual.removeEventListener('scroll', syncKeyboard);
			});
		}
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
			if (this.editor?.isOpen() || this.notePopover?.isOpen() || this.stylePanel?.isOpen() || this.linkPanel?.isOpen()) return;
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
			if (!this.viewportEl.isShown()) return;
			if (this.renderPending) {
				this.renderMap();
				return;
			}
			const svg = this.rendered?.svg;
			if (!svg?.isConnected || this.editor.isOpen()) return;
			const drift = labelTextDrift(svg);
			const stale = hasStaleLabelBoxes(this.rendered!.nodes.values());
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
		this.revision++;
		this.linkPanel?.close();
		this.linkNav?.reset();
		this.mobile?.clearUndo();
		this.destination?.close();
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
		if (this.file) this.saveReadingPosition(this.file);
		this.excerpts?.reset();
		this.endDrag(true);
		this.resizeObserver?.disconnect();
		this.resizeObserver = null;
		if (this.file) this.releaseLinkedEditors(this.file.path);
		this.stopLayoutMotion();
		this.viewport?.destroy();
		this.contentEl.empty();
		this.plugin.syncActiveStatusBar();
	}

	private saveReadingPosition(file: TFile): void {
		if (!this.readingStored && this.rendered && !this.renderPending && !this.needsFit && this.getCurrentLayout() === 'compact') {
			this.readingStored = true;
			rememberOutline(this.app, file.path, this.rendered, this.viewport, this.selectedId, () => this.getLineIndex());
		}
	}

	async onUnloadFile(file: TFile): Promise<void> {
		this.revision++;
		this.editor?.commitAndClose();
		this.notePopover?.saveAndClose();
		this.linkPanel?.close();
		this.saveReadingPosition(file);
		this.linkNav?.reset();
		this.widths.clear();
		this.excerpts?.reset();
		this.blockModal?.close();
		this.releaseLinkedEditors(file.path);
		this.linkedSent = null;
		this.searchUnfolded.clear();
		this.closeSearch(false);
		await super.onUnloadFile(file);
	}

	private committedRevision() {
		// The provisional row exists only in the live tree, never in saved or linked Markdown.
		const doc = this.draft?.before ?? this.doc;
		if (this.written?.doc !== doc) this.written = writeRevision(doc);
		return this.written;
	}

	getViewData(): string {
		if (this.locked) return this.lastSavedText;
		const { text } = this.committedRevision().serialized;
		if (!this.draft) this.lastSavedText = text;
		return text;
	}

	setViewData(data: string, clear: boolean): void {
		if (!clear && data === this.lastSavedText) {
			return;
		}
		this.linkPanel?.close();
		this.linkNav?.reset();
		this.endDrag(true);
		this.destination?.close();
		this.destination = undefined;
		this.blockModal?.close();
		const draft = this.draft;
		const previous = draft?.before ?? this.doc;
		const oldSelection = this.selectedId;
		const next = parseDoc(data);
		const editing = this.editor?.activeNodeId;
		const anchor = draft?.anchor ?? editing ?? this.notePopover?.activeNodeId;
		const field = draft ? (draft.siblingBefore === undefined ? 'anchor' : 'sibling')
			: editing ? 'title' : this.notePopover?.editingTail ? 'tail' : 'notes';
		const match = !clear && anchor && !this.locked ? matchEditingTopic(previous, next, anchor, field) : undefined;
		const input = this.editor?.draftText ?? this.notePopover?.draftText;
		const original = !draft && anchor ? findNode(previous.root, anchor) : undefined;
		const initial = !original ? '' : editing ? (original === previous.root && previous.mode === 'file'
			? this.file?.basename : editableTitle(original.text)) :
			(field === 'tail' ? original.section?.tail : original.notes)?.join('\n');
		const unsaved = input !== initial && !this.locked ? input : undefined;
		if (!match || !editing) this.editor?.close(false);
		if (!match || editing) this.notePopover?.close(false);
		this.imagePreview?.close(false);
		this.updateMobileBarVisibility();
		this.lastSavedText = data;
		this.draft = undefined;
		this.previewedUrls.clear();
		if (draft) {
			this.selectedId = draft.before.selectedId;
			if (draft.folded) this.collapsedIds.add(draft.folded);
		}
		this.doc = next;
		this.graph = undefined;
		if (clear) this.exportLinks = undefined;
		this.written = undefined;

		// Snapshots contain whole trees. An external edit cannot be undone with a tree from
		// before the edit. Echoes of our own saves have already returned above.
		this.undoStack = [];
		this.redoStack = [];
		this.updateHistoryUi();
		if (clear) {
			this.refreshAccess();
			this.deferredAnchor = undefined;
			this.balancedSplit = undefined;
			this.collapsedIds.clear();
			this.searchUnfolded.clear();
			this.focusMode = false;
			this.focusOrigin = undefined;
			this.activeTag = null;
			this.updateFocusUi();
			// Each note keeps its own palette and topic style.
			this.applyAppearanceClasses();
			this.stylePanel?.refresh();
			this.selectedId = this.doc.root.id;
			this.needsFit = true;
			this.resumeOnOpen = true;
			this.readingStored = false;
			this.openingFit = null;
		} else {
			this.carryOverState(previous);
			if (match) {
				this.selectedId = match.id;
				for (const n of (pathTo(this.doc.root, match.id) ?? []).slice(0, -1)) this.collapsedIds.delete(n.id);
				if (editing) {
					const topic = draft ? this.previewDraft(match.id, draft.siblingBefore) : match;
					if (topic) this.editor.retarget(topic.id);
				} else this.notePopover.retarget(match.id);
			}
		}

		if (clear) this.renderMap();
		else this.redrawAt(this.selectedId, oldSelection);
		if (match && this.selectedId) {
			this.revealNode(this.selectedId, false);
			this.syncEditorPosition();
		} else if (unsaved) {
			recoverDraft(this.app, unsaved);
		}
		if (clear && this.app.workspace.getActiveViewOfType(SproutMapView) === this) {
			this.focusCanvas();
		}
	}

	clear(): void {
		this.linkPanel?.close();
		this.linkNav?.reset();
		this.endDrag(true);
		this.destination?.close();
		this.destination = undefined;
		this.focusOrigin = undefined;
		this.draft = undefined;
		this.excerpts?.reset();
		this.blockModal?.close();
		this.editor?.close(false);
		this.notePopover?.close(false);
		this.imagePreview?.close(false);
		this.searchUnfolded.clear();
		this.closeSearch(false);
		this.doc = parseDoc('');
		this.graph = undefined;
		this.linkLayer = undefined;
		this.written = undefined;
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
		this.stopLayoutMotion();
		this.stageEl?.empty();
		this.rendered = null;
		this.updateOverviewButton();
		this.renderPending = false;
		this.deferredAnchor = undefined;
		this.renderedStyle = undefined;
		this.balancedSplit = undefined;
	}

	/** A lock must not save a second pane's unfinished copy of the note. */
	canLock(shared: boolean): boolean {
		if (this.locked) return true;
		if (this.editor?.isComposing() || this.notePopover?.isComposing()) return false;
		return !shared || !(this.editor?.isOpen() || this.notePopover?.isOpen());
	}

	isReadOnly(): boolean {
		return this.locked;
	}

	toggleReadOnly(): void {
		if (!this.file) return;
		void this.plugin.setReadOnly(this.file.path, !this.locked);
		if (!this.editor.isOpen() && !this.notePopover.isOpen()) this.viewportEl.focus({ preventScroll: true });
	}

	/** Finish the old editing session before changing access. Browsing never creates history. */
	refreshAccess(): void {
		if (!this.lockBtn) return;
		const next = readOnlyFor(this.plugin.settings, this.file?.path, Platform.isMobile);
		if (next !== this.locked) {
			this.linkPanel?.close();
			this.linkNav?.cancel();
			this.cancelPress?.();
			this.endDrag(true);
			this.destination?.close();
			this.lastNodeTap = null;
			this.editor.commitAndClose();
			this.notePopover.saveAndClose();
			this.stylePanel.close(false);
			this.locked = next;
			this.accessVersion++;
			this.updateHistoryUi();
			this.updateMobileBarVisibility();
			this.updateMobileActions();
		}
		this.contentEl.toggleClass('sm-read-only', next);
		this.lockBtn.setIcon(next ? ICONS.lock : ICONS.unlock).setTooltip(t(next ? 'unlockMap' : 'lockMap'));
		const button = this.lockBtn.buttonEl;
		button.toggleClass('is-active', next);
		button.setAttribute('aria-pressed', String(next));
	}

	private addAccessItems(menu: Menu): void {
		const path = this.file?.path;
		if (!path) return;
		const mobile = Platform.isMobile;
		const own = this.plugin.settings.noteAccess[path]?.[mobile ? 'mobile' : 'desktop'];
		const locked = this.locked;
		menu.addItem(item => item.setTitle(t(locked ? 'unlockMap' : 'lockMap')).setIcon(locked ? ICONS.unlock : ICONS.lock)
			.onClick(() => { if (this.file?.path === path && this.locked === locked) this.toggleReadOnly(); }));
		if (own !== undefined) menu.addItem(item => item.setTitle(t('followAccessDefault')).setIcon('rotate-ccw')
			.onClick(() => { if (this.file?.path === path) void this.plugin.setReadOnly(path, null); }));
	}

	refreshFromSettings(): void {
		this.refreshAccess();
		this.applyAppearanceClasses();
		this.stylePanel?.refresh();
		const hideHints = !this.plugin.settings.showShortcutHints;
		if (this.hintEl && this.hintEl.hasClass('is-hidden') !== hideHints) {
			this.hintEl.toggleClass('is-hidden', hideHints);
			this.updateStatusBarClearance();
		}
		const next = this.style();
		if (!needsMapRender(this.renderedStyle, next)) return;
		if (this.renderedStyle?.layout === next.layout) this.redrawAt(this.selectedId);
		else this.renderMap();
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
		const peers = this.relatedLines(index);
		showLinkedLine(file.path, line, line === null ? null : (index.lines[line] ?? null), true, peers);
		this.linkedSent = { id: this.selectedId, line, related: JSON.stringify(peers) };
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
		this.viewport.fit(this.rendered.width, this.rendered.height, false, true);
		// Keep long outlines readable. Explicit Fit still shows the whole map.
		const outline = this.getCurrentLayout() === 'compact';
		const root = this.rendered.nodes.get(this.doc.root.id);
		const readableScale = Math.min(1, (outline ? 13 : 12) / this.style().fontSize);
		if (this.resumeOnOpen) {
			this.resumeOnOpen = false;
			if (outline && this.file) {
				const id = resumeOutline(this.app, this.file.path, this.rendered, this.viewport, readableScale, () => this.getLineIndex());
				if (id) {
					this.selectNode(id, false);
					return;
				}
			}
		}
		if ((outline || Platform.isMobile) && root && this.viewport.scale < readableScale) {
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
		this.openingFit = null;
		this.viewport.fit(this.rendered.width, this.rendered.height, animate);
	}

	private fitAfterLayoutChange(): void {
		if (this.getCurrentLayout() === 'compact') this.fitInitialView();
		else this.fitToView(true);
	}

	expandAll(): void {
		this.linkNav?.keepFold();
		if (this.collapsedIds.size === 0) return;
		this.collapsedIds.clear();
		this.redrawAt(null);
		this.fitAfterLayoutChange();
	}

	collapseAllBranches(): void {
		this.linkNav?.keepFold();
		this.collapsedIds.clear();
		for (const child of this.doc.root.children) {
			if (child.children.length > 0) this.collapsedIds.add(child.id);
		}
		this.restoreVisibleSelection();
		this.redrawAt(null);
		this.fitAfterLayoutChange();
	}

	async copyMarkdown(nodeId?: string): Promise<void> {
		if (!await this.writeMarkdown(nodeId)) return;
		this.flashShareSuccess();
		new Notice(nodeId && nodeId !== this.doc.root.id ? t('noticeBranchCopied') : t('noticeMapCopied'));
	}

	private confirmRemoval(id: string, cut: boolean): boolean {
		if (this.locked || this.draft || id === this.doc.root.id) return false;
		const node = findNode(this.doc.root, id);
		if (!node) return false;
		const graph = this.connections();
		const { file, accessVersion, revision } = this;
		const pending = reviewBranchRemoval(this.app, graph, node, cut, n => this.topicName(n), () => {
			if (this.locked || this.draft || this.graph !== graph || this.file !== file || this.accessVersion !== accessVersion || this.revision !== revision ||
				this.stageEl?.isConnected === false || this.editor?.isOpen() || this.notePopover?.isOpen() ||
				(cut && this.selectedId !== id)) {
				new Notice(t('linkStale'));
				return;
			}
			if (cut) void this.performCut(id);
			else this.performDelete(id);
		});
		return !pending;
	}

	private async cutBranch(id: string): Promise<void> {
		if (this.confirmRemoval(id, true)) await this.performCut(id);
	}

	private async performCut(id: string): Promise<void> {
		const { doc, file, revision, accessVersion } = this;
		if (!await this.writeMarkdown(id)) return;
		if (this.locked || this.doc !== doc || this.file !== file || this.revision !== revision ||
			this.accessVersion !== accessVersion || this.selectedId !== id || this.stageEl?.isConnected === false ||
			this.editor?.isOpen() || this.notePopover?.isOpen() || this.drag) {
			new Notice(t('noticeCutChanged'));
			return;
		}
		this.performDelete(id);
		new Notice(t('noticeCut'));
	}

	private async writeMarkdown(nodeId?: string): Promise<boolean> {
		if (this.draft) return false;
		let text: string;
		if (nodeId && nodeId !== this.doc.root.id) {
			const target = findNode(this.doc.root, nodeId);
			if (!target) return false;
			const lines: string[] = [];
			writeList([branchForClipboard(this.connections(), target)], this.doc.indent, lines);
			text = lines.join(this.doc.eol);
		} else {
			text = this.committedRevision().serialized.text;
		}
		try {
			await navigator.clipboard.writeText(text);
			return true;
		} catch {
			new Notice(t('noticeWriteClipFailed'));
			return false;
		}
	}

	copyAsImage(): Promise<void> {
		return this.prepareImage('copy');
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
		const root = this.doc.root;
		const desc = this.rendered?.stats.get(root.id) ?? indexSubtrees(root).get(root.id)!;
		const totalNodes = desc.count + Number(this.doc.mode === 'item');
		const selfTask =
			this.doc.mode === 'item' && this.doc.root.task !== null && taskState(this.doc.root.task) !== 'cancelled'
				? { done: taskState(this.doc.root.task) === 'done' ? 1 : 0, total: 1 }
				: { done: 0, total: 0 };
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

	exportAsPng(): Promise<void> {
		return this.prepareImage('png');
	}

	exportAsSvg(): Promise<void> {
		return this.prepareImage('svg');
	}

	private async prepareImage(format: 'copy' | 'png' | 'svg'): Promise<void> {
		if (!this.rendered || this.exporting) return;
		this.exporting = true;
		const progress = Platform.isMobile ? new Notice(t('exportPreparing'), 0) : null;
		const file = this.file;
		try {
			const svg = this.rendered.svg;
			const style = this.style().nodeStyle;
			const links = this.includeLinks() ? this.linkLayer : undefined;
			const blob = format === 'svg'
				? new Blob([buildStandaloneSvg(svg, this.contentEl, style, undefined, links).svg], { type: 'image/svg+xml' })
				: await mapToPng(svg, this.contentEl, style, Platform.isMobile, links);
			if (file !== this.file || !this.stageEl.isConnected) return;
			if (format === 'copy') {
				await copyPngBlobToClipboard(blob);
				this.flashShareSuccess();
				new Notice(t('noticeImageCopied'));
			} else {
				await this.deliver(blob, format, t(format === 'png' ? 'noticePngExported' : 'noticeSvgExported'));
			}
		} catch (error) {
			new Notice(t(error instanceof PngSizeError ? 'noticePngTooLarge' :
				format === 'copy' ? 'noticeImageCopyFailed' : 'noticeExportFailed'));
		} finally {
			progress?.hide();
			this.exporting = false;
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

	private topicName(node: MapNode): string {
		if (node === this.doc.root && this.doc.mode === 'file') return this.file?.basename ?? t('untitledNote');
		return displayText(node.text, this.doc.references) || t('topicPlaceholder');
	}

	private connections(): CrossLinks {
		return this.graph ??= new CrossLinks(this.doc, path => this.linksHere(path));
	}

	private linksHere(path: string): boolean {
		return !!this.file && this.app.metadataCache.getFirstLinkpathDest(path, this.file.path)?.path === this.file.path;
	}

	private currentLinkStatus() {
		return {
			graph: this.connections(), mode: this.style().crossLinks,
			selected: this.selectedId, overview: this.viewport.isOverview,
			expanded: this.linkLayer?.visibleCount ?? 0, locked: this.locked,
		};
	}

	private addLinkOverview(menu: Menu): void {
		const status = this.currentLinkStatus();
		const { title } = linkStatus(status);
		const missing = status.graph.unresolved.size ? ' · ' + t('linkUnresolved') : '';
		menu.addItem(item => item.setTitle(title + missing).setIcon('link')
			.onClick(() => this.deferAfterMenu(() => this.showLinkOverview())));
	}

	private showLinkOverview(missingFrom?: string): void {
		if (this.draft || this.editor.isOpen() || this.notePopover.isOpen()) return;
		const status = this.currentLinkStatus();
		const { graph, selected } = status;
		const valid = () => {
			if (graph === this.graph && this.stageEl.isConnected) return true;
			new Notice(t('linkStale'));
			return false;
		};
		const canAdd = selected && !status.locked && graph.nodes.has(selected) &&
			(graph.neighbours.get(selected)?.size ?? 0) < graph.nodes.size - 1;
		openLinkOverview(this.app, {
			...status, title: n => this.topicName(n), index: () => this.getLineIndex(),
			visible: id => !!this.rendered?.nodes.has(id),
			add: canAdd ? () => { if (valid()) this.startLink(selected); } : undefined,
			repair: line => { if (valid()) void this.switchToMarkdown(line); },
			open: (from, to) => {
				if (!valid()) return;
				if (selected === to || (selected !== from && !this.rendered?.nodes.has(from) && this.rendered?.nodes.has(to))) {
					[from, to] = [to, from];
				}
				if (selected && selected !== from) this.followLink(selected, from, false);
				else this.locate(from, false);
				this.openLinks(from, to);
			},
		}, missingFrom);
	}

	private positionLinks(reveal = false): void {
		const id = this.linkPanel?.source;
		if (!id) return;
		const node = this.rendered?.nodes.get(id);
		if (!node) {
			this.linkPanel?.close();
			return;
		}
		this.linkPanel?.position(node.el.getBoundingClientRect(), this.statusOverlap,
			this.getCurrentLayout() === 'compact', this.viewportEl.getBoundingClientRect().top, reveal);
		if (reveal) this.restoreSheetPan = this.revealAboveLinkSheet(id);
	}

	private openLinks(id: string, target?: string): void {
		if (!this.rendered?.nodes.has(id)) return;
		this.linkPanel?.close();
		this.selectNode(id, false);
		this.linkNav?.cancel();
		this.stylePanel.close(false);
		const graph = this.connections();
		const { accessVersion, file, revision } = this;
		this.linkPanel?.open({
			id, target, graph, title: n => this.topicName(n),
			folded: target => !this.rendered?.nodes.has(target),
			preview: target => this.linkLayer?.show(id, target),
			jump: target => this.followLink(id, target),
			add: this.locked ? undefined : () => this.startLink(id),
			remove: this.locked ? undefined : link => reviewUnlink(this.app, graph, link, n => this.topicName(n), () => {
				if (this.locked || this.draft || this.graph !== graph || this.accessVersion !== accessVersion ||
					this.file !== file || this.revision !== revision || this.stageEl?.isConnected === false) {
					new Notice(t('linkStale'));
					return;
				}
				const before = this.snapshot();
				if (!removeCrossLink(graph, link.from, link.to)) {
					new Notice(t('linkUnsafe'));
					return;
				}
				this.pushUndo(before);
				this.commitChange();
				new Notice(t('crossLinkRemoved'));
			}),
			onClose: () => {
				this.restoreSheetPan?.();
				this.restoreSheetPan = undefined;
				this.linkLayer?.show(this.selectedId);
				this.viewportEl.focus({ preventScroll: true });
			},
		});
		this.positionLinks(true);
	}

	/** A bottom sheet must not cover the source. Undo only our own temporary pan. */
	private revealAboveLinkSheet(id: string): (() => void) | undefined {
		const top = this.linkPanel?.sheetTop?.();
		const node = this.rendered?.nodes.get(id);
		if (top === undefined || !node) return;
		const sheet = top - this.viewportEl.getBoundingClientRect().top;
		const view = this.viewport;
		const { width, height } = view.viewportSize;
		if (sheet <= 0 || height <= 0 || (!Platform.isMobile && width > 540)) return;
		view.finishAnimation();
		const topic = view.svgToViewport(node.svgX, node.svgY);
		const room = Math.min(sheet, height);
		const inset = Math.min(room / 2, node.height * view.scale / 2 + 12);
		const side = Math.min(width / 2, node.width * view.scale / 2 + 12);
		const dx = Math.max(side, Math.min(width - side, topic.x)) - topic.x;
		const dy = Math.max(inset, Math.min(room - inset, topic.y)) - topic.y;
		if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
		view.panBy(dx, dy, false);
		const { tx, ty, scale } = view;
		return () => {
			if (view.tx === tx && view.ty === ty && view.scale === scale) view.panBy(-dx, -dy, false);
		};
	}

	private startLink(from: string): void {
		if (this.locked || !this.rendered?.nodes.has(from) || this.draft || this.editor?.isOpen() || this.notePopover?.isOpen()) return;
		this.closeSearch(false);
		const graph = this.connections();
		if (!graph.nodes.has(from)) return;
		const targets = new Map(graph.nodes);
		targets.delete(from);
		for (const id of graph.neighbours.get(from)?.keys() ?? []) targets.delete(id);
		if (!targets.size) {
			new Notice(t('crossLinkUnavailable'));
			return;
		}
		this.selectNode(from, false);
		this.linkNav?.start(from, () => {
			this.destination = chooseDestination(this.app, this.doc, this.getDisplayText(), targets, id => {
				if (this.graph === graph && this.stageEl.isConnected) this.finishLink(id);
			}, () => { this.destination = undefined; }, t('crossLinkFind'));
		});
	}

	private finishLink(to: string): void {
		const from = this.linkNav?.source;
		if (this.locked || !from) return;
		const before = this.snapshot();
		const issue = addCrossLink(this.doc, this.connections(), from, to);
		if (issue) {
			new Notice(t(issue));
			return;
		}
		this.linkNav?.cancel();
		this.pushUndo(before);
		this.selectedId = from;
		this.commitChange();
		this.revealNode(from);
		new Notice(t('crossLinkAdded'));
	}

	private followLink(from: string, to: string, animate = true): void {
		const node = this.rendered?.nodes.get(from);
		const source = from === this.doc.root.id ? this.doc.root : this.connections().nodes.get(from);
		const path = pathTo(this.doc.root, to);
		if (!node || !source || !path || !this.linkNav) return;
		const opened = new Set<string>();
		for (const n of path.slice(0, -1)) {
			if (this.collapsedIds.delete(n.id)) opened.add(n.id);
		}
		this.linkNav.remember(node, this.topicName(source), this.viewport, opened, this.activeTag);
		if (this.activeTag) {
			this.activeTag = null;
			this.refreshFocus();
		}
		if (opened.size) this.renderMap(true);
		this.selectNode(to, false);
		this.locate(to, animate);
	}

	private returnFromLink(): void {
		if (this.editor?.isComposing() || this.notePopover?.isComposing()) return;
		this.editor?.commitAndClose();
		this.notePopover?.saveAndClose();
		this.openingFit = null;
		const origin = this.linkNav?.pop();
		if (!origin) return;
		const path = pathTo(this.doc.root, origin.id);
		if (!path) return;
		for (const id of origin.opened) this.collapsedIds.add(id);
		for (const n of path.slice(0, -1)) this.collapsedIds.delete(n.id);
		this.selectedId = origin.id;
		if (origin.tag) {
			this.activeTag = origin.tag;
			this.updateFocusUi();
		}
		this.renderMap(true);
		const node = this.rendered?.nodes.get(origin.id);
		if (!node) return;
		this.viewport.scale = origin.scale;
		this.viewport.centerOn(node.svgX + origin.dx, node.svgY + origin.dy);
		this.viewportEl.focus({ preventScroll: true });
	}

	private locate(id: string, animate = true): void {
		const layout = this.rendered?.nodes.get(id);
		if (!layout) return;
		this.openingFit = null;
		this.viewport.scale = Math.max(this.viewport.scale, Math.min(1, 13 / this.style().fontSize));
		this.viewport.centerOn(layout.svgX, layout.svgY, animate);
	}

	private updatePath(): void {
		if (!Platform.isMobile || !this.focusMode || !this.focusBannerLabelEl) return;
		const label = this.focusBannerLabelEl;
		label.empty();
		const chain = pathTo(this.doc.root, this.selectedId ?? this.doc.root.id) ?? [];
		for (const node of chain) {
			const name = this.topicName(node);
			const btn = label.createEl('button', { text: name, attr: { type: 'button' } });
			if (node.id === this.selectedId) btn.setAttribute('aria-current', 'location');
			btn.addEventListener('click', () => {
				this.selectNode(node.id, false);
				this.locate(node.id);
			});
		}
		label.scrollLeft = label.scrollWidth;
	}

	toggleFocusMode(force?: boolean): void {
		const next = force !== undefined ? force : !this.focusMode;
		if (next === this.focusMode) return;
		this.linkNav?.forgetTags();
		this.focusMode = next;
		if (next) this.activeTag = null;
		this.refreshFocus();
		if (!Platform.isMobile || !this.viewport) return;
		if (next) {
			const { width, height } = this.viewportEl.getBoundingClientRect();
			const center = this.viewport.viewportToSvg(width / 2, height / 2);
			this.focusOrigin = { ...center, scale: this.viewport.scale };
			this.locate(this.selectedId ?? this.doc.root.id);
		} else if (this.focusOrigin) {
			this.viewport.scale = this.focusOrigin.scale;
			this.viewport.centerOn(this.focusOrigin.x, this.focusOrigin.y);
			this.focusOrigin = undefined;
		}
	}

	toggleTagHighlight(tag: string | null): void {
		this.linkNav?.forgetTags();
		const next = tag && this.activeTag?.toLowerCase() === tag.toLowerCase() ? null : tag;
		this.activeTag = next;
		if (next) {
			this.focusMode = false;
			this.focusOrigin = undefined;
		}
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
		if (this.locked) return;
		const before = this.getCurrentLayout();
		await this.plugin.setStyleForFile(this.file?.path, patch);
		if (this.getCurrentLayout() !== before) this.fitAfterLayoutChange();
	}

	async setLayout(layout: LayoutId): Promise<void> {
		if (layout === this.getCurrentLayout()) return;
		await this.applyStyle({ layout });
	}

	async cycleLayout(): Promise<void> {
		if (this.locked) return;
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
			if (this.focusMode) this.toggleFocusMode(false);
			else this.toggleTagHighlight(null);
			this.viewportEl.focus({ preventScroll: true });
		});
	}

	private updateFocusUi(): void {
		this.focusBtnEl?.toggleClass('is-active', this.focusMode);
		this.focusBtnEl?.setAttribute('aria-pressed', String(this.focusMode));
		const showBanner = this.focusMode || this.activeTag !== null;
		this.focusBannerEl?.toggleClass('is-hidden', !showBanner);
		this.headerBarEl?.toggleClass('sm-browsing', this.focusMode);
		if (Platform.isMobile && this.focusMode) return this.updatePath();
		if (this.focusBannerLabelEl) {
			this.focusBannerLabelEl.setText(
				this.activeTag ? `${t('tagFilterPrefix')}: #${this.activeTag}` : t('focusModeLabel'),
			);
		}
	}

	private buildEmptyCta(): void {
		this.emptyStateEl.empty();
		this.emptyStateEl.createSpan({ text: t('emptyPrompt') });
		this.emptyStateEl.createSpan({ cls: 'sm-empty-locked', text: t('readOnlyEmpty') });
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

	private updateOverviewButton(): void {
		this.mapControls?.update(this.viewport, this.rendered);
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
				if (button !== this.lockBtn) this.viewportEl.focus({ preventScroll: true });
				onClick(evt);
			});
			return button;
		};
		const separator = () => this.toolbarEl.createDiv({ cls: 'sprout-map-tool-sep sm-tool-wide' });

		makeBtn(ICONS.search, withKeys(t('toolSearch'), ['Mod', 'F']), () => this.openSearch());
		if (Platform.isMobile) {
			const locate = makeBtn('compass', t('navigateMap'), () => {
				const menu = new Menu();
				this.addZoomItems(menu);
				this.showMenuBelow(menu, locate);
			}, 'sm-locate').buttonEl;
			locate.setAttribute('aria-haspopup', 'menu');
		}
		this.undoBtnEl = makeBtn(ICONS.undo, t('toolUndo'), () => this.undo(), 'sm-undo').buttonEl;
		this.undoBtnEl.disabled = true;
		if (Platform.isMobile) {
			this.redoBtnEl = makeBtn(ICONS.undo, t('mobileRedo'), () => this.redo(), 'sm-redo is-hidden').buttonEl;
		}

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
		this.styleBtnEl = makeBtn(ICONS.brush, t('toolStyle'), () => this.stylePanel.toggle(this.styleBtnEl), 'sm-style-toggle').buttonEl;
		this.styleBtnEl.setAttribute('aria-haspopup', 'dialog');
		this.styleBtnEl.setAttribute('aria-expanded', 'false');

		separator();

		this.shareBtnEl = makeBtn(ICONS.share, t('toolExport'), () => this.openExportMenu(), 'sm-tool-wide').buttonEl;
		this.shareBtnEl.setAttribute('aria-haspopup', 'menu');
		this.lockBtn = makeBtn(ICONS.unlock, t('lockMap'), () => this.toggleReadOnly(), 'sm-lock');
		this.lockBtn.buttonEl.addEventListener('pointerdown', evt => evt.preventDefault());
		this.moreBtnEl = makeBtn(ICONS.more, t(Platform.isMobile ? 'mobileMap' : 'toolMapActions'), () => this.openMoreMenu()).buttonEl;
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
		sections.push(m => this.addAccessItems(m));
		sections.push(m => this.addLinkOverview(m));
		const browsing = Platform.isMobile && (this.focusMode || this.activeTag);
		if (browsing || (!this.locked && hidden(this.styleBtnEl))) {
			sections.push(m => {
				if (browsing) m.addItem(item => item.setTitle(t('toolSearch')).setIcon(ICONS.search).onClick(() => this.openSearch()));
				if (this.locked) return;
				if (browsing) {
					m.addItem(item => item.setTitle(t('toolUndo')).setIcon(ICONS.undo)
						.setDisabled(!this.undoStack.length).onClick(() => this.undo()));
					if (this.redoStack.length) m.addItem(item => item.setTitle(t('mobileRedo')).setIcon('redo').onClick(() => this.redo()));
				}
				m.addItem(item => item.setTitle(t('toolStyle')).setIcon(ICONS.brush).onClick(() => this.stylePanel.toggle(this.moreBtnEl)));
			});
		}
		if (!Platform.isMobile && hidden(this.zoomChipEl)) sections.push((m) => this.addZoomItems(m));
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
		if (!Platform.isMobile) return;
		this.mobile = new MobileActions(this.mobileBarEl, this.viewportEl, (action, evt, id) => {
			if (id === (this.selectedId ?? this.doc.root.id)) this.runMobileAction(action, evt);
		});
		this.updateMobileActions();
	}

	private runMobileAction(action: MobileAction, evt: MouseEvent): void {
		if (this.locked || this.linkNav?.source) return;
		const id = this.selectedId ?? this.doc.root.id;
		switch (action) {
			case 'edit': return this.openInlineEditor(id, false);
			case 'child': return this.triggerAddChild(id);
			case 'sibling': return this.triggerAddSibling(id, false);
			case 'task': return this.toggleTask(id, findNode(this.doc.root, id)?.task !== null);
			case 'note': return this.openNotePopover(id);
			case 'remove': return this.deleteNode(id);
			case 'expand': case 'collapse': return this.toggleAllBranches();
			case 'more': return this.openContextMenu(evt, id);
		}
	}

	private updateHistoryUi(): void {
		this.mobile?.clearUndo();
		if (this.undoBtnEl) this.undoBtnEl.disabled = this.locked || this.undoStack.length === 0;
		this.redoBtnEl?.toggleClass('is-hidden', this.locked || this.redoStack.length === 0);
	}

	private updateMobileActions(): void {
		const path = this.selectedId ? pathTo(this.doc.root, this.selectedId) : [this.doc.root];
		if (!path) return;
		const node = path[path.length - 1]!;
		if (this.mapControls) {
			const related = this.renderedStyle?.crossLinks === 'hidden' ? 0 : this.connections().neighbours.get(node.id)?.size ?? 0;
			this.mapControls.describe(this.topicName(node), path.length, node.children.length ? this.collapsedIds.has(node.id) : null,
				related, this.viewport.scale, this.locked);
		}
		if (!this.mobile) return;
		const root = node === this.doc.root;
		this.updatePath();
		if (this.locked) return;
		this.mobile.update({ id: node.id, root, virtual: root && this.doc.mode === 'file', task: node.task,
			branch: node.children.length > 0, fold: this.foldBtn.buttonEl.disabled ? null :
				this.foldBtn.buttonEl.dataset.fold === 'expand' ? 'expand' : 'collapse' });
	}

	private syncKeyboardInset(): void {
		// Obsidian normally resizes the leaf itself. Reserve only the remaining occluded height.
		if (!Platform.isMobile) return;
		const visual = this.contentEl.win.visualViewport;
		const editing = this.editor.isOpen() || this.notePopover.isOpen() || this.searchBar?.isOpen();
		const overlap = editing && visual && visual.scale === 1
			? Math.max(0, this.contentEl.getBoundingClientRect().bottom - visual.height - visual.offsetTop) : 0;
		this.contentEl.setCssProps({ '--sm-keyboard-overlap': Math.ceil(overlap) + 'px' });
	}

	private updateMobileBarVisibility(): void {
		if (!this.mobileBarEl) return;
		const busy = this.editor.isOpen() || this.notePopover.isOpen() || this.imagePreview.isOpen() || this.stylePanel.isOpen();
		if (busy) this.mobile?.clearUndo();
		this.mobileBarEl.toggleClass('is-hidden', this.locked || busy || !!this.searchBar?.isOpen() || !!this.linkNav?.source);
		this.contentEl.toggleClass('sm-overlay-open', busy);
		this.syncKeyboardInset();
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
	private bindEvents(handledTap: (event: PointerEvent) => void): void {
		const win = this.viewportEl.win;
		let pressed: TouchAction | null = null;
		let lastTouchOnTopic = -Infinity;
		const cancelPress = () => {
			pressed?.finish();
			pressed = null;
		};
		this.cancelPress = cancelPress;
		this.register(cancelPress);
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
			if (!target || this.emptyStateEl.contains(target) || target.closest('.sm-link-nav')) return;
			const control = this.mapControls?.controlFor(target);
			if (control) {
				evt.preventDefault();
				evt.stopPropagation();
				if (evt.pointerType !== 'touch') return;
			}

			if (evt.pointerType === 'touch' && (control || target.closest('.sprout-map-surface'))) {
				evt.stopPropagation();
				// Keep the stream alive if selection or editing replaces the original SVG target.
				try {
					this.viewportEl.setPointerCapture(evt.pointerId);
				} catch {
					// The browser may have already cancelled this pointer.
				}
				if (pressed && pressed.id !== evt.pointerId) {
					const first = pressed;
					cancelPress();
					this.viewport.handoffPinch(first.id, first.lastX, first.lastY, evt);
					return;
				}
				// A second finger may land on a node or action. Pinching takes priority over tapping it.
				if (this.viewport.hasPointers) {
					this.viewport.startPan(evt);
					return;
				}
			}
			if (evt.pointerType === 'touch' && this.drag?.pointerType === 'touch' && this.drag.pointerId !== evt.pointerId) {
				this.lastNodeTap = null;
				const first = this.drag;
				this.endDrag(true);
				this.viewport.handoffPinch(first.pointerId, first.lastX, first.lastY, evt);
				return;
			}
			if (control) {
				this.lastNodeTap = null;
				lastTouchOnTopic = evt.timeStamp;
				pressed = new TouchAction(win, evt, control, () => control.click());
				return;
			}
			if (evt.pointerType === 'touch' && target.closest('.sprout-map-surface')) {
				const editing = this.editor.activeNodeId;
				// While typing, a tap can finish the edit and select a topic, never trigger a second change.
				const docked = Platform.isMobile && !!editing;
				if (!docked) target = touchTarget(this.viewportEl, this.rendered, this.viewport, target, evt.clientX, evt.clientY);
				lastTouchOnTopic = target.closest('g.pele-node') ? evt.timeStamp : -Infinity;
				const action = docked ? null : this.quickAction(target);
				if (action || editing || this.notePopover.isOpen()) {
					evt.preventDefault();
					this.lastNodeTap = null;
					const nodeId = target.closest('g.pele-node')?.getAttribute('data-id');
					const composing = this.editor.isComposing() || this.notePopover.isComposing();
					pressed = new TouchAction(win, evt, action?.control ?? target, () => {
						if (editing !== this.editor.activeNodeId || composing || this.editor.isComposing() || this.notePopover.isComposing()) return;
						if (docked && nodeId === editing) return;
						if (this.imagePreview.isOpen()) this.imagePreview.close(false);
						if (this.notePopover.isOpen()) this.notePopover.saveAndClose();
						this.editor.commitAndClose();
						if (action && this.rendered?.nodes.has(action.id)) action.run();
						else if (nodeId && this.rendered?.nodes.has(nodeId)) this.selectNode(nodeId, false);
					}, action?.hold);
					return;
				}
			}

			// Image preview popover: clicking outside closes cleanly and lets the click continue.
			if (this.imagePreview.isOpen()) {
				if (this.imagePreview.containsTarget(target)) return;
				this.imagePreview.close(false);
			}

			// Dismissing the reader must not consume the start of a mouse or pen pan.
			if (this.locked && this.notePopover.isOpen() && !this.notePopover.containsTarget(target)) {
				this.notePopover.cancelAndClose();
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
				if (Platform.isMobile && (this.editor.isComposing() || target.closest('g.pele-node')?.getAttribute('data-id') === this.editor.activeNodeId)) {
					evt.preventDefault();
					return;
				}
				const pendingAddId = Platform.isMobile ? null : target.closest('[data-action="add-child"]')?.getAttribute('data-id') ?? null;
				const pendingCollapseId = Platform.isMobile ? null : target.closest('[data-action="toggle-collapse"]')?.getAttribute('data-id') ?? null;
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

			const action = this.quickAction(target);
			if (action) {
				evt.preventDefault();
				evt.stopPropagation();
				if (action.control.getAttribute('data-action') === 'cross-line') {
					// A drag that starts over a line should still pan the canvas.
					pressed = new TouchAction(win, evt, action.control, action.run);
				} else action.run();
				return;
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
				if (!this.locked && evt.pointerType !== 'touch') this.selectNode(id, false);
				let longPressTimer: number | null = null;
				if (evt.pointerType === 'touch') {
					const cx = evt.clientX;
					const cy = evt.clientY;
					longPressTimer = window.setTimeout(() => {
						if (!this.drag || this.drag.nodeId !== id || this.drag.active) return;
						this.drag.longPressFired = true;
						if (Platform.isMobile) this.contentEl.win.navigator.vibrate?.(10);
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
					started: evt.timeStamp,
					moved: false,
					startX: evt.clientX,
					startY: evt.clientY,
					lastX: evt.clientX,
					lastY: evt.clientY,
					active: false,
					canDrag: !this.locked && id !== this.doc.root.id && (evt.pointerType !== 'touch' || alreadySelected),
					editOnRelease: !this.locked && alreadySelected,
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
			if (pressed?.id === evt.pointerId) {
				const tap = pressed;
				if (evt.type === 'pointermove' && !tap.moved(evt)) return;
				pressed = null;
				handledTap(evt);
				tap.finish(evt);
				if (evt.type === 'pointermove') {
					this.viewport.startPan(evt, tap.x, tap.y);
					this.viewport.movePan(evt);
				}
				return;
			}
			if (this.drag?.pointerId === evt.pointerId) {
				if (evt.type === 'pointermove') this.handleDragMove(evt);
				else {
					if (evt.type === 'pointerup') this.drag.tracker?.move(evt.clientX, evt.clientY);
					const moved = this.drag.moved || Math.hypot(evt.clientX - this.drag.startX, evt.clientY - this.drag.startY) >= TAP_SLOP;
					this.endDrag(evt.type !== 'pointerup' || (!this.drag.active && moved && (this.locked || this.drag.pointerType === 'touch')));
				}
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
			cancelPress();
			this.endDrag(true);
			this.viewport.resetPointers();
		});

		// Double-click: edit topic on node (using live hit-testing across SVG re-renders), or fit to view on empty canvas.
		this.registerDomEvent(this.viewportEl, 'dblclick', (evt: MouseEvent) => {
			// Touch taps already run on pointerup. Chromium also synthesizes a dblclick after two taps.
			if (evt.timeStamp - lastTouchOnTopic < 500 || this.editor.isOpen() || this.notePopover.isOpen() || this.imagePreview.isOpen()) return;
			const liveTarget =
				this.viewportEl.ownerDocument.elementFromPoint(evt.clientX, evt.clientY) ??
				(evt.targetNode?.instanceOf(Element) ? evt.targetNode : null);
			if (!liveTarget) return;
			if (liveTarget.closest('[data-action], svg.pele-icon')) return;
			const nodeEl = liveTarget.closest('g.pele-node');
			if (nodeEl) {
				const id = nodeEl.getAttribute('data-id');
				if (id) {
					evt.preventDefault();
					evt.stopPropagation();
					this.selectNode(id, false);
					if (this.locked) this.readTopic(id);
					else this.openInlineEditor(id, false, { selectAll: true });
				}
				return;
			}
			this.fitToView(true);
		});

		// Context menu (native Obsidian Menu).
		this.registerDomEvent(this.viewportEl, 'contextmenu', (evt: MouseEvent) => {
			if (this.editor.containsTarget(evt.targetNode) || this.notePopover.containsTarget(evt.targetNode)) return;
			evt.preventDefault();
			if (this.drag?.pointerType === 'touch' || pressed) return;
			const target = evt.target as Element | null;
			if (target?.closest('g.sm-tag')?.querySelector('title') && Platform.isMobile) return;
			const nodeEl = target?.closest('g.pele-node');
			const nodeId = nodeEl?.getAttribute('data-id') ?? null;
			if (nodeId) this.selectNode(nodeId, false);
			this.openContextMenu(evt, nodeId);
		});

		// Hover is temporary. Moving to the canvas restores the keyboard/touch selection.
		this.registerDomEvent(this.stageEl, 'pointerover', evt => {
			if (!this.linkLayer || evt.pointerType === 'touch' || this.drag || pressed || this.linkPanel?.isOpen()) return;
			if ((evt.target as Element).closest('[data-action="cross-line"]')) return;
			const id = (evt.target as Element).closest('g.pele-node')?.getAttribute('data-id');
			this.linkLayer.show(id ?? this.selectedId);
		});
		this.registerDomEvent(this.stageEl, 'pointerleave', () => {
			if (!this.linkPanel?.isOpen()) this.linkLayer?.show(this.selectedId);
		});

		// Native Obsidian hover preview for wikilinks inside topics.
		this.registerDomEvent(this.viewportEl, 'mouseover', (evt: MouseEvent) => {
			const target = evt.target as Element | null;
			if (target?.closest('.sm-preview, .sm-cross-badge') || this.linkNav?.source) return;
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
			if (this.editor.isOpen() || this.notePopover.isOpen() || this.stylePanel.isOpen() || this.linkPanel?.isOpen()) return;
			if (evt.key === 'Escape' && this.linkNav?.source) {
				evt.preventDefault();
				this.linkNav.cancel();
				return;
			}
			if (evt.key === 'Escape' && evt.targetNode !== this.viewportEl) {
				evt.preventDefault();
				this.viewportEl.focus({ preventScroll: true });
				return;
			}
			if (evt.targetNode?.instanceOf(HTMLButtonElement)) return;
			const target = evt.targetNode;
			if (target?.instanceOf(Element) && (evt.key === 'Enter' || evt.key === ' ')) {
				const index = this.previewIndex(target);
				const id = target.closest('g.pele-node')?.getAttribute('data-id');
				if (id && target.closest('.sm-cross-badge')) {
					evt.preventDefault();
					evt.stopPropagation();
					if (this.linkNav?.source) this.finishLink(id);
					else this.openLinks(id);
					return;
				}
				if (id && index !== undefined) {
					evt.preventDefault();
					evt.stopPropagation();
					this.openBlockPreview(id, index);
					return;
				}
			}
			// Focusable SVG controls have their own keyboard contract. Only the canvas edits topics.
			if (target === this.viewportEl) this.handleKeydown(evt);
		});

		this.registerDomEvent(win, 'keydown', (evt: KeyboardEvent) => {
			if (evt.defaultPrevented) return;
			if (this.editor.isOpen() || this.notePopover.isOpen() || this.stylePanel.isOpen() || this.linkPanel?.isOpen()) return;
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
		if (this.drag) {
			if (evt.key === 'Escape') this.endDrag(true);
			evt.preventDefault();
			return;
		}
		const mod = evt.metaKey || evt.ctrlKey;
		const key = evt.key;
		const validSelected =
			this.selectedId && findNode(this.doc.root, this.selectedId) ? this.selectedId : this.doc.root.id;
		this.selectedId = validSelected;
		const currentId = validSelected;
		if (!this.linkNav?.source && (key === 'ContextMenu' || (key === 'F10' && evt.shiftKey))) {
			const rect = this.rendered?.nodes.get(currentId)?.el.getBoundingClientRect();
			if (rect) {
				evt.preventDefault();
				this.openContextMenuAt(rect.left + rect.width / 2, rect.bottom, currentId);
			}
			return;
		}
		if (this.linkNav?.source && mod && ['x', 'v', 'z', 'y'].includes(key.toLowerCase())) {
			evt.preventDefault();
			return;
		}
		if (this.linkNav?.source && !mod) {
			if (key === 'Escape') this.linkNav.cancel();
			else if (key === 'Enter') this.finishLink(currentId);
			else if (key.startsWith('Arrow') && !evt.altKey && this.rendered) {
				const dir = key.slice(5).toLowerCase() as NavDirection;
				const next = findSpatialNeighbor(this.doc, this.rendered.nodes, currentId, dir, this.collapsedIds, this.getCurrentLayout());
				if (next) this.selectNode(next, true);
			} else if (key === 'Tab') return;
			evt.preventDefault();
			return;
		}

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
			if (!this.locked && currentId !== this.doc.root.id) {
				void this.cutBranch(currentId);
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

		if (this.locked && key !== '?') {
			if (key === 'Backspace' || key === 'Delete' || key === 'Enter' || key === 'F2') evt.preventDefault();
			return;
		}

		// Add child (Tab) / sibling (Enter).
		if (key === 'Tab' && !mod && !evt.shiftKey) {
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

	/** Keep the same point on screen even when a reparse changes topic IDs. */
	private redrawAt(id: string | null, previousId = id): void {
		const previous = this.rendered;
		const before = previousId && !this.needsFit ? previous?.nodes.get(previousId) : null;
		this.renderMap(id === previousId);
		if (before && id) {
			if (this.renderPending && !this.needsFit && id === this.selectedId) {
				this.deferredAnchor = { svgX: before.svgX, svgY: before.svgY };
			} else this.restoreAnchor(before, id);
		}
		if (previous && this.rendered && previous !== this.rendered && previous.svg === this.rendered.svg) {
			this.layoutAnimations = animateLayout(previous, this.rendered, id);
		}
	}

	private restoreAnchor(before: { svgX: number; svgY: number }, id: string): void {
		const after = this.rendered?.nodes.get(id);
		if (!after) return;
		const dx = (before.svgX - after.svgX) * this.viewport.scale;
		const dy = (before.svgY - after.svgY) * this.viewport.scale;
		if (dx || dy) this.viewport.panBy(dx, dy, false);
	}

	private stopLayoutMotion(): void {
		for (const animation of this.layoutAnimations) animation.cancel();
		this.layoutAnimations = [];
	}

	private renderMap(reuse = false): void {
		if (!this.stageEl) return;
		this.stopLayoutMotion();
		if (!this.viewportEl.isShown()) {
			// Keep the latest model without letting commands or excerpts use an obsolete SVG.
			if (!this.renderPending) {
				if (this.isUntouchedFit()) this.needsFit = true;
				this.excerpts.beginRender();
				this.stageEl.empty();
				this.rendered = null;
				this.linkLayer = undefined;
				this.renderPending = true;
			}
			this.syncLinkedEditor();
			this.scheduleTextCheck();
			return;
		}
		this.renderPending = false;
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
		if (style.layout !== 'balanced') this.balancedSplit = undefined;
		this.excerpts.beginRender();
		const graph = this.connections();
		this.rendered = renderMindmapInto(this.stageEl, {
			doc: this.doc,
			related: style.crossLinks === 'hidden' ? undefined : graph,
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
			previousSplit: this.balancedSplit,
			previous: reuse && !needsMapRender(this.renderedStyle, style) ? this.rendered ?? undefined : undefined,
			fontSize: style.fontSize,
			maxNodeWidth: style.maxNodeWidth,
			idPrefix: this.renderPrefix,
		});

		this.renderedStyle = { ...style };
		this.linkLayer = graph.links.length ? new CrossLinkLayer(this.rendered, graph, style.layout, style.crossLinks, this.renderPrefix) : undefined;
		this.linkLayer?.show(this.selectedId);
		if (style.layout === 'balanced') {
			const nodes = this.rendered.nodes;
			this.balancedSplit = this.doc.root.children.filter(child => nodes.get(child.id)?.side === 1).length;
		}
		void this.excerpts.refresh();
		this.renderTagBar();
		this.updateFoldUi();
		this.updateMobileActions();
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

		if (this.deferredAnchor && !this.needsFit && this.selectedId) {
			this.restoreAnchor(this.deferredAnchor, this.selectedId);
		}
		this.deferredAnchor = undefined;
		if (this.needsFit) {
			const rect = this.viewportEl.getBoundingClientRect();
			if (rect.width > 0 && rect.height > 0) {
				this.fitInitialView();
			}
		}
		this.updateOverviewButton();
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

	private saveNote(id: string, tail: boolean, notes: string[]): void {
		const { doc, file, accessVersion, revision } = this;
		const plan = planNote(doc, id, tail, notes);
		const valid = () => !this.locked && doc === this.doc && file === this.file &&
			accessVersion === this.accessVersion && revision === this.revision && this.stageEl?.isConnected !== false;
		const apply = (next: MapDoc) => {
			if (!valid()) return recoverDraft(this.app, notes.join('\n'));
			const graph = new CrossLinks(next);
			if ([...graph.duplicateBlocks].some(name => !this.connections().duplicateBlocks.has(name))) {
				return recoverDraft(this.app, notes.join('\n'), t('crossLinkAmbiguous'));
			}
			this.pushUndo();
			this.doc = next;
			this.commitChange();
		};
		const literal = plan.text;
		const topics = plan.topics;
		if (!literal && !topics) return recoverDraft(this.app, notes.join('\n'), t('unsafeTitle'));
		if (literal && !plan.count) return apply(literal);
		const choices = [];
		if (literal) choices.push({ label: t('noteAsText'), run: () => apply(literal) });
		if (topics) choices.push({ label: t('noteAsTopics') + ' (' + plan.count + ')', run: () => apply(topics) });
		reviewChange(this.app, t('noteListTitle'), t('noteListHint'), notes, choices, () => {
			if (!valid()) return recoverDraft(this.app, notes.join('\n'));
			this.openNotePopover(id, tail, notes);
		});
	}

	private openNotePopover(nodeId: string, tail = false, retry?: string[]): void {
		this.linkNav?.cancel();
		if (this.doc.mode === 'file' && nodeId === this.doc.root.id) {
			new Notice(t('noticeSelectBranchNote'));
			return;
		}
		const node = findNode(this.doc.root, nodeId);
		const layout = this.rendered?.nodes.get(nodeId);
		if (!node || !layout) return;

		this.editor.commitAndClose();
		if (!this.locked) this.revealNode(nodeId);
		const anchor = this.noteAnchor(nodeId);
		if (!anchor) return;
		this.updateStatusBarClearance();
		const accentColor =
			layout.section >= 0 ? `var(--pele-series-${layout.section + 1})` : 'var(--interactive-accent)';

		const editTail = !!node.section && (tail || (!node.notes.some((l) => l.trim()) && node.section.tail.some((l) => l.trim())));
		const notes = editTail && node.section ? [...node.section.tail] : node.notes;
		if (this.locked && !notes.some(line => line.trim())) return;
		this.notePopover.open({
			nodeId,
			readOnly: this.locked,
			title: displayText(node.text, this.doc.references) || t('topicPlaceholder'),
			notes: retry ?? notes,
			tail: editTail,
			preserveSpacing: !!node.section || !!node.sourceNotes,
			anchor,
			bottomInset: this.statusOverlap,
			accentColor,
			spellcheck: this.obsidianSpellcheck(),
			onSave: (id, nextNotes) => {
				if (this.locked) return;
				const target = findNode(this.doc.root, id);
				if (!target) return;
				const changed =
					notes.length !== nextNotes.length ||
					notes.some((line, idx) => line !== nextNotes[idx]);
				if (changed) this.saveNote(id, editTail, nextNotes);
			},
			onClose: () => {
				this.updateMobileBarVisibility();
				this.viewportEl.focus({ preventScroll: true });
			},
		});
		this.updateMobileBarVisibility();
		if (Platform.isMobile && !this.locked) this.keepTopicBelowNoteSheet(nodeId);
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
		this.linkLayer?.show(id);
		if (this.rendered) {
			updateSelection(this.rendered, previousId, id, this.getCurrentLayout(),
				this.focusMode ? this.computeFocusedIds() : undefined);
		}
		if (ensureVisible) this.revealNode(id);
		this.updateSearchCount();
		this.syncLinkedEditor();
		this.updateMobileActions();
	}

	private revealNode(id: string, animate = true): void {
		const layout = this.rendered?.nodes.get(id);
		if (!layout) return;
		this.viewport.ensureVisible(layout.svgX, layout.svgY, layout.width, layout.height, animate);
	}

	private snapshot(): Snapshot {
		return { ...this.doc, root: cloneTree(this.doc.root), selectedId: this.selectedId };
	}

	private restoreSnapshot(snapshot: Snapshot): void {
		const { selectedId, ...doc } = snapshot;
		this.doc = doc;
		this.graph = undefined;
		this.written = undefined;
		this.selectedId = selectedId ?? doc.root.id;
	}

	private pushUndo(before = this.snapshot()): void {
		this.undoStack.push(before);
		if (this.undoStack.length > 80) this.undoStack.shift();
		this.redoStack = [];
		this.updateHistoryUi();
	}

	private commitChange(change?: { task: string; previous: string | null } | { node: MapNode; previous: string }, anchor = this.selectedId, deferRender = false): void {
		this.linkPanel?.close();
		this.linkNav?.cancel();
		this.endDrag(true);
		if (!change || !('task' in change)) this.graph = undefined;
		// Edits can mutate a tree in place. Always replace the old revision before requesting a save.
		this.written = writeRevision(this.doc);
		const { serialized } = this.written;
		if (needsNewRoot(this.doc)) {
			this.doc = parseRevision(this.doc, serialized);
			this.written = undefined;
			this.graph = undefined;
			this.collapsedIds.delete(this.doc.root.id);
			if (!this.selectedId || !findNode(this.doc.root, this.selectedId)) this.selectedId = this.doc.root.id;
		}
		this.restoreVisibleSelection();
		this.doc.references = serialized.text.includes(']:') ? linkDefinitions(serialized.text.split(this.doc.eol)) : undefined;
		this.linkNav?.reconcile(id => {
			const node = id === this.doc.root.id ? this.doc.root : this.connections().nodes.get(id);
			return node ? this.topicName(node) : undefined;
		});
		this.revision++;
		this.data = serialized.text;
		this.lastSavedText = serialized.text;
		this.requestSave();
		this.updateHistoryUi();
		if (deferRender) return;
		const patched = change && this.rendered && ('task' in change
			? updateTask(this.rendered, this.doc.root, change.task, change.previous)
			: !change.node.marker.startsWith('#') && this.fontFamily && this.renderedStyle && patchPlainLabel(this.rendered, change.node, change.previous,
				this.widths, this.renderedStyle.fontSize, this.fontFamily, this.renderedStyle.maxNodeWidth));
		if (patched) {
			this.updateMobileActions();
			this.refreshSearch();
			this.syncLinkedEditor();
			this.plugin.syncActiveStatusBar();
			return;
		}
		this.redrawAt(anchor);
	}

	private undo(): void {
		if (this.locked || this.draft) return;
		const snap = this.undoStack.pop();
		if (!snap) return;
		this.redoStack.push(this.snapshot());
		this.restoreSnapshot(snap);
		this.commitChange();
	}

	private redo(): void {
		if (this.locked || this.draft) return;
		const snap = this.redoStack.pop();
		if (!snap) return;
		this.undoStack.push(this.snapshot());
		this.restoreSnapshot(snap);
		this.commitChange();
	}

	private triggerAddChild(parentId: string): void {
		this.startDraft(parentId);
	}

	private triggerAddSibling(targetId: string, before: boolean): void {
		this.startDraft(targetId, before);
	}

	private startDraft(anchor: string, siblingBefore?: boolean): void {
		if (this.locked || this.draft || this.editor?.activeNodeId || this.notePopover?.activeNodeId) return;
		const created = this.previewDraft(anchor, siblingBefore);
		if (!created) return;
		this.redrawAt(anchor);
		this.openInlineEditor(created.id, true);
	}

	/** Preview on the canvas only. Save, history and linked editors see the committed document. */
	private previewDraft(anchor: string, siblingBefore?: boolean): MapNode | null {
		const before = this.snapshot();
		const child = siblingBefore === undefined || anchor === this.doc.root.id;
		const created = child ? addChildNode(this.doc, anchor) : addSiblingNode(this.doc, anchor, siblingBefore);
		if (!created) return null;
		const folded = child && this.collapsedIds.delete(anchor) ? anchor : undefined;
		this.draft = { id: created.id, before, anchor, siblingBefore: child ? undefined : siblingBefore, folded };
		this.selectedId = created.id;
		this.graph = undefined;
		this.linkPanel?.close();
		this.linkNav?.cancel();
		this.endDrag(true);
		return created;
	}

	private cancelDraft(id: string): void {
		const draft = this.draft;
		if (!draft || draft.id !== id) return;
		this.draft = undefined;
		this.restoreSnapshot(draft.before);
		if (draft.folded) this.collapsedIds.add(draft.folded);
		this.redrawAt(draft.anchor);
	}

	private deleteSelected(): void {
		if (this.selectedId) this.deleteNode(this.selectedId);
	}

	private deleteNode(id: string): void {
		if (this.confirmRemoval(id, false)) this.performDelete(id);
	}

	private performDelete(id: string): void {
		const node = findNode(this.doc.root, id);
		if (!node || node === this.doc.root) return;
		const before = this.snapshot();
		const { deleted, nextSelectedId } = deleteNodeById(this.doc, id);
		if (!deleted) return;
		this.pushUndo(before);
		this.collapsedIds.delete(id);
		this.selectedId = nextSelectedId;
		this.commitChange();
		this.revealNode(nextSelectedId);
		this.mobile?.showUndo(1 + countDescendants(node), () => {
			if (this.undoStack[this.undoStack.length - 1] === before) this.undo();
		});
	}

	private reorderNode(id: string, delta: -1 | 1): void {
		if (this.locked || this.draft) return;
		const before = this.snapshot();
		if (!moveNodeAmongSiblings(this.doc, id, delta)) return;
		this.pushUndo(before);
		this.commitChange();
		this.revealNode(id);
	}

	private toggleTask(id: string, checkboxClickOnly: boolean): void {
		if (this.locked || this.draft) return;
		const node = findNode(this.doc.root, id);
		if (!node || (this.doc.mode === 'file' && node === this.doc.root)) return;
		const previous = node.task;
		const before = this.snapshot();
		if (!cycleNodeTask(this.doc, id, checkboxClickOnly)) return;
		const title = node.text;
		// Removing a checkbox can expose a second checkbox or turn the line into a rule.
		if ((node.task === null || previous === null) && title) node.text = stableTitle(node, title);
		if (node.text !== title && !safeTitleChange(this.doc, node, title)) {
			node.task = previous;
			node.text = title;
			new Notice(t('unsafeTitle'));
			return;
		}
		this.pushUndo(before);
		this.commitChange(title === node.text ? { task: id, previous } : undefined);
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
		this.linkNav?.keepFold(id);
		this.restoreVisibleSelection();
		this.redrawAt(id);
	}

	private async pasteFromClipboard(targetId: string): Promise<void> {
		if (this.locked || this.draft) return;
		const { file, selectedId } = this;
		const version = this.accessVersion;
		const doc = this.doc;
		const revision = this.revision;
		let clip = '';
		try {
			clip = await navigator.clipboard.readText();
		} catch {
			new Notice(t('noticeReadClipFailed'));
			return;
		}
		if (this.locked || version !== this.accessVersion || doc !== this.doc || revision !== this.revision ||
			this.file !== file || this.selectedId !== selectedId || this.linkNav?.source ||
			this.draft || this.editor?.isOpen() || this.notePopover?.isOpen() || this.stageEl?.isConnected === false) return;
		if (!closedBlocks(clip.split(/\r?\n/))) {
			new Notice(t('unsafeTitle'));
			return;
		}
		const incoming = parseOutline(clip);
		if (incoming.length === 0) return;
		if (!remapPastedBlocks(this.doc, incoming, path => this.linksHere(path))) {
			new Notice(t('crossLinkAmbiguous'));
			return;
		}
		const before = this.snapshot();
		const graph = this.connections();
		const first = pasteSubtree(this.doc, targetId, incoming);
		if (!first) return;
		if (!this.preserveHeadingTargets(graph, before.root)) return;
		if (!preservesOutline(this.doc)) {
			this.restoreSnapshot(before);
			new Notice(t('unsafeTitle'));
			return;
		}
		this.pushUndo(before);
		this.collapsedIds.delete(targetId);
		this.selectedId = first.id;
		this.commitChange();
		this.revealNode(first.id);
	}

	private openInlineEditor(
		nodeId: string,
		isNew: boolean,
		opts?: { seedText?: string; selectAll?: boolean },
	): void {
		if (this.locked) return;
		this.linkNav?.cancel();
		const node = findNode(this.doc.root, nodeId);
		const layout = this.rendered?.nodes.get(nodeId);
		if (!node || !layout) {
			// A backgrounded pane can defer rendering between two consecutive drafts.
			if (isNew) this.cancelDraft(nodeId);
			return;
		}

		// A keyboard selection can be offscreen after a pan or explicit Fit.
		this.viewport.finishAnimation();
		if (this.viewport.scale * this.style().fontSize < 12) this.locate(nodeId, false);
		if (Platform.isMobile) {
			this.viewport.keepEditingTopicVisible(layout.svgX, layout.svgY, layout.width, layout.height);
		} else {
			this.revealNode(nodeId, false);
			const size = this.viewport.viewportSize;
			// A one-character replacement must not start in a pane too small to show input.
			if (opts?.seedText !== undefined && size && (size.width < 96 || size.height < 44)) return;
		}

		// The input overlay uses the final coordinates, even during a rapid edit after folding.
		if (!isNew) this.stopLayoutMotion();
		const isVirtualRoot = this.doc.mode === 'file' && nodeId === this.doc.root.id;
		const existingText = isVirtualRoot ? (this.file?.basename ?? '') : editableTitle(node.text);
		const initialText = opts?.seedText !== undefined ? opts.seedText : existingText;
		const scale = this.viewport.scale;
		const pos = this.viewport.svgToViewport(layout.svgX, layout.svgY);
		const isRoot = nodeId === this.doc.root.id;
		const accentColor =
			layout.section >= 0 ? `var(--pele-series-${layout.section + 1})` : 'var(--interactive-accent)';

		// The desktop field replaces the topic. The mobile dock keeps its map location highlighted.
		layout.el.classList.add('sm-editing');

		this.editor.open({
			mobile: Platform.isMobile ? { host: this.contentEl, root: isRoot, virtual: isVirtualRoot } : undefined,
			nodeId,
			initialText,
			isNew,
			selectAll: opts?.selectAll ?? false,
			x: pos.x,
			y: pos.y,
			minWidth: Platform.isMobile ? 184 : layout.width * scale,
			maxWidth: Platform.isMobile ? 340 : Math.max(layout.width, this.style().maxNodeWidth + 48) * scale,
			minHeight: Platform.isMobile ? 44 : layout.height * scale,
			radius: Platform.isMobile ? 12 : (isRoot ? layout.height / 2 : Math.min(layout.height / 2, 16)) * scale,
			fontSize: this.style().fontSize * (Platform.isMobile ? 1 : scale),
			fontWeight: isRoot ? '650' : layout.el.classList.contains('sm-depth-1') ? '560' : '400',
			accentColor,
			onCommit: (id, value, action) => {
				void this.handleEditCommit(id, value, isNew, isVirtualRoot, action);
				this.updateMobileBarVisibility();
			},
			onCancel: (id, created) => {
				this.rendered?.nodes.get(id)?.el.classList.remove('sm-editing');
				this.updateMobileBarVisibility();
				if (created) this.cancelDraft(id);
			},
		});
		this.updateMobileBarVisibility();
	}

	private async handleEditCommit(
		nodeId: string,
		value: string,
		isNew: boolean,
		isVirtualRoot: boolean,
		action: EditAction,
	): Promise<void> {
		if (this.locked) return;
		if (isVirtualRoot) {
			if (value && this.file && value !== this.file.basename) {
				const { file, doc, revision, accessVersion } = this;
				const folder = this.file.parent?.path;
				const nextPath = folder && folder !== '/' ? `${folder}/${value}.md` : `${value}.md`;
				try {
					await this.app.fileManager.renameFile(this.file, nextPath);
				} catch {
					new Notice(t('noticeRenameFailed'));
					return;
				}
				if (file !== this.file || doc !== this.doc || revision !== this.revision ||
					this.locked || this.accessVersion !== accessVersion || this.stageEl?.isConnected === false) return;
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
			const parent = action === 'parent' ? parentOf(this.doc.root, nodeId) : null;
			this.cancelDraft(nodeId);
			if (parent) this.selectNode(parent.id, true);
			this.viewportEl.focus({ preventScroll: true });
			return;
		}
		if (isNew && this.draft?.id !== nodeId) return;
		const previous = node.text;
		if (!value && editableTitle(previous) !== previous) new Notice(t('crossLinkInvalid'));
		value = preserveBlockId(previous, value);
		const changed = value !== previous;
		if (changed) {
			const reject = (message: string) => {
				node.text = previous;
				if (isNew) this.cancelDraft(nodeId);
				this.rendered?.nodes.get(nodeId)?.el.classList.remove('sm-editing');
				this.viewportEl.focus({ preventScroll: true });
				if (value) recoverDraft(this.app, value, message);
				else new Notice(message);
			};
			const suffix = node.marker.startsWith('#') && !node.section?.suffix.trim() ? headingSuffix(value) : '';
			const anchor = blockId(value.slice(0, value.length - suffix.length));
			if (anchor && anchor !== blockId(previous) && this.connections().blocks.has(anchor)) {
				return reject(t('crossLinkAmbiguous'));
			}
			const before = isNew ? this.draft?.before : this.snapshot();
			const graph = node.marker.startsWith('#') || blockId(previous) ? this.connections() : undefined;
			node.text = stableTitle(node, value);
			if (!safeTitleChange(this.doc, node, previous)) return reject(t('unsafeTitle'));
			if (graph && node.marker.startsWith('#') && !refreshHeadingLinks(this.doc, graph)) {
				return reject(t('crossLinkRename'));
			}
			if (node.text !== value) new Notice(t('literalTitle'));
			if (graph) refreshReferenceLabels(graph, node, previous);
			if (before) this.pushUndo(before);
		}
		if (isNew) this.draft = undefined;

		// Publish only the completed topic. The following preview performs the redraw.
		if (changed && (action === 'add-child' || action === 'add-sibling')) this.commitChange(undefined, nodeId, true);
		if (action === 'add-child') {
			this.triggerAddChild(nodeId);
		} else if (action === 'add-sibling') {
			this.triggerAddSibling(nodeId, false);
		} else {
			if (changed) this.commitChange({ node, previous });
			else this.rendered?.nodes.get(nodeId)?.el.classList.remove('sm-editing');
			if (action === 'parent') {
				const parent = parentOf(this.doc.root, nodeId);
				if (parent) this.selectNode(parent.id, true);
			}
			this.viewportEl.focus({ preventScroll: true });
		}
	}

	private syncEditorPosition(): void {
		this.positionLinks();
		const activeId = this.editor.activeNodeId;
		const layout = activeId ? this.rendered?.nodes.get(activeId) : undefined;
		if (!Platform.isMobile && layout) {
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

	private quickAction(target: Element): { id: string; control: Element; run: () => void; hold?: () => void } | null {
		const topic = target.closest('g.pele-node');
		const id = topic?.getAttribute('data-id');
		const control = target.closest('[data-action], svg.pele-icon');
		if (control?.getAttribute('data-action') === 'cross-line' && !this.linkNav?.source) {
			const from = control.getAttribute('data-from'), to = control.getAttribute('data-to');
			if (!from || !to) return null;
			const origin = this.selectedId === to ? to : from;
			return { id: origin, control, run: () => this.openLinks(origin, origin === from ? to : from) };
		}
		if (topic && id && this.linkNav?.source && control?.getAttribute('data-action') !== 'toggle-collapse') {
			return { id, control: topic, run: () => this.finishLink(id) };
		}
		if (!id || !control) return null;
		const icon = control.getAttribute('data-icon');
		if (this.locked && icon?.startsWith('task-')) return null;
		if (icon?.startsWith('task-')) return { id, control, run: () => {
			this.selectNode(id, false);
			this.toggleTask(id, true);
		} };
		const action = control.getAttribute('data-action');
		if (action === 'cross-links') return { id, control, run: () => this.openLinks(id) };
		if (icon === 'image' || action === 'preview-image') return { id, control, run: () => {
			this.selectNode(id, false);
			this.openImagePreview(id);
		} };
		if (action === 'toggle-collapse') return { id, control, run: () => this.toggleCollapse(id) };
		if (action === 'add-child') return { id, control, run: () => this.triggerAddChild(id) };
		if (action === 'edit-note') return { id, control, run: () => {
			this.selectNode(id, false);
			this.openNotePopover(id, control.hasAttribute('data-tail'));
		} };
		const tag = control.getAttribute('data-tag');
		if (action === 'highlight-tag' && tag) return { id, control, run: () => this.toggleTagHighlight(tag),
			hold: control.querySelector('title') ? () => { new Notice('#' + tag); } : undefined };
		return null;
	}

	private handleDragMove(evt: PointerEvent): void {
		const drag = this.drag;
		if (!drag || drag.longPressFired) return;
		drag.lastX = evt.clientX;
		drag.lastY = evt.clientY;
		const dist = Math.hypot(evt.clientX - drag.startX, evt.clientY - drag.startY);
		if (dist >= TAP_SLOP) {
			drag.moved = true;
			if (drag.longPressTimer !== null) window.clearTimeout(drag.longPressTimer);
			drag.longPressTimer = null;
		}
		if (!drag.active) {
			if (drag.pointerType === 'touch' || this.locked) {
				const intent = touchIntent(dist, evt.timeStamp - drag.started, drag.canDrag);
				if (intent === 'wait') return;
				if (intent === 'pan') {
					this.endDrag(true);
					this.lastNodeTap = null;
					this.viewport.startPan(evt, drag.startX, drag.startY);
					this.viewport.movePan(evt);
					return;
				}
			} else if (!drag.canDrag || dist < TAP_SLOP) return;
			drag.active = true;
			if (Platform.isMobile && drag.pointerType === 'touch') this.contentEl.win.navigator.vibrate?.(10);
			const draggedNode = findNode(this.doc.root, drag.nodeId);
			const ghost = this.viewportEl.createDiv({
				cls: 'sprout-map-drag-ghost',
				text: (draggedNode && displayText(draggedNode.text)) || t('topicPlaceholder'),
			});
			drag.ghostEl = ghost;
			this.rendered?.nodes.get(drag.nodeId)?.el.classList.add('sm-dragging');
			const targets = moveTargets(this.doc, drag.nodeId);
			drag.tracker = new BranchDrag(this.viewportEl, this.viewport, () => this.rendered,
				(x, y) => this.previewMove(drag, targets, x, y), id => this.collapsedIds.has(id), id => {
					this.collapsedIds.delete(id);
					this.redrawAt(id);
					this.stopLayoutMotion();
				});
		}
		drag.tracker?.move(evt.clientX, evt.clientY);
	}

	private previewMove(drag: DragState, targets: Map<string, MapNode>, x: number, y: number): string | null {
		const rect = this.viewportEl.getBoundingClientRect();
		const touch = drag.pointerType === 'touch';
		drag.ghostEl?.setCssProps({
			'--sm-ghost-x': Math.round(x - rect.left + (touch ? 0 : 12)) + 'px',
			'--sm-ghost-y': Math.round(y - rect.top + (touch ? (y - rect.top < 72 ? 38 : -64) : -14)) + 'px',
		});
		const el = this.viewportEl.ownerDocument.elementFromPoint(x, y)?.closest('g.pele-node');
		const id = el && this.stageEl.contains(el) ? el.getAttribute('data-id') : null;
		const hit = id && targets.has(id) ? id : null;
		if (hit !== drag.dropTargetId) {
			if (drag.dropTargetId) this.rendered?.nodes.get(drag.dropTargetId)?.el.classList.remove('sm-drop-target');
			drag.dropTargetId = hit;
			const target = hit && targets.get(hit);
			const source = findNode(this.doc.root, drag.nodeId);
			if (source) drag.ghostEl?.setText(target ? '→ ' + this.topicName(target) : this.topicName(source));
		}
		this.rendered?.nodes.get(drag.nodeId)?.el.classList.add('sm-dragging');
		if (hit) el?.classList.add('sm-drop-target');
		return hit;
	}

	private preserveHeadingTargets(graph: CrossLinks, original: MapNode): boolean {
		if (refreshHeadingLinks(this.doc, graph)) return true;
		this.doc.root = original;
		this.graph = undefined;
		new Notice(t('crossLinkRename'));
		return false;
	}

	private moveBranch(source: string, destination: string): boolean {
		if (this.locked || this.draft) return false;
		const before = this.snapshot();
		const graph = this.connections();
		if (!reparentNode(this.doc, source, destination)) return false;
		if (graph.nodes.get(source)?.marker.startsWith('#') && !this.preserveHeadingTargets(graph, before.root)) return false;
		this.pushUndo(before);
		for (const ancestor of pathTo(this.doc.root, destination) ?? []) this.collapsedIds.delete(ancestor.id);
		this.selectedId = source;
		this.commitChange(undefined, destination);
		this.revealNode(source);
		return true;
	}

	private chooseParent(source: string): void {
		if (this.locked) return;
		const doc = this.doc;
		const targets = moveTargets(doc, source);
		if (!targets.size) {
			new Notice(t('moveUnavailable'));
			return;
		}
		this.destination = chooseDestination(this.app, doc, this.file?.basename ?? t('untitledNote'), targets, id => {
			if (this.doc === doc && this.selectedId === source && this.stageEl.isConnected) this.moveBranch(source, id);
		}, () => { this.destination = undefined; });
	}

	private endDrag(cancelled: boolean): void {
		const drag = this.drag;
		if (!drag) return;
		this.drag = null;
		drag.tracker?.stop();
		for (const id of drag.tracker?.opened ?? []) this.collapsedIds.add(id);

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

		if (drag.active) {
			if (!cancelled && drag.dropTargetId && this.moveBranch(drag.nodeId, drag.dropTargetId)) return;
			if (drag.tracker?.opened.size) {
				this.renderMap(true);
				drag.tracker.restorePosition();
			}
			return;
		}

		// Tap/click release on a node (rapid double-click on unselected node OR second click on selected node).
		if (!cancelled && !drag.active) {
			if (this.locked || drag.pointerType === 'touch') this.selectNode(drag.nodeId, false);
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
				if (this.locked) {
					if (drag.pointerType === 'touch') this.readTopic(drag.nodeId);
					return;
				}
				this.openInlineEditor(drag.nodeId, false, {
					selectAll: isDoubleTap || drag.selectAllOnRelease,
				});
			} else {
				this.lastNodeTap = { id: drag.nodeId, time: now };
			}
		}
	}

	private readTopic(id: string): void {
		const layout = this.rendered?.nodes.get(id);
		if (!layout) return;
		const available = this.viewportEl.clientWidth - 40;
		const scale = Math.min(1.4, available / layout.width);
		this.viewport.scale = Math.max(this.viewport.scale, scale);
		this.locate(id);
	}

	private eventLink(node: MapNode, evt?: MouseEvent) {
		const part = (evt?.target as Element | null)?.closest?.('[data-sm-link]');
		return linkAt(node.text, Number(part?.getAttribute('data-sm-link') ?? 0), this.doc.references);
	}

	private openNodeLink(node: MapNode, evt?: MouseEvent, index?: number): boolean {
		const link = index === undefined ? this.eventLink(node, evt) : linkAt(node.text, index, this.doc.references);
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

			if (node && !isVirtualRoot) {
				const related = this.connections().neighbours.get(nodeId);
				const count = related?.size;
				const missing = this.connections().unresolved.get(nodeId);
				if (missing?.length) menu.addItem(item => item.setTitle(t('linkUnresolved') + ' (' + missing.length + ')')
					.setIcon('unlink').onClick(() => this.deferAfterMenu(() => this.showLinkOverview(nodeId))));
				if (!count && this.locked && !missing?.length) this.addLinkOverview(menu);
				if (count) menu.addItem(item => item.setTitle(t('crossLinks') + ' (' + count + ')').setIcon('link')
					.onClick(() => this.deferAfterMenu(() => this.openLinks(nodeId))));
				if (!this.locked) menu.addItem(item => item.setTitle(t('crossLinkTo')).setIcon('link-2')
					.onClick(() => this.deferAfterMenu(() => this.startLink(nodeId))));
			}

			if (this.locked) {
				if (node && (node.notes.some(l => l.trim()) || node.section?.tail.some(l => l.trim()))) {
					menu.addItem(item => item.setTitle(t('viewNote')).setIcon(ICONS.note)
						.onClick(() => this.deferAfterMenu(() => this.openNotePopover(nodeId))));
				}
			} else {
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

			if (!this.locked && !isRoot) {
				menu.addItem(item => item.setTitle(t('moveTo')).setIcon('move-right')
					.onClick(() => this.chooseParent(nodeId)));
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
				if (link && node) {
					const links = Platform.isMobile ? topicInline(node, this.doc.references).tokens.filter(token => token.link) : [];
					if (links.length > 1) {
						links.forEach((token, i) => {
							const target = token.link?.linktext ?? token.link?.url ?? '';
							const title = token.text && token.text !== target ? token.text + ' · ' + target : target;
							menu.addItem(item => item.setTitle(title).setIcon(ICONS.external)
								.onClick(() => { this.openNodeLink(node, undefined, i); }));
						});
					} else {
						menu.addItem(item => item.setTitle(t('ctxOpenLink')).setIcon(ICONS.external)
							.onClick(() => { this.openNodeLink(node, evt); }));
					}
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
				const line = this.committedRevision().serialized.lines.get(nodeId);
				menu.addItem((item) =>
					item
						.setTitle(t('ctxJumpMarkdown'))
						.setIcon(ICONS.markdown)
						.onClick(() => {
							void this.switchToMarkdown(line);
						}),
				);
			}

			if (!this.locked && !isRoot) {
				menu.addSeparator();
				const count = node && node.children.length ? 1 + countDescendants(node) : 1;
				const title = Platform.isMobile && count > 1
					? `${t('mobileDeleteBranch')} (${tCount(count, 'mobileTopic', 'mobileTopics')})` : t('ctxDeleteTopic');
				menu.addItem(item => item.setTitle(title).setIcon(ICONS.trash).onClick(() => this.deleteNode(nodeId)));
			}
		} else {
			this.addMapActions(menu);
		}
		return menu;
	}

	private addMapActions(menu: Menu): void {
		this.addAccessItems(menu);
		if (!this.locked) menu.addItem((item) =>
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
		this.addLinkOverview(menu);
		menu.addSeparator();
		this.addExportItems(menu);
		menu.addSeparator();
		this.addMarkdownItems(menu);
		menu.addSeparator();
		this.addHelpItems(menu, false);
	}

	private addZoomItems(menu: Menu): void {
		if (Platform.isMobile) {
			menu.addItem(item => item.setTitle(t('locateRoot')).setIcon('house')
				.onClick(() => this.locate(this.doc.root.id)));
			menu.addItem(item => item.setTitle(t('locateSelected')).setIcon('locate-fixed')
				.onClick(() => this.locate(this.selectedId ?? this.doc.root.id)));
		}
		menu.addItem((item) => item.setTitle(t('toolZoomIn')).setIcon(ICONS.plus)
			.onClick(() => this.viewport.zoomBy(1.18, true)));
		menu.addItem((item) => item.setTitle(t('toolZoomOut')).setIcon(ICONS.minus)
			.onClick(() => this.viewport.zoomBy(0.84, true)));
		menu.addItem((item) => item.setTitle(t('ctxFitView')).setIcon('shrink')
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

	private includeLinks(): boolean {
		return this.exportLinks ?? (this.style().crossLinks !== 'hidden');
	}

	private addExportItems(menu: Menu): void {
		const count = this.linkLayer?.visibleCount;
		if (count) {
			menu.addItem(item => item.setTitle(t('crossLinkExport') + ' (' + count + ')').setIcon('link').setChecked(this.includeLinks())
				.onClick(() => { this.exportLinks = !this.includeLinks(); }));
			menu.addSeparator();
		}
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
		const text = scale < 0.005 ? '<1%' : `${Math.round(scale * 100)}%`;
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
		this.linkNav?.cancel();
		this.linkPanel?.close();
		this.editor.commitAndClose();
		this.notePopover.saveAndClose();
		const wasOpen = this.searchBar.isOpen();
		this.headerBarEl.addClass('is-searching');
		this.searchBar.open();
		this.updateMobileBarVisibility();
		if (!wasOpen && this.searchBar.query.trim()) this.runSearch(this.searchBar.query);
	}

	private closeSearch(restoreFocus = true): void {
		if (!this.searchBar?.isOpen()) return;
		this.searchBar.close();
		this.updateMobileBarVisibility();
		this.headerBarEl.removeClass('is-searching');
		this.updatePath();
		this.searchHits = [];
		this.searchIndex = -1;
		// The branch leading to where the search stopped stays open; the others fold again.
		if (this.refoldSearch(this.selectedId)) this.redrawAt(this.selectedId);
		else this.paintSearchHits();
		if (restoreFocus) this.viewportEl.focus({ preventScroll: true });
	}

	private runSearch(query: string): void {
		const previous = this.searchHits[this.searchIndex];
		this.searchHits = findTopics(this.doc, query);
		this.searchIndex = -1;
		if (this.searchHits.length === 0) {
			if (this.refoldSearch(this.selectedId)) this.redrawAt(this.selectedId);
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
		if (changed) this.renderMap(true);
		else this.paintSearchHits();
		const locate = Platform.isMobile || this.viewport.scale * this.style().fontSize < 12;
		this.selectNode(id, !locate);
		if (locate) this.locate(id);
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
		return this.committedRevision().index();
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
		this.restoreVisibleSelection();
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
		if (this.draft) return;
		const path = this.file?.path;
		if (!path || !hasLinkedEditor(path)) {
			this.linkedSent = null;
			return;
		}
		const id = this.selectedId;
		const index = this.getLineIndex();
		const line = id ? (index.byId.get(id) ?? null) : null;
		const sent = this.linkedSent;
		const peers = this.relatedLines(index);
		const related = JSON.stringify(peers);
		if (!force && sent && sent.id === id && sent.line === line && sent.related === related) return;
		// Only a new selection scrolls the editor; opening the map or reloading the note never does.
		const scroll = !!sent && sent.id !== id;
		showLinkedLine(path, line, line === null ? null : (index.lines[line] ?? null), scroll, peers);
		this.linkedSent = { id, line, related };
	}

	private relatedLines(index: LineIndex) {
		const peers: { line: number; text: string }[] = [];
		if (!this.selectedId || this.style().crossLinks === 'hidden') return peers;
		for (const id of this.connections().neighbours.get(this.selectedId)?.keys() ?? []) {
			const line = index.byId.get(id);
			if (line !== undefined) peers.push({ line, text: index.lines[line]! });
		}
		return peers;
	}

	private restoreVisibleSelection(): void {
		if (!this.selectedId || !this.collapsedIds.size) return;
		const path = pathTo(this.doc.root, this.selectedId);
		this.selectedId = path?.find(node => this.collapsedIds.has(node.id))?.id ?? (path ? this.selectedId : this.doc.root.id);
	}
}
