#!/usr/bin/env bash
# Writes manifest.json (a Jellyfin plugin repository) for dist/*.zip.
# Usage: ./make-manifest.sh <github-owner> <repo> [branch]
set -euo pipefail
cd "$(dirname "$0")"
owner="$1"; repo="$2"; branch="${3:-main}"
base="https://raw.githubusercontent.com/$owner/$repo/$branch"
python3 - "$base" "$owner" <<'PY'
import hashlib, json, pathlib, re, sys
base, owner = sys.argv[1], sys.argv[2]
changelogs = {
    "1.0.0.0": "-0.05 / +0.05 playback speed buttons and a speed readout (click to reset) in the video player.",
    "1.1.0.0": "Speed buttons now sit in the top right of the player, in place of SyncPlay and Cast (setting: Button position).",
    "1.2.0.0": "Web player: speeds other than 1x now keep voices at normal pitch with Signalsmith Stretch instead of the browser's built-in method, which could warble. Not used at 1x, on iPhone/iPad, or in mpv-based apps.",
}
versions = []
for z in sorted(pathlib.Path("dist").glob("playback-speed-step_*.zip"), reverse=True):
    ver = re.search(r"_(\d+\.\d+\.\d+\.\d+)\.zip$", z.name).group(1)
    versions.append({
        "version": ver,
        "changelog": changelogs.get(ver, ""),
        "targetAbi": "12.0.0.0",
        "sourceUrl": f"{base}/dist/{z.name}",
        "checksum": hashlib.md5(z.read_bytes()).hexdigest(),
        "timestamp": {"1.0.0.0": "2026-11-30T00:00:00Z", "1.1.0.0": "2026-11-30T19:00:00Z"}.get(ver, "2026-12-19T21:00:00Z"),
    })
manifest = [{
    "guid": "1626cd7d-62aa-42e2-9669-36e735614a52",
    "name": "Playback Speed Step",
    "description": "Adds slow-down and speed-up buttons to the video player that change playback speed in small steps (0.05 by default), with the current speed shown between them. Works in the web client, Jellyfin Media Player / Jellyfin Desktop, Jellium and the Android app's web player.",
    "overview": "Fine-grained playback speed buttons (±0.05)",
    "owner": owner,
    "category": "General",
    "versions": versions,
}]
pathlib.Path("manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
print(json.dumps(manifest, indent=2))
PY
