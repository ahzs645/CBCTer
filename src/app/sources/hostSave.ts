import { deleteLibraryScan, versionPackage, type SavedVersion } from '../../lib/project/scanLibrary';
import { saveToHost } from './embeddedHost';

/**
 * Give a version that was just saved to the embedding page. The host keeps it
 * with the record from then on, so a scan this save added to the browser's own
 * library is removed again rather than left as a second copy.
 */
export async function sendVersionToHost(saved: {
  version: SavedVersion;
  scanAdded: boolean;
}) {
  await saveToHost(await versionPackage(saved.version.id), {
    teeth: saved.version.toothCount,
  });
  if (saved.scanAdded) await deleteLibraryScan(saved.version.scanKey);
}
