import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TopicEditorOverlay } from '../src/view/editor-overlay';

class FakeEl {
	tag: string;
	value = '';
	textContent = '';
	scrollHeight = 24;
	isConnected = true;
	focused = false;
	selected = false;
	disabled = false;
	setAttribute(name: string, value: string): void { this.props[name] = value; }
	children: FakeEl[] = [];
	listeners = new Map<string, ((evt: unknown) => void)[]>();
	props: Record<string, string> = {};

	constructor(tag: string) {
		this.tag = tag;
	}

	setCssProps(p: Record<string, string>): void {
		Object.assign(this.props, p);
	}

	createDiv(_opts?: unknown): FakeEl {
		const el = new FakeEl('div');
		this.children.push(el);
		return el;
	}

	createSpan(_opts?: unknown): FakeEl {
		const el = new FakeEl('span');
		this.children.push(el);
		return el;
	}

	createEl(tag: string, _opts?: unknown): FakeEl {
		const el = new FakeEl(tag);
		this.children.push(el);
		return el;
	}

	getBoundingClientRect() {
		return { width: (this.textContent.length || 5) * 8, height: 22 };
	}

	addEventListener(type: string, fn: (evt: unknown) => void): void {
		const arr = this.listeners.get(type) ?? [];
		arr.push(fn);
		this.listeners.set(type, arr);
	}

	dispatch(type: string, evt: Record<string, unknown> = {}): void {
		for (const fn of this.listeners.get(type) ?? []) {
			fn({
				preventDefault() {},
				stopPropagation() {},
				...evt,
			});
		}
	}

	focus(): void {
		this.focused = true;
	}

	select(): void {
		this.selected = true;
	}

	setSelectionRange(): void {}

	remove(): void {
		this.isConnected = false;
	}
}

function installWindowTimers() {
	const g = globalThis as unknown as {
		window?: unknown;
		Node?: unknown;
	};
	const rafQueue: (() => void)[] = [];
	g.window = {
		setTimeout: globalThis.setTimeout.bind(globalThis),
		clearTimeout: globalThis.clearTimeout.bind(globalThis),
		requestAnimationFrame: (cb: () => void) => {
			rafQueue.push(cb);
			return rafQueue.length;
		},
	};
	g.Node = FakeEl;
	return {
		flushRaf() {
			while (rafQueue.length > 0) {
				const fn = rafQueue.shift();
				fn?.();
			}
		},
	};
}

test('mobile entry reuses the focused textarea, respects composition and handles soft keyboard Done', () => {
	installWindowTimers();
	const host = new FakeEl('div');
	const actions = new FakeEl('div');
	const editor = new TopicEditorOverlay(host as unknown as HTMLElement);
	const commits: string[] = [];
	function open(id: string) {
		editor.open({ nodeId: id, initialText: '', isNew: true, selectAll: false,
			mobile: { host: actions as unknown as HTMLElement, root: false, virtual: false },
			x: 10, y: 10, minWidth: 184, maxWidth: 340, minHeight: 44, radius: 12,
			fontSize: 16, fontWeight: '400', accentColor: 'black', onCancel() {},
			onCommit: (_, value, action) => {
				commits.push(action + '/' + value);
				if (action !== 'done') open('next');
			},
		});
	}
	open('first');
	const dock = actions.children[0]!;
	const input = dock.children[0]!.children[1]!;
	const bar = dock.children[1]!;
	assert.equal(host.children.length, 0, 'the mobile field is outside the pan surface');
	assert.equal(bar.children[2]!.disabled, true);
	assert.equal(bar.children[3]!.disabled, true);
	assert.equal(bar.children[1]!.disabled, false);
	input.value = '  ';
	input.dispatch('input');
	input.dispatch('keydown', { key: 'Tab' });
	input.dispatch('keydown', { key: 'Enter', shiftKey: true });
	assert.equal(commits.length, 0);
	assert.equal(editor.isOpen(), true);
	input.value = 'pin';
	input.dispatch('compositionstart');
	assert.deepEqual(bar.children.map(b => b.disabled), [false, true, true, true, true]);
	input.dispatch('keydown', { key: 'Enter' });
	input.dispatch('beforeinput', { inputType: 'insertParagraph' });
	bar.children[2]!.dispatch('click');
	assert.equal(commits.length, 0);
	input.value = '拼音';
	input.dispatch('compositionend');
	assert.equal(bar.children[2]!.disabled, false);
	bar.children[2]!.dispatch('click');
	assert.equal(actions.children.length, 1);
	assert.equal(dock.children[0]!.children[1], input);
	assert.equal(input.value, '');
	assert.equal(input.focused, true);
	input.value = '同级';
	input.dispatch('input');
	bar.children[0]!.dispatch('click');
	assert.equal(editor.isOpen(), true, 'a detached cancel button cannot close the next draft');
	dock.children[2]!.children[3]!.dispatch('click');
	input.value = '子主题';
	input.dispatch('beforeinput', { inputType: 'insertLineBreak' });
	assert.equal(editor.isOpen(), false);
	assert.deepEqual(commits, ['add-sibling/拼音', 'add-child/同级', 'done/子主题']);
	assert.equal(dock.isConnected, false);
});

