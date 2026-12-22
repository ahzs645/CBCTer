# CBCTer

Local-first CBCT viewer and tooth segmentation scaffold.

## Current status

- Browser shell for a web-first CBCT workflow.
- Local Python validation harness for the Slicer CBCT tooth segmentation model.
- The DICOM sample data remains outside this repository because it contains PHI-bearing metadata.

## Dental viewer

The viewer is laid out for a dental CBCT read on desktop, tablet and phone:
axial / coronal / sagittal + 3D, contrast presets, measurements, an FDI tooth
chart and a printable case report.

Vendor exports (a Morita OneVolume folder, a Sirona Sidexis disc, or a ZIP of
either) can be opened as delivered and re-exported as a slim **`.cbct.zip`
scan package**. The package holds only the scan, at full resolution plus a
phone level, and opens on any device. The examples went from 271 MB → 48 MB
and 867 MB → 167 MB, and phones read only 5–19 MB of it.

- [docs/dental-viewer.md](docs/dental-viewer.md): workflow, feature list,
  what to upload, test report, known limitations.
- [docs/scan-package.md](docs/scan-package.md): the `.cbct.zip` format.
- [docs/viewer-controls.md](docs/viewer-controls.md): controls and keyboard
  shortcuts.
- [docs/interface-review.md](docs/interface-review.md): interface review,
  tooth isolation, share links, tooth/crown STL export for retainers, and the
  feature roadmap.

## Segmentation results and cloud GPU runner

