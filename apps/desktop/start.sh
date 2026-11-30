#!/bin/sh
set -eu

root=$(CDPATH= cd -P -- "$(dirname -- "$0")" && pwd)
os=$(uname -s)
arch=$(uname -m)

case "$os/$arch" in
  Darwin/arm64) binary="extsafe-macos-arm64" ;;
  Darwin/x86_64)
    # A terminal running in Rosetta reports x86_64 even on Apple Silicon.
    if [ "$(sysctl -in hw.optional.arm64 2>/dev/null || true)" = "1" ]; then
      binary="extsafe-macos-arm64"
    else
      binary="extsafe-macos-x64"
    fi
    ;;
  Linux/aarch64|Linux/arm64) binary="extsafe-linux-arm64" ;;
  Linux/x86_64) binary="extsafe-linux-x64" ;;
  *)
    printf 'Extsafe has no desktop build for %s/%s. Use the web scanner.\n' "$os" "$arch" >&2
    exit 1
    ;;
esac

if [ ! -f "$root/$binary" ]; then
  if [ ! -f "$root/extsafe" ]; then
    printf 'Extract the entire Extsafe ZIP before running start.sh.\n' >&2
    exit 1
  fi
  binary="extsafe"
fi
if [ ! -x "$root/$binary" ]; then
  chmod u+x "$root/$binary"
fi
exec "$root/$binary" "$@"
