import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_SETTINGS, SUPPORT_LINKS, SproutMapSettingTab } from '../src/settings';
import type { App } from 'obsidian';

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
