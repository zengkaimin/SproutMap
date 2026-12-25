import { setIcon } from 'obsidian';
import { cyclePanelFocus, revealPanelRow } from './panel-focus';
import { I18nKey, t } from '../i18n';
import {
	ALL_BRANCH_SHAPES,
	ALL_BRANCH_STYLES,
	ALL_LAYOUTS,
	ALL_NODE_STYLES,
	ALL_PALETTES,
	ALL_SPACINGS,
	BRANCH_SHAPE_LABEL_KEYS,
	BRANCH_STYLE_LABEL_KEYS,
	CROSS_LINK_LABELS,
	CROSS_LINK_MODES,
	FONT_SIZE_RANGE,
	LAYOUT_LABEL_KEYS,
	LAYOUT_TILE_KEYS,
	MAX_WIDTH_RANGE,
	MapStyle,
	NODE_STYLE_LABEL_KEYS,
	PALETTE_LABEL_KEYS,
	SPACING_LABEL_KEYS,
} from '../settings';
import { ICONS, LAYOUT_ICONS } from '../ui/icons';

type Tab = 'style' | 'layout' | 'theme';
const TABS: readonly Tab[] = ['style', 'layout', 'theme'];
const TAB_LABELS: Record<Tab, I18nKey> = { style: 'panelTabStyle', layout: 'panelTabLayout', theme: 'panelTabTheme' };

export interface StylePanelOptions {
	style: () => MapStyle;
	/** Whether the note has its own settings, so "Use defaults" has something to undo. */
	hasOwnStyle: () => boolean;
	/** A null patch returns the note to the defaults. */
	apply: (patch: Partial<MapStyle> | null) => void;
	onToggle: (open: boolean) => void;
}

interface Choice<T extends string> {
	value: T;
	label: string;
	/** Full name for the tooltip and screen readers when `label` is shortened. */
	title?: string;
	icon?: string;
}

/** The "Map style" panel: a popover on desktop, a bottom sheet on narrow panes and phones. */
export class StylePanel {
	private wrapEl: HTMLDivElement | null = null;
	private bodyEl: HTMLDivElement | null = null;
	private resize?: ResizeObserver;
	private resetBtn: HTMLButtonElement | null = null;
	private returnFocusEl: HTMLElement | null = null;
	private tab: Tab = 'style';
	/** Keeps element IDs unique when several maps show the panel. */
	private readonly uid = Math.random().toString(36).slice(2, 8);
	private labelCount = 0;
	private readonly onOutside = (evt: PointerEvent) => {
		const target = evt.target as Node | null;
		if (this.wrapEl?.contains(target) || this.returnFocusEl?.contains(target)) return;
		this.close(false);
	};

	private readonly updateScrollHint = () => {
		const body = this.bodyEl;
		if (body) body.toggleClass('has-more', body.scrollHeight - body.clientHeight - body.scrollTop > 1);
	};

	private revealFocus(): void {
		const body = this.bodyEl;
		const active = body?.ownerDocument.activeElement;
		const row = active?.closest<HTMLElement>('.sm-style-group');
		if (body && row && active?.instanceOf(HTMLElement) && body.contains(row)) revealPanelRow(body, active, row);
	}

	constructor(private hostEl: HTMLElement, private options: StylePanelOptions) {}

	isOpen(): boolean {
		return this.wrapEl !== null;
	}

	toggle(anchor: HTMLElement): void {
		if (this.isOpen()) this.close(true);
		else this.open(anchor);
	}

