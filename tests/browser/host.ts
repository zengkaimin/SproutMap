// Minimal Obsidian DOM helpers for the isolated browser page.
export const getLanguage = () => 'en';
export const moment = { locale: getLanguage };
export class Modal {}
export class Notice {}
export function addIcon() {}
export function setIcon(parent: HTMLElement) {
	parent.appendChild(document.createElementNS('http://www.w3.org/2000/svg', 'svg'));
}

interface Options {
	cls?: string;
	text?: string;
	attr?: Record<string, string>;
}

Object.assign(HTMLElement.prototype, {
	instanceOf(this: HTMLElement, type: typeof HTMLElement) { return this instanceof type; },
	empty(this: HTMLElement) { this.replaceChildren(); },
	createEl(this: HTMLElement, tag: string, options: Options = {}) {
		const el = document.createElement(tag);
		if (options.cls) el.className = options.cls;
		if (options.text) el.textContent = options.text;
		for (const [key, value] of Object.entries(options.attr ?? {})) el.setAttribute(key, value);
		return this.appendChild(el);
	},
	createDiv(this: HTMLElement, options?: Options) { return this.createEl('div', options); },
	createSpan(this: HTMLElement, options?: Options) { return this.createEl('span', options); },
	addClass(this: HTMLElement, name: string) { this.classList.add(name); },
	removeClass(this: HTMLElement, name: string) { this.classList.remove(name); },
	hasClass(this: HTMLElement, name: string) { return this.classList.contains(name); },
	setCssProps(this: HTMLElement, props: Record<string, string>) {
		for (const [key, value] of Object.entries(props)) this.style.setProperty(key, value);
	},
});
