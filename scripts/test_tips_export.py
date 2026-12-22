#!/usr/bin/env python3
"""Compare bounded TIPs export with actual upstream interpolation and labels."""
from functools import partial
from types import SimpleNamespace
import numpy as np
import torch
from nnunetv2.inference import export_prediction
from nnunetv2.preprocessing.resampling.default_resampling import resample_data_or_seg_to_shape
from nnunetv2.utilities.label_handling.label_handling import LabelManager
original = export_prediction.convert_predicted_logits_to_segmentation_with_correct_shape
from run_tips_stage import chunked_labels, convert_chunked, resample_channels

rng = np.random.default_rng(645)
for classes in [2, 33]:
    manager = LabelManager({'background': 0, **{str(c): c for c in range(1, classes)}}, None)
    for dtype in [np.float16, np.float32]:
        data = rng.normal(size=(classes, 7, 8, 9)).astype(dtype)
        data[:, 0, 0, 0] = 0
        for logits in [data, torch.from_numpy(data)]:
            expected = manager.convert_probabilities_to_segmentation(manager.apply_inference_nonlin(logits)).numpy().astype(np.uint8)
            np.testing.assert_array_equal(chunked_labels(logits, manager, 17), expected)
            for shape in [[7, 8, 9], [6, 10, 11]]:
                props = {'shape_after_cropping_and_before_resampling': shape, 'spacing': [.3]*3,
                         'shape_before_cropping': [10, 14, 17],
                         'bbox_used_for_cropping': [[1, 1+shape[0]], [2, 2+shape[1]], [3, 3+shape[2]]]}
                config = SimpleNamespace(spacing=[.2991304, .2991098, .2991304],
                    resampling_fn_probabilities=partial(resample_data_or_seg_to_shape, is_seg=False, order=1, order_z=0, force_separate_z=None))
                plans = SimpleNamespace(transpose_backward=[2, 0, 1])
                with resample_channels(logits, config, shape, config.spacing, props['spacing']) as resized:
                    np.testing.assert_array_equal(resized, config.resampling_fn_probabilities(logits, shape, config.spacing, props['spacing']))
                np.testing.assert_array_equal(convert_chunked(logits, plans, config, manager, props), original(logits, plans, config, manager, props))
print('TIPs_EXPORT_EXACT_MATCH_INTERPOLATION_2_33_CLASSES_FP16_FP32_CROP_TRANSPOSE')
