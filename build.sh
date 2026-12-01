#!/usr/bin/env bash
# Builds the plugin and packages release/PlaybackSpeedStep_<version>/ plus a zip.
set -euo pipefail
cd "$(dirname "$0")"
export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1

version="1.1.0.0"
changelog="Speed buttons now sit in the top right of the player, in place of SyncPlay and Cast (setting: Button position)."

bash refstubs/build-stubs.sh
dotnet build src/Jellyfin.Plugin.PlaybackSpeedStep -c Release -nologo -p:AssemblyVersion="$version" -p:FileVersion="$version"

out="release/PlaybackSpeedStep_$version"
mkdir -p "$out"
cp src/Jellyfin.Plugin.PlaybackSpeedStep/bin/Release/net10.0/Jellyfin.Plugin.PlaybackSpeedStep.dll "$out/"
if [ ! -f "$out/meta.json" ]; then
  cat > "$out/meta.json" <<EOF
{
  "category": "General",
  "changelog": "$changelog",
  "description": "Adds slow-down and speed-up buttons to the video player that change playback speed in small steps (0.05 by default).",
  "guid": "1626cd7d-62aa-42e2-9669-36e735614a52",
  "name": "Playback Speed Step",
  "overview": "Fine-grained playback speed buttons (±0.05)",
  "owner": "flipflopster",
  "targetAbi": "12.0.0.0",
  "timestamp": "2026-11-30T00:00:00.0000000Z",
  "version": "$version",
  "status": "Active",
  "autoUpdate": false,
  "assemblies": [ "Jellyfin.Plugin.PlaybackSpeedStep.dll" ]
}
EOF
fi
mkdir -p dist
rm -f "dist/playback-speed-step_$version.zip"
(cd "$out" && python3 -c "import sys,zipfile; z=zipfile.ZipFile(sys.argv[1],'w',zipfile.ZIP_DEFLATED); [z.write(f) for f in sys.argv[2:]]" "../../dist/playback-speed-step_$version.zip" Jellyfin.Plugin.PlaybackSpeedStep.dll meta.json)
echo "Built $out and dist/playback-speed-step_$version.zip (run ./make-manifest.sh <owner> <repo> next)"
