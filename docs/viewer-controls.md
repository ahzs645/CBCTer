# Viewer Controls

The viewer is laid out for a dental CBCT read, modelled on the vendor viewers
that ship on export discs (J. Morita i-Dixel One Volume Viewer, Sirona
Sidexis 4 viewer): an XYZ view of axial / coronal / sagittal slices plus 3D,
contrast presets, measurements, a tooth chart and a printable case report.
Everything is reference-only; it is not a diagnostic device.

## Desktop (≥ 768 px wide)

- **Toolbar** (top): Navigate, Contrast (window/level drag), Distance,
  Angle, Area + density (ellipse ROI with mean value), Polygon area; contrast
  preset menu; Invert; zoom (click the number to reset); layout; Panorama, Save
  views (PNG), Case report, help, and the side-panel toggle. The arrow on the
  left closes the scan.
- **Layouts**: *Slices + 3D* (2×2: axial | 3D over coronal | sagittal),
  *One large slice* (large axial with coronal and sagittal stacked) and *3D only*.
  Any pane can be maximized from its header button or with `F`.
- **Slices**: the mouse wheel pages slices (one per notch; trackpads scroll
  smoothly), Ctrl/⌘ + wheel or pinch zooms, and each pane has a slider with
  previous/next buttons. Click or drag on a slice to move the crosshair.
- **Status bar** (bottom): crosshair position in mm, hovered voxel value,
  window/level and a hint for the active tool.
- **Explanations** sit behind the small ⓘ buttons next to a title, in tooltips
  and in the help window (`?`); panels hold only controls, results and warnings.
- **Side panel** (full editor): *Chart* (default), *Tissue*, *Masks*,
  *Surfaces*, *Measures* and *Export* tabs, then folded sections: *Automatic
  tools* (tooth extraction, full anatomy, face surface), *Contrast* and *About
  this scan* (size, resolution, open another folder, language). Mask editing
  tools appear once there is a mask. Below
  1100 px wide (tablets in portrait) it starts hidden; open it from the
  toolbar.

- **Whole mouth**: *Panorama* draws the outlined teeth along their arch; tap a
  tooth for its cross-section. *Teeth in 3D* can open the jaw and spread the
  teeth apart. On phones, *Scroll slices by tilting* pages slices as you tip the device.
- **Find teeth** runs the tooth detector on a scan without outlines. Once there
  are outlines the same button reads *Review teeth*.

### Correcting teeth in the panorama

Pick a tooth or an empty position, in the picture or in the chart below it:

- **Number**: choose the right one. A number already in use is exchanged.
  When neighbours have no number, *number the others in a row* fills them in.
- **Missing**: mark an empty position where there is no tooth.
- **Take apart / join**: one tooth outlined as two parts is joined when the
  scan opens. Parts taken apart stay apart.
- **Changes** lists every correction with its time, automatic ones included,
  and undoes the last one.

