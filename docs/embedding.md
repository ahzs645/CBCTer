# Using CBCTer inside another app

CBCTer is a standalone app. Another web app can also show it in a frame, hand it
a scan and get the reviewed case back. Mere Medical does this with CBCTer as a
git submodule. Nothing is uploaded: files move between the page and the frame in
the browser's memory.

## Serving your own copy

Build it for the folder it will live in, then serve the output as static files:

```bash
npm ci
```

```bash
VITE_BASE_PATH=/cbcter/ npm run build -- --outDir ../../dist/cbcter --emptyOutDir
```

`embed.json` in the output says what the copy supports. Fetch it to find out
whether a viewer is present before showing a button.

CBCTer installs its own service worker for its folder only. It also isolates the
frame, which the detectors need to use several CPU threads. In a frame this needs
`Document-Isolation-Policy` (Chrome and Edge 137 or later) and
`allow="cross-origin-isolated"` on the iframe; elsewhere detection works on one
thread and takes longer. The first opening may run before the worker is ready;
later ones are isolated.

An outer service worker must leave the folder alone: neither precache nor
runtime-cache anything below it.

## Messages

Open the frame at `?handoff=postmessage`. Add `&lang=uk` or `&lang=en` to choose
its language for that visit.

| Direction | Message | When |
| --- | --- | --- |
| viewer → page | `cbcter:ready` | Ready for a scan. May come twice: answer each time |
| page → viewer | `cbcter:scan-folder` with `label`, `entries`, optional `host` | |
| viewer → page | `cbcter:opened` / `cbcter:error` with `message` | The scan opened, or could not be read |
| viewer → page | `cbcter:save` with `id`, `file`, `teeth` | The person pressed **Save to …** |
| page → viewer | `cbcter:save-result` with `id`, `ok`, optional `message` | Within two minutes |
| viewer → page | `cbcter:close` | The person pressed **Close scan** |

Every message carries `protocol: 1`. `entries` is a list of
`{ name, relativePath, file }`: a DICOM or vendor folder, or one `.cbct.zip`.

`host` is `{ name: 'Mere', save: true, close: true }`. Leave out what you do not
handle. Without `host` the viewer behaves as it did before these messages
existed, and saves to its own library.

The saved `file` is a complete `.cbct.zip`: the scan at full resolution with the
outlines, original predictions, notes, measurements and corrections. Send that
one file next time to continue where the person left off.

The viewer accepts scans only from the page that embeds it.
`VITE_HANDOFF_ORIGINS` (comma-separated, set at build time) limits which origins
that may be. The page should check `event.source` and `event.origin` too.
