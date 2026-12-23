#!/usr/bin/env bash
# 从头重做第 3 课的四个素材包（角色拆层、补背景、画闭眼、修补、打包）。要有 Python 3、numpy、Pillow。
# 用法: bash scripts/lesson3-art/make.sh <放中间结果的空文件夹> [放成品的文件夹，默认 public/courseware/lesson3]
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; mkdir -p "$1"; work="$(cd "$1" && pwd)"; to="${2:-$here/../../public/courseware/lesson3}"
command -v cygpath > /dev/null && { here="$(cygpath -m "$here")"; work="$(cygpath -m "$work")"; }   # Windows 的 Git Bash
export BOOKS="$work/books" OPENBLAS_NUM_THREADS=2 PYTHONIOENCODING=utf-8
[ -d "$work/out" ] && { echo "$work 里已经有 out 了，换一个空文件夹"; exit 1; }
python "$here/extract.py" "$BOOKS"
python "$here/build.py" "$here/scenes_books.py" "$work/out"
python "$here/build.py" "$here/scenes_cat.py" "$work/out"
python "$here/lids_fine.py" "$work/out"
python "$here/touchup.py" "$here/touch_books.py" "$work/out"
pack() { python "$here/pack.py" "$work/out" "$to/pack-$1.js" "$@"; }
pack race "终点线逃跑啦！" race-1 race-2 race-3 race-4 race-5
pack color "偷吃颜色的小怪兽" color-1 color-2 color-3 color-4 color-5
pack dino "恐龙的冰淇淋店" dino-1 dino-2 dino-3 dino-4 dino-5
pack cat "小橘猫摘月亮" cat-roof cat-yard cat-moon cat-walk