The same controls are in the side panel. Corrections and the list are saved
with the library entry and in the exported `.cbct.zip`
([format](dental-case.md#corrections-and-the-action-log)).

### 3D looks

*Adjust the look* in the 3D pane picks how the scan is drawn:

| Look | Shows |
| --- | --- |
| Bone and teeth | Lit bone and teeth with soft shadows (default) |
| See-through | Glassy bone, solid enamel |
| Skin over bone | Soft tissue with bone showing where it is cut |
| Solid surface | One hard surface at the bone level |
| X-ray | Average along each line of sight |
| Densest parts | The brightest point along each line of sight |

*Colour teeth* (streamed viewer, scans with outlines) paints each outlined
tooth and lets the bone go translucent so the roots show. The sliders button
opens the looks, *Hide less dense tissue*, *Opacity*, planes, grid and OBJ
import in a panel that floats over the picture. The bone level comes from the
scan's own greys, so scans without calibrated values work too. The picture is
coarser while you turn it and sharpens when you stop.

### Two scans together

*Compare with another scan* (streamed viewer, side panel) lines two scans up by
the bone and teeth they share. They can come from different machines, dates and
fields of view, and need no outlines or tooth numbers. *See both together*
then fades between them, alternates squares, or colours the differences.

- Teeth outlined in both are paired by place. Each tooth that changed gets one
  row with its movement, shape and density; the rest share one line whose ⓘ
  names them. Split teeth are joined in both scans first.
- Every tooth outlined in this scan is checked for density changes against the
  other, on one scale (soft tissue 0, the tooth's own dentine 1).
  *Show* opens both scans at the spot. Only changes of 8 mm³ and more count, the
  outer half millimetre is not judged, and the limits were set on one pair of
  scans, so a clear result does not rule out decay.
- Teeth without a number can take the other scan's (*Fix*).
- If one scan is stored as a mirror image the panel says so, and which one when
  only the other records its orientation. *Fix* changes the
  side labels and tooth numbers; the picture itself is not turned over.
- Scans that share too little are refused rather than lined up badly.

### Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `N` / `Esc` | Navigate tool |
| `W` | Contrast (window/level) tool |
| `D` `A` `E` `P` | Distance, Angle, Area + density, Polygon area |
| `I` | Invert grayscale |
| `1`–`6` | Contrast presets (Scan default, Auto, Bone, Teeth, Soft tissue, Metal) |
| `↑` / `↓`, `PgUp` / `PgDn` | Previous / next slice of the active pane (`Shift` or page keys = 10) |
| `+` `−` `0` | Zoom in / out / reset |
| `F` | Maximize the active pane |
| `S` | Save views as PNG |
| `?` | Show the shortcut list |
| `[` / `]` | Previous / next tooth (streamed viewer Teeth panel) |

## Phone (< 768 px wide)

- View tabs at the top switch between Axial, Coronal, Sagittal and 3D; the
  selected view fills the screen with a large slice slider underneath.
- The bottom dock has 44 px+ targets: **Navigate**, **Measure** (tool picker
  and measurement list), **Contrast** (presets, invert, window/level drag and
  sliders), **Chart** (tooth chart) and **More** (case report, PNG, panorama,
  tooth extraction, scan tools, close scan).
- Sheets slide up over the bottom dock; close them by tapping above the
  sheet, swiping the handle down, or ✕.
- While a measuring or contrast tool is active a pill shows the tool with an
  **OK** button that returns to navigation. Pinch zooms.

## Teeth panel and isolation

Scan packages open in the streamed viewer, which reads only the slices on
screen and uses the same toolbar, status bar and phone dock as the full
viewer. Its **Teeth** panel (side panel on desktop, the Teeth button in the
phone dock) and **Review teeth** in the full editor share one arch grid:

- tap a tooth in the grid or a slice; Ctrl/⌘-click or "Select several" adds
  more; group chips pick 13–23, 33–43, an arch or all teeth;
- **Show → Only selected** limits slices to those teeth and builds a
  full-resolution 3D crop of them; **Show surrounding bone** keeps the bone
  around them; **Hide teeth** shows bone only;
- warnings flag mirrored left/right numbering and outlines that overlap (one
  tooth split in two);
- **Print or export (STL)** writes per-tooth and combined STL files, either whole
  teeth or crowns above an estimated gumline, with a README of caveats.

Share links (`#url=<https .cbct.zip URL>&tooth=33`) open a hosted package
directly. See [interface-review.md](./interface-review.md) for hosts that work,
retainer caveats and the remaining roadmap.

## Contrast presets

CBCT gray values are only loosely HU-calibrated and differ per machine, so
the presets are scan-relative: each one maps a fraction of the scan's own
intensity span (2nd–99.9th percentile of the non-padding voxels) onto the
display. *Scan default* is the window the importer derived for the scan.

## Measurements

Distance, angle, ellipse and polygon measurements are stored with the plane
and slice they were drawn on and stay drawn on that slice. The list (side
panel *Measures* tab, or the phone *Measure* sheet) supports go-to-slice,
rename, show/hide, delete, delete all and CSV export. Ellipse and polygon
ROIs also record the mean voxel value inside the ROI.

## Tooth chart

An FDI odontogram (permanent or primary dentition, patient right on the
viewer's left). For each tooth record findings (caries, periapical lesion,
root canal treated, restoration/crown, implant, missing, impacted, bone loss,
fracture, resorption, other) and a note, and pin the current crosshair
position. Pinned teeth show as markers on the slices that pass through them
and *Go to tooth* jumps back. Case notes are free text. The chart and notes
are saved in project archives and can be exported as CSV.

## Case report

*Case report* opens a printable page (use the browser's *Save as PDF*) with
the scan details, axial / coronal / sagittal snapshots at the crosshair
(current contrast, invert, overlays and measurements, with a scale bar), the
measurement table, the tooth chart findings and the case notes. If the
browser blocks the new tab, the report is downloaded as an HTML file.

## Masks and segmentation

- Load a sample, folder, NIfTI file, ZIP, or remote URL from the import page.
- Use mask tools to draw, erase, threshold, grow, split, and create surfaces.

Mask brush strokes interpolate between pointer samples so fast strokes leave
continuous edits. Brush size is spacing-aware and is expressed in millimeters.

Future VolView-inspired viewer work:

- crop bounds and clipping planes.
- labelmap-style segment groups.
- richer scalar probe and metadata overlays.
