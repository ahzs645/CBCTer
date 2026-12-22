import {
  deleteLibraryScan,
  versionPackage,
  type SavedVersion,
} from '../../lib/project/scanLibrary';
import { buildScanSet } from '../../lib/import/scanSet';
import type { LoadedVolume } from '../../types';
import { saveToHost } from './embeddedHost';

/**
 * Give a version that was just saved to the embedding page. The host keeps it
 * with the record from then on, so a scan this save added to the browser's own
 * library is removed again rather than left as a second copy. A file with
 * several scans goes back whole, with only the open scan replaced.
 */
export async function sendVersionToHost(
  saved: { version: SavedVersion; scanAdded: boolean },
  group?: LoadedVolume['scanGroup'],
) {
  let file = await versionPackage(saved.version.id);
  if (group && group.scans.length > 1 && group.scans.every((s) => !s.remoteUrl))
    file = new File(
      [
        await buildScanSet(
          group.scans.map((scan, index) => ({
            name: scan.name.replace(/\.cbct\.zip$/i, ''),
            blob: index === group.index ? file : scan.file,
          })),
        ),
      ],
      file.name,
      { type: 'application/zip' },
    );
  await saveToHost(file, {
    teeth: saved.version.toothCount,
  });
  if (saved.scanAdded) await deleteLibraryScan(saved.version.scanKey);
}
