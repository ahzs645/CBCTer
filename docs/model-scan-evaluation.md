# Segmentation on both native vendor scans — 4 October 2026

The 4 October CPU benchmark ran the feasible models on both authorized vendor examples. They are **unreviewed proposals**, not validated clinical segmentations. OralSeg and TIPs required a CUDA runtime; see the subsequent GPU tests below. Earlier clinic-scan counts are not results on these two examples.

## GPU follow-up — 13 October 2026

OralSeg and the ToothSeg checkpoint pair completed real inference on a Google
Colab Tesla T4 through the authenticated `colab` CLI. The inputs were **classic
v1 exports**, 340³ at 0.125 mm and 512×512×511 at 0.16 mm; they are not the exact
native grids of the 4 October benchmark below. Every decoded classic voxel was
preserved in an upgraded v2 package. The classic files omit physical origin and
direction, so upgraded geometry stays `unknown`/`processed`; the full scan's
patient-axis hints remain available, and the partial scan's anatomical axes are
unverified. Source hashes, every chunk and full source words were checked.

| Model | Partial export | Full export | GPU adapter time |
| --- | --- | --- | --- |
| OralSeg | 16 tooth classes; 10 connected components ≥16 mm³; visibly fragmented/incomplete | 20 tooth classes; 32 connected components ≥16 mm³; bilateral numbering collisions and fragments | 6.6 / 22.6 s |
| ToothSeg pair | 8 border/core regions; background-majority semantic predictions, retained without FDI | 25 border/core instances; 28 review masks after splitting three mixed semantic regions | 47.9 / 115.9 s |

Times include loading, inference and native label export; ToothSeg also includes
instance assembly. They exclude dependency/weight acquisition, archive packing
and subsequent split refinement. Counts are proposals, not verified teeth or
an accuracy ranking. Visual engineering review favoured ToothSeg's masks on
these two exports. No clinician reference segmentation exists.

OralSeg used the pinned released checkpoint/code and the adapter's RAS, 0.6 mm,
[0,2500] scaling, 64³ windows and constant averaging. Its weights loaded strictly.
Published CUDA 12.2 Mamba/causal-convolution wheels worked with Python 3.10,
Torch 2.2.0+cu121 and Colab's CUDA 13 driver. The runner now avoids toolkit builds
and Python 3.11-only `hashlib.file_digest`. GPU execution is verified for this
adapter; the interactive notebook itself remains unexecuted. The later TIPs CLI
test is recorded below.

ToothSeg used the verified catalog checkpoint hashes, fold 5, released CT
normalization, full 256³ / 192³ patches, nnU-Net Gaussian averaging, overlap .5,
and no mirroring. To bound host RAM, source images were physically resampled to
each model's 0.3 / 0.2 mm spacing before inference; integer output labels were
mapped physically to the source grid with nearest neighbour. This differs from
native-grid interpolation of class probabilities and is not an exact upstream
accuracy reproduction. Border/core assembly used upstream 16 mm³ centre and
instance thresholds, without isolated-border recovery.

`refine_toothseg_instances.py` split three full-scan instances containing two
semantic regions each with ≥20% support and ≥80 mm³. The additional suggested
FDIs were 41, 15 and 24. Unassigned voxels within these instances went to the
nearest semantic seed. The foreground union is byte-for-byte unchanged. This
is a **review heuristic**, not upstream min-cost self-correction or proof of
correct boundaries. All eight partial-scan regions were retained without FDI;
incomplete roots and off-tooth fragments still require review. The full result
does not propose 18/28/38/48; absence is unconfirmed.

The bridge now accepts separate native-grid instance masks and suggested FDI
metadata, including duplicates/unknowns, while keeping the original prediction
immutable. Postprocessing and instance-mask fingerprints are recorded. Complete
`.cbct.zip` and import `.cbcter.zip` archives were produced for both models and
both scans. TypeScript's actual readers verified full source hashes and all
review/prediction bytes across the two archive types. Three cross-language
bridge tests and a synthetic rotated-geometry refinement test passed, along
with related archive/chunk tests, TypeScript compilation and lint. Private scans,
screenshots and predictions remain outside tracked files. The Colab session was
terminated after downloading predictions and logs.

### TIPs and resorption candidates — subsequent Colab CLI test

