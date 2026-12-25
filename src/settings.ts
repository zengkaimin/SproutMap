import { App, PluginSettingTab, Setting, type SettingDefinitionItem } from 'obsidian';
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

type SettingsRow = {
	name: string;
	desc: string;
	aliases?: string[];
	render: (setting: Setting) => void;
};

function group(heading: I18nKey, ...items: SettingsRow[]) {
	return { type: 'group' as const, heading: t(heading), items };
}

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

	/** Share the control callbacks, including the lock guard, with pre-1.13 hosts. */
	private groups() {
		const s = this.plugin.settings;
		const row = (name: I18nKey, desc: I18nKey, render: SettingsRow['render']): SettingsRow =>
			({ name: t(name), desc: t(desc), render });
		const choice = <K extends keyof Omit<MapStyle, 'layout' | 'fontSize' | 'maxNodeWidth'> | 'defaultLayout'>(
			key: K, name: I18nKey, desc: I18nKey, values: readonly SproutMapSettings[K][],
			labels: Record<SproutMapSettings[K], I18nKey>,
		): SettingsRow => ({
			...row(name, desc, setting => {
				setting.addDropdown(dropdown => {
					for (const value of values) dropdown.addOption(value, t(labels[value]));
					dropdown.setValue(s[key]).onChange(value => this.change({ [key]: value }));
				});
			}),
			aliases: values.map(value => t(labels[value])),
		});
		const slider = (key: 'fontSize' | 'maxNodeWidth', name: I18nKey, desc: I18nKey,
			range: { min: number; max: number; step: number }) => row(name, desc, setting => {
			// Older hosts do not display the numeric value beside the slider.
			const valueEl = 'update' in PluginSettingTab.prototype ? undefined : setting.controlEl?.createSpan({ text: String(s[key]) });
			setting.addSlider(control => control.setLimits(range.min, range.max, range.step)
				.setValue(s[key]).onChange(value => {
					valueEl?.setText(String(value));
					return this.change({ [key]: value });
				}));
		});
		const lock = (key: 'readOnlyMobile' | 'readOnlyDesktop') => row(key, 'readOnlyDefaultDesc', setting => {
			setting.addToggle(toggle => toggle.setValue(s[key]).onChange(async value => {
				// Some hosts send a second change when setValue restores a blocked toggle.
				if (value === s[key]) return;
				if (value && !this.plugin.canLockDefault(key === 'readOnlyMobile')) {
					toggle.setValue(s[key]);
					return;
				}
				await this.change({ [key]: value });
			}));
		});

		return [
			group('setLayoutHeading',
				choice('defaultLayout', 'setLayoutName', 'setLayoutDesc', ALL_LAYOUTS, LAYOUT_LABEL_KEYS),
				choice('spacing', 'setSpacingName', 'setSpacingDesc', ALL_SPACINGS, SPACING_LABEL_KEYS),
				choice('crossLinks', 'crossLinks', 'crossLinkDesc', CROSS_LINK_MODES, CROSS_LINK_LABELS),
				choice('branchShape', 'setBranchShapeName', 'setBranchShapeDesc', ALL_BRANCH_SHAPES, BRANCH_SHAPE_LABEL_KEYS),
				choice('branchStyle', 'setBranchStyleName', 'setBranchStyleDesc', ALL_BRANCH_STYLES, BRANCH_STYLE_LABEL_KEYS)),
			group('setStyleHeading',
				choice('nodeStyle', 'setStyleName', 'setStyleDesc', ALL_NODE_STYLES, NODE_STYLE_LABEL_KEYS),
				slider('fontSize', 'setFontSizeName', 'setFontSizeDesc', FONT_SIZE_RANGE),
				slider('maxNodeWidth', 'setMaxWidthName', 'setMaxWidthDesc', MAX_WIDTH_RANGE)),
			group('setThemeHeading',
				choice('palette', 'setPaletteName', 'setPaletteDesc', ALL_PALETTES, PALETTE_LABEL_KEYS)),
			group('setCanvasHeading',
				lock('readOnlyMobile'), lock('readOnlyDesktop'),
				row('setHintsName', 'setHintsDesc', setting => {
					setting.addToggle(toggle => toggle.setValue(s.showShortcutHints)
						.onChange(showShortcutHints => this.change({ showShortcutHints })));
				})),
			group('setSupportHeading', row('setSupportName', 'setSupportDesc', setting => {
				const openExternal = (url: string) => window.open(url, '_blank', 'noopener');
				setting.addButton(button => button.setButtonText(t('setSupportCoffee'))
					.onClick(() => openExternal(SUPPORT_LINKS.coffee)))
					.addButton(button => button.setButtonText(t('setSupportIssues'))
						.onClick(() => openExternal(SUPPORT_LINKS.issues)));
			})),
		];
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return [{ name: '', desc: t('setDefaultsIntro'), searchable: false }, ...this.groups()];
	}

	/** Fallback for older Obsidian releases without setting definitions. */
	display(): void {
		const { containerEl } = this;
		containerEl.empty();
		containerEl.createEl('p', { cls: 'setting-item-description', text: t('setDefaultsIntro') });
		for (const { heading, items } of this.groups()) {
			new Setting(containerEl).setName(heading).setHeading();
			for (const item of items) item.render(new Setting(containerEl).setName(item.name).setDesc(item.desc));
		}
	}
}