	open(anchor: HTMLElement): void {
		if (this.isOpen()) return;
		this.returnFocusEl = anchor;
		// The toolbar button's label names the dialog; an aria-label here would tooltip the whole panel.
		anchor.id ||= `sm-style-${this.uid}-button`;
		const wrap = this.hostEl.createDiv({
			cls: 'sprout-map-style-panel',
			attr: { role: 'dialog', 'aria-labelledby': anchor.id },
		});
		this.wrapEl = wrap;
		wrap.addEventListener('keydown', (evt) => this.onKeyDown(evt));
		// The map below would start a pan or clear the selection.
		wrap.addEventListener('pointerdown', (evt) => evt.stopPropagation());
		wrap.addEventListener('wheel', (evt) => evt.stopPropagation(), { passive: true });

		const head = wrap.createDiv({ cls: 'sm-style-head' });
		const tabs = head.createDiv({ cls: 'sm-style-tabs', attr: { role: 'tablist' } });
		for (const tab of TABS) {
			const btn = tabs.createEl('button', {
				cls: 'sm-style-tab',
				text: t(TAB_LABELS[tab]),
				attr: { type: 'button', role: 'tab', 'data-tab': tab, id: `sm-style-${this.uid}-${tab}` },
			});
			btn.addEventListener('click', () => this.showTab(tab, true));
		}
		const close = head.createEl('button', {
			cls: 'sprout-map-note-close',
			attr: { type: 'button', 'aria-label': t('panelClose') },
		});
		setIcon(close, ICONS.close);
		close.addEventListener('click', () => this.close(true));

		this.bodyEl = wrap.createDiv({ cls: 'sm-style-body', attr: { role: 'tabpanel' } });

		this.bodyEl.addEventListener('scroll', this.updateScrollHint, { passive: true });
		this.bodyEl.addEventListener('focusin', () => this.revealFocus());
		this.resize = new ResizeObserver(() => {
			this.revealFocus();
			this.updateScrollHint();
		});

		const foot = wrap.createDiv({ cls: 'sm-style-foot' });
		foot.createSpan({ cls: 'sm-style-scope', text: t('panelScope') });
		this.resetBtn = foot.createEl('button', { cls: 'sm-style-reset', text: t('panelReset'), attr: { type: 'button' } });
		this.resetBtn.addEventListener('click', () => {
			this.options.apply(null);
			// The button disables itself once nothing is left to reset.
			this.wrapEl?.querySelector<HTMLElement>('.sm-style-tab.is-active')?.focus({ preventScroll: true });
		});

		this.showTab(this.tab, true);
		this.hostEl.ownerDocument.addEventListener('pointerdown', this.onOutside, true);
		this.options.onToggle(true);
	}

	close(restoreFocus: boolean): void {
		if (!this.wrapEl) return;
		this.hostEl.ownerDocument.removeEventListener('pointerdown', this.onOutside, true);
		this.resize?.disconnect();
		this.resize = undefined;
		this.wrapEl.remove();
		this.wrapEl = null;
		this.bodyEl = null;
		this.resetBtn = null;
		// On phones the toolbar is hidden until onToggle restores it.
		this.options.onToggle(false);
		if (restoreFocus) this.returnFocusEl?.focus({ preventScroll: true });
	}

	/** Redraws the controls after the style changed, keeping keyboard focus on the same control. */
	refresh(): void {
		if (!this.bodyEl) return;
		const active = this.bodyEl.ownerDocument.activeElement;
		const key = active && this.bodyEl.contains(active) ? active.getAttribute('data-key') : null;
		this.renderBody();
		if (key) {
			const target = this.bodyEl.querySelector<HTMLButtonElement>(`[data-key="${CSS.escape(key)}"]`);
			const next = target?.disabled ? target.parentElement?.querySelector<HTMLButtonElement>('button:enabled') : target;
			(next ?? this.wrapEl?.querySelector<HTMLElement>('.sm-style-tab.is-active'))?.focus({ preventScroll: true });
		}
	}

	private showTab(tab: Tab, focusTab: boolean): void {
		if (this.bodyEl && this.tab !== tab) this.bodyEl.scrollTop = 0;
		this.tab = tab;
		this.wrapEl?.querySelectorAll<HTMLButtonElement>('.sm-style-tab').forEach((btn) => {
			const selected = btn.dataset.tab === tab;
			btn.setAttribute('aria-selected', String(selected));
			btn.tabIndex = selected ? 0 : -1;
			btn.toggleClass('is-active', selected);
			if (selected && focusTab) btn.focus({ preventScroll: true });
		});
		this.bodyEl?.setAttribute('aria-labelledby', `sm-style-${this.uid}-${tab}`);
		this.renderBody();
	}

