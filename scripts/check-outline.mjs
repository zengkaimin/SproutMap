// Optional browser regression. Run from the repository root with an installed Chromium binary.
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const browser = process.argv[2] ?? (process.platform === 'darwin'
	? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'chromium');
const out = mkdtempSync(join(tmpdir(), 'sprout-outline-'));
try {
	await build({
		entryPoints: ['tests/browser/outline.ts'], outfile: join(out, 'check.js'), bundle: true,
		plugins: [{
			name: 'browser-host',
			setup(builder) {
				builder.onResolve({ filter: /^obsidian$/ }, () => ({ path: join(process.cwd(), 'tests/browser/host.ts') }));
			},
		}],
	});
	copyFileSync('styles.css', join(out, 'styles.css'));
	const html = join(out, 'index.html');
	writeFileSync(html, '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="styles.css"><style>*{box-sizing:border-box;animation:none!important}</style><body><script src="check.js"></script>');
	const dom = execFileSync(browser, [
		'--headless', '--disable-background-networking', '--disable-extensions', '--no-first-run',
		'--user-data-dir=' + join(out, 'profile'), '--dump-dom', pathToFileURL(html).href,
	], { encoding: 'utf8', timeout: 45000, stdio: ['ignore', 'pipe', 'pipe'] });
	const message = dom.match(/<body>([\s\S]*?)<\/body>/)?.[1] ?? 'Missing browser output';
	if (!message.startsWith('Passed ')) throw new Error(message.slice(0, 500));
	console.log(message);
} finally {
	rmSync(out, { recursive: true, force: true });
}
