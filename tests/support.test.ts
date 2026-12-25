import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_SETTINGS, SUPPORT_LINKS, SproutMapSettingTab } from '../src/settings';
import type { App, Setting, SettingGroup } from 'obsidian';

test('support links stay consistent across metadata, README and settings', () => {
	const manifest = JSON.parse(readFileSync('manifest.json', 'utf8')) as { fundingUrl?: string };
	assert.equal(manifest.fundingUrl, SUPPORT_LINKS.coffee);
	assert.equal(SUPPORT_LINKS.coffee, 'https://buymeacoffee.com/zengkaimin');
	assert.match(readFileSync('.github/FUNDING.yml', 'utf8').trim(), /^buy_me_a_coffee: zengkaimin$/);
	assert.match(SUPPORT_LINKS.issues, /^https:\/\/github\.com\/zengkaimin\/SproutMap\/issues$/);

	const readme = readFileSync('README.md', 'utf8');
	assert.ok(readme.includes(`[buy me a coffee](${SUPPORT_LINKS.coffee})`));
	assert.ok(readme.includes('(https://github.com/zengkaimin/SproutMap/releases/download/1.2.0/sprout-map-demo.gif)'));
});

test('searchable controls share legacy values and respect a rejected default lock', async () => {
	const settings = { ...DEFAULT_SETTINGS };
	let refreshes = 0, saves = 0, canLock = false;
	const tab = new SproutMapSettingTab({} as App, {
		settings, canLockDefault: () => canLock, refreshOpenViews() { refreshes++; }, async saveSettings() { saves++; },
	} as never);
	const groups = tab.getSettingDefinitions().flatMap(item => 'type' in item && item.type === 'group' ? item.items ?? [] : []);
	const rows = groups.flatMap(item => 'render' in item && item.render ? [item] : []);
	assert.equal(rows.length, 13);
	assert.ok(rows.find(item => item.name === 'Layout')?.aliases?.includes('Balanced (two-sided)'));
	assert.ok(rows.find(item => item.name === 'Cross-links')?.aliases?.includes('Smart'));
	assert.equal(rows.filter(item => item.name.includes('Read-only')).length, 2);
	let value: string | boolean = '';
	let submit: (v: string | boolean) => Promise<void>;
	const control = {
		addOption() { return this; },
		setValue(v: string | boolean) { value = v; return this; },
		onChange(fn: typeof submit) { submit = fn; return this; },
	};
	const configure = (fn: (c: typeof control) => void) => fn(control);
	const mount = (name: string) => rows.find(item => item.name === name)!.render!(
		{ addToggle: configure, addDropdown: configure } as unknown as Setting, {} as SettingGroup);
	mount('Cross-links');
	assert.equal(value, 'smart');
	await submit!('all');
	assert.equal(settings.crossLinks, 'all');
	mount('Read-only by default on desktop');
	value = true;
	await submit!(true);
	assert.equal(value, false);
	await submit!(false); // Obsidian echoes a programmatic toggle reset.
	assert.equal(settings.readOnlyDesktop, false);
	assert.deepEqual([refreshes, saves], [1, 1]);
	canLock = true;
	await submit!(true);
	assert.equal(settings.readOnlyDesktop, true);
	assert.deepEqual([refreshes, saves], [2, 2]);
});

test('settings offer the support and issue links at the bottom', () => {
	const store = globalThis as typeof globalThis & { __sproutSettings?: Array<{ name: string; heading?: boolean; buttons: Array<{ text: string; click?: () => void }> }>; window?: { open: (...args: string[]) => void } };
	store.__sproutSettings = [];
	const tab = new SproutMapSettingTab({} as App, { settings: { ...DEFAULT_SETTINGS }, canLockDefault: () => true, refreshOpenViews() {}, saveSettings: async () => {} } as never);
	(tab as unknown as { containerEl: HTMLElement }).containerEl = { empty() {}, createEl() { return {}; } } as unknown as HTMLElement;
	tab.display();
	const items = store.__sproutSettings;
	assert.equal(items[items.length - 2]?.heading, true);
	assert.equal(items[items.length - 2]?.name, 'About & support');
	const support = items[items.length - 1]!;
	assert.equal(support.name, 'Support Sprout Map');
	assert.deepEqual(support.buttons.map(button => button.text), ['Buy me a coffee', 'Report an issue']);
	const opened: string[][] = [];
	store.window = { open: (...args: string[]) => { opened.push(args); } };
	support.buttons[0]!.click?.();
	support.buttons[1]!.click?.();
	assert.deepEqual(opened, [
		[SUPPORT_LINKS.coffee, '_blank', 'noopener'],
		[SUPPORT_LINKS.issues, '_blank', 'noopener'],
	]);
	delete store.window;
});
