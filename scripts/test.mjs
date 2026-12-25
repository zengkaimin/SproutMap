import esbuild from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const out = mkdtempSync(join(tmpdir(), 'sprout-map-tests-'));
const entries = readdirSync('tests')
	.filter((f) => f.endsWith('.test.ts'))
	.map((f) => join('tests', f));

const obsidianStubPlugin = {
	name: 'obsidian-stub',
	setup(build) {
		build.onResolve({ filter: /^obsidian$/ }, () => ({
			path: 'obsidian-stub',
			namespace: 'stub',
		}));
		build.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
			contents: `
				export const moment = { locale: () => 'en' };
				export const Platform = { isMobile: false, isMacOS: true };
				export function getLanguage() { return 'en'; }
				export const __registeredIcons = new Map();
				export function setIcon() {}
				export function addIcon(id, svg) { __registeredIcons.set(id, svg); }
				function makeStubEl(tag = 'div', opts = {}) {
					const events = new Map();
					return {
						tag,
						cls: opts.cls ?? '',
						text: opts.text ?? '',
						children: [],
						setText(t) { this.text = t; },
						isConnected: true,
						focus() {}, select() {},
						addEventListener(name, fn) { events.set(name, fn); },
						click() { events.get('click')?.(); },
						addClass(...c) { this.cls = [this.cls, ...c].filter(Boolean).join(' '); },
						empty() { this.children = []; },
						createDiv(o = {}) { const c = makeStubEl('div', o); this.children.push(c); return c; },
						createSpan(o = {}) { const c = makeStubEl('span', o); this.children.push(c); return c; },
						createEl(t, o = {}) { const c = makeStubEl(t, o); this.children.push(c); return c; },
					};
				}
				export class ButtonComponent {}
				export class TextFileView {}
				export class TFile {}
				export class MarkdownView {}
				export class Menu {}
				export class SuggestModal { setPlaceholder() {} open() {} onClose() {} close() { this.onClose(); } }
				export class Notice {}
				export const Keymap = {};
				export const editorInfoField = {};
				export class Scope { register() {} }
				export function loadMathJax() {}
				export function loadPrism() {}
				export function parseLinktext(value) {
					const index = value.indexOf('#');
					return index < 0 ? { path: value, subpath: '' } : { path: value.slice(0, index), subpath: value.slice(index) };
				}
				export function resolveSubpath(cache, subpath) { return cache.ranges?.[subpath] ?? null; }
				export function renderMath() {}
				export function finishRenderMath() {}
				export class PluginSettingTab {
					constructor(app, plugin) { this.app = app; this.plugin = plugin; }
				}
				export class Setting {
					constructor(containerEl) {
						this.name = ''; this.desc = ''; this.buttons = [];
						(globalThis.__sproutSettings ??= []).push(this);
					}
					setName(name) { this.name = name; return this; }
					setDesc(desc) { this.desc = desc; return this; }
					setHeading() { this.heading = true; return this; }
					addButton(configure) {
						const button = {
							text: '', click: null,
							setButtonText(text) { this.text = text; return this; },
							setIcon() { return this; }, setTooltip() { return this; },
							onClick(fn) { this.click = fn; return this; },
						};
						configure(button); this.buttons.push(button); return this;
					}
					addDropdown(configure) { configure({ addOption() { return this; }, setValue() { return this; }, onChange() { return this; } }); return this; }
					addSlider(configure) { configure({ setLimits() { return this; }, setValue() { return this; }, setDynamicTooltip() { return this; }, onChange() { return this; } }); return this; }
					addToggle(configure) { configure({ setValue() { return this; }, onChange() { return this; } }); return this; }
				}
				export class Modal {
					constructor(app) {
						this.app = app;
						this.modalEl = makeStubEl('div');
						this.titleEl = makeStubEl('div');
						this.contentEl = makeStubEl('div');
					}
					open() { if (typeof this.onOpen === 'function') this.onOpen(); this.app?.onModalOpen?.(this); }
					close() { if (typeof this.onClose === 'function') this.onClose(); }
				}
			`,
			loader: 'js',
		}));
	},
};

await esbuild.build({
	entryPoints: entries,
	bundle: true,
	platform: 'node',
	format: 'esm',
	outdir: out,
	outExtension: { '.js': '.mjs' },
	plugins: [obsidianStubPlugin],
	logLevel: 'warning',
});

const files = readdirSync(out).map((f) => join(out, f));
const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' });
rmSync(out, { recursive: true, force: true });
process.exit(result.status ?? 1);