The three released TIPs networks completed both classic exports on a new
Tesla T4. Source revision `e563c7f3477d47cba9486f5b3a47fad100c48b68` and all
three catalog checkpoint hashes were verified. Upstream automatic-centroid
prior maps, 0.3 mm input resampling, released plans, 128³ patches, Gaussian
fusion and default mirroring were retained. The detector uses step .5; tooth
and pulp inference use upstream step .8. Integer results were physically
resampled to the original grids with nearest neighbour.

| Export | Tooth proposals ≥16 mm³ | Suggested FDI classes | Pulp-labelled native voxels | Completed adapter time |
| --- | ---: | ---: | ---: | --- |
| Full | 29 | 28; label 41 has two retained components | 118,813 | 360.3 s resumed attempt, excluding earlier detector/prior computation |
| Partial | 12 | 7, with duplicate fragments | 36,602 | 114.6 s |

Counts do not measure accuracy. The partial result has repeated numbers and
incomplete outlines. Full-scan posterior labels also require review. In the
inspected canine slices, TIPs changes the contour but still includes much of
the dark pocket within the tooth. No lesion class is produced, and the pulp
layer does not establish a resorption boundary. Neither scan has expert lesion
annotations. The full classic scan's patient-axis hints disagree with both
models' canine FDI suggestions; laterality must be confirmed before clinical
interpretation. These results do not demonstrate an improvement in resorption
segmentation over ToothSeg.

The original exporter exceeded Colab host RAM during logit transfer and
probability resizing. `run_tips_stage.py` exports in the inference process,
applies the released interpolation independently per channel into a disk map,
and evaluates softmax/label decisions in spatial chunks. Actual upstream
interpolation values and resulting labels matched exactly for two/33 classes,
FP16/FP32 inputs, resized/unchanged shapes, cropping and transpose tests.
TIPs's `rstrip('.nii.gz')` prior-name bug was also repaired by renaming the
generated file without changing its contents. The successful full run reused
the same scan's verified detector/prior files after the failed export attempts;
its reported time is not an end-to-end fresh-run benchmark.

Complete and import archives preserve the scan, editable tooth/pulp proposals
and immutable tooth/pulp predictions. Actual TypeScript readers verified full
source hashes and all native mask bytes against downloaded NIfTI arrays and
across both archive formats. Related archive tests passed (21 tests, two
environment-dependent skips), along with compilation and lint. All proposals
remain unreviewed. Predictions/logs were downloaded and the Colab session was
terminated. Aggregate results are in [tips-gpu-results.json](tips-gpu-results.json).

## Scan results

| Model | OneVolume, partial field of view | Sidexis, full native volume |
| --- | --- | --- |
| YOLOv8n-seg | 7 proposals; 0 at shipping size cutoff; 36.8 s | 32 proposals; 25 at shipping size cutoff; 47.4 s |
| Tooth ROI U-Net (ONNX) | 3 representative ROIs; foreground Dice 1.0 versus other engine; 8.0 s | 3 representative ROIs; foreground Dice 1.0 versus other engine; 10.3 s |
| Tooth ROI U-Net (Python) | 3 representative ROIs; foreground Dice 1.0 versus other engine; 7.2 s | 3 representative ROIs; foreground Dice 1.0 versus other engine; 10.4 s |
| DentalSegmentator | 3 anatomy classes; no tooth instances; 18.4 s | 5 anatomy classes; no tooth instances; 221.2 s |
| Pediatric DentalSegmentator | 3 anatomy classes; no tooth instances; 19.8 s | 5 anatomy classes; no tooth instances; 252.5 s |
| Universal DentalSegmentator | 11 tooth labels + 1 anatomy labels; 32.9 s | 29 tooth labels + 3 anatomy labels; 806.7 s |
| AMASSS skin | Soft-tissue region; no tooth instances; 18.6 s | Soft-tissue region; no tooth instances; 256.1 s |
| AMASSS airway | Only tiny fragments; unsuitable; 16.6 s | Only tiny fragments; unsuitable; 419.4 s |
| ToothSeg pair | 4 distinct instances (FDI needs correction); 524.5 s | 21 distinct instances (FDI needs correction); 2520.9 s |

OneVolume is 341×341×344 at 0.125 mm; Sidexis is 512³ at 0.16 mm. The OneVolume vendor calibration's equivalence to HU and anatomical orientation remain unverified. Sidexis retains DICOM LPS geometry. Neither scan has clinician-labelled ground truth. Counts, framework agreement and archive alignment establish engineering behavior; they do not measure tooth accuracy, canal sensitivity or diagnostic performance.

