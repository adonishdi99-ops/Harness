#!/usr/bin/env bash
# Kobi's video files on a GitHub release instead of Actions artifacts (14 Dec 2026).
#
# Why: Actions artifacts share the account's 0.5 GB monthly storage (counted in GB-hours, so deleting artifacts
# doesn't give it back until the billing month resets). When it filled on 13 Dec, every finished video was lost
# ("Artifact storage quota has been hit"). Release files are outside that storage: GitHub sets no total-size or
# bandwidth limit on a release, only < 2 GiB per file and 1000 files per release.
#
# One release, tag "kobi-media" (pre-release, never "latest"). Each file is named <vid>__<file>, e.g.
# vid_0076__video.mp4. Files older than KEEP_DAYS are deleted on every save, so the release stays small.
#
#   bash scripts/media-release.sh save                 # upload this run's runs/vid_*/{video.mp4,voice.wav,voice.json,thumb.jpg}
#   bash scripts/media-release.sh get vid_0076 /tmp/art # → /tmp/art/media/vid_0076/video.mp4 (whatever exists)
#
# Needs GH_TOKEN with contents: write (save) or read (get), and GITHUB_REPOSITORY.
set -euo pipefail
TAG=${MEDIA_TAG:-kobi-media}
KEEP_DAYS=${KEEP_DAYS:-30}
FILES=(video.mp4 voice.wav voice.json thumb.jpg)
REPO=${GITHUB_REPOSITORY:?GITHUB_REPOSITORY is not set}

ensure_release() {
  gh release view "$TAG" -R "$REPO" >/dev/null 2>&1 && return 0
  gh release create "$TAG" -R "$REPO" --title "Kobi media (automatic)" --prerelease --latest=false \
    --notes "Kobi's rendered videos and voice files, kept ${KEEP_DAYS} days. Written by the kobi and kobi-edit workflows; read by publish. Not a software release." >/dev/null
}

case "${1:-}" in
  save)
    shopt -s nullglob
    up=$(mktemp -d); n=0
    for dir in runs/vid_*/; do
      id=$(basename "$dir"); [[ "$id" =~ ^vid_[0-9]+$ ]] || continue
      for f in "${FILES[@]}"; do
        [ -f "$dir$f" ] || continue
        cp "$dir$f" "$up/${id}__${f}"; n=$((n + 1))
      done
    done
    if [ "$n" -eq 0 ]; then echo "media: nothing to save"; exit 0; fi
    ensure_release
    gh release upload "$TAG" -R "$REPO" --clobber "$up"/*
    echo "media: saved $n file(s) to release $TAG: $(cd "$up" && ls | tr '\n' ' ')"
    # tidy: drop files older than KEEP_DAYS (a failed delete only leaves an old file behind)
    cutoff=$(date -u -d "-${KEEP_DAYS} days" +%FT%TZ)
    rid=$(gh api "repos/$REPO/releases/tags/$TAG" --jq .id)
    for aid in $(gh api --paginate "repos/$REPO/releases/$rid/assets?per_page=100" --jq ".[] | select(.created_at < \"$cutoff\") | .id"); do
      gh api -X DELETE "repos/$REPO/releases/assets/$aid" >/dev/null 2>&1 || echo "media: couldn't delete old file $aid"
    done
    ;;
  get)
    id=${2:?usage: get vid_0076 DEST}; dest=${3:?usage: get vid_0076 DEST}
    [[ "$id" =~ ^vid_[0-9]+$ ]] || { echo "media: bad id $id"; exit 1; }
    mkdir -p "$dest/media/$id"
    tmp=$(mktemp -d)
    if gh release download "$TAG" -R "$REPO" -p "${id}__*" -D "$tmp" --clobber >/dev/null 2>&1; then
      for f in "$tmp"/"${id}__"*; do [ -f "$f" ] && mv "$f" "$dest/media/$id/${f##*/${id}__}"; done
    fi
    if [ -f "$dest/media/$id/video.mp4" ] || [ -f "$dest/media/$id/voice.wav" ]; then
      echo "media: $id from release $TAG: $(ls "$dest/media/$id" | tr '\n' ' ')"
    else
      echo "media: $id not on release $TAG"
    fi
    ;;
  *) echo "usage: media-release.sh save | get vid_0076 DEST"; exit 2 ;;
esac
