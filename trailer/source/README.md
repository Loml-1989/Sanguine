# The Sanguine trailer, in Blood

Every picture and every sound is made by this program; `ffmpeg` only packs the raw frames and the WAV.
The film is 37.5 seconds, 1920×1080, 60 frames per second.

It needs Blood 0.0.26 and ffmpeg. To make it:

```sh
./make.sh                 # writes ../sanguine-trailer.mp4
./make.sh other.mp4       # writes it somewhere else
```

To look at one moment (run it from `film/`, where the fonts are):

```sh
~/.cache/sanguine-trailer/film still 11.8 still.ppm 1920 1080
```

- `film/film.blood` is the cut: what happens when, the camera, the words.
- `film/drop.blood`, `liquid.blood` and `cells.blood` are the blood: how it moves and how it looks.
- `film/frame.blood` and `type.blood` are the picture and its letters.
- `film/score.blood` is the music.
- `pulse/` is the simulation of the dashboard's drop; `font/` reads TrueType files.

Red Hat Display is under the SIL Open Font License; see `film/OFL.txt`.