CPU runs used two threads in a four-core, 16 GiB container, often concurrently with other inference and validation. Times include model initialization and native prediction mapping, but exclude archive generation/most statistics. ROI times above are measured inference per engine, not the combined comparison job. ToothSeg totals add both inference stages and fusion. These are recorded execution times, unsuitable for mobile speed estimates or a fair model ranking.

## What the results mean for CBCTer

- **YOLO:** 1500 voxels on the 0.3 mm model grid is 40.5 mm³; the shipping 8000 cutoff is 216 mm³. The stricter cutoff leaves 25 Sidexis proposals and **zero** OneVolume proposals. Seven survive the exploratory cutoff on OneVolume, but overlays show incomplete/fractured tooth coverage. Expose minimum-size filtering as a review choice; do not mistake a detection count for complete teeth. YOLO has one tooth class; geometry-derived FDI numbering needs review.
- **ROI U-Net:** both formats agree exactly at the binary threshold on all six tested crops; maximum probability differences are about 2×10⁻⁶. This verifies ONNX/Python parity, not segmentation quality. Only three YOLO-centred 80³ native crops per scan were assessed; outside those regions is unassessed. Use as a local refinement candidate, not whole-mouth detection.
- **DentalSegmentator / pediatric:** anatomy regions are useful context for bone/teeth/canal review. Both produce three classes on the partial OneVolume field and all five on Sidexis. They do not create individual tooth instances. Testing the pediatric model on these examples does not validate pediatric clinical performance.
- **Universal:** proposes separate semantic tooth identities and anatomy. The OneVolume run includes tiny molar/incisor fragments and unlikely lower-jaw labels. Keep the proposals unreviewed, allow renumbering/removal, and preserve bone separately for isolation. Semantic tooth classes can contain disconnected components; their count is not an instance-accuracy score.
- **AMASSS skin:** supports soft-tissue context, not tooth isolation. The predicted region also contains small disconnected components.
- **AMASSS airway:** remains unsuitable on both scans: only about 0.64 and 0.43 mm³ of scattered voxels. The old staged validation incorrectly reused SKIN intensity statistics. The validator now uses UAW's own released plans: clip [-1103,-314], mean -830.5769653, std 171.675293. The UAW dataset JSON reuses the generic label “Skin”; the evaluation names it Upper airway from its released model folder. Do not enable this as a trusted clinical result.
- **ToothSeg:** default 256³ semantic patches failed here (OneVolume exit 139; Sidexis killed, exit 137). Semantic inference was rerun at 128³, overlap 0.5. OneVolume border inference completed with its 192³ patch. Sidexis border inference at 192³ was stopped after four patches because of throughput; it completed at 128³, overlap 0.25. These are CPU adaptations, not the official GPU pipeline or accuracy reproduction. Border/core conversion follows upstream 16 mm³ centre/instance thresholds, then assigns majority semantic classes including background. Stable instances are retained separately from suggested FDI numbers, including duplicate numbers. No semantic-only recovery is applied. Numbering is inconsistent on the partial OneVolume scan; the historical “28 teeth” clinic result must not be generalized.

The nnU-Net-family CPU adapter uses released plan normalization, spacing, transpose settings and strict checkpoint loading. It uses centre-aligned resampling, reflect padding and maximum-softmax-confidence overlap fusion to match the current browser adaptation. Official nnU-Net Gaussian averaging, mirroring/TTA and ensembles were not reproduced. Universal uses a 128³ window matching the browser export, instead of its training window. OneVolume benchmark input calibration used float32: comparison with exact browser display rounding differs by at most 1 unit in 17,897 of 40,000,664 voxels (0.045%). Archive scan identity/display binding uses original native words and exact browser rounding; inference-only padding replacement never modifies scan exports.

## Verified sizes

MB here means 1,000,000 bytes. Checkpoint containers include training state; parameter payloads are **not** measured ONNX exports.

