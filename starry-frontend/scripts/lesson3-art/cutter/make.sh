#!/usr/bin/env bash
# 重做自动剪刀的素材包：下载两个模型 → 编译 kernels.ts → 转换、打包。要能上网，要有 Python 3.10 以上和 Node。
# 用法: bash scripts/lesson3-art/cutter/make.sh <放中间结果的空文件夹> [成品，默认 public/courseware/lesson3/cutter-pack.js]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; mkdir -p "$1"; work="$(cd "$1" && pwd)"; to="${2:-$here/../../../public/courseware/lesson3/cutter-pack.js}"
command -v cygpath > /dev/null && { here="$(cygpath -m "$here")"; work="$(cygpath -m "$work")"; }   # Windows 的 Git Bash
[ -z "$(ls -A "$work")" ] || { echo "$work 不是空的，换一个空文件夹"; exit 1; }

# 下载来的模型单独放一个文件夹，是不是原来那份由 pack.py 核对
mkdir "$work/models" "$work/asc"
curl -fsSL --retry 2 -o "$work/models/u2netp.onnx" https://github.com/danielgatis/rembg/releases/download/v0.0.0/u2netp.onnx
curl -fsSL --retry 2 -o "$work/models/magic_touch.tflite" https://storage.googleapis.com/mediapipe-models/interactive_segmenter/magic_touch/float32/1/magic_touch.tflite

cp "$here/kernels.ts" "$work/asc/"
npm install --prefix "$work/asc" --no-audit --no-fund --loglevel=error assemblyscript@0.28.21
(cd "$work/asc" && node node_modules/assemblyscript/bin/asc.js kernels.ts -o kernels.wasm --enable simd --runtime stub --noAssert -O3 --initialMemory 1)

python=python; python -c "" 2> /dev/null || python=python3   # 苹果电脑上只有 python3
$python -m venv "$work/venv"
py="$work/venv/bin/python"; [ -x "$py" ] || py="$work/venv/Scripts/python.exe"
"$py" -m pip install --quiet --disable-pip-version-check numpy==2.5.5 onnx==1.24.0 tflite==2.18.0
"$py" -I "$here/pack.py" "$work/models/magic_touch.tflite" "$work/models/u2netp.onnx" "$work/asc/kernels.wasm" "$to"
