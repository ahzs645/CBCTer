#!/usr/bin/env python3
"""Run pinned upstream TIPs with checked subprocesses and registered native outputs.

No model stubs, retraining or tooth-number correction. Original tooth and pulp
predictions are saved alongside native-grid copies. Requires setup with TIPs.
"""
import argparse
import hashlib
import importlib.metadata
import json
import os
import runpy
import shlex
import shutil
import subprocess
import sys
import time
import zipfile
from pathlib import Path

import numpy as np
import SimpleITK as sitk
import torch
from scipy import ndimage

from cbct_gpu_bridge import prepare

COMMIT = 'e563c7f3477d47cba9486f5b3a47fad100c48b68'
EXPECTED = {
    'Dataset803_teeth_binary': 'f9990f4cfd3ea95b5f0bc105e60d01a883e5048409d132d3338c29001799bb51',
    'Dataset810_root_binarySDM': '2b455614b86a5687d40648ef469b4299ef4ac094c0c3fbcea95b0c8b04fa6bbe',
    'Dataset812_teeth_offset': 'a320e3128dc1480ed939723ac495ee36b4952bc3edfed6e6180bf137368bad8c',
}


def checksum(path):
    result = hashlib.sha256()
    with Path(path).open('rb') as file:
        for block in iter(lambda: file.read(8*1024*1024), b''):
            result.update(block)
    return result.hexdigest()


def registered(source, reference, output):
    image = sitk.ReadImage(str(source))
    if image.GetDimension() != 3 or image.GetNumberOfComponentsPerPixel() != 1:
        raise ValueError('Expected a scalar 3D TIPs prediction')
    if not np.allclose(image.GetDirection(), reference.GetDirection(), atol=1e-5):
        raise ValueError('TIPs prediction direction differs from source')
    array = sitk.GetArrayFromImage(image)
    if not np.isfinite(array).all() or (array < 0).any() or (array > 65535).any() or not np.equal(array, np.floor(array)).all():
        raise ValueError('TIPs prediction contains invalid label values')
    native = sitk.Resample(image, reference, sitk.Transform(), sitk.sitkNearestNeighbor, 0, sitk.sitkUInt16)
    sitk.WriteImage(native, str(output))
    return native


def assemble(image, output):
    labels = sitk.GetArrayFromImage(image)
    instances = np.zeros(labels.shape, np.uint16)
    voxel_mm3 = float(np.prod(image.GetSpacing()))
    numbering, proposals = {}, []
    for value in np.unique(labels):
        value = int(value)
        if not value:
            continue
        components, _ = ndimage.label(labels == value, structure=np.ones((3,3,3)))
        counts = np.bincount(components.ravel())
        for component in np.flatnonzero(counts[1:]*voxel_mm3 >= 16)+1:
            instance = len(numbering)+1
            if instance > 65535:
                raise ValueError('Too many tooth proposals for uint16')
            instances[components == component] = instance
            fdi = value if value//10 in range(1,5) and value%10 in range(1,9) else None
            numbering[str(instance)] = fdi
            proposals.append({'instance': instance, 'originalValue': value, 'suggestedFdi': fdi,
                              'volumeMm3': int(counts[component])*voxel_mm3, 'review': 'unreviewed'})
    result = sitk.GetImageFromArray(instances)
    result.CopyInformation(image)
    sitk.WriteImage(result, str(output))
    Path(str(output)+'.fdi.json').write_text(json.dumps(numbering, indent=2))
    details = {'method': '26-connected components per upstream tooth label; minimum 16 mm3',
               'instances': proposals, 'warning': 'FDI suggestions unreviewed. No resorption label or tooth-number correction.'}
    Path(str(output)+'.json').write_text(json.dumps(details, indent=2))
    return proposals


