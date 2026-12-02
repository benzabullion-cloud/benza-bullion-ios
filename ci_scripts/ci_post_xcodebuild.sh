#!/bin/sh
set -eu
[ "${CI_XCODEBUILD_ACTION:-}" = archive ] || exit 0
root="${CI_PRIMARY_REPOSITORY_PATH:-$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)}"
set -- "${CI_ARCHIVE_PATH:?Missing Xcode Cloud archive path}"/Products/Applications/*.app
if [ "$#" -ne 1 ] || [ ! -d "$1" ]; then
    printf '%s\n' 'error: Expected exactly one application in the Xcode Cloud archive' >&2
    exit 1
fi
python3 "$root/scripts/configure-app-backend.py" --verify "$1/public/index.html"
