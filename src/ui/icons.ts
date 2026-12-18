import { addIcon } from 'obsidian';
import type { LayoutId } from '../settings';

/**
 * Sprout Map brand mark and Linear-inspired interface icons.
 * The interface icons share a `100×100` grid, `7.6` stroke weight,
 * and theme-adaptive `.sm-duo` fills with CSV Deck.
 */

export const ICONS = {
	logo: 'sprout-map-i-logo',
	markdown: 'sprout-map-i-markdown',
	split: 'sprout-map-i-split',
	focus: 'sprout-map-i-focus',
	lock: 'sprout-map-i-lock',
	unlock: 'sprout-map-i-unlock',
	fit: 'sprout-map-i-fit',
	actualSize: 'sprout-map-i-actual-size',
	plus: 'sprout-map-i-plus',
	minus: 'sprout-map-i-minus',
	undo: 'sprout-map-i-undo',
	expand: 'sprout-map-i-expand',
	collapse: 'sprout-map-i-collapse',
	share: 'sprout-map-i-share',
	edit: 'sprout-map-i-edit',
	child: 'sprout-map-i-child',
	note: 'sprout-map-i-note',
	task: 'sprout-map-i-task',
	tag: 'sprout-map-i-tag',
	arrowUp: 'sprout-map-i-arrow-up',
	arrowDown: 'sprout-map-i-arrow-down',
	image: 'sprout-map-i-image',
	external: 'sprout-map-i-external',
	copy: 'sprout-map-i-copy',
	check: 'sprout-map-i-check',
	download: 'sprout-map-i-download',
	svgCode: 'sprout-map-i-svg-code',
	trash: 'sprout-map-i-trash',
	close: 'sprout-map-i-close',
	more: 'sprout-map-i-more',
	help: 'sprout-map-i-help',
	search: 'sprout-map-i-search',
	brush: 'sprout-map-i-brush',
	layoutBalanced: 'sprout-map-i-layout-balanced',
	layoutRight: 'sprout-map-i-layout-right',
	layoutLeft: 'sprout-map-i-layout-left',
	layoutVertical: 'sprout-map-i-layout-vertical',
	layoutCompact: 'sprout-map-i-layout-compact',
	layoutRadial: 'sprout-map-i-layout-radial',
} as const;

export type SproutIcon = (typeof ICONS)[keyof typeof ICONS];

export const LAYOUT_ICONS: Record<LayoutId, SproutIcon> = {
	balanced: ICONS.layoutBalanced,
	right: ICONS.layoutRight,
	left: ICONS.layoutLeft,
	vertical: ICONS.layoutVertical,
	compact: ICONS.layoutCompact,
	radial: ICONS.layoutRadial,
};

const S = 'fill="none" stroke="currentColor" stroke-width="7.6" stroke-linecap="round" stroke-linejoin="round"';
const D = 'class="sm-duo" fill="currentColor" fill-opacity="0.18" stroke="none"';

const lockBody = `<rect ${D} x="17" y="43" width="66" height="44" rx="11"/><rect ${S} x="17" y="43" width="66" height="44" rx="11"/><path ${S} d="M50 61v9"/>`;