| Model | Acquired artifact | FP32 parameter bytes measured in loaded network |
| --- | ---: | ---: |
| YOLOv8n-seg | 13,227,123 B ONNX (13.23 MB) | — |
| ROI U-Net ONNX | 4,763,683 B (4.76 MB) | — |
| ROI U-Net Python | 4,799,074 B checkpoint (4.80 MB) | — |
| DentalSegmentator | 247,050,939 B checkpoint (247.05 MB) | 123,156,856 B |
| Pediatric DentalSegmentator | 250,280,254 B checkpoint (250.28 MB) | 124,795,256 B |
| Universal DentalSegmentator | 819,880,677 B checkpoint (819.88 MB) | 409,572,960 B |
| AMASSS skin | 249,703,167 B checkpoint (249.70 MB) | 124,782,376 B |
| AMASSS airway | 249,785,919 B checkpoint (249.79 MB) | 124,782,376 B |
| ToothSeg, two checkpoints | 495,868,996 B total (495.87 MB; 472.90 MiB) | 246,390,992 B total |
| OralSeg | 428,278,566 B checkpoint (428.28 MB; 408.44 MiB) | Not measured in GPU follow-up; stored tensors total 428,138,344 B |
| TIPs | 1,258,074,583 B ZIP; three fold_all inference checkpoints total 1,015,548,971 B | Not measured in GPU follow-up |

TIPs fold_all checkpoints are 337,235,449 B (binary teeth), 337,672,633 B (pulp), and 340,640,889 B (tooth instances). The ZIP also contains a redundant 337,599,865 B pulp checkpoint outside fold_all. This package differs from historical reported sizes. GEPAR3D's public 7,920,382 B file is only a coarse one-class UNet, not the missing 33-class GEPAR3D model. TAPSeg has no measured weights.

## Web workflow without owning a GPU