[Model evaluation on both native vendor scans](docs/model-scan-evaluation.md)
records actual results, verified weight sizes, failures and interface guidance.
An [experimental Colab runner](https://colab.research.google.com/github/ahzs645/CBCTer/blob/main/notebooks/CBCTer_GPU_models.ipynb)
lets users with a cloud GPU prepare OralSeg/TIPs results for **Review teeth →
Import model result**. OralSeg and ToothSeg also completed a Colab CLI T4 test
on two classic exported scans on 13 October 2026. ToothSeg produced the more
coherent review proposals: 28 on the full scan after three provisional splits,
and eight unnumbered regions on the partial scan. These are engineering results
without clinician ground truth. TIPs subsequently completed both scans with
29 full-scan and 12 partial-scan proposals, plus separate pulp layers. Its
numbering/fragments still need review, and it did not establish a reliable
resorption boundary in the inspected canine region.

For headless Colab work, use `scripts/setup_cbct_colab_gpu.py` and
`scripts/run_colab_oralseg_case.py`. `scripts/colab_upload_large.py` handles
large CLI transfers with SHA256 verification. Full classic packages can be
losslessly upgraded with `scripts/upgrade_classic_cbct.py`; missing patient
geometry remains unknown. `scripts/run_toothseg_gpu.py` provides the CNN
comparison; `scripts/run_tips_gpu.py` and `scripts/run_tips_stage.py` run the
three TIPs networks with bounded-memory export. `scripts/test_tips_export.py`
checks parity with upstream interpolation and label conversion in that runtime.
`scripts/refine_toothseg_instances.py` proposes reviewable splits
while preserving the original foreground. See the GPU follow-up in the
evaluation document for preprocessing and limitations. Stop Colab sessions
after downloading their outputs.

## Commands

```bash
npm install
npm run dev
npm run build
npm run segment:sample
npm run segment:arch
npm run segment:auto
npm run segment:curate
npm run segment:validate
npm run segment:pipeline
npm run segment:watershed
```

The segmentation scripts read DICOM input from `CBCTER_SAMPLE_DICOM_DIR`.
Set it to a local, untracked sample directory before running sample generation
or segmentation commands:

```bash
export CBCTER_SAMPLE_DICOM_DIR="/path/to/dicom-folder"
```

`npm run segment:sample` runs the downloaded Slicer model against that directory
and writes outputs under `outputs/sample-segmentation`.

Generated demo data is intentionally not committed. These paths can be rebuilt
from the local DICOM sample and model when needed:

- `public/sample-cbct`: created by `npm run sample:build`.
- `public/sample-dicom`: created by `npm run sample:link-dicom`.
- `public/sample-segmentation`: created by `npm run segment:pipeline`.
- `public/sample-segmentation-curated`: created by `npm run segment:pipeline`
  or `npm run segment:curate`.
- `public/sample-segmentation-hybrid`: created by `npm run segment:pipeline`.
- `public/sample-segmentation-watershed`: created by
  `npm run segment:watershed` and then copied into `public/` if you want it
  available to the web viewer.

`npm run segment:arch` runs multiple tight ROI candidates against the sample
series and writes separated instance labels under:

```text
outputs/sample-arch-segmentation
```

Important: the downloaded Slicer model is an ROI-based single-tooth segmenter,
not a full-mouth detector. The current arch command is a bootstrap workflow:
candidate tooth crops are supplied explicitly, each accepted crop receives its
own label, and rejected crops remain in `summary.json` for review. The web UI
still needs ROI drawing/editing so a user can place these crops interactively.

`npm run segment:auto` derives candidate tooth ROIs from the CBCT volume,
runs the ROI model over each candidate, removes duplicate-heavy crops, keeps the
largest 3D component per accepted label, applies centroid duplicate pruning, and
exports separated artifacts under:

```text
outputs/sample-auto-segmentation
```

That folder includes:

- `labels.npz`: compressed uint16 instance label volume.
- `summary.json`: ROI bounds, voxel counts, accepted/rejected status.
- `summary.json`: also includes centroid, bounding-box, extent, assigned-ratio,
  and duplicate-rejection metrics for QC.
- `instances/*.png`: per-label visual QC previews.
- `stl/*.stl`: per-label tooth mesh exports.

`npm run segment:curate` copies the primary ROI-model result into
`public/sample-segmentation-curated` and adds quality status fields so the web
viewer can distinguish usable labels from labels that need review.

`npm run segment:validate` checks the curated separation manifest and fails if
the expected label volume, previews, STL meshes, sequential label IDs, and
minimum accepted-label count are not present.

`npm run segment:pipeline` regenerates the primary sample tooth separation from
the source DICOM folder, publishes it under `public/sample-segmentation`,
creates the curated web result, and validates the curated manifest.

`npm run segment:watershed` creates a secondary hard-tissue watershed
separation result. It is useful for comparison and review, but the ROI-model
pipeline remains the primary output because watershed tends to split
restorations and jaw-adjacent structures into extra fragments on this sample.

## Opening a scan from another app

A page can embed the viewer and hand it a DICOM folder without uploading it
anywhere. Load the viewer in an iframe with `?handoff=postmessage`; it posts
`{ type: 'cbcter:ready', protocol: 1 }` to its parent, and loads the folder the
parent sends back:

```js
frame.contentWindow.postMessage(
  {
    type: 'cbcter:scan-folder',
    protocol: 1,
    label: 'Dental CBCT 2026-02-12',
    entries: files.map((file) => ({
      name: file.name,
      relativePath: file.webkitRelativePath || file.name,
      file,
    })),
  },
  viewerOrigin,
);
```

An iframe rather than a popup: the viewer is served with
`Cross-Origin-Opener-Policy: same-origin`, which cuts `window.opener`. The
folder is only accepted from the parent window, and `VITE_HANDOFF_ORIGINS`
(comma-separated) restricts which parent origins may send one. See
`src/app/sources/embeddedHandoff.ts`. A zipped folder can also be opened
directly with the folder picker's archive support.

## Complete dental cases

[Browser tooth review and storage](docs/browser-tooth-review.md) covers running the bundled detector, testing the optional June checkpoint, comparing outlines and restoring a local save.

Use **Review teeth** for instance selection, FDI assignment, outline correction, split/merge and isolation. **Scan + analysis** exports the native scan together with masks, original predictions, notes, measurements and saved dental arches. See [dental case workflows and validation](docs/dental-case.md) for storage, alignment, desktop/mobile behavior and model requirements.
