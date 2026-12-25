import { ButtonComponent, Platform } from 'obsidian';
import { t, tCount } from '../i18n';
import type { RenderedMap } from '../render/pele-renderer';
import { withKeys } from '../ui/keys';
import type { OverviewState, ViewportController } from './viewport';

export function selectionDetails(level: number, folded: boolean | null, related: number, locked = false): string {
	const parts = [t('topicLevel').replace('{n}', String(level))];
	if (folded !== null) parts.push(t(folded ? 'topicCollapsed' : 'topicExpanded'));
	if (related) parts.push(tCount(related, 'crossLinkCount', 'crossLinkCounts'));
	if (locked) parts.push(t('readOnlyHint'));
	return parts.join(' · ');
}

/** The canvas scales independently of its controls. Keep actions reachable at overview scale. */
export class MapControls {
	private readonly overview: HTMLButtonElement;
	private readonly links: HTMLButtonElement;
	private readonly count: HTMLElement;
	private readonly name: HTMLElement;
	private readonly details: HTMLElement;
	private state: OverviewState = 'hidden';
	private related = 0;

	constructor(private viewport: HTMLElement, host: HTMLElement, prefix: string,
		canAct: () => boolean, fit: () => void, inspect: () => void) {
		// Obsidian treats aria-label as a hover tooltip over the whole canvas.
		const status = viewport.createSpan({ cls: 'sm-canvas-status', attr: { 'aria-atomic': 'true' } });
		this.name = status.createSpan({ attr: { id: prefix + '-topic' } });
		this.details = status.createSpan({ attr: { id: prefix + '-details' } });
		viewport.setAttribute('aria-labelledby', this.name.id);
		viewport.setAttribute('aria-describedby', this.details.id);
		viewport.addEventListener('focus', () => status.setAttribute('aria-live', 'polite'));
		viewport.addEventListener('blur', () => status.removeAttribute('aria-live'));

		const controls = host.createDiv({ cls: 'sm-map-controls' });
		const button = (cls: string, icon: string, action: () => void) => {
			const component = new ButtonComponent(controls).setClass(cls).setIcon(icon);
			const el = component.buttonEl;
			el.type = 'button';
			el.inert = true;
			el.addEventListener('dblclick', evt => evt.stopPropagation());
			el.addEventListener('click', evt => {
				evt.stopPropagation();
				if (el.isConnected && !el.inert && canAct()) action();
			});
			return component;
		};
		this.links = button('sm-selected-links', 'link', inspect).buttonEl;
		this.links.addClass('is-hidden');
		this.links.setAttribute('aria-haspopup', 'dialog');
		this.count = this.links.createSpan({ attr: { 'aria-hidden': 'true' } });
		const label = t('returnOverview');
		this.overview = button('sm-return-overview', 'shrink', fit)
			.setTooltip(Platform.isMobile ? label : withKeys(label, ['Mod', '0']), { placement: 'left' }).buttonEl;
		this.overview.dataset.overview = this.state;
		this.overview.createSpan({ cls: 'sm-overview-label', text: t('mobileFit'), attr: { 'aria-hidden': 'true' } });
	}

	controlFor(target: Element): HTMLButtonElement | undefined {
		if (this.overview.contains(target)) return this.overview;
		return this.links.contains(target) ? this.links : undefined;
	}

	describe(title: string, level: number, folded: boolean | null, related: number, scale: number, locked: boolean): void {
		const details = selectionDetails(level, folded, related, locked);
		if (this.name.textContent !== title) this.name.setText(title);
		if (this.details.textContent !== details) this.details.setText(details);
		if (this.related === related) return;
		this.related = related;
		this.count.setText(related > 99 ? '99+' : String(related));
		this.links.setAttribute('aria-label', tCount(related, 'crossLinkCount', 'crossLinkCounts'));
		this.updateLinks(scale);
	}

	private updateLinks(scale: number): void {
		const hidden = !this.related || scale >= 0.85;
		if (hidden === this.links.inert) return;
		this.setInert(this.links, hidden);
		this.links.toggleClass('is-hidden', hidden);
	}

	private setInert(button: HTMLButtonElement, hidden: boolean): void {
		if (hidden && button === button.ownerDocument.activeElement) this.viewport.focus({ preventScroll: true });
		button.inert = hidden;
	}

	update(view: ViewportController, map: RenderedMap | null): void {
		this.updateLinks(map ? view.scale : 1);
		const next = map ? view.overviewState(map.width, map.height, this.state) : 'hidden';
		if (next === this.state) return;
		this.state = next;
		this.setInert(this.overview, next === 'hidden');
		this.overview.dataset.overview = next;
	}
}