[Open the experimental Colab GPU runner](https://colab.research.google.com/github/ahzs645/CBCTer/blob/main/notebooks/CBCTer_GPU_models.ipynb).

1. Choose a Colab GPU runtime. Free availability is not guaranteed. The CLI T4 tests above are separate from the interactive notebook.
2. Select OralSeg or TIPs. The notebook creates an isolated Python 3.10/Torch CUDA/Mamba environment and pins upstream code versions. CUDA/Mamba installation can still fail as Colab images change; retain the log rather than replacing the model with a stub.
3. Export **Scan only** from CBCTer and upload its native compact `.cbct.zip` to the notebook. This explicitly sends the chosen scan to the user's Google runtime; the CBCTer viewer does not upload it automatically.
4. Download `.cbct.zip` for complete streamed viewing or `.cbcter.zip` for **Review teeth → Import model result** on the matching full native grid.
5. Select a stable tooth instance, inspect all planes, correct numbering/outlines and explicitly accept reviewed proposals. Export **Scan + analysis** to keep the original prediction, model fingerprint and corrections.

The archive bridge verifies every native chunk and full scan hash, reads NIfTI physical registration, maps labels back with nearest-neighbour sampling and emits native analysis chunks. It preserves original model predictions and provenance, keeps FDI separate from instance identity, and rejects mismatching scan/display bindings during import. The importer adds results while preserving notes, chart, measurements, accepted/corrected outlines and view. Repeated imports of the same archive are rejected. Phone editing budgets are checked before labelmap inflation; larger complete cases remain viewable by streaming.

The bridge has been checked with actual CPU and CLI GPU predictions and a synthetic rotated-geometry cross-language test. Notebook syntax, checkpoint structure and source preprocessing have been checked; the notebook itself remains unexecuted. OralSeg uses the published validation settings (RAS, 0.6 mm, [0,2500] → [0,1], 64³ windows, overlap 0.5) and strict checkpoint loading. The tested TIPs CLI adds checked subprocesses, bounded-memory export and separate pulp layers; the older notebook exports tooth instances only. Upstream TIPs does not propagate every subprocess failure: inspect every stage and output when using that notebook.

OralSeg weights are published under CC-BY-NC-4.0. They need separate permission for commercial deployment. TIPs and other third-party weight licensing must be checked before public redistribution; no newly acquired weights are committed or deployed by this change. This runner is an optional research workflow, not a hosted CBCTer inference service.

## Reproduce privately

Keep scans, weights, predictions and screenshots outside the repository. The only committed results are aggregate engineering metrics in [model-scan-results.json](model-scan-results.json); acquired model identities are in [model-weight-artifacts.json](model-weight-artifacts.json).

```bash
python3 -m venv "$EVALUATION_ROOT/venv"
"$EVALUATION_ROOT/venv/bin/pip" install torch==2.6.0 --index-url https://download.pytorch.org/whl/cpu
"$EVALUATION_ROOT/venv/bin/pip" install -r scripts/requirements-model-benchmark.txt
"$EVALUATION_ROOT/venv/bin/python" scripts/prepare_model_benchmark.py --scans "$NATIVE_SCAN_PACKAGES" --root "$EVALUATION_ROOT"
# Input directory contains onevolume.cbct.zip and sidexis.cbct.zip.
# Defaults to the tested float32 calibration; --calibration-precision float64
# uses exact browser rounding for future evaluations.
"$EVALUATION_ROOT/venv/bin/python" scripts/benchmark_cbct_models.py --root "$EVALUATION_ROOT" --scan sidexis --model yolo --weights public/models/tooth-yolov8n-seg.onnx
"$EVALUATION_ROOT/venv/bin/python" scripts/benchmark_cbct_models.py --root "$EVALUATION_ROOT" --scan sidexis --model legacy --weights public/models/tooth-unet-96.onnx --python-weights models/model-toothcrops-CBCT-normalize_best.pth
# nnU-Net families: --weights <trainer-directory-containing-plans-and-dataset>
# ToothSeg: --checkpoint checkpoint_best.pth and its inherited configuration.
# See recorded preprocessing/window values in model-scan-results.json.
"$EVALUATION_ROOT/venv/bin/python" scripts/fuse_toothseg_evaluation.py --root "$EVALUATION_ROOT" --scan sidexis
npx --yes tsx scripts/export_model_evaluation_cases.ts --root "$EVALUATION_ROOT" --scans "$NATIVE_SCAN_PACKAGES"
npx --yes tsx scripts/verify_model_evaluation_cases.ts "$EVALUATION_ROOT"
CBCTER_MODEL_PYTHON="$EVALUATION_ROOT/venv/bin/python" npm test -- --run src/lib/case/gpuBridge.test.ts
CBCTER_MODEL_EVALUATION_ROOT="$EVALUATION_ROOT" npm run test:e2e -- --grep 'model results' --workers=1
```

Acquire public models from [DentalSegmentator Zenodo 10829675](https://zenodo.org/records/10829675), [SADT model releases](https://github.com/DCBIA-OrthoLab/SlicerAutomatedDentalTools/releases), [AMASSS release](https://github.com/DCBIA-OrthoLab/SlicerAutomatedDentalTools/releases/tag/AMASSS_CBCT), [ToothSeg Zenodo 14893540](https://zenodo.org/records/14893540), [OralSeg weights](https://huggingface.co/aiadir/OralSeg), and [TIPs](https://github.com/TaoZhong11/TIPs). `scripts/download_model_zip_members.py` can select plans/dataset/checkpoints from large public ZIPs using verified HTTP range lengths and ZIP CRC. Verify hashes against the artifact catalog. Do not use the full large checkpoint container as a browser weight download; ONNX exports need separate numerical/browser validation and licensing.

GEPAR3D's older public folder contained only a coarse checkpoint and auxiliary assets. On 13 October, the full model was listed in the [gated Hugging Face repository](https://huggingface.co/tomek1911/GEPAR3D), but an authenticated `hf download --dry-run` was denied because author approval is required. No GEPAR3D quality test was performed. The model card does not establish performance on resorbed roots. [TAPSeg](https://github.com/simzhangbest/TAPSeg) remains a release announcement without the required runnable assets.

The [external cervical resorption texture/SVM study](https://arxiv.org/html/2501.05236v1) uses expert tooth/lesion annotations to train a classifier on a small longitudinal cohort. No released trained classifier was found, so it was not run on these scans. Pulp segmentation alone is not an ECR lesion classifier.

## Validation performed

- Full unit suite with the optional CPU bridge: 179 passed; four original private vendor-input tests skip when their environment paths are absent. Added import preservation, duplicate rejection, byte-grid checks and pre-inflation memory tests.
- Python/TypeScript bridge test: passed, including a rotated direction matrix with small floating-point terms, raw scan identity, full native labelmap bytes and unreviewed FDI metadata.
- Default Chromium suite: 16 passed; 11 optional tests skipped. New model-import controls passed at desktop and 390×844 touch/mobile layout.
- Actual model-result browser tests: four passed: OneVolume YOLO streamed/dense review and another-model import (desktop), safe memory rejection (mobile), and Sidexis anatomy streamed viewing on both layouts.
- Native range/cache/full-volume browser checks: all five passed, covering both vendor scans at desktop/mobile layouts and the no-Range error path.
- All exported result packages: metadata/scan fingerprint, model provenance, prediction preservation and sampled chunk voxel alignment checked against their dense analysis projects. New large weights are not present in the deployed webapp; optional pediatric/universal ONNX browser inference tests remain unexecuted.
- TypeScript compilation, ESLint, production build, Python syntax and notebook cell syntax checked. Mobile tests use Chromium emulation, not physical iPhone/Android devices.