	private renderBody(): void {
		const body = this.bodyEl;
		if (!body) return;
		body.empty();
		const style = this.options.style();
		if (this.tab === 'style') this.renderStyleTab(body, style);
		else if (this.tab === 'layout') this.renderLayoutTab(body, style);
		else this.renderThemeTab(body, style);
		if (this.resetBtn) this.resetBtn.disabled = !this.options.hasOwnStyle();
		this.resize?.disconnect();
		this.resize?.observe(body);
		for (const row of Array.from(body.children)) this.resize?.observe(row);
		this.updateScrollHint();
	}

	private renderStyleTab(body: HTMLElement, style: MapStyle): void {
		this.choices(body, 'panelTopicShape', 'nodeStyle', style.nodeStyle,
			ALL_NODE_STYLES.map((value) => ({ value, label: t(NODE_STYLE_LABEL_KEYS[value]) })));
		this.stepper(body, 'panelFontSize', 'fontSize', style.fontSize, FONT_SIZE_RANGE, 'panelSmaller', 'panelLarger');
		this.stepper(body, 'panelMaxWidth', 'maxNodeWidth', style.maxNodeWidth, MAX_WIDTH_RANGE, 'panelNarrower', 'panelWider');
	}

	private renderLayoutTab(body: HTMLElement, style: MapStyle): void {
		this.choices(body, 'panelLayout', 'layout', style.layout,
			ALL_LAYOUTS.map((value) => ({
				value, label: t(LAYOUT_TILE_KEYS[value]), title: t(LAYOUT_LABEL_KEYS[value]), icon: LAYOUT_ICONS[value],
			})), 'sm-style-tiles');
		this.choices(body, 'panelSpacing', 'spacing', style.spacing,
			ALL_SPACINGS.map((value) => ({ value, label: t(SPACING_LABEL_KEYS[value]) })));
		const links = this.choices(body, 'crossLinks', 'crossLinks', style.crossLinks,
			CROSS_LINK_MODES.map(value => ({ value, label: t(CROSS_LINK_LABELS[value]) })));
		if (style.crossLinks === 'smart') {
			const id = `sm-style-${this.uid}-smart`;
			links.createDiv({ cls: 'sm-links-help', text: t('crossLinkDesc'), attr: { id } });
			links.querySelector('[aria-checked="true"]')?.setAttribute('aria-describedby', id);
		}
		const ownBranches = style.layout === 'compact' || style.layout === 'radial';
		this.choices(body, 'panelBranchType', 'branchShape', style.branchShape,
			ALL_BRANCH_SHAPES.map((value) => ({ value, label: t(BRANCH_SHAPE_LABEL_KEYS[value]) })), '', ownBranches);
		const noTaper = style.layout === 'compact' || (style.branchShape === 'elbow' && !ownBranches);
		this.choices(body, 'panelBranchWidth', 'branchStyle', style.branchStyle,
			ALL_BRANCH_STYLES.map((value) => ({ value, label: t(BRANCH_STYLE_LABEL_KEYS[value]) })), '', noTaper);
		if (ownBranches) body.createDiv({ cls: 'sm-style-note', text: t('panelFixedBranches') });
		else if (noTaper) body.createDiv({ cls: 'sm-style-note', text: t('panelTaperCurvedOnly') });
	}

	private renderThemeTab(body: HTMLElement, style: MapStyle): void {
		const group = this.group(body, 'panelTabTheme');
		const list = group.createDiv({ cls: 'sm-style-palettes', attr: { role: 'radiogroup', 'aria-labelledby': group.dataset.labelId ?? '' } });
		for (const palette of ALL_PALETTES) {
			const btn = this.radio(list, 'palette', palette, palette === style.palette, () => this.options.apply({ palette }));
			btn.addClass('sm-style-palette');
			const dots = btn.createSpan({ cls: `sprout-map-swatch sm-palette-${palette}`, attr: { 'aria-hidden': 'true' } });
			for (let i = 0; i < 5; i++) dots.createSpan({ cls: 'sm-style-dot' });
			btn.createSpan({ cls: 'sm-style-palette-name', text: t(PALETTE_LABEL_KEYS[palette]) });
		}
	}

	private group(body: HTMLElement, label: I18nKey): HTMLDivElement {
		// Named by its visible heading: an aria-label would also show as an Obsidian hover tooltip.
		const id = `sm-style-${this.uid}-label-${++this.labelCount}`;
		const group = body.createDiv({ cls: 'sm-style-group', attr: { 'data-label-id': id } });
		group.createDiv({ cls: 'sm-style-label', text: t(label), attr: { id } });
		return group;
	}

