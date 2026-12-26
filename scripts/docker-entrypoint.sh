#!/bin/sh
set -e

mkdir -p /app/data/uploads

# Railway volumes mount as root. The app user cannot write until ownership is fixed.
# Skip lost+found: it is owned by root and is not writable application data.
if [ "$(id -u)" = "0" ]; then
  chown nextjs:nodejs /app/data
  for item in /app/data/* /app/data/.[!.]* /app/data/..?*; do
    [ -e "$item" ] || continue
    [ "$(basename "$item")" = "lost+found" ] && continue
    chown -R nextjs:nodejs "$item"
  done
  exec su-exec nextjs node scripts/start.mjs
fi

exec node scripts/start.mjs
