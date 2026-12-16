import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deliverExport, type DeliveryEnv } from '../src/view/export-delivery';

function fakeApp() {
	const created: { path: string; bytes: number }[] = [];
	const app = {
		fileManager: {
			getAvailablePathForAttachment: async (name: string, source: string) => `Attachments/${source ? 'from-note ' : ''}${name}`,
		},
		vault: {
			createBinary: async (path: string, data: ArrayBuffer) => {
				created.push({ path, bytes: data.byteLength });
				return { path };
			},
		},
	};
	return { app: app as never, created };
}

const png = () => new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });

function shareEnv(behavior: 'ok' | 'abort' | 'not-allowed', canShareFiles = true) {
	const shared: File[] = [];
	const env: DeliveryEnv = {
		mobile: true,
		nav: {
			canShare: (data?: ShareData) => canShareFiles && !!data?.files?.length,
			share: async (data?: ShareData) => {
				if (behavior === 'abort') throw new DOMException('cancelled', 'AbortError');
				if (behavior === 'not-allowed') throw new DOMException('no activation', 'NotAllowedError');
				shared.push(...(data?.files ?? []));
			},
		},
	};
	return { env, shared };
}

test('mobile export opens the share sheet with the named image file', async () => {
	const { app, created } = fakeApp();
	const { env, shared } = shareEnv('ok');
	const result = await deliverExport(app, png(), 'Map.png', 'Map.md', env);
	assert.equal(result.kind, 'shared');
	assert.equal(shared.length, 1);
	assert.equal(shared[0]!.name, 'Map.png');
	assert.equal(shared[0]!.type, 'image/png');
	assert.equal(created.length, 0, 'nothing is written to the vault');
});

test('cancelling the share sheet saves nothing', async () => {
	const { app, created } = fakeApp();
	const result = await deliverExport(app, png(), 'Map.png', 'Map.md', shareEnv('abort').env);
	assert.equal(result.kind, 'cancelled');
	assert.equal(created.length, 0);
});

for (const [name, env] of [
	['file sharing is unsupported', shareEnv('ok', false).env],
	['the share is refused', shareEnv('not-allowed').env],
	['there is no share API', { mobile: true, nav: {} }],
] as const) {
	test(`mobile export saves into the vault when ${name}`, async () => {
		const { app, created } = fakeApp();
		const result = await deliverExport(app, png(), 'Map.png', 'Map.md', env);
		assert.equal(result.kind, 'saved');
		assert.deepEqual(created, [{ path: 'Attachments/from-note Map.png', bytes: 4 }]);
	});
}

test('desktop export keeps the browser download', async () => {
	const { app, created } = fakeApp();
	const clicks: string[] = [];
	const g = globalThis as unknown as { createEl?: unknown; window?: unknown };
	const prevCreateEl = g.createEl;
	const prevWindow = g.window;
	g.window = { setTimeout: () => 0 };
	g.createEl = () => {
		const a = { href: '', download: '', click: () => clicks.push(a.download) };
		return a;
	};
	try {
		const result = await deliverExport(app, png(), 'Map.png', 'Map.md', { mobile: false, nav: shareEnv('ok').env.nav });
		assert.equal(result.kind, 'downloaded');
		assert.deepEqual(clicks, ['Map.png']);
		assert.equal(created.length, 0);
	} finally {
		g.createEl = prevCreateEl;
		g.window = prevWindow;
	}
});
