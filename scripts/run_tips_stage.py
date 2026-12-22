#!/usr/bin/env python3
"""Run the released TIPs nnU-Net CLI with bounded-memory label conversion.

Resampling still uses the released plans. Softmax/sigmoid and label decisions
are evaluated over spatial chunks, with the same full class axis per voxel.
No probabilities are requested by TIPs. This avoids simultaneously allocating
two full FP32 probability volumes in its export worker.
"""
import numpy as np
import torch
import sys
import tempfile
from contextlib import contextmanager
from pathlib import Path
from acvl_utils.cropping_and_padding.bounding_boxes import bounding_box_to_slice
from nnunetv2.inference import export_prediction
from nnunetv2.configuration import default_num_processes


def chunked_labels(logits, label_manager, chunk_voxels=65536):
    tensor = torch.from_numpy(logits) if isinstance(logits, np.ndarray) else logits
    spatial_shape = tuple(tensor.shape[1:])
    flat = tensor.reshape(tensor.shape[0], -1)
    result = np.empty(flat.shape[1], dtype=np.uint8 if len(label_manager.foreground_labels) < 255 else np.uint16)
    for start in range(0, flat.shape[1], chunk_voxels):
        part = flat[:, start:start+chunk_voxels]
        if not torch.isfinite(part).all():
            raise ValueError('Nonfinite TIPs logits')
        probabilities = label_manager.apply_inference_nonlin(part)
        labels = label_manager.convert_probabilities_to_segmentation(probabilities)
        result[start:start+chunk_voxels] = labels.cpu().numpy() if isinstance(labels, torch.Tensor) else labels
    return result.reshape(spatial_shape)


@contextmanager
def resample_channels(logits, configuration_manager, shape, current_spacing, target_spacing):
    if tuple(logits.shape[1:]) == tuple(shape):
        yield configuration_manager.resampling_fn_probabilities(logits, shape, current_spacing, target_spacing)
        return
    # The released NumPy resampler casts the whole tensor to float64 and
    # stacks all resized channels. Each channel is interpolated independently;
    # retain its exact operation/dtype while storing results in a disk map.
    first = logits[0:1].cpu().numpy() if isinstance(logits, torch.Tensor) else logits[0:1]
    with tempfile.TemporaryDirectory(prefix='tips-export-') as folder:
        resized = np.memmap(Path(folder)/'logits.raw', mode='w+', dtype=first.dtype,
                            shape=(logits.shape[0], *shape))
        for channel in range(logits.shape[0]):
            part = configuration_manager.resampling_fn_probabilities(logits[channel:channel+1], shape, current_spacing, target_spacing)
            resized[channel] = part[0].cpu().numpy() if isinstance(part, torch.Tensor) else part[0]
        yield resized
        del resized


def convert_chunked(logits, plans_manager, configuration_manager, label_manager,
                    properties_dict, return_probabilities=False, num_threads_torch=default_num_processes):
    if return_probabilities:
        raise ValueError('TIPs bounded export supports labels only')
    old_threads = torch.get_num_threads()
    torch.set_num_threads(num_threads_torch)
    try:
        current_spacing = configuration_manager.spacing if len(configuration_manager.spacing) == len(properties_dict['shape_after_cropping_and_before_resampling']) else [properties_dict['spacing'][0], *configuration_manager.spacing]
        with resample_channels(logits, configuration_manager,
                properties_dict['shape_after_cropping_and_before_resampling'], current_spacing, properties_dict['spacing']) as resized:
            segmentation = chunked_labels(resized, label_manager)
        reverted = np.zeros(properties_dict['shape_before_cropping'], dtype=segmentation.dtype)
        reverted[bounding_box_to_slice(properties_dict['bbox_used_for_cropping'])] = segmentation
        return reverted.transpose(plans_manager.transpose_backward)
    finally:
        torch.set_num_threads(old_threads)


# Spawned export workers reimport this main module and apply the same patch.
export_prediction.convert_predicted_logits_to_segmentation_with_correct_shape = convert_chunked

# Keep export in the inference process: transferring its large logits through
# multiprocessing can itself exhaust Colab host RAM before conversion starts.
from nnunetv2.inference import predict_from_raw_data
from nnunetv2.inference.sliding_window_prediction import compute_gaussian
from nnunetv2.utilities.helpers import empty_cache


def predict_and_export_sync(self, data_iterator, save_probabilities=False, num_processes_segmentation_export=1):
    results = []
    for preprocessed in data_iterator:
        data = preprocessed['data']
        if isinstance(data, str):
            path = Path(data)
            data = torch.from_numpy(np.load(path))
            path.unlink()
        ofile = preprocessed['ofile']
        if ofile is None:
            raise ValueError('TIPs stage requires an output filename')
        prediction = self.predict_logits_from_preprocessed_data(data).cpu()
        print('Exporting labels synchronously:', ofile, flush=True)
        export_prediction.export_prediction_from_logits(prediction, preprocessed['data_properties'],
            self.configuration_manager, self.plans_manager, self.dataset_json, ofile, save_probabilities)
        results.append(None)
        del prediction, data
    compute_gaussian.cache_clear()
    empty_cache(self.device)
    return results


predict_from_raw_data.nnUNetPredictor.predict_from_data_iterator = predict_and_export_sync

if __name__ == '__main__':
    # TIPs.py uses str.rstrip('.nii.gz') for pulp priors. For a basename such
    # as 'scan' this accidentally removes the final 'n'. Repair only that
    # exact filename pair, without touching either image's voxels/geometry.
    if '-d' in sys.argv and sys.argv[sys.argv.index('-d')+1] == '810':
        inputs = Path(sys.argv[sys.argv.index('-i')+1])
        for image in inputs.glob('*_0000.nii.gz'):
            case = image.name[:-12]
            expected = inputs/(case+'_0001.nii.gz')
            shortened = inputs/((case+'.nii.gz').rstrip('.nii.gz')+'_0001.nii.gz')
            if not expected.exists() and shortened != expected and shortened.is_file():
                shortened.rename(expected)
                print('Repaired upstream prior filename:', shortened.name, '->', expected.name, flush=True)
    from nnunetv2.inference.predict_from_raw_data import predict_entry_point
    predict_entry_point()