def run(scan, output, source, reuse_priors=False):
    if not torch.cuda.is_available():
        raise RuntimeError('TIPs requires a CUDA runtime')
    os.environ['MPLBACKEND'] = 'Agg'
    os.environ['nnUNet_compile'] = 'F'
    os.environ['PATH'] = str(Path(sys.executable).parent)+os.pathsep+os.environ['PATH']
    source = Path(source).resolve()
    actual = subprocess.check_output(['git','-C',str(source),'rev-parse','HEAD'], text=True).strip()
    if actual != COMMIT:
        raise ValueError('TIPs code differs from the inspected revision')
    checkpoints = []
    for dataset, expected in EXPECTED.items():
        checkpoint = source/'nnResults'/dataset/'nnUNetTrainerUMambaBot__nnUNetPlans__3d_fullres/fold_all/checkpoint_best.pth'
        found = checksum(checkpoint)
        if found != expected:
            raise ValueError('TIPs checkpoint fingerprint mismatch: '+dataset)
        checkpoints.append({'dataset': dataset, 'sha256': found, 'bytes': checkpoint.stat().st_size})
    started = time.monotonic()
    output = Path(output).resolve()
    output.mkdir(parents=True, exist_ok=True)
    if (Path(str(output/'input')+'_resample_teeth_instance')/'scan.nii.gz').exists():
        raise ValueError('Use a fresh output directory after an instance stage; upstream remaps labels in place')
    if reuse_priors:
        recorded_source = json.loads((output/'source.json').read_text())
        with zipfile.ZipFile(scan) as archive:
            incoming = json.loads(archive.read('cbct-scan.json'))['volume']
        if recorded_source['scanSha256'] != incoming['sha256'] or recorded_source['nativeGeometry'] != incoming:
            raise ValueError('Cached prior maps belong to a different source scan')
    image = prepare(scan, output)
    inputs = output/'input'
    inputs.mkdir(exist_ok=True)
    shutil.copyfile(image, inputs/'scan.nii.gz')
    # Upstream builds shell command strings from this path. We parse commands
    # into argv and reject paths containing whitespace to retain its semantics.
    if any(c.isspace() for c in str(inputs)):
        raise ValueError('Use a Colab working path without whitespace')
    stages = []

    def checked_system(command):
        argv = shlex.split(command)
        if not argv or argv[0] != 'nnUNetv2_predict':
            raise ValueError('Unexpected upstream command')
        print('Checked stage:', json.dumps(argv), flush=True)
        stage_start = time.monotonic()
        folder = Path(argv[argv.index('-o')+1])
        prediction = folder/'scan.nii.gz'
        reused = prediction.is_file()
        subprocess.run([sys.executable, str(Path(__file__).with_name('run_tips_stage.py')), *argv[1:]], check=True)
        if not prediction.is_file():
            raise RuntimeError('TIPs stage produced no prediction: '+str(folder))
        labels = sitk.GetArrayFromImage(sitk.ReadImage(str(prediction)))
        if not np.isfinite(labels).all():
            raise ValueError('Nonfinite TIPs stage output')
        dataset = argv[argv.index('-d')+1]
        if dataset == '803' and not np.any(labels):
            raise RuntimeError('TIPs binary tooth detector returned no foreground')
        stages.append({'dataset': dataset, 'argv': argv, 'seconds': time.monotonic()-stage_start, 'reused': reused,
                       'foregroundVoxels': int((labels != 0).sum()), 'labels': np.unique(labels).tolist()})
        return 0

    old_system, old_argv, old_cwd = os.system, sys.argv[:], Path.cwd()
    try:
        os.system = checked_system
        sys.argv = ['TIPs.py', str(inputs)]
        os.chdir(source)
        if reuse_priors:
            # Resume after the published prior-map computation. This is useful
            # after an export worker failure; every network still runs the same
            # inference CLI, and the original renumber/pulp tail runs unchanged.
            required = [Path(str(inputs)+'_resample_teeth_binary')/'scan.nii.gz',
                        Path(str(inputs)+'_resample_teeth_input')/'scan_0000.nii.gz',
                        Path(str(inputs)+'_resample_teeth_input')/'scan_0001.nii.gz',
                        Path(str(inputs)+'_resample_pulps_input')/'scan_0000.nii.gz']
            prior_folder = Path(str(inputs)+'_resample_pulps_input')
            prior = prior_folder/'scan_0001.nii.gz'
            if not prior.exists():
                prior = prior_folder/'sca_0001.nii.gz'
            required.append(prior)
            if not all(path.is_file() for path in required):
                raise ValueError('Completed TIPs prior maps are required to resume')
            cached_priors = {str(path.relative_to(output)): checksum(path) for path in required}
            os.environ['nnUNet_results'] = str(source/'nnResults')
            checked_system(f'nnUNetv2_predict -i {inputs}_resample_teeth_input -o {inputs}_resample_teeth_binary -d 803 -c 3d_fullres -f all -tr nnUNetTrainerUMambaBot -chk checkpoint_best.pth --c -npp=1 -nps=1')
            import nibabel as nib
            marker = 'print("Processing Teeth Instance Segmentation.")'
            tail = marker + (source/'TIPs.py').read_text().split(marker, 1)[1]
            exec(compile(tail, str(source/'TIPs.py'), 'exec'), {'os': os, 'np': np, 'nib': nib, 'folder_base_name': str(inputs)})
        else:
            cached_priors = None
            runpy.run_path(str(source/'TIPs.py'), run_name='__main__')
    finally:
        os.system, sys.argv = old_system, old_argv
        os.chdir(old_cwd)
    if {s['dataset'] for s in stages} != {'803','812','810'}:
        raise RuntimeError('Not all three TIPs networks completed')
    reference = sitk.ReadImage(str(image))
    paths = {'teeth': Path(str(inputs)+'_resample_teeth_instance')/'scan.nii.gz',
             'pulp': Path(str(inputs)+'_resample_pulps_instance')/'scan.nii.gz',
             'pulp-binary': Path(str(inputs)+'_resample_pulps_segmentation')/'scan.nii.gz'}
    native = {}
    for role, path in paths.items():
        shutil.copyfile(path, output/(role+'-original.nii.gz'))
        native[role] = registered(path, reference, output/(role+'-native.nii.gz'))
    proposals = assemble(native['teeth'], output/'tooth-instances.nii.gz')
    fingerprint = hashlib.sha256(json.dumps(checkpoints, sort_keys=True, separators=(',',':')).encode()).hexdigest()
    provenance = {'model': 'TIPs', 'sourceCommit': COMMIT, 'checkpoints': checkpoints,
                  'weightsSha256': fingerprint, 'gpu': torch.cuda.get_device_name(),
                  'exportAdapterSha256': checksum(Path(__file__).with_name('run_tips_stage.py')),
                  'runtime': {name: importlib.metadata.version(name) for name in ['torch','numpy','nnunetv2','monai','mamba-ssm']},
                  'seconds': time.monotonic()-started, 'stages': stages,
                  'pipeline': 'upstream TIPs.py; automatic centroid; checked subprocesses; nnUNet_compile=F; synchronous per-channel planned interpolation and chunked pointwise softmax/label export; repair rstrip pulp-prior filenames',
                  'reusedPriorMapSha256': cached_priors,
                  'registration': 'physical nearest neighbour to source scan',
                  'clinicalAccuracy': None, 'resorptionDetection': 'not evaluated; no lesion output', 'review': 'unreviewed'}
    (output/'provenance.json').write_text(json.dumps(provenance, indent=2))
    summary = {'toothProposals': len(proposals), 'proposals': proposals,
               'pulpVoxels': int((sitk.GetArrayFromImage(native['pulp']) != 0).sum()),
               'pulpBinaryVoxels': int((sitk.GetArrayFromImage(native['pulp-binary']) != 0).sum()),
               'provenance': provenance}
    (output/'quality-summary.json').write_text(json.dumps(summary, indent=2))
    print(json.dumps(summary), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--scan', required=True)
    parser.add_argument('--output', required=True)
    parser.add_argument('--source', default='/content/TIPs')
    parser.add_argument('--reuse-priors', action='store_true', help='Resume on the same scan after completed prior maps')
    run(**vars(parser.parse_args()))
