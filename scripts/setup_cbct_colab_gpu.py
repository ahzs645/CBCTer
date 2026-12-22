#!/usr/bin/env python3
"""Set up the published OralSeg or TIPs runtime on a Colab GPU.

Run this on the Colab VM, through `colab exec` or a notebook cell. The upstream
CUDA 12.2 wheels match Python 3.10 / Torch 2.2 / the non-CXX11 PyTorch ABI.
"""
import subprocess
import sys
import hashlib
import urllib.request
import argparse
import os
from pathlib import Path

PYTHON = "/content/cbct-gpu-env/bin/python"


def setup(model='OralSeg'):
    os.environ['MPLBACKEND'] = 'Agg'
    subprocess.run(["nvidia-smi"], check=True)
    subprocess.run([sys.executable, "-m", "pip", "install", "uv"], check=True)
    subprocess.run(["uv", "python", "install", "3.10"], check=True)
    subprocess.run(["uv", "venv", "--python", "3.10", "/content/cbct-gpu-env"], check=True)

    def install(*args):
        subprocess.run(["uv", "pip", "install", "--python", PYTHON, *args], check=True)

    install("torch==2.2.0", "--index-url", "https://download.pytorch.org/whl/cu121")
    install("numpy==1.26.4", "monai==1.4.0" if model=='OralSeg' else "monai==1.3.0", "nibabel", "SimpleITK", "zstandard",
            "jcs==0.2.1", "einops==0.8.1", "packaging", "transformers==4.52.4",
            "scipy==1.15.3", "setuptools==75.8.0", "wheel")
    install("https://github.com/Dao-AILab/causal-conv1d/releases/download/v1.4.0/"
            "causal_conv1d-1.4.0%2Bcu122torch2.2cxx11abiFALSE-cp310-cp310-linux_x86_64.whl")
    install("https://github.com/state-spaces/mamba/releases/download/v2.2.0/"
            "mamba_ssm-2.2.0%2Bcu122torch2.2cxx11abiFALSE-cp310-cp310-linux_x86_64.whl")
    subprocess.run([PYTHON, "-c", "import torch, mamba_ssm, causal_conv1d; "
                    "assert torch.cuda.is_available(); "
                    "assert not torch._C._GLIBCXX_USE_CXX11_ABI; "
                    "print(torch.__version__, torch.cuda.get_device_name())"], check=True)
    if model == 'TIPs':
        source = Path('/content/TIPs')
        if not source.exists():
            subprocess.run(['git', 'clone', 'https://github.com/TaoZhong11/TIPs', str(source)], check=True)
        subprocess.run(['git', '-C', str(source), 'checkout', 'e563c7f3477d47cba9486f5b3a47fad100c48b68'], check=True)
        constraints = Path('/content/tips-constraints.txt')
        constraints.write_text('torch==2.2.0\nnumpy==1.26.4\nmonai==1.3.0\n')
        install('-c', str(constraints), 'acvl-utils==0.2', 'dynamic-network-architectures==0.2',
                'opencv-python<4.12', 'gdown', '-e', str(source))
        archive = Path('/content/tips-models.zip')
        subprocess.run(['/content/cbct-gpu-env/bin/gdown', '1UuFgZ-kwRryPC-vK7w64xX0VO4iOAeGt', '-O', str(archive)], check=True)
        import zipfile
        with zipfile.ZipFile(archive) as zipped:
            for item in zipped.infolist():
                if not (source / item.filename).resolve().is_relative_to(source.resolve()):
                    raise ValueError('Unsafe TIPs checkpoint archive path')
            zipped.extractall(source)
        subprocess.run([PYTHON, '-c', 'from nnunetv2.nets.UMambaBot_3d import UMambaBot; print("TIPs trainer imports")'], check=True)
        return
    source = Path('/content/OralSeg')
    if not source.exists():
        subprocess.run(['git', 'clone', 'https://github.com/OttoYouZhou/oralseg', str(source)], check=True)
    subprocess.run(['git', '-C', str(source), 'checkout', 'dd0eb05a97ed88e48da6f824fea2989bd4041c1c'], check=True)
    checkpoint = Path('/content/model_workstation39.pt')
    if not checkpoint.exists():
        urllib.request.urlretrieve('https://huggingface.co/aiadir/OralSeg/resolve/'
                                   'f5c60bf1aa05dfc791fdb07439f9141d7af10265/model_workstation39.pt', checkpoint)
    digest = hashlib.sha256()
    with checkpoint.open('rb') as file:
        for block in iter(lambda: file.read(8*1024*1024), b''):
            digest.update(block)
    if digest.hexdigest() != '1b4b5806a0d2019d1b58b274cbb64c9b9f7f6510ddeff0413974acca58863ed2':
        raise ValueError('OralSeg checkpoint fingerprint mismatch')


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--model', choices=['OralSeg','TIPs'], default='OralSeg')
    setup(**vars(parser.parse_args()))
