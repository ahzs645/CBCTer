import { test, expect, type Page } from '@playwright/test';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { caseFixture } from '../../src/lib/case/fixture';
import { buildChunkedPackage } from '../../src/lib/import/chunked/package';
import { openChunkedReader } from '../../src/lib/import/chunked/reader';
import {
  readCaseMetadata,
  readCaseWorkspace,
} from '../../src/lib/case/archive';
import { sha256 } from '../../src/lib/import/chunked/codec';
import { makeNativeVolume } from '../../src/lib/import/chunked/fixture';
import { readScanSet } from '../../src/lib/import/scanSet';
import { readFile } from 'node:fs/promises';
import { buildProjectArchive, readProjectArchive } from '../../src/lib/project/exportProject';
let root: string, fixturePath: string, modelPath: string, rawHash: string, predictionHash: string;
test.beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'cbcter-case-'));
  fixturePath = join(root, 'synthetic.cbct.zip');
  const { volume, workspace } = await caseFixture();
  rawHash = await sha256(volume.native!.voxels);
  predictionHash = await sha256(workspace.predictions![0].data);
  const packed = await buildChunkedPackage(volume, {
    name: 'Synthetic dental case',
    windowLevel: volume.meta.initialWindowLevel,
    analysis: workspace,
  });
  await writeFile(fixturePath, new Uint8Array(await packed.blob.arrayBuffer()));
  const model = structuredClone(workspace);
  model.masks = []; model.surfaces = []; model.state.masks = []; model.state.surfaces = [];
  const rename = (id: string) => `imported-${id}`;
  model.labelmaps = model.labelmaps!.map(l => ({...l, id:rename(l.id)}));
  model.predictions = model.predictions!.map(l => ({...l, id:rename(l.id)}));
  model.state.segmentGroups = model.state.segmentGroups.map(g => ({...g,id:rename(g.id)}));
  model.state.analysisModels = model.state.analysisModels!.map(m => ({...m,id:rename(m.id),name:'Imported test model'}));
  model.state.analysisLayers = model.state.analysisLayers!.map(l => ({...l,id:rename(l.id),modelId:l.modelId ? rename(l.modelId) : undefined,predictionId:l.predictionId ? rename(l.predictionId) : undefined}));
  model.state.toothInstances = model.state.toothInstances!.map(t => ({...t,id:rename(t.id),groupId:rename(t.groupId),review:'accepted'}));
  model.state.activeSegmentGroupId = rename(model.state.activeSegmentGroupId!);
  model.state.analysisRevisions = [];
  modelPath = join(root,'new-model.cbcter.zip');
  await writeFile(modelPath,new Uint8Array(await (await buildProjectArchive(model)).arrayBuffer()));
});
test.afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});
async function openCase(page: Page) {
  await page.goto('/');
  await page.getByTestId('zip-input').setInputFiles(fixturePath);
  await expect(page.getByTestId('progressive-viewer')).toBeVisible();
  await expect(page.getByTestId('streaming-status')).toHaveText(
    'Full-resolution slices',
  );
}
/** The streaming viewer's Teeth panel: side panel on desktop, a sheet on phones. */
async function openTeeth(page: Page, mobile: boolean) {
  if (mobile)
    // The dock button carries a count badge ("Teeth 1").
    await page.getByRole('button', { name: /^Teeth\b/ }).click();
}
async function reviewAndEdit(page: Page, mobile: boolean) {
  await openTeeth(page, mobile);
  await page.getByRole('button', { name: 'Full editor' }).click();
  await expect(page.getByTestId('progressive-viewer')).toHaveCount(0);
}
async function exportCase(page: Page, path: string, mobile: boolean) {
  if (mobile) {
    await page.getByRole('button', { name: 'More', exact: true }).click();
  }
  await page.getByRole('button', { name: 'Export .cbct.zip' }).click();
  const dialog = page.getByRole('dialog', { name: /^Export (the scan|scan and analysis)$/ });
  await dialog.getByLabel('Scan + analysis', { exact: true }).check();
  await expect(dialog.getByRole('heading', { name: 'Export scan and analysis' })).toBeVisible();
  const download = page.waitForEvent('download');
  await dialog
    .getByRole('button', { name: 'Export .cbct.zip', exact: true })
    .click();
  await (await download).saveAs(path);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
}
test('an embedding app hands off a complete case and preserves its analysis', async ({
  page,
}) => {
  const scanBytes = [...(await readFile(fixturePath))];
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.evaluate((bytes) => {
    const frame = document.createElement('iframe');
    frame.title = 'Embedded CBCTer';
    frame.style.cssText = 'width:100%;height:880px;border:0';
    window.addEventListener('message', function handoff(event) {
      if (
        event.source !== frame.contentWindow ||
        event.data?.type !== 'cbcter:ready'
      )
        return;
      frame.contentWindow?.postMessage(
        {
          type: 'cbcter:scan-folder',
          protocol: 1,
          label: 'Shared synthetic case',
          entries: [
            {
              name: 'shared.cbct.zip',
              relativePath: 'shared.cbct.zip',
              file: new File([new Uint8Array(bytes)], 'shared.cbct.zip', {
                type: 'application/zip',
              }),
            },
          ],
        },
        window.location.origin,
      );
      window.removeEventListener('message', handoff);
    });
    frame.src = '/?handoff=postmessage';
    document.body.replaceChildren(frame);
  }, scanBytes);
  const viewer = page.frameLocator('iframe[title="Embedded CBCTer"]');
  await expect(viewer.getByTestId('progressive-viewer')).toBeVisible();
  await expect(viewer.getByTestId('streaming-status')).toHaveText(
    'Full-resolution slices',
  );
  await expect(
    viewer.getByRole('button', { name: /^Tooth 11 .*unreviewed/ }),
  ).toHaveAttribute('aria-pressed', 'true');
  await viewer.getByRole('button', { name: 'Full editor' }).click();
  await viewer
    .getByRole('button', { name: 'Review teeth', exact: true })
    .click();
  await expect(
    viewer
      .getByRole('region', { name: 'Tooth review' })
      .getByLabel('Selected tooth instance'),
  ).toContainText('FDI 21');
  expect(errors).toEqual([]);
});

