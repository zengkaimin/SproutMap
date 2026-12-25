import {
	ALL_BRANCH_SHAPES,
	ALL_BRANCH_STYLES,
	ALL_LAYOUTS,
	ALL_NODE_STYLES,
	ALL_PALETTES,
	ALL_SPACINGS,
	CROSS_LINK_MODES,
	DEFAULT_SETTINGS,
	FONT_SIZE_RANGE,
	MAX_WIDTH_RANGE,
	type MapStyle,
	type SproutMapSettings,
} from './settings';

import { loadNoteAccess } from './map-access';

const STYLE_KEYS = ['layout', 'palette', 'nodeStyle', 'branchStyle', 'branchShape', 'spacing', 'fontSize', 'maxNodeWidth', 'crossLinks'] as const;

const oneOf = <T>(values: readonly T[], value: unknown): value is T => values.includes(value as T);
const inRange = (range: { min: number; max: number }, value: unknown): value is number =>
	typeof value === 'number' && Number.isFinite(value) && value >= range.min && value <= range.max;

const VALID: Record<keyof MapStyle, (value: unknown) => boolean> = {
	crossLinks: (v) => oneOf(CROSS_LINK_MODES, v),
	layout: (v) => oneOf(ALL_LAYOUTS, v),
	palette: (v) => oneOf(ALL_PALETTES, v),
	nodeStyle: (v) => oneOf(ALL_NODE_STYLES, v),
	branchStyle: (v) => oneOf(ALL_BRANCH_STYLES, v),
	branchShape: (v) => oneOf(ALL_BRANCH_SHAPES, v),
	spacing: (v) => oneOf(ALL_SPACINGS, v),
	fontSize: (v) => inRange(FONT_SIZE_RANGE, v),
	maxNodeWidth: (v) => inRange(MAX_WIDTH_RANGE, v),
};

/** Drops unknown keys and values a hand-edited or older data.json might hold. */
function cleanStyle(raw: unknown): Partial<MapStyle> {
	const out: Partial<Record<keyof MapStyle, unknown>> = {};
	if (!raw || typeof raw !== 'object') return {};
	for (const key of STYLE_KEYS) {
		const value = (raw as Record<string, unknown>)[key];
		if (VALID[key](value)) out[key] = value;
	}
	return out as Partial<MapStyle>;
}

/** Palette changes flow through CSS variables on the existing SVG. */
export function needsMapRender(previous: MapStyle | undefined, next: MapStyle): boolean {
	return !previous || STYLE_KEYS.some(key => key !== 'palette' && previous[key] !== next[key]);
}

export function defaultStyle(settings: SproutMapSettings): MapStyle {
	return {
		crossLinks: settings.crossLinks,
		layout: settings.defaultLayout,
		palette: settings.palette,
		nodeStyle: settings.nodeStyle,
		branchStyle: settings.branchStyle,
		branchShape: settings.branchShape,
		spacing: settings.spacing,
		fontSize: settings.fontSize,
		maxNodeWidth: settings.maxNodeWidth,
	};
}

export function styleFor(settings: SproutMapSettings, path: string | undefined): MapStyle {
	const own = path ? settings.noteStyles[path] : undefined;
	return { ...defaultStyle(settings), ...own };
}

export function hasOwnStyle(settings: SproutMapSettings, path: string | undefined): boolean {
	return !!path && Object.keys(settings.noteStyles[path] ?? {}).length > 0;
}

/**
 * Applies `patch` to the note's own style. A value equal to the default is not stored, so the
 * note keeps following the default if it changes later.
 */
export function setNoteStyle(settings: SproutMapSettings, path: string, patch: Partial<MapStyle>): void {
	const defaults = defaultStyle(settings);
	const own: Partial<Record<keyof MapStyle, unknown>> = { ...settings.noteStyles[path] };
	for (const key of STYLE_KEYS) {
		if (!(key in patch)) continue;
		const value = patch[key];
		if (value === undefined || value === defaults[key] || !VALID[key](value)) delete own[key];
		else own[key] = value;
	}
	if (Object.keys(own).length > 0) settings.noteStyles[path] = own as Partial<MapStyle>;
	else delete settings.noteStyles[path];
}

/** Settings from data.json, including the per-note layouts older versions stored separately. */
export function loadSettingsData(raw: unknown): SproutMapSettings {
	const data = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const base = cleanStyle({ ...data, layout: data.defaultLayout });
	const settings: SproutMapSettings = {
		...DEFAULT_SETTINGS,
		...(base.layout ? { defaultLayout: base.layout } : {}),
		...base,
		showShortcutHints: typeof data.showShortcutHints === 'boolean' ? data.showShortcutHints : DEFAULT_SETTINGS.showShortcutHints,
		readOnlyMobile: typeof data.readOnlyMobile === 'boolean' ? data.readOnlyMobile : DEFAULT_SETTINGS.readOnlyMobile,
		readOnlyDesktop: typeof data.readOnlyDesktop === 'boolean' ? data.readOnlyDesktop : DEFAULT_SETTINGS.readOnlyDesktop,
		noteAccess: loadNoteAccess(data.noteAccess),
		noteStyles: {},
	};
	delete (settings as Partial<MapStyle>).layout;
	const styles = data.noteStyles && typeof data.noteStyles === 'object' ? data.noteStyles as Record<string, unknown> : {};
	for (const [path, style] of Object.entries(styles)) {
		const clean = cleanStyle(style);
		if (Object.keys(clean).length > 0) settings.noteStyles[path] = clean;
	}
	const legacy = data.noteLayouts && typeof data.noteLayouts === 'object' ? data.noteLayouts as Record<string, unknown> : {};
	for (const [path, layout] of Object.entries(legacy)) {
		if (!oneOf(ALL_LAYOUTS, layout) || settings.noteStyles[path]?.layout) continue;
		settings.noteStyles[path] = { ...settings.noteStyles[path], layout };
	}
	return settings;
}
