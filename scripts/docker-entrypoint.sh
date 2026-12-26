#!/bin/sh
set -e

# Railway volumes mount as root. The app user cannot write until ownership is fixed.
# BusyBox chown -R defaults to -P (do not traverse symlinks). -h chowns the link itself.
if [ "$(id -u)" = "0" ]; then
  if [ -L /app/data ]; then
    echo "[entrypoint] /app/data must be a real directory" >&2
    exit 1
  fi
  mkdir -p /app/data/uploads
  chown -h nextjs:nodejs /app/data
  for item in /app/data/* /app/data/.[!.]* /app/data/..?*; do
    [ -e "$item" ] || [ -L "$item" ] || continue
    [ "${item##*/}" = "lost+found" ] && continue
    chown -Rh nextjs:nodejs "$item"
  done
  exec su-exec nextjs node /app/scripts/start.mjs
fi

mkdir -p /app/data/uploads
exec node /app/scripts/start.mjs