test('an embedding app gets the reviewed case back and is told to close', async ({
  page,
}) => {
  const scanBytes = [...(await readFile(fixturePath))];
  await page.goto('/');
  await page.evaluate((bytes) => {
    const frame = document.createElement('iframe');
    frame.title = 'Embedded CBCTer';
    frame.style.cssText = 'width:100%;height:880px;border:0';
    const seen: string[] = [];
    Object.assign(window, { seen });
    window.addEventListener('message', async (event) => {
      if (event.source !== frame.contentWindow) return;
      seen.push(event.data?.type);
      const send = (data: object) =>
        frame.contentWindow?.postMessage(
          { protocol: 1, ...data },
          window.location.origin,
        );
      if (event.data?.type === 'cbcter:ready')
        send({
          type: 'cbcter:scan-folder',
          label: 'Shared case',
          host: { name: 'Records', save: true, close: true },
          entries: [
            {
              name: 'shared.cbct.zip',
              relativePath: 'shared.cbct.zip',
              file: new File([new Uint8Array(bytes)], 'shared.cbct.zip'),
            },
          ],
        });
      if (event.data?.type === 'cbcter:save') {
        const data = new Uint8Array(await event.data.file.arrayBuffer());
        Object.assign(window, { saved: [...data] });
        send({ type: 'cbcter:save-result', id: event.data.id, ok: true });
      }
    });
    frame.src = '/?handoff=postmessage&lang=en';
    document.body.replaceChildren(frame);
  }, scanBytes);
  const viewer = page.frameLocator('iframe[title="Embedded CBCTer"]');
  await expect(viewer.getByTestId('progressive-viewer')).toBeVisible();
  await viewer.getByRole('button', { name: 'Save to Records' }).click();
  await expect(viewer.getByTestId('save-status')).toHaveText(
    'Saved to Records',
  );
  const saved = await page.evaluate(
    () => (window as unknown as { saved: number[] }).saved,
  );
  const reader = await openChunkedReader({
    blob: new Blob([new Uint8Array(saved)]),
  });
  const metadata = await readCaseMetadata(reader);
  expect(metadata?.state.toothInstances?.length).toBeGreaterThan(0);
  await viewer.getByRole('button', { name: /^Close scan/ }).click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { seen: string[] }).seen))
    .toContain('cbcter:close');
});

test.describe('touch tablet', () => {
  test.use({
    hasTouch: true,
    isMobile: true,
    viewport: { width: 768, height: 1024 },
  });
  test('tapping an incisor reaches its own target in both pickers', async ({
    page,
  }) => {
    await openCase(page);
    const group = page.getByRole('group', { name: 'Teeth', exact: true });
    const left = group.getByRole('button', { name: /^Tooth 21 / });
    const right = group.getByRole('button', { name: /^Tooth 11 / });
    await left.tap();
    await expect(left).toHaveAttribute('aria-pressed', 'true');
    await right.tap();
    await expect(right).toHaveAttribute('aria-pressed', 'true');
    await expect(left).toHaveAttribute('aria-pressed', 'false');
    await reviewAndEdit(page, false);
    // Tablets start with the side panel closed.
    await page.getByRole('button', { name: 'Show panel' }).tap();
    await page.getByRole('button', { name: 'Review teeth', exact: true }).tap();
    await left.tap();
    await right.tap();
    await expect(right).toHaveAttribute('aria-pressed', 'true');
    await expect(left).toHaveAttribute('aria-pressed', 'false');
  });
});

