import { test } from 'node:test';
import assert from 'node:assert/strict';
import { NotePopover } from '../src/view/note-popover';

class FakeEl {
	value = '';
	scrollHeight = 60;
	isConnected = true;
	offsetWidth = 0;
	offsetHeight = 0;
	clientWidth = 0;
	clientHeight = 0;
	props: Record<string, string> = {};
	children: FakeEl[] = [];

	setCssProps(p: Record<string, string>): void {
		Object.assign(this.props, p);
	}

	private child(): FakeEl {
		const el = new FakeEl();
		this.children.push(el);
		return el;
	}

	createDiv(): FakeEl {
		const el = this.child();
		// The popover itself: a fixed-size box so placement is predictable.
		el.offsetWidth = 310;
		el.offsetHeight = 170;
		return el;
	}

	createSpan(): FakeEl {
		return this.child();
	}

	createEl(): FakeEl {
		return this.child();
	}

	get offsetTop(): number {
		return Number.parseInt(this.props['--sm-note-y'] ?? '0', 10);
	}

	addEventListener(): void {}
	focus(): void {}
	setSelectionRange(): void {}
	remove(): void {
		this.isConnected = false;
	}
}

function setup() {
	(globalThis as unknown as { window: unknown }).window = {
		setTimeout: () => 0,
		clearTimeout: () => {},
		requestAnimationFrame: () => 0,
	};
	const host = new FakeEl();
	host.clientWidth = 800;
	host.clientHeight = 600;
	const popover = new NotePopover(host as unknown as HTMLElement);
	const open = (anchor: { x: number; top: number; bottom: number }, bottomInset = 0) => {
		popover.open({
			nodeId: 'n', title: 'Topic', notes: [], anchor, bottomInset,
			accentColor: 'red', onSave: () => {}, onClose: () => {},
		});
		const wrap = host.children[host.children.length - 1]!;
		return () => [Number.parseInt(wrap.props['--sm-note-x']!, 10), Number.parseInt(wrap.props['--sm-note-y']!, 10)];
	};
	return { popover, open };
}

test('note popover opens below its topic with a gap, centred on it', () => {
	const { open } = setup();
	const pos = open({ x: 400, top: 100, bottom: 130 });
	assert.deepEqual(pos(), [245, 142]);
});

test('note popover flips above a topic near the bottom instead of covering it', () => {
	const { open } = setup();
	const pos = open({ x: 400, top: 480, bottom: 510 });
	assert.deepEqual(pos(), [245, 298]);
	const [, y] = pos();
	assert.ok(y + 170 <= 480, 'popover must end above the topic');
});

test('note popover treats space under the status bar as unavailable', () => {
	const below = setup().open({ x: 400, top: 370, bottom: 400 });
	assert.deepEqual(below(), [245, 412]);
	const above = setup().open({ x: 400, top: 370, bottom: 400 }, 30);
	assert.deepEqual(above(), [245, 188]);
});

test('note popover follows its topic while panning, keeps its side and stays inside the host', () => {
	const { popover, open } = setup();
	const pos = open({ x: 400, top: 100, bottom: 130 });
	popover.reposition({ x: 20, top: 300, bottom: 330 });
	assert.deepEqual(pos(), [12, 342]);
	assert.deepEqual(popover.bounds(), { top: 342, bottom: 512 });
});
