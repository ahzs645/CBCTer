# Tooth detectors: what each model does, and how they compared

CBCTer ships one tooth detector and can run others from a file on the device
(**Find teeth → Detector → Model file from this device**). This page records
what was measured, so a choice of model can be checked rather than guessed.

Results are proposals for review. The reference below is ToothSeg's outlines,
**not** a clinician's, and there are only two scans.

## What you can run

| Model | Where it runs | Gives you | Shipped |
| --- | --- | --- | --- |
| YOLOv8n-seg, one class | Browser, 1–2 min | Outlines of separate teeth, unnumbered | Yes (13 MB) |
| YOLOv8n-seg, 32 tooth classes (`fdi-*`) | Browser, from a file | Outlines and suggested FDI numbers | No |
| Tooth U-Net, 96³ | Browser, one box at a time | One region around the crosshair | Yes (5 MB) |
| DentalSegmentator (adult, pediatric, universal) | Browser, from hosted weights | Jaws, upper and lower teeth, canal | No: weights must be hosted, see `VITE_MODEL_BASE_URL` |
| ToothSeg (two nnU-Net models, about 250 MB each) | Cloud GPU | The best outlines measured here | No: import its result |
| OralSeg | Cloud GPU | Teeth and jaws | No: import its result |

Without hosted weights, "Full anatomy" says the model is unavailable. ToothSeg
needs roughly 40 minutes on a CPU, which is why it stays a GPU step
(`scripts/run_toothseg_gpu.py`).

## Once teeth are outlined

- **Panorama**: a curved view that follows the outlined teeth. Tap a tooth for
  its cross-section.
- **Teeth in 3D**: open the jaw, spread the teeth apart, tap one to select it.
- **Tooth focus, charting, notes and measurements** per tooth.
- **STL export** of single teeth, crowns or a printable arch.
- **Compare** outlines from two models, or line up two scans of the same person,
  even from different machines ([how](viewer-controls.md#two-scans-together)).
- **3D looks**: see-through bone with every tooth in its own colour.

## Grey values decide whether detection works

The bundled detector expects calibrated CT numbers. Many dental scanners do not
write them. One test scan ranged from −4122 to 3162 with tooth and bone far from
their usual values, and the detector found nothing in it.

`src/lib/segmentation/scanWindow.ts` now checks whether the values look
calibrated. If they do, the usual CT range is used. If not, the range is taken
from the scan itself (its own 0.5–99.5 % span, filler excluded).

Bundled detector, Dice against the reference and teeth found:

| Grey range | Full scan, calibrated | Partial scan, not calibrated |
| --- | --- | --- |
| Fixed CT range (before) | **0.942**, 28/28 | 0.363, 0/8 |
| Per slice | 0.924 | 0.789, 5/8 |
| From the whole scan (now used when uncalibrated) | 0.922 | **0.843, 7/8** |
| Soft-tissue anchor | 0.935 | 0.676, 4/8 |

## Detectors compared

Best grey range for each model:

| Detector | Partial scan | Full scan | Note |
| --- | --- | --- | --- |
| Bundled single-class | **0.843**, 7/8 | **0.942**, 28/28 | |
| `toothseg-single-yolov8n-smoke` | 0.840, 6/8 | 0.875, 27/28 | Trained on the full scan |
| `toothfairy4-pseudo-refine-yolov8n-5e` | 0.764, 5/8 | 0.900, 28/28 | |
| `fdi-base-yolov8n` | 0.751, 7/8 | 0.868 | Trained on the full scan |
| `fdi-refine-yolov8n-tf4-96` | 0.482, 4/8 | 0.81–0.83 | Trained on the full scan |
| `fdi-refine-…-conf07` | 0.482, 2/8 | 0.73 | Trained on the full scan |
| `fdi-tf2-yolov8n` | 0.442, 1/8 | 0.919, 28/28 | Public ToothFairy2 data only |

Models marked "trained on the full scan" saw slices of it during training, so
their full-scan score flatters them. The partial scan is the fair comparison.

## Tooth numbers

`fdi-tf2-yolov8n` is the only 32-class model that is both accurate on the full
scan and not trained on it. On its own it places a tooth in the right position
for 26 of 28 teeth but cannot tell left from right: it was trained with mirrored
images. `src/lib/segmentation/networkNumbering.ts` therefore takes position and
jaw from the model, takes the side from where the tooth lies relative to the
midline and the scan's patient axes, and never uses a number twice.

Measured in the browser on the full scan: 26 regions at the largest size
setting, 20 with a suggested number. Of those, 17 had the right position and 15
the right number. (The reference numbers for this scan are left/right flipped
against its patient axes; they were flipped back for this count.) The misses are
mostly molars that were joined into one region. **Check every number.**

A numbered model did poorly on the partial scan, so for partial scans the
bundled detector is the better start.

## Repeating this

Detectors are recognised by SHA-256 in `KNOWN_DETECTORS`
(`src/lib/segmentation/reviewDetector.ts`). Any other YOLOv8-seg export with
one or 32 classes and a 512 px input also runs and is recorded by its own
checksum. Before redistributing a model, check the licence of its training data.
