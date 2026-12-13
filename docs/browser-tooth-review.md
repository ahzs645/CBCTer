# Reviewing browser tooth detectors

CBCTer runs these detectors locally on the volume loaded in the editor. If you opened a reduced resolution package, check the displayed level before comparing results. For reference use only. Each outline needs independent review.

## Run and compare

1. Open **Review and edit teeth** from a streaming case, then **Review teeth → Detect tooth outlines**. The bundled single-class detector remains the default for full scans.
2. For the partial-scan experiment choose **June multicase** and select the June 16 single-class `best.onnx` locally. This optional checkpoint is not distributed with CBCTer. The worker verifies the SHA-256 digest before inference. It records the digest, model version and preprocessing settings in the case. The file itself stays out of the save.
3. Run the detector once. The three counts show regions above 8,000, 4,000 and 1,500 voxels on the 0.3 mm grid. Changing the cutoff reuses the split. Small regions can be fragments. Add up to 64 regions, largest first, or cancel. Regions are mapped back to the scan by nearest voxel center, excluding declared padding. They start unnumbered and unreviewed.
4. With at least two tooth layers, open **Compare outlines**. Pick A and B from separate runs. A matching FDI number takes priority, followed by physical proximity of the centers. Check the actual pairing, especially for a partial scan.
5. **Both** shows A in cyan, B in orange and shared voxels in purple. **Difference** hides shared voxels on the slices. Use **A only** or **B only** to isolate either result. The 3D pane shows the selected region or the pair together. The difference colors apply to slices. On a phone the controls scroll separately below the scan.
6. Overlap is the number of shared voxels divided by the number in either outline, on the displayed grid. It measures agreement. Two wrong outlines can agree. Jump to the axial slice with the largest number of differing voxels. For combined bounding boxes over eight million voxels, the viewer skips counts and the jump to keep navigation responsive.
7. **Accept & save** isolates the chosen outline and saves a new version in this browser. Both runs and their original predictions remain available. The other outline keeps its prior review status. **Return to A** exits comparison without accepting either. Select one outline per FDI number for STL export and remove rejected outlines.

## Storage and recovery

- In a streamed case, choose **Teeth → Save to library**. If there are no outlines, look under **Scan**. The first save reads and verifies the entire native scan, including slices you have never viewed. A remote case needs a connection until that save completes. The worker uses a slab of up to 64 slices for verification.
- In the full editor, use **Save case locally** or **Accept & save**. A classic package with both resolution levels must be opened at full resolution before saving. The editor writes the current results, original predictions, measurements, review decisions and edits as a version. An identical repeat of the latest save adds no version.
- On the start screen, choose **Saved scans**, select a version and choose **Open version**. One scan can have several runs and many versions. Choose **Review and edit teeth** to continue editing when the device has enough memory. Save explicitly after changing a library version. A separate automatic correction draft for an imported file never overwrites a saved version.
- **Export → Restore local** in the editor finds the newest version for that scan. On phones open **More → Study tools** first. If the scan has no library versions, Restore local checks the previous single-slot save and verifies its scan binding. The original file is still needed for that older format.
- **Download scan only** saves a full-resolution scan package without analysis. In **Review teeth**, choose **Results to export** and **Export analysis only** for a separate project file. A single run includes its editable labels, original predictions and review history. Import it as proposals on a matching scan to compare with a different run. Importing proposals resets review status. Restore a project from Study to retain decisions. Separate project files need the matching scan and display grid. **Scan + analysis** remains the portable combined backup.
- This library belongs to the browser profile and site. Browser storage can be evicted, and clearing site data removes it. Use a trusted device and keep a backup before switching devices. **Delete scan** asks for confirmation before removing the local scan, its versions and their blocks. Original files and Drive are unaffected.

### How saving works

IndexedDB holds a single streamable scan package per native voxel SHA-256, geometry, stored-value format and calibration. File names do not determine identity. Each compressed version stores study state, edits and a reference to the model directory. Original predictions and editable labels are separate layers. Equal encoded blocks share a SHA-256 key within the scan. A voxel edit adds the changed tiles and directory. Review-only edits reuse the existing tiles. The streaming viewer can reuse the entire directory without decoding the model grids again.

The scan, new result blocks and version are committed together. An interrupted write or quota failure preserves earlier versions. Keep the viewer open and export your work if a save fails. The size display counts the scan ZIP and new result payloads, including compressed version indexes. Browser database overhead, temporary memory and unrelated drafts are excluded.

## Performance and validation

The worker keeps a single 512 × 512 three-channel input buffer for a run. For a single-slice model it resizes and normalizes the center plane once and copies it to the other channels. The neighboring-slice path retains independent channels. Comparison samples the visible planes directly. Review-only undo entries share existing buffers until a layer edit creates a copy.

For regression testing, run the project unit and Playwright suites. The synthetic cases exercise both layouts, selection transfer, overlap, invalid weights, exported predictions and local restore. Storage tests include an interrupted transaction, sparse data, missing and damaged blocks, and old saves.

Before promoting the experimental checkpoint, evaluate independently reviewed full and partial scans separately. Track missed teeth, splits, merges, false positives, boundary error and correction time. Hold out entire patients. For runtime experiments, compare cold and warm runs on a real phone and desktop with the same input, check output agreement, and measure peak memory alongside runtime. Cross-origin isolation affects WASM threading. A WebGPU or lower-precision path needs its own measurements before becoming a default.

## Sources and design decisions

- [ONNX Runtime Web performance diagnosis](https://onnxruntime.ai/docs/tutorials/web/performance-diagnosis.html) and [execution settings](https://onnxruntime.ai/docs/tutorials/web/env-flags-and-session-options.html) inform worker usage, threading checks and device-specific profiling.
- [ToothSeg](https://github.com/MIC-DKFZ/ToothSeg) separates instance detection from tooth identification. This review path leaves numbering to the reviewer.
- [3D Slicer Segment Editor](https://github.com/Slicer/Slicer/blob/main/Docs/user_guide/modules/segmenteditor.md) describes visibility and overwrite behavior. CBCTer keeps overlapping predictions on separate layers and disables direct editing during comparison.
- [WCAG 2.2 target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) informed the picker layout. Narrow panels use quadrants to keep adjacent targets separate.
- [IndexedDB best practices](https://web.dev/articles/indexeddb-best-practices) recommends splitting large records and writing only changed data. [MDN storage quotas and eviction](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria) explains why local saves need quota handling and a separate backup path.
