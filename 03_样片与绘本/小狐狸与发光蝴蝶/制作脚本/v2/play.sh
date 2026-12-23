set -eu
for file in ../../新版/*.mp4;do
  name=$(basename "$file" .mp4)
  echo "Play $name"
  ffplay -loglevel info -stats -autoexit -noframedrop -volume 10 -x 640 -y 360 "$file" 2>"$name.log"
  tr '\r' '\n' < "$name.log" | tail -n 3
done
