#!/bin/bash
set -euo pipefail
function createfilm {
echo "render $1"
node camera.cjs "$1" | ffmpeg -nostdin -hide_banner -loglevel error -n -f rawvideo -pixel_format rgba -video_size 1920x1080 -framerate 30 -i pipe:0 -i "$2.wav" -vf 'scale=out_color_matrix=bt709,format=yuv420p' -color_primaries bt709 -color_trc bt709 -colorspace bt709 -c:v libx264 -threads 6 -preset fast -crf 16 -g 24 -x264-params rc-lookahead=16:scenecut=0 -profile:v high -level 4.1 -c:a aac -b:a 160k -movflags +faststart "../../新版/$3.mp4"
}
createfilm fixed compare '02-跳跃-固定镜头'
createfilm follow compare '04-跳跃-跟拍镜头'
createfilm push push '03-落鼻-推进镜头'
