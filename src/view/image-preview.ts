import { Platform, setIcon } from 'obsidian';
import { t } from '../i18n';
import { ICONS } from '../ui/icons';

export interface ImagePreviewOptions {
	src: string;
	alt: string;
	anchorX: number;
	anchorY: number;
	onClose: () => void;
}

/**
 * Lightweight floating image preview popover for topics containing `![[img.png]]`
 * or external image embeds, keeping Pele's compact tree layout untouched.
 */
export class ImagePreviewPopover {
	private hostEl: HTMLElement;
	private wrapEl: HTMLDivElement | null = null;
	private onCloseCb: (() => void) | null = null;

	constructor(hostEl: HTMLElement) {
		this.hostEl = hostEl;
	}

	isOpen(): boolean {
		return this.wrapEl !== null;
	}

	containsTarget(target: Node | null): boolean {
		return this.wrapEl?.contains(target) ?? false;
	}

	open(options: ImagePreviewOptions): void {
		this.close(false);
		this.onCloseCb = options.onClose;

		const hostRect = this.hostEl.getBoundingClientRect();
		const popW = Math.min(340, Math.max(220, hostRect.width - 32));
		const estH = 240;

		const left = Math.max(16, Math.min(hostRect.width - popW - 16, Math.round(options.anchorX - popW / 2)));
		const below = options.anchorY + 24;
		const top =
			below + estH <= hostRect.height - 16
				? Math.round(below)
				: Math.max(16, Math.round(options.anchorY - estH - 18));

		const wrap = this.hostEl.createDiv({ cls: 'sprout-map-image-popover' });
		wrap.setCssProps({
			'--sm-img-x': `${left}px`,
			'--sm-img-y': `${top}px`,
			'--sm-img-w': `${popW}px`,
		});

		const header = wrap.createDiv({ cls: 'sprout-map-image-header' });
		header.createSpan({ cls: 'sprout-map-image-title', text: options.alt });
		const zoom = Platform.isMobile ? header.createEl('button', {
			cls: 'sprout-map-note-close', attr: { type: 'button', 'aria-label': t('imageZoom') },
		}) : null;
		const closeBtn = header.createEl('button', {
			cls: 'sprout-map-note-close',
			attr: { type: 'button', 'aria-label': t('searchClose') },
		});
		setIcon(closeBtn, ICONS.close);
		closeBtn.addEventListener('click', (evt) => {
			evt.stopPropagation();
			this.close(true);
		});

		const body = wrap.createDiv({ cls: 'sprout-map-image-body' });
		const image = body.createEl('img', {
			cls: 'sprout-map-image-el',
			attr: { src: options.src, alt: options.alt },
		});

		image.addEventListener('error', () => {
			image.remove();
			zoom?.remove();
			body.createSpan({ text: t('imageError'), attr: { role: 'status' } });
		});
		if (zoom) {
			setIcon(zoom, 'zoom-in');
			zoom.addEventListener('click', () => {
				const large = body.classList.toggle('sm-image-large');
				setIcon(zoom, large ? ICONS.fit : 'zoom-in');
				zoom.setAttribute('aria-label', t(large ? 'imageFit' : 'imageZoom'));
			});
		}
		this.wrapEl = wrap;
	}

	close(restoreFocus = false): void {
		const cb = this.onCloseCb;
		this.onCloseCb = null;
		if (this.wrapEl) {
			this.wrapEl.remove();
			this.wrapEl = null;
		}
		if (restoreFocus) {
			this.hostEl.focus({ preventScroll: true });
		}
		cb?.();
	}
}
