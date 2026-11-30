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
    var cfg = Object.assign({ step: 0.05, min: 0.25, max: 4, showLabel: true, position: 'top' }, window.__playbackSpeedStepConfig || {});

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
