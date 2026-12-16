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