for (const mobile of [false, true]) {
  test.describe(mobile ? 'touch case' : 'desktop case', () => {
    test.use({
      hasTouch: mobile,
      isMobile: mobile,
      viewport: mobile
        ? { width: 390, height: 844 }
        : { width: 1280, height: 900 },
    });
    test('library stores one scan and reopens independent versions of outlines and edits', async ({ page }) => {
      test.setTimeout(120000);
      const button = (name: string) => page.getByRole('button', { name, exact: true });
      const status = page.getByTestId('save-status');
      const rows = page.getByTestId('saved-scan');
      const versions = rows.getByLabel('Saved version');
      const openVersion = async (index: number) => {
        await page.goto('/');
        await expect(rows).toHaveCount(1);
        await expect(versions.locator('option')).toHaveCount(2);
        await versions.selectOption({ index });
        await button('Open version').click();
        await expect(page.getByTestId('streaming-status')).toHaveText('Full-resolution slices');
        await openTeeth(page, mobile);
      };
      await openCase(page);
      await openTeeth(page, mobile);
      await page.getByLabel('Select a group of teeth').selectOption('all');
      await page.getByLabel('Show surrounding bone').uncheck();
      await button('Save to library').click();
      await expect(status).toContainText('Version saved');
      await button('Save to library').click();
      await expect(status).toContainText('Already saved');
      await button('Outline colours').click();
      const opacity = page.getByLabel('Outline opacity', { exact: true });
      const colour = page.locator('input[type=color]').first();
      await opacity.press('ArrowLeft');
      await colour.fill('#396fba');
      await button('Hide all outlines').click();
      await page.getByLabel('Show surrounding bone').check();
      await button('Save to library').click();
      await expect(status).toContainText('Version saved');
      await openVersion(1);
      await expect(opacity).toHaveValue('1');
      await expect(colour).not.toHaveValue('#396fba');
      await expect(button('Hide all outlines')).toBeVisible();
      await expect(page.getByLabel('Show surrounding bone')).not.toBeChecked();
      await openVersion(0);
      await expect(opacity).toHaveValue('0.95');
      await expect(colour).toHaveValue('#396fba');
      await expect(button('Show all outlines')).toBeVisible();
      await expect(page.getByLabel('Show surrounding bone')).toBeChecked();
      await button('Full editor').click();
      await button('Review teeth').click();
      const panel = page.getByRole('region', { name: 'Tooth review' });
      await panel.getByText('Add or propose outlines', { exact: true }).click();
      await panel.getByLabel('Import model result', { exact: true }).setInputFiles(modelPath);
      await expect(panel.getByLabel('Selected tooth instance').locator('option')).toHaveCount(5);
      await button('Close tooth review').click();
      await button('Save case').click();
      await expect(page.getByText('Case saved on this device.', { exact: true })).toBeVisible();
      await page.goto('/');
      await expect(rows).toHaveCount(1);
      await expect(versions.locator('option')).toHaveCount(3);
      await expect(versions.locator('option').first()).toContainText('Imported test model');
      const scanDownload = page.waitForEvent('download');
      await button('Download scan only').click();
      const scanOnly = await openChunkedReader({
        blob: new Blob([new Uint8Array(await readFile(await (await scanDownload).path()))]),
      });
      expect(scanOnly.manifest.volume.sha256).toEqual(rawHash);
      expect(await readCaseMetadata(scanOnly)).toBeFalsy();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await button('Open version').click();
      await expect(page.getByTestId('streaming-status')).toHaveText('Full-resolution slices');
      await reviewAndEdit(page, mobile);
      await button('Review teeth').click();
      await expect(panel.getByLabel('Selected tooth instance').locator('option')).toHaveCount(5);
      await panel.getByRole('button', { name: /^Results to export/ }).click();
      await panel.getByRole('combobox', { name: 'Results to export' }).selectOption({index:2});
      const resultDownload = page.waitForEvent('download');
      await button('Export analysis only').click();
      const data = new Uint8Array(await readFile(await (await resultDownload).path()));
      const model = await readProjectArchive(new File([data], 'model.cbcter.zip'));
      expect(model.manifest.state.analysisModels?.map(m => m.name)).toEqual(['Imported test model']);
      expect(model.manifest.binding?.sha256).toBe(rawHash);
      expect(model.predictions).toHaveLength(1);
      expect(await sha256(model.predictions![0].data)).toBe(predictionHash);
      expect(model.manifest.state.caseNotes).toBe('');
      await page.goto('/');
      page.once('dialog', dialog=>dialog.dismiss());
      await button('Delete scan').click();
      await expect(rows).toHaveCount(1);
      page.once('dialog', dialog=>dialog.accept());
      await button('Delete scan').click();
      await expect(rows).toHaveCount(0);
    });
    test('keeps the isolated set in the editor and checks STL eligibility across models', async ({
      page,
    }) => {
      test.setTimeout(150000);
      const button = (name: string) =>
        page.getByRole('button', { name, exact: true });
      const panel = page.getByRole('region', { name: 'Tooth review' });
      const group = panel.getByRole('group', { name: 'Teeth', exact: true });
      const selected = group.locator('button[aria-pressed=true]');
      const exportButton = panel.getByRole('button', {
        name: /Export .*as STL/i,
      });
      await openCase(page);
      await openTeeth(page, mobile);
      await page.getByLabel('Select a group of teeth').selectOption('all');
      await page.getByLabel('Show surrounding bone').check();
      await page.getByLabel('Select several').check();
      await button('Full editor').click();
      await button('Review teeth').click();
      await panel.getByRole('button', { name: /^Print or export/ }).click();
      await expect(selected).toHaveCount(2);
      await expect(button('Only selected')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await expect(page.getByLabel('Show surrounding bone')).toBeChecked();
      if (mobile)
        expect((await selected.first().boundingBox())!.width).toBeGreaterThan(
          35,
        );

      await expect(panel.getByLabel('Select several')).toBeChecked();
      await panel.getByLabel('Select several').uncheck();
      const tooth = group.getByRole('button', { name: /^Tooth 11 / });
      await tooth.click();
      await panel.getByLabel('Select several').check();
      await tooth.click();
      await expect(selected).toHaveCount(0);
      await expect(exportButton).toBeDisabled();
      await panel.getByLabel('Select several').uncheck();
      await tooth.click();
      await button('Reject outline').click();
      await expect(
        panel.getByRole('alert').filter({ hasText: /Deselect rejected/ }),
      ).toBeVisible();
      await expect(exportButton).toBeDisabled();
      await button('Accept outline').click();

      await panel.getByText('Add or propose outlines', { exact: true }).click();
      await panel
        .getByLabel('Import model result', { exact: true })
        .setInputFiles(modelPath);
      await expect(
        panel.getByLabel('Selected tooth instance').locator('option'),
      ).toHaveCount(5);
      await page.getByLabel('Select a group of teeth').selectOption('all');
      await expect(selected).toHaveCount(4);
      await expect(panel.getByText(/overlap: probably/)).toHaveCount(0);
      await expect(
        panel.getByRole('alert').filter({ hasText: /one outline per tooth/ }),
      ).toBeVisible();
      await expect(exportButton).toBeDisabled();
      await tooth.first().click();
      await panel
        .getByRole('button', { name: 'Whole teeth with roots' })
        .click();
      await expect(exportButton).toBeEnabled();
      const download = page.waitForEvent('download');
      await exportButton.click();
      expect(await (await download).failure()).toBeNull();

      await page.getByLabel('Select a group of teeth').selectOption('all');
      await button('Close tooth review').click();
      const saved = join(root, 'comparison.cbct.zip');
      await exportCase(page, saved, mobile);
      await page.goto('/');
      await page.getByTestId('zip-input').setInputFiles(saved);
      await expect(page.getByTestId('streaming-status')).toHaveText(
        'Full-resolution slices',
      );
      await openTeeth(page, mobile);
      const teeth = page.getByRole('group', { name: 'Teeth', exact: true });
      await expect(teeth.locator('button[aria-pressed=true]')).toHaveCount(4);
      await expect(button('Only selected')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
    });
    test('rejects a file that is not a detector without disturbing the existing results', async ({
      page,
    }) => {
      await openCase(page);
      await reviewAndEdit(page, mobile);
      await page
        .getByRole('button', { name: 'Review teeth', exact: true })
        .click();
      const panel = page.getByRole('region', { name: 'Tooth review' });
      await panel.getByText('Detect tooth outlines', { exact: true }).click();
      const picker = panel.getByRole('combobox', {
        name: 'Detector',
        exact: true,
      });
      await expect(picker).toHaveValue('current');
      await picker.selectOption('file');
      const run = panel.getByRole('button', { name: 'Run detector' });
      await expect(run).toBeDisabled();
      await panel.getByLabel('Detector ONNX file').setInputFiles({
        name: 'wrong.onnx',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from([0, 1]),
      });
      await run.click();
      await expect(panel.getByRole('alert')).toContainText('YOLOv8');
      await expect(
        panel.getByLabel('Selected tooth instance').locator('option'),
      ).toHaveCount(3);
    });

    test('compares two model runs, saves the chosen outline and preserves both predictions', async ({
      page,
    }, info) => {
      await openCase(page);
      await reviewAndEdit(page, mobile);
      const button = (name: string) =>
        page.getByRole('button', { name, exact: true });
      await button('Review teeth').click();
      const panel = page.getByRole('region', { name: 'Tooth review' });
      await panel.getByText('Add or propose outlines', { exact: true }).click();
      await panel
        .getByLabel('Import model result', { exact: true })
        .setInputFiles(modelPath);
      const compare = panel.getByRole('region', { name: 'Compare outlines' });
      await compare.getByLabel('Outline A').selectOption('stable-tooth-11');
      await expect(compare.getByLabel('Outline B')).toHaveValue(
        'imported-stable-tooth-11',
      );
      await compare.getByRole('button', { name: 'Compare A and B' }).click();
      await expect(compare.getByText(/100.0% overlap/)).toBeVisible();
      for (const mode of ['A only', 'B only', 'Both', 'Difference']) {
        await button(mode).click();
        await expect(button(mode)).toHaveAttribute('aria-pressed', 'true');
      }
      await expect(panel.getByLabel('Selected tooth instance')).toHaveCount(0);
      if (mobile) {
        const bounds = await panel.boundingBox();
        expect(bounds!.y).toBeGreaterThan(page.viewportSize()!.height / 2);
      }
      await compare.scrollIntoViewIfNeeded();
      await page.screenshot({ path: info.outputPath('comparison.png') });
      await button('Accept & save B').click();
      await expect(
        page.getByText('Case saved on this device.', { exact: true }),
      ).toBeVisible();
      await expect(panel.getByText(/Last local save/)).toBeVisible();
      await expect(panel.getByLabel('Selected tooth instance')).toHaveValue(
        'imported-stable-tooth-11',
      );
      await expect(
        panel.getByLabel('Selected tooth instance').locator('option:checked'),
      ).toContainText('accepted');
      await expect(button('Only selected')).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      await button('Close tooth review').click();
      const file = info.outputPath('comparison.cbct.zip');
      await exportCase(page, file, mobile);
      const reader = await openChunkedReader({
        blob: new Blob([await readFile(file)]),
      });
      const workspace = await readCaseWorkspace(
        reader,
        (await readCaseMetadata(reader))!,
      );
      expect(workspace.state.toothSelection).toEqual([
        'imported-stable-tooth-11',
      ]);
      expect(
        workspace.state.toothInstances?.find(
          (t) => t.id === 'imported-stable-tooth-11',
        )?.review,
      ).toBe('accepted');
      expect(
        workspace.state.toothInstances?.find((t) => t.id === 'stable-tooth-11')
          ?.review,
      ).toBe('unreviewed');
      expect(workspace.predictions).toHaveLength(2);
      for (const prediction of workspace.predictions!)
        expect(await sha256(prediction.data)).toBe(predictionHash);
    });

    test('imports another model without replacing accepted outlines and rejects repeat imports', async ({
      page,
    }) => {
      test.setTimeout(60000);
      await openCase(page);
      await reviewAndEdit(page, mobile);
      await page.getByRole('button',{name:'Review teeth',exact:true}).click();
      const panel=page.getByRole('region',{name:'Tooth review'});
      await panel.getByText('Add or propose outlines',{exact:true}).click();
      await panel.getByText('Propose outlines with a model',{exact:true}).click();
      await expect(panel.getByRole('link',{name:'Open cloud model runner'})).toHaveAttribute('href',/colab\.research\.google\.com\/github\/ahzs645\/CBCTer/);
      await panel.getByText('Propose outlines with a model',{exact:true}).click();
      await panel.getByLabel('Selected tooth instance').selectOption('stable-tooth-11');
      await panel.getByRole('button',{name:'Accept outline'}).click();
      await panel.getByLabel('Import model result',{exact:true}).setInputFiles(modelPath);
      await expect(panel.getByLabel('Selected tooth instance')).toContainText('FDI 11 · unreviewed');
      await expect(panel.getByLabel('Selected tooth instance').locator('option[value="stable-tooth-11"]')).toContainText('accepted');
      await expect(panel.getByLabel('Selected tooth instance').locator('option')).toHaveCount(5);
      await panel.getByLabel('Import model result',{exact:true}).setInputFiles(modelPath);
      await expect(panel.getByRole('alert')).toContainText('already loaded');
      await expect(panel.getByLabel('Selected tooth instance').locator('option')).toHaveCount(5);
    });
    test(`${mobile ? 'mobile' : 'desktop'}: select, review, correct, split, merge, save arch and reopen a complete case`, async ({
      page,
    }, info) => {
      test.setTimeout(60000);
      page.setDefaultTimeout(15000);
      if (mobile) await page.setViewportSize({ width: 390, height: 844 });
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await openCase(page);
      await page.keyboard.press('4');
      await expect(page.getByTestId('streaming-status')).toHaveText(
        'Full-resolution slices',
      );
      await openTeeth(page, mobile);
      await page.getByRole('button', { name: /^Tooth 11 / }).click();
      await page.getByRole('button', { name: 'Only selected' }).click();
      await page.getByRole('button', { name: 'Full editor' }).click();
      await expect(page.getByTestId('progressive-viewer')).toHaveCount(0);
      await page
        .getByRole('button', { name: 'Review teeth', exact: true })
        .click();
      const panel = page.getByRole('region', { name: 'Tooth review' });
      await panel
        .getByLabel('Selected tooth instance')
        .selectOption('stable-tooth-11');
      await panel.getByLabel('FDI number').selectOption('12');
      await panel.getByRole('button', { name: 'Accept outline' }).click();
      await expect(panel.getByLabel('Selected tooth instance')).toContainText(
        'FDI 12 · accepted',
      );
      await panel.getByRole('button', { name: 'Only selected' }).click();
      await panel.getByLabel('Show surrounding bone').check();
      await panel.getByText('Fix the outline', { exact: true }).click();
      await panel
        .getByRole('button', { name: 'Erase outline', exact: true })
        .click();
      await expect(panel).toHaveCount(0);
      const canvas = page.locator('canvas[data-slice-canvas="axial"]');
      const box = await canvas.boundingBox();
      if (!box) throw new Error('Missing axial canvas');
      if (mobile)
        await page.touchscreen.tap(
          box.x + box.width * (24 / 69),
          box.y + box.height * (18 / 37),
        );
      else
        await page.mouse.click(
          box.x + box.width * (24 / 69),
          box.y + box.height * (18 / 37),
        );
      await page.keyboard.press('Escape');
      await page
        .getByRole('button', { name: 'Review teeth', exact: true })
        .click();
      await expect(panel.getByLabel('Selected tooth instance')).toContainText(
        'corrected',
      );
      await panel.getByText('Fix the outline', { exact: true }).click();
      await panel.getByRole('button', { name: 'Split at crosshair' }).click();
      await expect(
        panel.getByLabel('Selected tooth instance').locator('option'),
      ).toHaveCount(4);
      await panel.getByRole('button', { name: 'Undo correction' }).click();
      await expect(
        panel.getByLabel('Selected tooth instance').locator('option'),
      ).toHaveCount(3);
      await panel.getByRole('button', { name: 'Redo correction' }).click();
      await expect(
        panel.getByLabel('Selected tooth instance').locator('option'),
      ).toHaveCount(4);
      const target = await panel
        .getByLabel('Merge tooth')
        .locator('option')
        .evaluateAll(
          (options) =>
            (options as HTMLOptionElement[]).find((o) =>
              o.textContent?.startsWith('Unassigned'),
            )?.value,
        );
      if (!target) throw new Error('Missing split tooth');
      await panel.getByLabel('Merge tooth').selectOption(target);
      await panel.getByRole('button', { name: 'Merge outlines' }).click();
      await expect(
        panel.getByLabel('Selected tooth instance').locator('option'),
      ).toHaveCount(3);
      await panel.getByRole('button', { name: 'Accept outline' }).click();
      await panel.getByRole('button', { name: 'Close tooth review' }).click();
      if (mobile) {
        await page.getByRole('button', { name: 'More', exact: true }).click();
      }
      await page
        .getByRole('button', { name: 'Panorama', exact: true })
        .click();
      await expect(page.getByTestId('tooth-cross-section')).toBeVisible();
      const archBox = await page
        .getByTestId('dental-arch-editor')
        .boundingBox();
      expect(archBox!.height).toBeGreaterThan(250);
      await page
        .getByRole('slider', { name: 'Section width (mm)', exact: true })
        .fill('25');
      await page
        .getByRole('slider', { name: 'Section angle (degrees)', exact: true })
        .fill('30');
      await page.getByRole('button', { name: 'Viewer', exact: true }).click();
      await page
        .getByRole('button', { name: 'Review teeth', exact: true })
        .click();
      await expect(panel.getByLabel('FDI number')).toHaveValue('12');
      await panel.getByRole('button', { name: 'Close tooth review' }).click();
      const exported = info.outputPath('complete-case.cbct.zip');
      await exportCase(page, exported, mobile);
      const reader = await openChunkedReader({
          blob: new Blob([await readFile(exported)]),
        }),
        metadata = await readCaseMetadata(reader),
        workspace = await readCaseWorkspace(reader, metadata!);
      expect(await sha256(await reader.materialize())).toBe(rawHash);
      expect(await sha256(workspace.predictions![0].data)).toBe(predictionHash);
      expect(workspace.state.toothInstances).toHaveLength(2);
      expect(
        workspace.state.toothInstances!.find((t) => t.id === 'stable-tooth-11')!
          .fdi,
      ).toBe(12);
      expect(workspace.state.toothInstances![0].review).toBe('accepted');
      expect(workspace.state.dentalArch!.crossSection).toEqual({
        widthMm: 25,
        angleDeg: 30,
      });
      expect(workspace.state.caseNotes).toBe('Synthetic test findings');
      expect(workspace.state.analysisRevisions!.map((r) => r.action)).toContain(
        'merge teeth',
      );
      expect(await sha256(workspace.labelmaps![0].data)).not.toBe(
        predictionHash,
      );
      await page.goto('/');
      await page.getByTestId('zip-input').setInputFiles(exported);
      await openTeeth(page, mobile);
      await expect(
        page.getByRole('button', { name: /^Tooth 12 .*accepted/ }),
      ).toBeVisible();
      await page.getByRole('button', { name: 'Full editor' }).click();
      if (mobile) {
        await page.getByRole('button', { name: 'More', exact: true }).click();
      }
      await page
        .getByRole('button', { name: 'Panorama', exact: true })
        .click();
      await expect(
        page.getByRole('slider', { name: 'Section width (mm)', exact: true }),
      ).toHaveValue('25');
      await expect(
        page.getByRole('slider', {
          name: 'Section angle (degrees)',
          exact: true,
        }),
      ).toHaveValue('30');
      expect(errors).toEqual([]);
      await page.screenshot({ path: info.outputPath('restored-arch.png') });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    });
    test(`${mobile ? 'mobile' : 'desktop'}: runs separation, regenerates a tooth surface, saves all local layers and reports missing weights`, async ({
      page,
    }, info) => {
      test.setTimeout(60000);
      page.setDefaultTimeout(15000);
      await openCase(page);
      await reviewAndEdit(page, mobile);
      await page
        .getByRole('button', { name: 'Review teeth', exact: true })
        .click();
      const panel = page.getByRole('region', { name: 'Tooth review' });
      await panel.getByText('Add or propose outlines', { exact: true }).click();
      await panel
        .getByText('Separate individual teeth', { exact: true })
        .click();
      await panel
        .getByLabel('Separation source')
        .selectOption('fixture-anatomy');
      await panel
        .getByRole('button', { name: 'Propose separate teeth' })
        .click();
      await expect(
        panel.getByRole('button', { name: 'Propose separate teeth' }),
      ).toBeEnabled();
      await expect
        .poll(() =>
          panel.getByLabel('Selected tooth instance').locator('option').count(),
        )
        .toBeGreaterThan(3);
      if (!(await panel.getByRole('button', { name: 'Rebuild its 3D surface' }).isVisible()))
        await panel.getByText('Fix the outline', { exact: true }).click();
      await panel
        .getByRole('button', { name: 'Rebuild its 3D surface' })
        .click();
      await expect(
        panel.getByRole('button', { name: 'Rebuild its 3D surface' }),
      ).toBeEnabled();
      await panel
        .getByRole('button', { name: 'Draw a new tooth outline' })
        .click();
      const manualCanvas = page.locator('canvas[data-slice-canvas="axial"]'),
        manualBox = await manualCanvas.boundingBox();
      if (!manualBox) throw new Error('No manual edit canvas');
      if (mobile)
        await page.touchscreen.tap(
          manualBox.x + (manualBox.width * 10) / 69,
          manualBox.y + (manualBox.height * 10) / 37,
        );
      else
        await page.mouse.click(
          manualBox.x + (manualBox.width * 10) / 69,
          manualBox.y + (manualBox.height * 10) / 37,
        );
      await page.keyboard.press('Escape');
      await page
        .getByRole('button', { name: 'Review teeth', exact: true })
        .click();
      await panel.getByLabel('FDI number').selectOption('13');
      await panel.getByRole('button', { name: 'Close tooth review' }).click();
      await page
        .getByRole('button', { name: 'Save case', exact: true })
        .click();
      await expect(
        page.getByText('Case saved on this device.', { exact: true }),
      ).toBeVisible();
      const saved = await page.evaluate(async () => {
        const db = await new Promise<IDBDatabase>((resolve, reject) => {
          const request = indexedDB.open('cbcter-local');
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        const record = await new Promise<{
          labelmapIds: string[];
          predictionCount: number;
          toothCount: number;
          surfaceCount: number;
          scanKey: string;
        }>((resolve, reject) => {
          const request = db
            .transaction('caseVersions')
            .objectStore('caseVersions')
            .index('createdAt')
            .openCursor(null, 'prev');
          request.onsuccess = () => resolve(request.result?.value);
          request.onerror = () => reject(request.error);
        });
        db.close();
        return {
          labelmapIds: record.labelmapIds,
          predictionCount: record.predictionCount,
          toothCount: record.toothCount,
          surfaceCount: record.surfaceCount,
          scanHash: record.scanKey.split('/')[0],
        };
      });
      expect(saved.labelmapIds).toHaveLength(4);
      expect(saved.predictionCount).toBe(2);
      expect(saved.toothCount).toBeGreaterThan(2);
      expect(saved.surfaceCount).toBe(1);
      expect(saved.scanHash).toBe(rawHash);
      if (mobile) {
        await page.getByRole('button', { name: 'More', exact: true }).click();
        await page
          .getByRole('button', { name: 'Scan tools', exact: true })
          .click();
      }
      await page.getByRole('button', { name: 'Export', exact: true }).click();
      await page
        .getByRole('button', { name: 'Go back to the last saved case', exact: true })
        .click();
      if (mobile) {
        await page.getByRole('button', { name: 'Hide', exact: true }).click();
      }
      await page
        .getByRole('button', { name: 'Review teeth', exact: true })
        .click();
      await expect
        .poll(() =>
          panel.getByLabel('Selected tooth instance').locator('option').count(),
        )
        .toBe(saved.toothCount + 1);
      await panel.getByText('Add or propose outlines', { exact: true }).click();
      await panel
        .getByText('Propose outlines with a model', { exact: true })
        .click();
      await panel.getByRole('button', { name: 'Run anatomy model' }).click();
      await expect(panel.getByRole('alert')).toContainText(
        'Model weights are unavailable',
      );
      await panel.getByRole('button', { name: 'Close tooth review' }).click();
      const path = info.outputPath('separated-case.cbct.zip');
      await exportCase(page, path, mobile);
      const reader = await openChunkedReader({
          blob: new Blob([await readFile(path)]),
        }),
        metadata = await readCaseMetadata(reader),
        workspace = await readCaseWorkspace(reader, metadata!);
      expect(
        workspace.state.toothInstances!.some(
          (t) => t.fdi === 13 && t.source === 'manual',
        ),
      ).toBe(true);
      expect(workspace.surfaces).toHaveLength(1);
      expect(workspace.predictions).toHaveLength(2);
      expect(await sha256(workspace.predictions![0].data)).toBe(predictionHash);
    });
  });
}

test('two scans travel in one file, smaller if asked, and switch in place', async ({
  page,
  isMobile,
}) => {
  const second = join(root, 'second.cbct.zip');
  const volume = makeNativeVolume([70, 40, 30]);
  // Scanner-like noise, so that there is something to round away.
  let seed = 7;
  volume.native!.voxels.forEach((_, i, words) => {
    seed = (seed * 48271) % 2147483647;
    words[i] = 1000 + (seed % 200);
  });
  const packed = await buildChunkedPackage(volume, {
    name: 'CT_20260101000000',
    windowLevel: volume.meta.initialWindowLevel,
  });
  await writeFile(second, new Uint8Array(await packed.blob.arrayBuffer()));
  await openCase(page);
  if (isMobile)
    await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Export .cbct.zip' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export scan and analysis' });
  await dialog.getByLabel('Scan file to add').setInputFiles(second);
  await expect(dialog.getByRole('switch', { name: 'second' })).toBeChecked();
  await expect(dialog.getByLabel('Exact', { exact: true })).toBeChecked();
  await dialog.getByLabel('Smaller', { exact: true }).check();
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export .cbct.zip' }).click();
  const path = join(root, 'both.cbct.zip');
  await (await download).saveAs(path);
  await expect(dialog.getByText(/^CT_20260101000000: values within/)).toBeVisible();
  const scans = await readScanSet({
    file: new File([await readFile(path)], 'both.cbct.zip'),
  });
  expect(scans).toHaveLength(2);
  const first = await openChunkedReader({ blob: scans![0].file });
  expect(
    (await readCaseMetadata(first))?.state.toothInstances?.length,
  ).toBeGreaterThan(0);

  await page.goto('/');
  await page.getByTestId('zip-input').setInputFiles(path);
  await expect(page.getByTestId('progressive-viewer')).toBeVisible();
  await openTeeth(page, isMobile);
  const scan = page.getByLabel('Open another scan of this file');
  await expect(scan).toHaveValue('0');
  await scan.selectOption('1');
  await expect(
    page.getByTestId('progressive-viewer').getByText('CT_20260101000000').first(),
  ).toBeVisible();
});

test('numbers and gaps set in the panorama are logged and travel in the file', async ({
  page,
}) => {
  await openCase(page);
  const open = page.getByRole('button', { name: 'Panorama', exact: true });
  await open.click();
  const panorama = page.getByRole('dialog', { name: 'Panorama' });
  await expect(panorama.getByTestId('panorama-image')).toHaveAttribute('data-ready', '1');
  await panorama.getByRole('button', { name: /^16 .*no outline/ }).click();
  await panorama.getByRole('switch', { name: 'Missing' }).click();
  await panorama.getByRole('button', { name: /^Tooth 11 / }).click();
  await panorama.getByRole('button', { name: 'Tooth number' }).click();
  await page.getByRole('option', { name: /^14/ }).click();
  await panorama.getByRole('button', { name: /^17 .*no outline/ }).click();
  await panorama.getByRole('switch', { name: 'Missing' }).click();
  await panorama.getByRole('button', { name: 'Undo last change' }).first().click();
  const lines = ['Undone: marked as missing', '17 marked as missing', '11 is now 14', '16 marked as missing'];
  for (const [i, line] of lines.entries())
    await expect(panorama.getByTestId('edit-log').getByRole('listitem').nth(i)).toContainText(line);

  await panorama.getByRole('button', { name: 'Export .cbct.zip' }).click();
  const dialog = page.getByRole('dialog', { name: 'Export scan and analysis' });
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Export .cbct.zip' }).click();
  const path = join(root, 'numbered.cbct.zip');
  await (await download).saveAs(path);
  const reader = await openChunkedReader({ blob: new Blob([await readFile(path)]) });
  const edits = (await readCaseMetadata(reader))!.edits!;
  expect(edits.missingTeeth).toEqual([16]);
  expect(Object.values(edits.toothNumbers!)).toEqual([14]);
  expect(edits.log!.map((entry) => entry.action)).toEqual([
    'missing',
    'number',
    'missing',
    'undo',
  ]);

  // Without this browser's own draft, only the file can bring them back.
  await page.evaluate(async () => {
    for (const db of await indexedDB.databases()) indexedDB.deleteDatabase(db.name!);
  });
  await page.goto('/');
  await page.getByTestId('zip-input').setInputFiles(path);
  await expect(page.getByRole('button', { name: /^16 .*missing/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Tooth 14 / })).toBeVisible();
  await page.getByRole('button', { name: 'Full editor' }).click();
  // The full editor charts the gap as a finding.
  await page.getByRole('button', { name: /^16 Upper Right/ }).click();
  await expect(
    page.getByRole('button', { name: 'Missing', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
});
