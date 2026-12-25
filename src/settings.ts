import { App, PluginSettingTab, Setting } from 'obsidian';
import { I18nKey, t } from './i18n';
import type { NoteAccess } from './map-access';
import type SproutMapPlugin from './main';

export type PaletteId = 'sprout' | 'mindnode' | 'nordic' | 'monochrome';
export type NodeStyleId = 'organic' | 'pill' | 'card';
export type BranchStyleId = 'minimal' | 'tapered';
export type BranchShapeId = 'curved' | 'elbow';
export type SpacingId = 'compact' | 'normal' | 'loose';
export type CrossLinkMode = 'hidden' | 'smart' | 'all';
export type LayoutId = 'balanced' | 'right' | 'left' | 'vertical' | 'compact' | 'radial';

export const ALL_LAYOUTS: readonly LayoutId[] = ['balanced', 'right', 'left', 'vertical', 'compact', 'radial'];
export const ALL_PALETTES: readonly PaletteId[] = ['sprout', 'mindnode', 'nordic', 'monochrome'];
export const ALL_NODE_STYLES: readonly NodeStyleId[] = ['organic', 'pill', 'card'];
export const ALL_BRANCH_STYLES: readonly BranchStyleId[] = ['minimal', 'tapered'];
export const ALL_BRANCH_SHAPES: readonly BranchShapeId[] = ['curved', 'elbow'];
export const ALL_SPACINGS: readonly SpacingId[] = ['compact', 'normal', 'loose'];
export const CROSS_LINK_MODES: readonly CrossLinkMode[] = ['hidden', 'smart', 'all'];
export const CROSS_LINK_LABELS: Record<CrossLinkMode, I18nKey> = {
	hidden: 'crossLinkHidden', smart: 'crossLinkSmart', all: 'crossLinkAll',
};

export const SUPPORT_LINKS = {
	coffee: 'https://buymeacoffee.com/zengkaimin',
	issues: 'https://github.com/zengkaimin/SproutMap/issues',
} as const;

export const FONT_SIZE_RANGE = { min: 12, max: 22, step: 1 } as const;
export const MAX_WIDTH_RANGE = { min: 140, max: 420, step: 20 } as const;

export const LAYOUT_LABEL_KEYS: Record<LayoutId, I18nKey> = {
	balanced: 'layoutBalanced',
	right: 'layoutRight',
	left: 'layoutLeft',
	vertical: 'layoutVertical',
	compact: 'layoutCompact',
	radial: 'layoutRadial',
};

/** Short names for the layout tiles in the style panel, where the schematic does most of the work. */
export const LAYOUT_TILE_KEYS: Record<LayoutId, I18nKey> = {
	balanced: 'tileBalanced',
	right: 'tileRight',
	left: 'tileLeft',
	vertical: 'tileVertical',
	compact: 'tileCompact',
	radial: 'tileRadial',
};

export const PALETTE_LABEL_KEYS: Record<PaletteId, I18nKey> = {
	sprout: 'paletteSprout',
	mindnode: 'paletteMindnode',
	nordic: 'paletteNordic',
	monochrome: 'paletteMonochrome',
};

export const NODE_STYLE_LABEL_KEYS: Record<NodeStyleId, I18nKey> = {
	organic: 'styleOrganic',
	pill: 'stylePill',
	card: 'styleCard',
};

export const SPACING_LABEL_KEYS: Record<SpacingId, I18nKey> = {
	compact: 'spacingCompact',
	normal: 'spacingNormal',
	loose: 'spacingLoose',
};

export const BRANCH_SHAPE_LABEL_KEYS: Record<BranchShapeId, I18nKey> = {
	curved: 'branchCurved',
	elbow: 'branchElbow',
};

export const BRANCH_STYLE_LABEL_KEYS: Record<BranchStyleId, I18nKey> = {
	minimal: 'branchMinimal',
	tapered: 'branchTapered',
};

/** How one map looks. A note can override any of these; the rest follow the defaults. */
export interface MapStyle {
	crossLinks: CrossLinkMode;
	layout: LayoutId;
	palette: PaletteId;
	nodeStyle: NodeStyleId;
	branchStyle: BranchStyleId;
	branchShape: BranchShapeId;
	spacing: SpacingId;
	fontSize: number;
	maxNodeWidth: number;
}

export interface SproutMapSettings {
	crossLinks: CrossLinkMode;
	readOnlyMobile: boolean;
	readOnlyDesktop: boolean;
	noteAccess: Record<string, NoteAccess>;
	defaultLayout: LayoutId;
	palette: PaletteId;
	nodeStyle: NodeStyleId;
	branchStyle: BranchStyleId;
	branchShape: BranchShapeId;
	spacing: SpacingId;
	fontSize: number;
	maxNodeWidth: number;
	showShortcutHints: boolean;
	/** Per-note overrides, keyed by note path. Kept in data.json, never in the note itself. */
	noteStyles: Record<string, Partial<MapStyle>>;
}

export const DEFAULT_SETTINGS: SproutMapSettings = {
	crossLinks: 'smart',
	defaultLayout: 'balanced',
	palette: 'sprout',
	nodeStyle: 'organic',
	branchStyle: 'minimal',
	branchShape: 'curved',
	spacing: 'normal',
	fontSize: 15,
	maxNodeWidth: 240,
	showShortcutHints: true,
	readOnlyMobile: true,
	readOnlyDesktop: false,
	noteAccess: {},
	noteStyles: {},
};