const SVG_LIBRARY: Record<SproutIcon, string> = {
	[ICONS.lock]: lockBody + `<path ${S} d="M30 43V31a20 20 0 0 1 40 0v12"/>`,
	[ICONS.unlock]: lockBody + `<path ${S} d="M30 43V31a20 20 0 0 1 39-6"/>`,
	// Brand & view switching
	// Match brand/sprout-map.svg, scaled from 256 to Obsidian's 100-unit grid.
	[ICONS.logo]: `<g transform="scale(0.390625)" fill="currentColor" stroke="none">
		<path d="M43 196.03C-18 106 50 20 155 20H236V101C236 206 150 274 59.97 213L128.97 144H156.94A27 27 0 1 0 156.94 120H136V99.06A27 27 0 1 0 112 99.06V127.03Z"/>
	</g>`,
	[ICONS.markdown]: `<rect ${D} x="22" y="20" width="56" height="66" rx="9"/><g ${S}><rect x="34" y="12" width="32" height="14" rx="5"/><path d="M34 19H24a6 6 0 0 0-6 6v57a6 6 0 0 0 6 6h52a6 6 0 0 0 6-6V25a6 6 0 0 0-6-6H66"/><line x1="34" y1="48" x2="66" y2="48"/><line x1="34" y1="65" x2="58" y2="65"/></g>`,
	[ICONS.split]: `<rect ${D} x="52" y="16" width="35" height="68" rx="9"/><g ${S}><rect x="13" y="16" width="74" height="68" rx="12"/><line x1="50" y1="16" x2="50" y2="84"/></g>`,

	// Canvas navigation & focus
	[ICONS.focus]: `<circle ${D} cx="50" cy="50" r="21"/><g ${S}><path d="M16 34V22a6 6 0 0 1 6-6h12"/><path d="M66 16h12a6 6 0 0 1 6 6v12"/><path d="M84 66v12a6 6 0 0 1-6 6H66"/><path d="M34 84H22a6 6 0 0 1-6-6V66"/><circle cx="50" cy="50" r="12"/></g>`,
	[ICONS.fit]: `<rect ${D} x="31" y="39" width="38" height="22" rx="11"/><g ${S}><path d="M16 35V22a6 6 0 0 1 6-6h13"/><path d="M65 16h13a6 6 0 0 1 6 6v13"/><path d="M84 65v13a6 6 0 0 1-6 6H65"/><path d="M35 84H22a6 6 0 0 1-6-6V65"/><rect x="33" y="40" width="34" height="20" rx="10"/></g>`,
	[ICONS.actualSize]: `<rect ${D} x="14" y="24" width="72" height="52" rx="12"/><g ${S}><rect x="14" y="24" width="72" height="52" rx="12"/><path d="M30 42l7-5v26"/><path d="M63 42l7-5v26"/></g><g fill="currentColor" stroke="none"><circle cx="50" cy="43" r="4"/><circle cx="50" cy="57" r="4"/></g>`,
	[ICONS.plus]: `<circle ${D} cx="50" cy="50" r="34"/><g ${S}><line x1="50" y1="24" x2="50" y2="76"/><line x1="24" y1="50" x2="76" y2="50"/></g>`,
	[ICONS.minus]: `<g ${S}><line x1="24" y1="50" x2="76" y2="50"/></g>`,
	[ICONS.undo]: `<path ${D} d="M22 48a28 28 0 1 0 28-26H22v26z"/><g ${S}><path d="M20 38h32a24 24 0 1 1 0 48H34"/><path d="M34 22L18 38l16 16"/></g>`,
	[ICONS.expand]: `<rect ${D} x="22" y="41" width="56" height="18" rx="9"/><g ${S}><path d="M32 34l18-16 18 16"/><path d="M32 66l18 16 18-16"/></g>`,
	[ICONS.collapse]: `<rect ${D} x="22" y="41" width="56" height="18" rx="9"/><g ${S}><path d="M32 20l18 16 18-16"/><path d="M32 80l18-16 18 16"/></g>`,
	[ICONS.share]: `<rect ${D} x="20" y="46" width="60" height="38" rx="10"/><g ${S}><path d="M50 62V16"/><path d="M33 33l17-17 17 17"/><path d="M20 54v22a8 8 0 0 0 8 8h44a8 8 0 0 0 8-8V54"/></g>`,
	[ICONS.search]: `<circle ${D} cx="44" cy="44" r="26"/><g ${S}><circle cx="44" cy="44" r="26"/><line x1="63" y1="63" x2="83" y2="83"/></g>`,
	[ICONS.help]: `<circle ${D} cx="50" cy="50" r="34"/><g ${S}><circle cx="50" cy="50" r="34"/><path d="M39 38a11 11 0 1 1 16 10c-4 2-5 4-5 9"/><circle cx="50" cy="71" r="2.5" fill="currentColor" stroke="none"/></g>`,

	[ICONS.brush]: `<path ${D} d="M40 52c-10-6-22 0-22 12 0 7-3 12-8 16 14 3 30 0 34-12 2-6 0-12-4-16z"/><g ${S}><path d="M84 16L54 50"/><path d="M46 44l12 12"/><path d="M40 52c-10-6-22 0-22 12 0 7-3 12-8 16 14 3 30 0 34-12 2-6 0-12-4-16z"/></g>`,

	// Topic actions
	[ICONS.edit]: `<path ${D} d="M20 80l4-18 44-44 14 14-44 44z"/><g ${S}><path d="M18 82l5-20L65 20a8 8 0 0 1 11 0l4 4a8 8 0 0 1 0 11L38 77z"/></g>`,
	[ICONS.child]: `<rect ${D} x="52" y="48" width="34" height="24" rx="8"/><g ${S}><path d="M22 20v30a12 12 0 0 0 12 12h44"/><path d="M62 46l16 16-16 16"/></g>`,
	[ICONS.note]: `<path ${D} d="M22 14h36l20 20v50a6 6 0 0 1-6 6H22a6 6 0 0 1-6-6V20a6 6 0 0 1 6-6z"/><g ${S}><path d="M22 14h36l20 20v50a6 6 0 0 1-6 6H22a6 6 0 0 1-6-6V20a6 6 0 0 1 6-6z"/><path d="M58 14v20h20"/><line x1="32" y1="52" x2="68" y2="52"/><line x1="32" y1="68" x2="56" y2="68"/></g>`,
	[ICONS.task]: `<circle ${D} cx="50" cy="50" r="34"/><g ${S}><circle cx="50" cy="50" r="34"/><path d="M35 51l11 11 21-23"/></g>`,
	[ICONS.tag]: `<path ${D} d="M16 48V20a4 4 0 0 1 4-4h28l36 36-32 32z"/><g ${S}><path d="M16 48V22a6 6 0 0 1 6-6h26l35 35a6 6 0 0 1 0 8L59 83a6 6 0 0 1-8 0z"/><circle cx="33" cy="33" r="3.5" fill="currentColor" stroke="none"/></g>`,
	[ICONS.arrowUp]: `<g ${S}><line x1="50" y1="80" x2="50" y2="22"/><path d="M29 43l21-21 21 21"/></g>`,
	[ICONS.arrowDown]: `<g ${S}><line x1="50" y1="20" x2="50" y2="78"/><path d="M29 57l21 21 21-21"/></g>`,
	[ICONS.image]: `<rect ${D} x="16" y="18" width="68" height="64" rx="11"/><g ${S}><rect x="16" y="18" width="68" height="64" rx="11"/><circle cx="36" cy="38" r="6"/><path d="M84 64L64 46a6 6 0 0 0-8 0L24 78"/></g>`,
	[ICONS.external]: `<rect ${D} x="18" y="34" width="48" height="48" rx="9"/><g ${S}><path d="M58 18h24v24"/><line x1="46" y1="54" x2="82" y2="18"/><path d="M74 56v18a8 8 0 0 1-8 8H26a8 8 0 0 1-8-8V34a8 8 0 0 1 8-8h18"/></g>`,
	[ICONS.copy]: `<rect ${D} x="34" y="34" width="50" height="50" rx="9"/><g ${S}><rect x="34" y="34" width="50" height="50" rx="9"/><path d="M66 34V24a8 8 0 0 0-8-8H24a8 8 0 0 0-8 8v34a8 8 0 0 0 8 8h10"/></g>`,
	[ICONS.check]: `<circle ${D} cx="50" cy="50" r="34"/><g ${S}><path d="M24 52l18 18 34-38"/></g>`,
	[ICONS.download]: `<rect ${D} x="18" y="62" width="64" height="22" rx="8"/><g ${S}><path d="M50 16v46"/><path d="M33 45l17 17 17-17"/><path d="M18 66v10a8 8 0 0 0 8 8h48a8 8 0 0 0 8-8V66"/></g>`,
	[ICONS.svgCode]: `<path ${D} d="M22 14h38l18 18v54a8 8 0 0 1-8 8H22a8 8 0 0 1-8-8V22a8 8 0 0 1 8-8z"/><g ${S}><path d="M22 14h36l20 20v50a6 6 0 0 1-6 6H22a6 6 0 0 1-6-6V20a6 6 0 0 1 6-6z"/><path d="M58 14v20h20"/><path d="M40 54l-9 9 9 9"/><path d="M56 54l9 9-9 9"/></g>`,
	[ICONS.trash]: `<path ${D} d="M28 30h44l-4 52a6 6 0 0 1-6 6H38a6 6 0 0 1-6-6z"/><g ${S}><line x1="16" y1="30" x2="84" y2="30"/><path d="M38 30V20a6 6 0 0 1 6-6h12a6 6 0 0 1 6 6v10"/><path d="M28 30l4 52a6 6 0 0 0 6 6h24a6 6 0 0 0 6-6l4-52"/></g>`,
	[ICONS.close]: `<g ${S}><line x1="25" y1="25" x2="75" y2="75"/><line x1="75" y1="25" x2="25" y2="75"/></g>`,
	[ICONS.more]: `<g fill="currentColor" stroke="none"><circle cx="24" cy="50" r="7.5"/><circle cx="50" cy="50" r="7.5"/><circle cx="76" cy="50" r="7.5"/></g>`,

	// 6 Layout schematics (duotone)
	[ICONS.layoutBalanced]: `<rect ${D} x="34" y="40" width="32" height="20" rx="10"/><g ${S}><rect x="34" y="40" width="32" height="20" rx="10"/><path d="M66 46C75 46 76 28 86 28"/><path d="M66 54C75 54 76 72 86 72"/><path d="M34 46C25 46 24 28 14 28"/><path d="M34 54C25 54 24 72 14 72"/></g>`,
	[ICONS.layoutRight]: `<rect ${D} x="12" y="39" width="28" height="22" rx="8"/><g ${S}><rect x="12" y="39" width="28" height="22" rx="8"/><path d="M40 50h18"/><path d="M58 24h28M58 50h28M58 76h28"/><path d="M58 24v52"/></g>`,
	[ICONS.layoutLeft]: `<rect ${D} x="60" y="39" width="28" height="22" rx="8"/><g ${S}><rect x="60" y="39" width="28" height="22" rx="8"/><path d="M60 50H42"/><path d="M14 24h28M14 50h28M14 76h28"/><path d="M42 24v52"/></g>`,
	[ICONS.layoutVertical]: `<rect ${D} x="33" y="14" width="34" height="22" rx="8"/><g ${S}><rect x="33" y="14" width="34" height="22" rx="8"/><path d="M50 36v20"/><path d="M20 56h60"/><path d="M20 56v26M50 56v26M80 56v26"/></g>`,
	[ICONS.layoutCompact]: `<rect ${D} x="15" y="14" width="40" height="20" rx="7"/><g ${S}><rect x="15" y="14" width="40" height="20" rx="7"/><path d="M28 34v42a6 6 0 0 0 6 6h46"/><path d="M28 57h52"/></g>`,
	[ICONS.layoutRadial]: `<circle ${D} cx="50" cy="50" r="16"/><g ${S}><circle cx="50" cy="50" r="14"/><path d="M50 36V16M50 64v20M36 50H16M64 50h20M40 40L25 25M60 40l15-15M40 60L25 75M60 60l15 15"/></g>`,
};

let iconsRegistered = false;

export function registerSproutIcons(): void {
	if (iconsRegistered) return;
	iconsRegistered = true;
	for (const [id, svg] of Object.entries(SVG_LIBRARY)) {
		addIcon(id, svg);
	}
}
