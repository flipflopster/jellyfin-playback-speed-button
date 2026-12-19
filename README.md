# Playback Speed Step for Jellyfin

A Jellyfin **12.0** plugin that adds two buttons to the video player. They change the playback
speed in small steps (**−0.05 / +0.05** by default), and the current speed is shown between them.
Click the speed readout to go back to 1×.

By default the buttons sit in the top-right corner of the player, in place of the SyncPlay and Cast
buttons (those stay available everywhere else in Jellyfin). They can also go in the bottom control bar.

```
 ←  Show - S1:E3 - Episode title                         [ − ]  1.05×  [ + ]
```

## Install

1. In Jellyfin go to **Dashboard → Plugins → Repositories** (in some versions it's the **⚙ / Manage repositories** button on the Plugins page) and add:

   ```
   https://raw.githubusercontent.com/flipflopster/jellyfin-playback-speed-button/main/manifest.json
   ```

2. Open the **Catalog**, find **Playback Speed Step** and install it.
3. Restart Jellyfin, then reload the web UI / restart your apps.

Settings (button position, step size, slowest and fastest speed, show/hide the speed readout) are under
**Dashboard → Plugins → Playback Speed Step**.

## Where it works

The plugin adds a script to the web UI that the server hands out, so it appears in every client that
uses that UI:

| Client | Works? | Notes |
| --- | --- | --- |
| Browser (web client) | ✅ | HTML5 player |
| Jellyfin Media Player / Jellyfin Desktop | ✅ | mpv player |
| Jellium | ✅ | mpv player |
| Jellyfin Android app, **Web player** | ✅ | Settings → Client settings → Video player type → *Web player* |
| Jellyfin Android app, Integrated (ExoPlayer) / External player | ❌ | Native player UI |
| Android TV, Swiftfin, Findroid and other native apps | ❌ | Native UI |

Speed changes go through jellyfin-web's own `playbackManager`, so the built-in speed menu and the
buttons always agree, and the chosen speed is remembered for the rest of the session like the
built-in menu does.

## Audio quality at other speeds

At any speed other than 1×, players keep voices at normal pitch by time-stretching the audio. The
usual methods (Chromium's in browsers, mpv's scaletempo2 in the desktop apps; they're the same
algorithm) can warble or briefly sound like a record slowing down.

* **Web player** (browsers, the Android app's web player): the plugin plays the video faster without
  the browser's pitch correction and shifts the pitch back with
  [Signalsmith Stretch](https://signalsmith-audio.co.uk/code/stretch/) (MIT) in an AudioWorklet. It adds
  about 70 ms of audio delay while active, and is bypassed at exactly 1×. Not used on iPhone/iPad.
  Turn it off with **Better audio at other speeds in the web player** in the plugin settings.
* **Jellyfin Media Player** (mpv): add this to `mpv.conf` (Windows: `%LOCALAPPDATA%\JellyfinMediaPlayer\mpv.conf`)
  to use Rubber Band's high-quality engine whenever the speed isn't 1×:

  ```ini
  [playback-speed-rubberband]
  profile-cond=speed ~= 1
  profile-restore=copy
  af-add=@pssrb:rubberband=engine=finer
  ```

## How it works

* `Web/ScriptInjectionMiddleware.cs` (added through an ASP.NET `IStartupFilter`) inserts
  `<script src="../PlaybackSpeedStep/ClientScript">` into jellyfin-web's `index.html` as it is served.
  Nothing on disk is changed, so it works with read-only web folders such as Docker images and keeps
  working after server updates, without the File Transformation plugin.
* `GET /PlaybackSpeedStep/ClientScript` serves `Web/playbackSpeedStep.js` with the current settings.
* The script waits for the video player's control bar and adds the buttons to it.

## Build

```sh
./build.sh                                   # needs the .NET 10 SDK (or: docker run --rm -v "$PWD":/w -w /w mcr.microsoft.com/dotnet/sdk:10.0 bash build.sh)
./make-manifest.sh flipflopster jellyfin-playback-speed-button
```

`build.sh` compiles against small reference stubs of the three Jellyfin assemblies (`refstubs/`), which
mirror the exact Jellyfin 12.0 signatures the plugin uses, so it builds offline. To build against the
official packages instead, replace the three `<Reference>` items in the `.csproj` with:

```xml
<PackageReference Include="Jellyfin.Controller" Version="12.0.0" ExcludeAssets="runtime" />
<PackageReference Include="Jellyfin.Common" Version="12.0.0" ExcludeAssets="runtime" />
```

To release a new version: bump `version` in `build.sh`, run both scripts, commit `dist/` and
`manifest.json`. Jellyfin will offer the update.
