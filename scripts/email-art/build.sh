#!/usr/bin/env bash
# Draws the newsletter email pictures from scenes.html into public/email. Only needed after changing a scene.
# Needs ffmpeg, and CHROME set to a Chrome or Chromium program.
#
# Emails already sent load these files from the website, so never rename or delete one: give a new look a new name.
set -euo pipefail
: "${CHROME:?Set CHROME to a Chrome or Chromium program}"
here="$(cd "$(dirname "$0")" && pwd)"
out="$here/../../public/email"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
frames=36
fps=12

shot() { # page, picture, width, height
  "$CHROME" --headless --hide-scrollbars --force-device-scale-factor=1 --window-size="$3,$4" --screenshot="$2" "file://$1" >/dev/null 2>&1
}
scene() { # scene, moment, picture, height
  sed "s#</script></body>#draw('$1', $2);</script></body>#" "$here/scenes.html" > "$work/page.html"
  shot "$work/page.html" "$3" 1200 "$4"
}

mkdir -p "$out"
for name in christmas new-year; do
  for ((i = 0; i < frames; i++)); do
    scene "$name" "$i / $frames" "$work/$name-$(printf %02d "$i").png" 480
  done
  ffmpeg -loglevel error -y -framerate "$fps" -i "$work/$name-%02d.png" \
    -vf "scale=1000:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle" \
    -loop 0 "$out/$name-banner.gif"
  ffmpeg -loglevel error -y -i "$work/$name-00.png" -vf "split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=none" "$out/$name-banner.png"
  scene "$name-footer" 0 "$work/footer.png" 120
  ffmpeg -loglevel error -y -i "$work/footer.png" -vf "split[a][b];[a]palettegen=max_colors=32[p];[b][p]paletteuse=dither=none" "$out/$name-footer.png"
done

# On a white tile, so the black mark doesn't vanish in mail apps that turn the background dark.
printf '<body style="margin:0;background:#fff"><img src="file://%s" style="display:block;margin:12px auto;height:136px"></body>' \
  "$here/../../public/brand/bl-mark-black.svg" > "$work/logo.html"
shot "$work/logo.html" "$out/logo.png" 160 160
ls -la "$out"