export class SproutMapSettingTab extends PluginSettingTab {
	plugin: SproutMapPlugin;

	constructor(app: App, plugin: SproutMapPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	private async change(patch: Partial<SproutMapSettings>): Promise<void> {
		Object.assign(this.plugin.settings, patch);
		this.plugin.refreshOpenViews();
		await this.plugin.saveSettings();
	}

	private choice<T extends string>(
		name: I18nKey,
		desc: I18nKey,
		values: readonly T[],
		labels: Record<T, I18nKey>,
		current: T,
		onChange: (value: T) => Promise<void>,
	): void {
		new Setting(this.containerEl)
			.setName(t(name))
			.setDesc(t(desc))
			.addDropdown((dropdown) => {
				for (const value of values) dropdown.addOption(value, t(labels[value]));
				dropdown.setValue(current).onChange((value) => onChange(value as T));
			});
	}

	display(): void {
		const { containerEl } = this;
		const s = this.plugin.settings;
		containerEl.empty();
		containerEl.createEl('p', { cls: 'setting-item-description', text: t('setDefaultsIntro') });

		new Setting(containerEl).setName(t('setLayoutHeading')).setHeading();
		this.choice('setLayoutName', 'setLayoutDesc', ALL_LAYOUTS, LAYOUT_LABEL_KEYS, s.defaultLayout,
			(defaultLayout) => this.change({ defaultLayout }));
		this.choice('setSpacingName', 'setSpacingDesc', ALL_SPACINGS, SPACING_LABEL_KEYS, s.spacing,
			(spacing) => this.change({ spacing }));
		this.choice('crossLinks', 'crossLinkDesc', CROSS_LINK_MODES, CROSS_LINK_LABELS, s.crossLinks,
			(crossLinks) => this.change({ crossLinks }));
		this.choice('setBranchShapeName', 'setBranchShapeDesc', ALL_BRANCH_SHAPES, BRANCH_SHAPE_LABEL_KEYS, s.branchShape,
			(branchShape) => this.change({ branchShape }));
		this.choice('setBranchStyleName', 'setBranchStyleDesc', ALL_BRANCH_STYLES, BRANCH_STYLE_LABEL_KEYS, s.branchStyle,
			(branchStyle) => this.change({ branchStyle }));

		new Setting(containerEl).setName(t('setStyleHeading')).setHeading();
		this.choice('setStyleName', 'setStyleDesc', ALL_NODE_STYLES, NODE_STYLE_LABEL_KEYS, s.nodeStyle,
			(nodeStyle) => this.change({ nodeStyle }));
		new Setting(containerEl)
			.setName(t('setFontSizeName'))
			.setDesc(t('setFontSizeDesc'))
			.addSlider((slider) =>
				slider
					.setLimits(FONT_SIZE_RANGE.min, FONT_SIZE_RANGE.max, FONT_SIZE_RANGE.step)
					.setValue(s.fontSize)
					.setDynamicTooltip()
					.onChange((fontSize) => this.change({ fontSize })),
			);
		new Setting(containerEl)
			.setName(t('setMaxWidthName'))
			.setDesc(t('setMaxWidthDesc'))
			.addSlider((slider) =>
				slider
					.setLimits(MAX_WIDTH_RANGE.min, MAX_WIDTH_RANGE.max, MAX_WIDTH_RANGE.step)
					.setValue(s.maxNodeWidth)
					.setDynamicTooltip()
					.onChange((maxNodeWidth) => this.change({ maxNodeWidth })),
			);

		new Setting(containerEl).setName(t('setThemeHeading')).setHeading();
		this.choice('setPaletteName', 'setPaletteDesc', ALL_PALETTES, PALETTE_LABEL_KEYS, s.palette,
			(palette) => this.change({ palette }));

		new Setting(containerEl).setName(t('setCanvasHeading')).setHeading();
		for (const key of ['readOnlyMobile', 'readOnlyDesktop'] as const) {
			new Setting(containerEl).setName(t(key)).setDesc(t('readOnlyDefaultDesc'))
				.addToggle(toggle => toggle.setValue(s[key]).onChange(async value => {
					if (value && !this.plugin.canLockDefault(key === 'readOnlyMobile')) {
						toggle.setValue(s[key]);
						return;
					}
					await this.change({ [key]: value });
				}));
		}
		new Setting(containerEl)
			.setName(t('setHintsName'))
			.setDesc(t('setHintsDesc'))
			.addToggle((toggle) =>
				toggle.setValue(s.showShortcutHints).onChange((showShortcutHints) => this.change({ showShortcutHints })),
			);

		new Setting(containerEl).setName(t('setSupportHeading')).setHeading();
		const openExternal = (url: string) => window.open(url, '_blank', 'noopener');
		new Setting(containerEl).setName(t('setSupportName')).setDesc(t('setSupportDesc'))
			.addButton(button => button.setButtonText(t('setSupportCoffee'))
				.onClick(() => openExternal(SUPPORT_LINKS.coffee)))
			.addButton(button => button.setButtonText(t('setSupportIssues'))
				.onClick(() => openExternal(SUPPORT_LINKS.issues)));
	}
}
