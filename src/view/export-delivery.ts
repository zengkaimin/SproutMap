import { App, Platform, TFile } from 'obsidian';
import { triggerFileDownload } from '../render/export';

export type DeliveryResult =
	| { kind: 'downloaded' }
	| { kind: 'shared' }
	| { kind: 'cancelled' }
	| { kind: 'saved'; file: TFile };

export interface DeliveryEnv {
	mobile: boolean;
	nav: Partial<Pick<Navigator, 'share' | 'canShare'>>;
}

/**
 * Hands an exported image to the user. Obsidian's mobile web view ignores `<a download>`, so on
 * phones and tablets the file goes to the system share sheet (Photos, Files, other apps). Where
 * file sharing is unavailable or refused, it is saved into the vault with the note's
 * attachments instead, so an export never silently disappears.
 */
export async function deliverExport(
	app: App,
	blob: Blob,
	filename: string,
	sourcePath: string,
	env: DeliveryEnv = { mobile: Platform.isMobile, nav: navigator },
): Promise<DeliveryResult> {
	if (!env.mobile) {
		triggerFileDownload(blob, filename);
		return { kind: 'downloaded' };
	}

	const { share, canShare } = env.nav;
	const file = new File([blob], filename, { type: blob.type });
	if (typeof share === 'function' && typeof canShare === 'function' && canShare.call(env.nav, { files: [file] })) {
		try {
			await share.call(env.nav, { files: [file] });
			return { kind: 'shared' };
		} catch (err) {
			if (err instanceof Error && err.name === 'AbortError') return { kind: 'cancelled' };
			// NotAllowedError: the tap's user activation expired while the image was rendering.
		}
	}

	const path = await app.fileManager.getAvailablePathForAttachment(filename, sourcePath);
	const saved = await app.vault.createBinary(path, await blob.arrayBuffer());
	return { kind: 'saved', file: saved };
}
