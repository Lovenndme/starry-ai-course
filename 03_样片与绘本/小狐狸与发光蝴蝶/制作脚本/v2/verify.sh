set -eu
for f in ../../新版/*.mp4;do
 echo "$f"
 ffprobe -v error -count_frames -show_entries stream=codec_name,pix_fmt,width,height,r_frame_rate,nb_read_frames,duration,sample_rate,channels,start_time -of compact "$f"
 ffmpeg -nostdin -v error -xerror -i "$f" -map 0 -f null -
 ffmpeg -v error -i "$f" -map 0:a -f hash -hash sha256 -
 ffmpeg -v error -i "$f" -map 0:v -frames:v 1 -f hash -hash sha256 -
 case "$f" in *03-*) frames='eq(n,0)+eq(n,27)+eq(n,50)+eq(n,66)+eq(n,71)+eq(n,105)' ;; *) frames='eq(n,0)+eq(n,30)+eq(n,57)+eq(n,78)+eq(n,85)+eq(n,119)' ;; esac
 ffmpeg -nostdin -v error -y -i "$f" -vf "select='$frames',scale=480:270,tile=3x2" -q:v 1 -frames:v 1 "qa$(basename "$f" | cut -c1-2).jpg"
done
ffmpeg -v error -y -i ../../新版/03*.mp4 -vf "select='eq(n,68)+eq(n,71)+eq(n,75)+eq(n,85)+eq(n,104)+eq(n,119)',crop=420:320:990:476,tile=3x2" -q:v 1 -frames:v 1 nose.jpg
