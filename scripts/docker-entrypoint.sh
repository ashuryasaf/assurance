#!/bin/sh
set -e

# Railway volumes mount as root. The app user cannot write until ownership is fixed.
# Never follow symlinks: a planted link under /app/data must not chown paths outside the volume.
chown_nofollow() {
  chown -h nextjs:nodejs "$1"
}

repair_data_tree() {
  dir="$1"
  for item in "$dir"/* "$dir"/.[!.]* "$dir"/..?*; do
    [ -e "$item" ] || [ -L "$item" ] || continue
    [ "$(basename "$item")" = "lost+found" ] && continue
    chown_nofollow "$item"
    if [ -d "$item" ] && [ ! -L "$item" ]; then
      repair_data_tree "$item"
    fi
  done
}

if [ "$(id -u)" = "0" ]; then
  if [ -L /app/data ]; then
    echo "[entrypoint] /app/data must be a real directory" >&2
    exit 1
  fi
  mkdir -p /app/data/uploads
  chown_nofollow /app/data
  repair_data_tree /app/data
  exec su-exec nextjs node /app/scripts/start.mjs
fi

mkdir -p /app/data/uploads
exec node /app/scripts/start.mjs
