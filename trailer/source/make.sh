#!/bin/sh
# Makes ../sanguine-trailer.mp4. Needs Blood 0.0.26 and ffmpeg.
# Compiling needs up to 1.7 GB of memory. Then the two halves are drawn at the same time.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
out=${1:-$here/../sanguine-trailer.mp4}
case $out in /*) ;; *) out=$PWD/$out ;; esac
work=${WORK:-$HOME/.cache/sanguine-trailer}
mkdir -p "$work"

cd "$here"
blood build --release film.main -o "$work/film"
cd film
"$work/film" sound "$work/sound.wav"

part() {
    "$work/film" video 1920 1080 "$2" "$3" |
        ffmpeg -loglevel error -y -f rawvideo -pix_fmt rgb24 -s 1920x1080 -r 60 -i - \
            -vf scale=out_color_matrix=bt709:out_range=tv -color_primaries bt709 -color_trc bt709 -colorspace bt709 \
            -c:v libx264 -preset medium -crf 20 -pix_fmt yuv420p -threads 3 "$work/$1.mp4"
}
part a 0 1125 & a=$!
part b 1125 2250 & b=$!
wait "$a"
wait "$b"

printf "file '%s'\n" "$work/a.mp4" "$work/b.mp4" > "$work/parts.txt"
ffmpeg -loglevel error -y -f concat -safe 0 -i "$work/parts.txt" -i "$work/sound.wav" \
    -map 0:v -map 1:a -c:v copy -c:a aac -b:a 224k -movflags +faststart "$out"