test('mobile file rename cannot create branches using an external keyboard', () => {
	installWindowTimers();
	const host = new FakeEl('div');
	const editor = new TopicEditorOverlay(host as unknown as HTMLElement);
	const commits: string[] = [];
	editor.open({ nodeId: 'root', initialText: 'Plan', isNew: false, selectAll: false,
		mobile: { host: host as unknown as HTMLElement, root: true, virtual: true },
		x: 0, y: 0, minWidth: 184, maxWidth: 340, minHeight: 44, radius: 12,
		fontSize: 16, fontWeight: '400', accentColor: 'black', onCancel() {},
		onCommit: (_, value, action) => commits.push(action + '/' + value),
	});
	const field = host.children[0]!.children[0]!.children[1]!;
	field.value = 'New plan';
	field.dispatch('keydown', { key: 'Tab' });
	field.dispatch('keydown', { key: 'Tab', shiftKey: true });
	field.dispatch('keydown', { key: 'Enter', shiftKey: true });
	assert.deepEqual(commits, []);
	assert.equal(editor.isOpen(), true);
	field.dispatch('keydown', { key: 'Enter' });
	assert.deepEqual(commits, ['done/New plan']);
});

test('spurious blur immediately after open() reclaims focus instead of closing editor', async () => {
	const { flushRaf } = installWindowTimers();
	const host = new FakeEl('div');
	const editor = new TopicEditorOverlay(host as unknown as HTMLElement);

	let commits = 0;
	editor.open({
		nodeId: 'n1',
		initialText: 'Hello',
		isNew: false,
		selectAll: true,
		x: 100,
		y: 100,
		minWidth: 90,
		maxWidth: 260,
		minHeight: 30,
		radius: 14,
		fontSize: 15,
		fontWeight: '400',
		accentColor: '#2f9e66',
		onCommit: () => {
			commits += 1;
		},
		onCancel: () => {},
	});

	const wrap = host.children[0]!;
	const textarea = wrap.children.find((c) => c.tag === 'textarea')!;
	assert.equal(editor.isOpen(), true);
	assert.equal(textarea.focused, true);

	// Simulate post-pointerup mouse focus transfer stealing focus 2ms after open().
	textarea.focused = false;
	textarea.dispatch('blur');
	assert.equal(commits, 0, 'spurious opening blur must not self-commit and close editor');
	assert.equal(editor.isOpen(), true);

	flushRaf();
	assert.equal(textarea.focused, true, 'editor must reclaim focus after spurious opening blur');

	// Explicit Enter commit still works immediately even during the opening guard window.
	textarea.value = 'Updated topic';
	let committedValue = '';
	editor.commitAndClose();
	committedValue = textarea.value;
	assert.equal(commits, 1);
	assert.equal(committedValue, 'Updated topic');
	assert.equal(editor.isOpen(), false);
});

test('late blur after opening guard window commits cleanly', async () => {
	installWindowTimers();
	const host = new FakeEl('div');
	const editor = new TopicEditorOverlay(host as unknown as HTMLElement);

	let committed = '';
	editor.open({
		nodeId: 'n2',
		initialText: 'Initial',
		isNew: false,
		selectAll: false,
		x: 100,
		y: 100,
		minWidth: 90,
		maxWidth: 260,
		minHeight: 30,
		radius: 14,
		fontSize: 15,
		fontWeight: '400',
		accentColor: '#2f9e66',
		onCommit: (_id, value) => {
			committed = value;
		},
		onCancel: () => {},
	});

	const textarea = host.children[0]!.children.find((c) => c.tag === 'textarea')!;
	textarea.value = 'Saved on pane switch';

	await new Promise((r) => setTimeout(r, 180));
	textarea.dispatch('blur');
	assert.equal(committed, 'Saved on pane switch');
	assert.equal(editor.isOpen(), false);
});
