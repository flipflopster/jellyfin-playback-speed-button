/*
 * Playback Speed Step — client script.
 * Adds "slow down" / "speed up" buttons (and a speed readout that resets to 1x when clicked)
 * to the jellyfin-web video player: in the top-right of the player header, in place of the SyncPlay
 * and Cast buttons (default), or in the bottom control bar. Served by the Playback Speed Step server plugin.
 *
 * Speed changes go through jellyfin-web's own playbackManager, so they work with whichever
 * player is active: the HTML5 player (browsers, Android app) or the mpv players used by
 * Jellyfin Desktop / Jellyfin Media Player and Jellium. Like the built-in speed menu, the chosen
 * speed is remembered for the rest of the session.
 */
(function () {
    'use strict';

    if (window.__playbackSpeedStepLoaded) {
        return;
    }
    window.__playbackSpeedStepLoaded = true;

    var TAG = '[PlaybackSpeedStep]';
    var GROUP_CLASS = 'pssGroup';
    var cfg = Object.assign({ step: 0.05, min: 0.25, max: 4, showLabel: true, position: 'top', hqAudio: true }, window.__playbackSpeedStepConfig || {});
    var SCRIPT_SRC = (document.currentScript && document.currentScript.src) || '';
    var VERSION = (SCRIPT_SRC.match(/[?&]v=([^&]+)/) || [])[1] || '1';

    // ---------------------------------------------------------------------------------------------
    // Better audio at other speeds in the HTML5 player (browsers, the Android app's web player).
    // To keep voices at normal pitch, browsers use a simple time-domain stretcher (in Chromium it's
    // the WSOLA algorithm mpv's scaletempo2 was ported from), which can warble or briefly sound like a
    // record slowing down. Instead, the video plays faster *without* pitch correction and Signalsmith
    // Stretch (MIT, WASM in an AudioWorklet) shifts the pitch back down. At exactly 1x it's bypassed.
    // mpv-based players (Jellyfin Media Player, Jellium) have no <video> element and aren't affected.
    // ---------------------------------------------------------------------------------------------
    var hq = { ctx: null, lib: null, libFailed: false, elements: typeof WeakMap === 'function' ? new WeakMap() : null };

    function isNormalRate(rate) {
        return Math.abs(rate - 1) < 1e-6;
    }

    function hqAllowed(video) {
        if (!cfg.hqAudio || hq.libFailed || !hq.elements || !SCRIPT_SRC) {
            return false;
        }
        if (!(window.AudioContext && window.AudioWorkletNode && window.URL)) {
            return false;
        }
        var ua = navigator.userAgent || '';
        // WebKit (iPhone/iPad/Safari) breaks playbackRate once an element is routed through Web Audio.
        if (/iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
            return false;
        }
        if (/^((?!chrome|chromium|crios|android|edg|firefox|fxios).)*safari/i.test(ua)) {
            return false;
        }
        // Web Audio only gets silence from cross-origin media, so only same-origin or MSE (blob:) sources.
        var src = video.currentSrc || video.src || '';
        if (!src) {
            return false;
        }
        if (src.indexOf('blob:') === 0) {
            return true;
        }
        try {
            return new URL(src, location.href).origin === location.origin;
        } catch (e) {
            return false;
        }
    }

    function loadStretchLibrary() {
        if (!hq.lib) {
            hq.lib = new Promise(function (resolve, reject) {
                if (typeof window.SignalsmithStretch === 'function') {
                    resolve(window.SignalsmithStretch);
                    return;
                }
                var script = document.createElement('script');
                script.src = new URL('stretch.js?v=' + encodeURIComponent(VERSION), SCRIPT_SRC).href;
                script.onload = function () {
                    if (typeof window.SignalsmithStretch === 'function') {
                        resolve(window.SignalsmithStretch);
                    } else {
                        reject(new Error('stretch library did not load'));
                    }
                };
                script.onerror = function () {
                    reject(new Error('stretch library failed to download'));
                };
                (document.head || document.documentElement).appendChild(script);
            });
        }
        return hq.lib;
    }

    function audioContext() {
        if (!hq.ctx) {
            hq.ctx = new AudioContext();
            // Browsers suspend the context in some situations (e.g. the app goes to the background);
            // while suspended, a routed video would be silent, so resume at the next chance.
            var resume = function () {
                if (hq.ctx && hq.ctx.state === 'suspended') {
                    hq.ctx.resume().catch(function () {});
                }
            };
            document.addEventListener('visibilitychange', resume);
            document.addEventListener('pointerdown', resume, true);
            document.addEventListener('keydown', resume, true);
        }
        return hq.ctx;
    }

    function setPreservesPitch(video, on) {
        try { video.preservesPitch = on; } catch (e) { /* not supported */ }
        try { video.mozPreservesPitch = on; } catch (e) { /* not supported */ }
        try { video.webkitPreservesPitch = on; } catch (e) { /* not supported */ }
    }

    async function routeElement(video) {
        var ctx = audioContext();
        if (ctx.state !== 'running') {
            try {
                await ctx.resume();
            } catch (e) {
                /* ignored */
            }
        }
        if (ctx.state !== 'running') {
            // No user interaction yet: routing now would silence the video, so keep the browser's stretcher.
            return null;
        }
        var Stretch = await loadStretchLibrary();
        var node = await Stretch(ctx, {
            numberOfInputs: 1,
            numberOfOutputs: 1,
            outputChannelCount: [2],
            channelCount: 2,
            channelCountMode: 'explicit',
            channelInterpretation: 'speakers'
        });
        // The node delays audio by its block length. 70 ms (default 120 ms) keeps lip-sync comfortably
        // within what viewers notice, while still handling bass well.
        try {
            await node.configure({ blockMs: 70 });
        } catch (e) {
            /* keep the library default */
        }
        node.start();
        // Only now take over the element's audio (once routed, it can't be undone for this element).
        var source = ctx.createMediaElementSource(video);
        source.connect(ctx.destination);
        return { source: source, node: node, active: false };
    }

    function bypass(state) {
        if (state && state.active) {
            state.source.disconnect();
            state.node.disconnect();
            state.source.connect(hq.ctx.destination);
            state.active = false;
        }
    }

    function updateAudio(video) {
        if (!video || !hq.elements) {
            return;
        }
        var entry = hq.elements.get(video);
        if (isNormalRate(video.playbackRate)) {
            setPreservesPitch(video, true);
            if (entry) {
                entry.then(bypass);
            }
            return;
        }
        if (!entry) {
            if (!hqAllowed(video)) {
                return;
            }
            entry = routeElement(video).catch(function (e) {
                console.warn(TAG, 'high-quality audio unavailable, using the browser\'s own:', e);
                hq.libFailed = true;
                return null;
            });
            hq.elements.set(video, entry);
            entry.then(function (state) {
                if (!state) {
                    hq.elements.delete(video);
                }
            });
        }
        entry.then(function (state) {
            var rate = video.playbackRate;
            if (!state || isNormalRate(rate)) {
                return;
            }
            state.node.schedule({ semitones: -12 * Math.log2(rate) });
            if (!state.active) {
                state.source.disconnect();
                state.source.connect(state.node);
                state.node.connect(hq.ctx.destination);
                state.active = true;
            }
            setPreservesPitch(video, false);
        });
    }

    // 'ratechange' doesn't bubble, so listen in the capture phase. This also catches speed changes
    // from the built-in speed menu and the speed jellyfin-web restores for the next episode.
    document.addEventListener('ratechange', function (e) {
        if (e.target && e.target.tagName === 'VIDEO') {
            updateAudio(e.target);
        }
    }, true);

    // ---------------------------------------------------------------------------------------------
    // Locate jellyfin-web's playbackManager. It isn't exposed as a global, so look it up in the
    // webpack module registry by a string unique to its module ('playbackRateSpeed').
    // ---------------------------------------------------------------------------------------------
    var playbackManager = null;
    var lastSearch = 0;

    function isPlaybackManager(value) {
        return !!value && typeof value === 'object'
            && typeof value.setPlaybackRate === 'function'
            && typeof value.getPlaybackRate === 'function'
            && typeof value.getCurrentPlayer === 'function';
    }

    function getWebpackRequire(key) {
        var req = null;
        try {
            window[key].push([['playbackSpeedStep_' + Date.now() + '_' + Math.random()], {}, function (r) {
                req = r;
            }]);
        } catch (e) {
            return null;
        }
        return req;
    }

    function findPlaybackManager() {
        if (playbackManager) {
            return playbackManager;
        }
        var now = Date.now();
        if (now - lastSearch < 5000) {
            return null;
        }
        lastSearch = now;

        var keys = Object.keys(window).filter(function (k) {
            return k.indexOf('webpackChunk') === 0 && Array.isArray(window[k]);
        });

        for (var i = 0; i < keys.length; i++) {
            var req = getWebpackRequire(keys[i]);
            if (!req || !req.m) {
                continue;
            }
            var ids = Object.keys(req.m);
            for (var j = 0; j < ids.length; j++) {
                var source;
                try {
                    source = Function.prototype.toString.call(req.m[ids[j]]);
                } catch (e) {
                    continue;
                }
                if (source.indexOf('playbackRateSpeed') === -1 || source.indexOf('getCurrentPlayer') === -1) {
                    continue;
                }
                var moduleExports;
                try {
                    moduleExports = req(ids[j]);
                } catch (e) {
                    continue;
                }
                if (isPlaybackManager(moduleExports)) {
                    playbackManager = moduleExports;
                    return playbackManager;
                }
                var names = moduleExports ? Object.keys(moduleExports) : [];
                for (var n = 0; n < names.length; n++) {
                    var candidate;
                    try {
                        candidate = moduleExports[names[n]];
                    } catch (e) {
                        continue;
                    }
                    if (isPlaybackManager(candidate)) {
                        playbackManager = candidate;
                        return playbackManager;
                    }
                }
            }
        }

        console.warn(TAG, 'playbackManager not found; falling back to the <video> element');
        return null;
    }

    // ---------------------------------------------------------------------------------------------
    // Reading / changing the speed
    // ---------------------------------------------------------------------------------------------
    function videoElement() {
        return document.querySelector('.videoPlayerContainer video') || document.querySelector('video.htmlvideoplayer');
    }

    function currentPlayer(pm) {
        try {
            return pm.getCurrentPlayer();
        } catch (e) {
            return null;
        }
    }

    function getRate() {
        var pm = findPlaybackManager();
        if (pm) {
            try {
                var fromManager = parseFloat(pm.getPlaybackRate(currentPlayer(pm)));
                if (isFinite(fromManager) && fromManager > 0) {
                    return fromManager;
                }
            } catch (e) {
                // fall through
            }
        }
        var video = videoElement();
        if (video && video.playbackRate > 0) {
            return video.playbackRate;
        }
        var stored = parseFloat(sessionStorage.getItem('playbackRateSpeed'));
        return isFinite(stored) && stored > 0 ? stored : 1;
    }

    function normalize(rate) {
        var rounded = Math.round(rate * 1000) / 1000;
        return Math.min(cfg.max, Math.max(cfg.min, rounded));
    }

    function setRate(rate) {
        rate = normalize(rate);
        var pm = findPlaybackManager();
        var done = false;
        if (pm) {
            try {
                pm.setPlaybackRate(rate, currentPlayer(pm));
                done = true;
            } catch (e) {
                console.warn(TAG, 'playbackManager.setPlaybackRate failed', e);
            }
        }
        if (!done) {
            var video = videoElement();
            if (video) {
                video.playbackRate = rate;
                try {
                    sessionStorage.setItem('playbackRateSpeed', String(rate));
                } catch (e) {
                    // ignore
                }
            }
        }
        refreshLabels(rate);
    }

    function changeBy(direction) {
        setRate(getRate() + direction * cfg.step);
    }

    function playerSupportsRate() {
        var pm = playbackManager;
        if (!pm) {
            return true;
        }
        var player = currentPlayer(pm);
        if (!player) {
            return true;
        }
        return typeof player.setPlaybackRate === 'function';
    }

    // ---------------------------------------------------------------------------------------------
    // UI
    // ---------------------------------------------------------------------------------------------
    function formatRate(rate) {
        return rate.toFixed(2) + '×';
    }

    function formatStep(step) {
        return String(Math.round(step * 1000) / 1000);
    }

    // The header sits outside the player view, so taps there don't reset the player's
    // "hide controls" timer on touch screens. Two small synthetic mouse moves do.
    var nudge = 0;
    function keepControlsVisible() {
        for (var i = 0; i < 2; i++) {
            nudge = (nudge + 1) % 2;
            try {
                document.dispatchEvent(new PointerEvent('pointermove', {
                    pointerType: 'mouse',
                    clientX: nudge ? 40 : 1,
                    clientY: nudge ? 40 : 1,
                    bubbles: true
                }));
            } catch (e) {
                return;
            }
        }
    }

    function makeIconButton(icon, title, inHeader, onClick) {
        var button = document.createElement('button');
        button.type = 'button';
        button.className = 'paper-icon-button-light autoSize pssButton';
        button.title = title;
        button.setAttribute('aria-label', title);
        var span = document.createElement('span');
        span.className = (inHeader ? '' : 'xlargePaperIconButton ') + 'material-icons ' + icon;
        span.setAttribute('aria-hidden', 'true');
        button.appendChild(span);
        button.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            onClick();
            if (inHeader) {
                keepControlsVisible();
            }
        });
        return button;
    }

    function buildGroup(inHeader) {
        var group = document.createElement('div');
        group.className = GROUP_CLASS + (inHeader ? ' pssInHeader' : ' pssInBar');
        group.setAttribute('dir', 'ltr');

        var step = formatStep(cfg.step);
        group.appendChild(makeIconButton('remove', 'Slow down (−' + step + ')', inHeader, function () {
            changeBy(-1);
        }));

        var label = document.createElement('button');
        label.type = 'button';
        label.className = 'pssLabel' + (cfg.showLabel ? '' : ' hide');
        label.title = 'Playback speed – click to reset to 1×';
        label.setAttribute('aria-label', 'Playback speed. Click to reset to normal speed');
        label.textContent = formatRate(getRate());
        label.addEventListener('click', function (e) {
            e.preventDefault();
            e.stopPropagation();
            setRate(1);
            if (inHeader) {
                keepControlsVisible();
            }
        });
        group.appendChild(label);

        group.appendChild(makeIconButton('add', 'Speed up (+' + step + ')', inHeader, function () {
            changeBy(1);
        }));

        return group;
    }

    function refreshLabels(rate) {
        var groups = document.querySelectorAll('.' + GROUP_CLASS);
        if (!groups.length) {
            return;
        }
        var value = typeof rate === 'number' ? rate : getRate();
        var supported = playerSupportsRate();
        for (var i = 0; i < groups.length; i++) {
            groups[i].classList.toggle('hide', !supported);
            var label = groups[i].querySelector('.pssLabel');
            if (label) {
                label.textContent = formatRate(value);
            }
        }
    }

    // Where the top-right buttons of the video player header live.
    //  * Classic layout: the app's shared header gets the 'osdHeader' class while a video plays;
    //    SyncPlay and Cast are .headerSyncButton / .headerCastButton inside .headerRight.
    //  * Modern layout: the video page renders its own header (.osdHeader) with a MUI toolbar
    //    (.videoOsd-appBar) whose last child holds the SyncPlay and Cast buttons.
    //  Both can be in the page at once (the classic one hidden), so only a rendered header counts.
    function isRendered(el) {
        return el.getClientRects().length > 0;
    }

    function findHeaderHost() {
        var toolbars = document.querySelectorAll('.osdHeader .videoOsd-appBar');
        for (var i = 0; i < toolbars.length; i++) {
            if (isRendered(toolbars[i]) && toolbars[i].lastElementChild) {
                return { host: toolbars[i].lastElementChild, modern: true };
            }
        }
        var headers = document.querySelectorAll('.skinHeader.osdHeader');
        for (var j = 0; j < headers.length; j++) {
            var classic = headers[j].querySelector('.headerRight');
            if (classic && isRendered(headers[j])) {
                return { host: classic, modern: false };
            }
        }
        return null;
    }

    function ensureButtons() {
        var inHeader = false;
        if (cfg.position !== 'bar') {
            var found = findHeaderHost();
            if (found) {
                if (!found.host.querySelector('.' + GROUP_CLASS)) {
                    if (found.modern) {
                        found.host.classList.add('pssHeaderHost');
                    }
                    found.host.insertBefore(buildGroup(true), found.host.firstChild);
                }
                inHeader = true;
            }
        }

        var rows = document.querySelectorAll('.videoOsdBottom .buttons');
        for (var i = 0; i < rows.length; i++) {
            var row = rows[i];
            var existing = row.querySelector('.' + GROUP_CLASS);
            if (inHeader) {
                if (existing) {
                    existing.parentNode.removeChild(existing);
                }
                continue;
            }
            if (existing) {
                continue;
            }
            var group = buildGroup(false);
            var anchor = row.querySelector('.osdTimeText');
            if (anchor && anchor.parentNode === row) {
                row.insertBefore(group, anchor);
            } else {
                row.appendChild(group);
            }
        }
    }

    function addStyles() {
        var rules = [
            '.pssGroup{display:inline-flex;align-items:center;flex-shrink:0;}',
            '.pssGroup.hide{display:none!important;}',
            '.pssGroup .pssLabel{background:transparent;border:0;color:inherit;font:inherit;font-size:.95em;',
            'font-variant-numeric:tabular-nums;min-width:3.4em;padding:.3em .1em;cursor:pointer;text-align:center;',
            'user-select:none;-webkit-tap-highlight-color:transparent;}',
            '.pssGroup .pssLabel.hide{display:none!important;}',
            // header placement: only shown while a video plays, in place of SyncPlay and Cast
            '.skinHeader:not(.osdHeader) .pssGroup{display:none!important;}',
            '.pssGroup.pssInHeader{color:inherit;margin:0 .25em;}',
            '.pssGroup.pssInHeader .pssButton{color:inherit;}',
            '.pssGroup.pssInHeader .pssLabel{font-size:1.05em;}'
        ];
        if (cfg.position !== 'bar') {
            rules.push(
                '.skinHeader.osdHeader .headerSyncButton,.skinHeader.osdHeader .headerCastButton{display:none!important;}',
                '.skinHeader.osdHeader .pssHeaderHost>:not(.pssGroup){display:none!important;}'
            );
        }
        var style = document.createElement('style');
        style.setAttribute('data-plugin', 'PlaybackSpeedStep');
        style.textContent = rules.join('');
        (document.head || document.documentElement).appendChild(style);
    }

    function start() {
        addStyles();

        var pending = false;
        var observer = new MutationObserver(function () {
            if (pending) {
                return;
            }
            pending = true;
            setTimeout(function () {
                pending = false;
                ensureButtons();
            }, 100);
        });
        observer.observe(document.documentElement, { childList: true, subtree: true });
        ensureButtons();

        // Keep the readout in sync with changes made elsewhere (speed menu, mpv, remote control).
        setInterval(function () {
            if (document.querySelector('.' + GROUP_CLASS)) {
                refreshLabels();
            }
        }, 1000);

        console.info(TAG, 'loaded', cfg);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }
}());