	private choices<K extends keyof MapStyle, T extends MapStyle[K] & string>(
		body: HTMLElement,
		label: I18nKey,
		key: K,
		current: T,
		choices: Choice<T>[],
		extraCls = '',
		disabled = false,
	): HTMLElement {
		const group = this.group(body, label);
		const row = group.createDiv({
			cls: `sm-style-seg ${extraCls}`.trim(),
			attr: { role: 'radiogroup', 'aria-labelledby': group.dataset.labelId ?? '' },
		});
		if (disabled) row.setAttribute('aria-disabled', 'true');
		for (const choice of choices) {
			const btn = this.radio(row, key, choice.value, choice.value === current, () =>
				this.options.apply({ [key]: choice.value }));
			btn.disabled = disabled;
			if (choice.title) {
				btn.setAttribute('aria-label', choice.title);
			}
			if (choice.icon) {
				const icon = btn.createSpan({ cls: 'sm-style-icon', attr: { 'aria-hidden': 'true' } });
				setIcon(icon, choice.icon);
			}
			btn.createSpan({ cls: 'sm-style-text', text: choice.label });
		}
		return group;
	}

	private radio(parent: HTMLElement, key: string, value: string, checked: boolean, onPick: () => void): HTMLButtonElement {
		const btn = parent.createEl('button', {
			cls: 'sm-style-option',
			attr: { type: 'button', role: 'radio', 'aria-checked': String(checked), 'data-key': `${key}:${value}` },
		});
		btn.toggleClass('is-active', checked);
		// One stop per group; arrow keys move within it.
		btn.tabIndex = checked ? 0 : -1;
		btn.addEventListener('click', () => {
			if (!checked) onPick();
		});
		return btn;
	}

	private stepper(
		body: HTMLElement,
		label: I18nKey,
		key: 'fontSize' | 'maxNodeWidth',
		value: number,
		range: { min: number; max: number; step: number },
		lessLabel: I18nKey,
		moreLabel: I18nKey,
	): void {
		const group = this.group(body, label);
		const row = group.createDiv({ cls: 'sm-style-stepper' });
		const step = (dir: -1 | 1) => {
			const next = Math.min(range.max, Math.max(range.min, value + dir * range.step));
			if (next !== value) this.options.apply({ [key]: next });
		};
		const less = row.createEl('button', {
			cls: 'sm-style-step',
			text: '−',
			attr: { type: 'button', 'aria-label': `${t(label)}: ${t(lessLabel)}`, 'data-key': `${key}:less` },
		});
		less.disabled = value <= range.min;
		less.addEventListener('click', () => step(-1));
		row.createSpan({ cls: 'sm-style-value', text: `${value} px`, attr: { 'aria-live': 'polite' } });
		const more = row.createEl('button', {
			cls: 'sm-style-step',
			text: '+',
			attr: { type: 'button', 'aria-label': `${t(label)}: ${t(moreLabel)}`, 'data-key': `${key}:more` },
		});
		more.disabled = value >= range.max;
		more.addEventListener('click', () => step(1));
	}

	private onKeyDown(evt: KeyboardEvent): void {
		// Keys typed here must not reach the map, which treats letters as "edit topic".
		evt.stopPropagation();
		if (this.wrapEl) cyclePanelFocus(this.wrapEl, evt);
		if (evt.key === 'Escape') {
			evt.preventDefault();
			this.close(true);
			return;
		}
		const target = evt.target as HTMLElement;
		const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[evt.key];
		if (!step) return;
		if (target.matches('.sm-style-tab')) {
			evt.preventDefault();
			const next = TABS[(TABS.indexOf(this.tab) + step + TABS.length) % TABS.length] ?? 'style';
			this.showTab(next, true);
			return;
		}
		const group = target.closest('[role="radiogroup"]');
		if (!group || !target.matches('[role="radio"]')) return;
		evt.preventDefault();
		const radios = Array.from(group.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)'));
		const next = radios[(radios.indexOf(target as HTMLButtonElement) + step + radios.length) % radios.length];
		next?.focus({ preventScroll: true });
		next?.click();
	}
}
