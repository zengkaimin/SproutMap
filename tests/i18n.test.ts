import { test } from 'node:test';
import assert from 'node:assert/strict';
import { I18N_KEYS, resolveLocale, tCount, translate, type Locale } from '../src/i18n';
import { formatKeys, withKeys } from '../src/ui/keys';
import { createStarterMarkdown } from '../src/view/map-operations';

const LOCALES: Locale[] = ['en', 'zh', 'zh-TW'];

test('resolveLocale maps Obsidian language codes to a table', () => {
	assert.equal(resolveLocale('zh'), 'zh');
	assert.equal(resolveLocale('zh-CN'), 'zh');
	assert.equal(resolveLocale('zh-TW'), 'zh-TW');
	assert.equal(resolveLocale('zh_tw'), 'zh-TW');
	assert.equal(resolveLocale('zh-HK'), 'zh-TW');
	assert.equal(resolveLocale('zh-Hant'), 'zh-TW');
	assert.equal(resolveLocale('en'), 'en');
	assert.equal(resolveLocale('ja'), 'en');
	assert.equal(resolveLocale(undefined), 'en');
});

test('every key has text in every locale', () => {
	for (const locale of LOCALES) {
		for (const key of I18N_KEYS) {
			assert.ok(translate(key, locale).trim().length > 0, `${locale}.${key} is empty`);
		}
	}
});

test('translations leave shortcut symbols to the platform formatter', () => {
	for (const locale of LOCALES) {
		for (const key of I18N_KEYS) {
			assert.doesNotMatch(translate(key, locale), /[⌘⇧⌥↵]/, `${locale}.${key} hard-codes a Mac key symbol`);
		}
	}
});

test('Traditional Chinese table uses no Simplified-only characters', () => {
	const simplified = /[图导设笔备务换开关选编删辑键贴视层级显觉启间确认复归档链]/;
	for (const key of I18N_KEYS) {
		assert.doesNotMatch(translate(key, 'zh-TW'), simplified, `zh-TW.${key}`);
	}
});

test('formatKeys spells keys out off Apple keyboards', () => {
	assert.equal(formatKeys(['Mod', 'Shift', 'F'], true), '⌘⇧F');
	assert.equal(formatKeys(['Mod', 'Shift', 'F'], false), 'Ctrl+Shift+F');
	assert.equal(formatKeys(['Mod', 'Enter'], false), 'Ctrl+Enter');
	assert.equal(withKeys('Find topics', ['Mod', 'F'], true), 'Find topics (⌘F)');
	assert.equal(withKeys('Previous match', ['Shift', 'Enter'], false), 'Previous match (Shift+Enter)');
});

test('English counts use singular and plural', () => {
	assert.equal(tCount(1, 'statusTopic', 'statusTopics'), '1 topic');
	assert.equal(tCount(2, 'statusTopic', 'statusTopics'), '2 topics');
	assert.equal(tCount(0, 'statusTask', 'statusTasks'), '0 tasks');
});

test('starter mind map text comes from the active locale', () => {
	const md = createStarterMarkdown('');
	assert.ok(md.includes(translate('starterCentral', 'en')));
	assert.ok(md.includes(translate('starterIdeas', 'en')));
	assert.ok(md.includes(`[ ] ${translate('starterExplore', 'en')}`));
});
