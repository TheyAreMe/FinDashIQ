function switchTopTab(tabKey, options = {}) {
    state.activeTopTab = tabKey;

    document.querySelectorAll('.top-nav-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.topTab === tabKey);
    });

    document.querySelectorAll('.top-view-pane').forEach(pane => {
        pane.classList.toggle('active', pane.id === `topView-${tabKey}`);
    });

    if (tabKey === 'terminal') {
        ensureApexChartsLoaded(); // Preload charts in background

        // Parse current input tickers or fallback to active ticker / default
        const inputVal = document.getElementById('tickerInput')?.value.trim();
        let inputTickers = inputVal ? inputVal.split(',').map(t => normalizeTicker(t.trim().toUpperCase())).filter(Boolean) : [];
        if (inputTickers.length === 0) {
            inputTickers = [state.activeTicker || 'AAPL'];
            const inputEl = document.getElementById('tickerInput');
            if (inputEl) inputEl.value = inputTickers.join(', ');
        }

        if (!state.activeTicker || !inputTickers.includes(state.activeTicker)) {
            state.activeTicker = inputTickers[0];
        }

        // Render stock selector tabs immediately so active tab is visible right away
        renderStockSelector(inputTickers);

        if (!state.stocksData[state.activeTicker] && state.watchlistData && state.watchlistData[state.activeTicker] && !state.watchlistData[state.activeTicker].error) {
            state.stocksData[state.activeTicker] = { ...state.watchlistData[state.activeTicker] };
        }

        const currentStock = state.stocksData[state.activeTicker];
        const hasCandles = typeof hasValidCandleTimeseries === 'function'
            ? hasValidCandleTimeseries(currentStock, state.currentPeriod)
            : Boolean(currentStock && !currentStock.error && currentStock.timeseries && currentStock.timeseries.length > 0);
        const hasFullAI = Boolean(currentStock && currentStock.aiAnalysis && currentStock.isFastHydration !== true);

        if (currentStock && currentStock.profile && !currentStock.error) {
            renderActiveStock();
        }

        if (!options.skipAutoAnalyze && (!hasCandles || !hasFullAI)) {
            const alreadyFetchingActive = (typeof _analyzingTickersSet !== 'undefined')
                ? (_isAnalyzing && _analyzingTickersSet.has(state.activeTicker) && _analyzingPeriod === state.currentPeriod)
                : _isAnalyzing;
            if (!alreadyFetchingActive) {
                handleAnalyze({ forceRefresh: false, cancelInFlight: Boolean(_isAnalyzing) });
            }
        }

        setTimeout(() => {
            window.dispatchEvent(new Event('resize'));
        }, 60);
    } else if (tabKey === 'watchlist') {
        renderWatchlist();
        loadMacroPulseRibbon(false);
    } else if (tabKey === 'scanner') {
        if (state.scannerResults && state.scannerResults.opportunities && state.scannerResults.opportunities.length > 0) {
            const searchInput = document.getElementById('scannerSearchQuery');
            if (searchInput && searchInput.value.trim()) {
                handleScannerSearchFilter(searchInput.value);
            } else {
                renderScannerResults(state.scannerResults.opportunities);
            }
            updateScannerTimingDisplay(state.scannerResults);
            syncScannerAdminControls(state.scannerResults);

            // Always check for background updates when opening tab if due or stale (>30s)
            const nowSec = Date.now() / 1000;
            const nextEpoch = state.scannerResults.nextScanEpoch || 0;
            const lastEpoch = state.scannerResults.timestamp_epoch || 0;
            if (nowSec >= nextEpoch || (nowSec - lastEpoch) > 30) {
                silentRefreshScannerCache();
            }
        } else {
            initScanner();
        }
    } else if (tabKey === 'backtest') {
        ensureApexChartsLoaded();
        renderPaperTrades();
        loadPaperTrades();
        initBacktestStudio();
        setTimeout(() => {
            window.dispatchEvent(new Event('resize'));
        }, 60);
    } else if (tabKey === 'notifications') {
        populateAlertTickerOptions();
        renderAlerts();
        if (typeof loadAlertHistory === 'function') {
            loadAlertHistory();
        }
    }

    if (typeof refreshIcons === 'function') {
        refreshIcons(document.getElementById(`topView-${tabKey}`) || document.body);
    }
}

// =============================================================
// WATCHLIST RECOMMENDATION HUB ENGINE (3-STAGE PROGRESSIVE HYDRATION)
// =============================================================

function saveWatchlistLocalCache(data) {
    try {
        localStorage.setItem('findashiq_watchlist_cache', JSON.stringify({
            timestamp: Date.now(),
            data: data
        }));
    } catch (e) { }
}

function loadWatchlistLocalCache() {
    try {
        const raw = localStorage.getItem('findashiq_watchlist_cache');
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed?.data || null;
    } catch (e) {
        return null;
    }
}

function saveWatchlistTickersLocal(tickers) {
    try {
        if (Array.isArray(tickers) && tickers.length > 0) {
            localStorage.setItem('findashiq_watchlist_tickers', JSON.stringify(tickers));
        }
    } catch (e) { }
}

function loadWatchlistTickersLocal() {
    try {
        const raw = localStorage.getItem('findashiq_watchlist_tickers');
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) && parsed.length > 0 ? parsed.map(t => normalizeTicker(t)) : null;
    } catch (e) {
        return null;
    }
}

function setWatchlistSyncStatus(status, text) {
    const el = document.getElementById('watchlistSyncStatusText');
    const dot = document.getElementById('watchlistSyncDot');
    const badge = document.getElementById('watchlistSyncBadge');
    if (!el) return;

    el.textContent = text;
    if (badge) {
        badge.className = `sync-status-badge ${status}`;
    }
    if (dot) {
        dot.className = `sync-status-dot ${status}`;
    }
}

async function initWatchlist() {
    // Stage 0: Instant 0ms Local Cache Hydration
    if (!state.watchlistData || Object.keys(state.watchlistData).length === 0) {
        const cached = loadWatchlistLocalCache();
        if (cached && Object.keys(cached).length > 0) {
            state.watchlistData = cached;
        }
    }

    if (state.watchlistData && Object.keys(state.watchlistData).length > 0) {
        renderWatchlist();
        setWatchlistSyncStatus('syncing', 'Restored from cache • Syncing live...');
    } else {
        const grid = document.getElementById('watchlistCardsGrid');
        if (grid) {
            grid.innerHTML = `
                <div class="glass-card" style="grid-column: 1 / -1; padding: 40px; text-align: center; color: var(--text-muted);">
                    <div class="spinner" style="margin: 0 auto 16px auto;"></div>
                    <div style="font-weight: 600; font-size: 0.95rem; color: var(--text-primary);">Loading Watchlist Recommendations...</div>
                    <div style="font-size: 0.8rem; margin-top: 4px; color: var(--text-secondary);">Initializing user assets, technical indicators, and AI synthesis...</div>
                </div>
            `;
        }
    }

    const watchlistTags = document.getElementById('watchlistTagsList');
    if (watchlistTags) watchlistTags.innerHTML = '';

    try {
        const res = await fetch('/api/watchlist');
        if (res.ok) {
            const data = await res.json();
            if (data.tickers && data.tickers.length > 0) {
                state.watchlistTickers = data.tickers;
                saveWatchlistTickersLocal(data.tickers);
            }
        }
    } catch (e) {
        state.watchlistTickers = loadWatchlistTickersLocal() || state.watchlistTickers || ["NVDA", "MSFT", "IFX.DE", "TSM", "SPCX", "EXXT.DE", "XDWT.DE", "NEL.OL"];
    }

    renderWatchlistTags();
    renderWatchlist();
    loadMacroPulseRibbon(false);
    await fetchWatchlistAnalysis();
}

async function saveWatchlistServer() {
    saveWatchlistTickersLocal(state.watchlistTickers);
    if (state.isDemoMode || !state.user) return;
    try {
        await fetch('/api/watchlist', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tickers: state.watchlistTickers })
        });
    } catch (e) {
        console.error('Failed to save watchlist to server:', e);
    }
}

async function fetchWatchlistAnalysis(forceRefresh = false) {
    const errorAlert = document.getElementById('errorAlert');
    if (errorAlert) errorAlert.style.display = 'none';

    setWatchlistSyncStatus('syncing', 'Syncing live quotes...');

    try {
        // =========================================================
        // STAGE 1: Fast-Path Hydration (Quotes, Sparklines, Stance in <100ms)
        // =========================================================
        const fastResponse = await fetch('/api/analyze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                tickers: state.watchlistTickers,
                period: '1mo',
                interval: '1d',
                forceRefresh: forceRefresh,
                phase: 'fast'
            })
        });

        if (fastResponse.ok) {
            const fastData = await fastResponse.json();
            if (fastData && fastData.stocks) {
                // Merge fast-path data into state seamlessly without wiping existing timeseries / AI
                Object.keys(fastData.stocks).forEach(tk => {
                    const existing = state.watchlistData[tk] || {};
                    state.watchlistData[tk] = {
                        ...existing,
                        ...fastData.stocks[tk],
                        timeseries: (existing.timeseries && existing.timeseries.length > 0 && typeof existing.timeseries[0]?.open === 'number') ? existing.timeseries : (fastData.stocks[tk].timeseries || []),
                        aiAnalysis: (existing.aiAnalysis || fastData.stocks[tk].aiAnalysis)
                            ? { ...(existing.aiAnalysis || {}), ...(fastData.stocks[tk].aiAnalysis || {}) }
                            : null
                    };
                });

                saveWatchlistLocalCache(state.watchlistData);
                renderWatchlist();
            }
        }

        // =========================================================
        // STAGE 2: Full Background Hydration (Backtests, Oscillators, AI Synthesis)
        // =========================================================
        setWatchlistSyncStatus('syncing', 'Calculating full indicators & AI scenarios...');

        const aiCfg = (typeof getActiveAIRequestConfig === 'function')
            ? getActiveAIRequestConfig()
            : { provider: 'gemini', apiKey: state.aiSettings?.apiKey || '', model: state.aiSettings?.model || 'gemini-4-hydrogen' };

        const fullResponse = await fetch('/api/analyze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                tickers: state.watchlistTickers,
                period: '6mo',
                interval: '1d',
                forceRefresh: forceRefresh,
                phase: 'full',
                provider: aiCfg.provider,
                apiKey: aiCfg.apiKey,
                model: aiCfg.model
            })
        });

        if (fullResponse.ok) {
            const fullData = await fullResponse.json();
            if (fullData && fullData.stocks) {
                // Merge full-path data into state and clear fast-hydration flag
                Object.keys(fullData.stocks).forEach(tk => {
                    state.watchlistData[tk] = {
                        ...(state.watchlistData[tk] || {}),
                        ...fullData.stocks[tk],
                        isFastHydration: false
                    };
                });
                saveWatchlistLocalCache(state.watchlistData);
                renderWatchlist();
                evaluateAlertRules(state.watchlistData);
                setWatchlistSyncStatus('synced', 'Live & Synced (Just now)');
            }
        } else {
            Object.keys(state.watchlistData || {}).forEach(tk => {
                if (state.watchlistData[tk]) state.watchlistData[tk].isFastHydration = false;
            });
            renderWatchlist();
            setWatchlistSyncStatus('partial', 'Live Quotes Active (Full metrics cached)');
        }

    } catch (err) {
        console.warn('Watchlist progressive fetch notice:', err);
        // If we already have cached/fast data rendered, do NOT clear the cards!
        if (Object.keys(state.watchlistData).length > 0) {
            setWatchlistSyncStatus('offline', 'Offline • Showing Cached Data');
            renderWatchlist();
        } else {
            setWatchlistSyncStatus('error', 'Connection Error');
            const grid = document.getElementById('watchlistCardsGrid');
            if (grid) {
                grid.innerHTML = `
                    <div class="glass-card" style="grid-column: 1 / -1; padding: 30px; text-align: center; color: var(--accent-red);">
                        <div style="font-weight: 700; margin-bottom: 6px;">Unable to reach market data servers</div>
                        <div style="font-size: 0.8rem; color: var(--text-secondary);">Please verify your network connection and retry.</div>
                    </div>
                `;
            }
        }
    } finally {
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }
}

function setWatchlistViewMode(mode) {
    const cleanMode = (mode === 'table') ? 'table' : 'cards';
    state.watchlistViewMode = cleanMode;
    try {
        localStorage.setItem('findashiq_watchlist_view', cleanMode);
    } catch (e) { }

    // Persist to user profile if logged in
    if (state.user) {
        state.user.watchlistViewMode = cleanMode;
        try {
            fetch('/api/auth/update-profile', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ watchlistViewMode: cleanMode })
            }).catch(() => { });
        } catch (e) { }
    }

    renderWatchlist();
}

// =============================================================
// F3: COLLAPSIBLE MACRO PULSE & VIX REGIME RIBBON
// =============================================================

const MACRO_RIBBON_COLLAPSE_KEY = 'findashiq_macro_ribbon_collapsed';

function applyMacroPulseCollapseState(collapsed) {
    const ribbon = document.getElementById('macroPulseRibbon');
    const toggleBtn = document.getElementById('btnMacroPulseToggle');
    const toggleIcon = document.getElementById('macroPulseToggleIcon');
    if (ribbon) ribbon.classList.toggle('is-collapsed', Boolean(collapsed));
    if (toggleBtn) toggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    if (toggleIcon) toggleIcon.setAttribute('data-lucide', collapsed ? 'chevron-down' : 'chevron-up');
    if (typeof refreshIcons === 'function' && ribbon) refreshIcons(ribbon);
}

function toggleMacroPulseRibbon() {
    const ribbon = document.getElementById('macroPulseRibbon');
    const nextCollapsed = ribbon ? !ribbon.classList.contains('is-collapsed') : false;
    try {
        localStorage.setItem(MACRO_RIBBON_COLLAPSE_KEY, nextCollapsed ? '1' : '0');
    } catch (e) { }
    applyMacroPulseCollapseState(nextCollapsed);
}

function formatMacroPrice(price, unit) {
    if (price === null || price === undefined || Number.isNaN(Number(price))) return '--';
    const num = Number(price);
    if (unit === '%') return `${num.toFixed(2)}%`;
    if (unit === '$') {
        if (num >= 1000) return `$${num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
        return `$${num.toFixed(2)}`;
    }
    return num.toFixed(2);
}

function renderMacroPulseDemoHint() {
    const badge = document.getElementById('macroRegimeBadge');
    const itemsEl = document.getElementById('macroPulseItems');
    if (badge) {
        badge.className = 'macro-regime-badge regime-calm';
        badge.innerHTML = `<span class="macro-regime-dot"></span><span>Regime: Demo</span>`;
    }
    if (itemsEl) {
        itemsEl.innerHTML = `<span class="macro-pulse-demo-hint">Sign in to load live SPY, QQQ, VIX, 10Y, Gold &amp; BTC macro pulse.</span>`;
    }
}

let _macroPulseInFlight = null;
let _macroPulseRetryTimer = null;
let _macroPulseAutoRefreshTimer = null;

function _ensureMacroPulseAutoRefresh() {
    if (_macroPulseAutoRefreshTimer || typeof setInterval !== 'function') return;
    _macroPulseAutoRefreshTimer = setInterval(() => {
        if (typeof document !== 'undefined' && document.hidden) return;
        if (state.isDemoMode || !state.user) return;
        loadMacroPulseRibbon(false);
    }, 300000); // 5 minutes
}

async function loadMacroPulseRibbon(force = false) {
    const ribbon = document.getElementById('macroPulseRibbon');
    if (!ribbon) return;

    try {
        const savedCollapsed = localStorage.getItem(MACRO_RIBBON_COLLAPSE_KEY) === '1';
        applyMacroPulseCollapseState(savedCollapsed);
    } catch (e) { }

    if (state.isDemoMode || !state.user) {
        if (state.isDemoMode || (typeof window !== 'undefined' && !window.__INITIAL_AUTH__)) {
            renderMacroPulseDemoHint();
        }
        return;
    }

    _ensureMacroPulseAutoRefresh();

    if (!force && _macroPulseInFlight) {
        return _macroPulseInFlight;
    }

    const badge = document.getElementById('macroRegimeBadge');
    const itemsEl = document.getElementById('macroPulseItems');
    const refreshBtn = document.getElementById('btnMacroPulseRefresh');
    if (refreshBtn) refreshBtn.disabled = true;

    const reqPromise = (async () => {
        try {
            const url = force ? '/api/market/macro-pulse?refresh=1' : '/api/market/macro-pulse';
            const res = await fetch(url);
            if (res.status === 401) {
                renderMacroPulseDemoHint();
                return;
            }
            if (!res.ok) {
                throw new Error(`HTTP ${res.status}`);
            }
            const data = await res.json();
            if (!data || !data.success) {
                throw new Error('Invalid macro pulse response');
            }

            const regime = data.regime || { label: 'Neutral', level: 'calm', vix: null };
            const levelClass = regime.level === 'fear' ? 'regime-fear' : (regime.level === 'elevated' ? 'regime-elevated' : 'regime-calm');
            if (badge) {
                const vixSuffix = (regime.vix !== null && regime.vix !== undefined) ? ` (${Number(regime.vix).toFixed(2)})` : '';
                badge.className = `macro-regime-badge ${levelClass}`;
                badge.innerHTML = `<span class="macro-regime-dot"></span><span>Regime: ${escapeHtml(regime.label || 'Neutral')}${escapeHtml(vixSuffix)}</span>`;
            }

            if (itemsEl) {
                const items = Array.isArray(data.items) ? data.items : [];
                if (items.length === 0) {
                    itemsEl.innerHTML = `<span class="macro-pulse-loading">Macro data unavailable</span>`;
                } else {
                    itemsEl.innerHTML = items.map(item => {
                        const chg = (item.changePct !== null && item.changePct !== undefined && Number.isFinite(Number(item.changePct)))
                            ? Number(item.changePct)
                            : null;
                        const invert = Boolean(item.invertColor) || item.symbol === '^VIX';
                        let chgClass = 'flat';
                        if (chg !== null) {
                            const positiveGood = invert ? (chg <= 0) : (chg >= 0);
                            chgClass = positiveGood ? 'up' : 'down';
                        }
                        const chgText = chg === null ? '--' : `${chg >= 0 ? '+' : ''}${chg.toFixed(2)}%`;
                        const priceText = formatMacroPrice(item.price, item.unit);
                        const chgHint = invert && chg !== null
                            ? (chg > 0 ? ' (rising volatility)' : ' (easing volatility)')
                            : '';
                        return `
                            <div class="macro-pulse-chip" title="${escapeHtml((item.symbol || '') + chgHint)}">
                                <span class="macro-chip-label">${escapeHtml(item.label || item.symbol || '')}</span>
                                <span class="macro-chip-price mono">${escapeHtml(priceText)}</span>
                                <span class="macro-chip-chg mono ${chgClass}">${escapeHtml(chgText)}</span>
                            </div>
                        `;
                    }).join('');
                }
            }

            if (refreshBtn && data.timestamp) {
                try {
                    const updatedStr = new Date(data.timestamp).toLocaleTimeString();
                    refreshBtn.title = `Refresh Macro Pulse (updated ${updatedStr})`;
                } catch (_e) { }
            }

            // Auto-retry once quickly if any symbol missed price or 1D % change
            const hasMissing = Array.isArray(data.items) && data.items.some(it => it.price === null || it.price === undefined || it.changePct === null || it.changePct === undefined);
            if (_macroPulseRetryTimer) {
                clearTimeout(_macroPulseRetryTimer);
                _macroPulseRetryTimer = null;
            }
            if ((data.complete === false || hasMissing) && !force) {
                _macroPulseRetryTimer = setTimeout(() => {
                    _macroPulseRetryTimer = null;
                    if (!state.isDemoMode && state.user) {
                        loadMacroPulseRibbon(true);
                    }
                }, 4000);
            }
        } catch (err) {
            if (itemsEl && !itemsEl.querySelector('.macro-pulse-chip')) {
                itemsEl.innerHTML = `<span class="macro-pulse-loading">Macro pulse temporarily unavailable — retrying...</span>`;
            }
            if (!_macroPulseRetryTimer && !force) {
                _macroPulseRetryTimer = setTimeout(() => {
                    _macroPulseRetryTimer = null;
                    if (!state.isDemoMode && state.user) {
                        loadMacroPulseRibbon(false);
                    }
                }, 5000);
            }
        } finally {
            if (refreshBtn) refreshBtn.disabled = false;
            _macroPulseInFlight = null;
        }
    })();

    _macroPulseInFlight = reqPromise;
    return reqPromise;
}

// =============================================================
// U1: WATCHLIST BREADTH, FILTERING & SORTING
// =============================================================

function _wlToFiniteNum(val) {
    if (val === null || val === undefined || val === '' || val === '--') return null;
    const num = Number(val);
    return Number.isFinite(num) ? num : null;
}

function _getWatchlistStock(ticker) {
    if (!state?.watchlistData || !ticker) return null;
    if (state.watchlistData[ticker]) return state.watchlistData[ticker];
    const norm = typeof normalizeTicker === 'function' ? normalizeTicker(ticker) : String(ticker).trim().toUpperCase();
    return state.watchlistData[norm] || null;
}

function _syncWatchlistStateFromDom() {
    if (typeof document === 'undefined') return;
    if (state._wlSort === undefined) {
        const sortEl = document.getElementById('watchlistSortSelect');
        state._wlSort = sortEl?.value || 'custom';
    }
    if (state._wlSearch === undefined) {
        const searchEl = document.getElementById('watchlistFilterSearch');
        state._wlSearch = searchEl?.value || '';
    }
    if (state._wlFilter === undefined) {
        state._wlFilter = 'all';
    }
}

function _computeTrendReturnPct(stock) {
    const ts = (stock?.timeseries && stock.timeseries.length > 1)
        ? stock.timeseries
        : (Array.isArray(stock?.sparkline) ? stock.sparkline : []);
    if (ts.length < 2) return null;
    const closes = ts.map(p => _wlToFiniteNum(p?.close)).filter(c => c !== null);
    if (closes.length < 2 || closes[0] <= 0) return null;
    return ((closes[closes.length - 1] - closes[0]) / closes[0]) * 100;
}

function getWatchlistMetrics(ticker, stock) {
    const compName = getAssetCompanyName(ticker, stock);
    if (!stock || stock.error) {
        return {
            loaded: false,
            companyName: compName,
            priceBase: null,
            changePct: null,
            trendPct: null,
            conviction: null,
            stance: 'neutral',
            rsi: null,
            cmf: null,
            isBullish: false,
            isNeutral: false,
            isBearish: false,
            isGainer: false,
            hasCatalyst: false,
            isOversold: false,
        };
    }

    const profile = stock.profile || {};
    const signals = stock.signals || {};
    const ai = stock.aiAnalysis || {};
    const indicators = signals.indicators || {};
    const changePct = _wlToFiniteNum(profile.changePercent ?? stock.changePercent);
    const sigScore = _wlToFiniteNum(signals.score);
    const rawConv = _wlToFiniteNum(ai.convictionScore);
    const conviction = rawConv !== null
        ? rawConv
        : (sigScore !== null ? Math.min(100, Math.max(0, 50 + sigScore * 5)) : 50);

    const rawStance = String(ai.stanceColor || '').toLowerCase();
    const stance = (rawStance === 'bullish' || rawStance === 'bearish' || rawStance === 'neutral')
        ? rawStance
        : (conviction >= 55 ? 'bullish' : (conviction <= 40 ? 'bearish' : 'neutral'));

    const rawPrice = _wlToFiniteNum(profile.currentPrice ?? stock.price);
    const instCurr = profile.currency || 'USD';
    const baseCurr = (typeof getUserBaseCurrency === 'function') ? getUserBaseCurrency() : 'USD';
    const priceBase = (rawPrice !== null && typeof convertPrice === 'function')
        ? _wlToFiniteNum(convertPrice(rawPrice, instCurr, baseCurr))
        : rawPrice;

    const trendPct = _computeTrendReturnPct(stock);
    const rsi = _wlToFiniteNum(indicators.RSI?.value ?? stock.RSI);
    const cmf = _wlToFiniteNum(profile.cmf ?? indicators.CMF?.value);
    const hasCatalyst = Boolean(detectWatchlistCatalyst(ticker, stock));

    return {
        loaded: true,
        companyName: compName,
        priceBase,
        changePct,
        trendPct,
        conviction,
        stance,
        rsi,
        cmf,
        isBullish: stance === 'bullish',
        isNeutral: stance === 'neutral',
        isBearish: stance === 'bearish',
        isGainer: changePct !== null && changePct > 0,
        hasCatalyst,
        isOversold: rsi !== null && rsi < 35,
    };
}

function renderWatchlistBreadthStrip() {
    const advDecEl = document.getElementById('wlBreadthAdvDec');
    const avgConvEl = document.getElementById('wlBreadthAvgConv');
    const topMoverEl = document.getElementById('wlBreadthTopMover');
    const catalystsEl = document.getElementById('wlBreadthCatalysts');
    if (!advDecEl && !avgConvEl && !topMoverEl && !catalystsEl) return;

    const tickers = Array.isArray(state.watchlistTickers) ? state.watchlistTickers : [];
    let advancers = 0;
    let decliners = 0;
    let convSum = 0;
    let convCount = 0;
    let catalystCount = 0;
    let topMover = null;

    tickers.forEach(tk => {
        const m = getWatchlistMetrics(tk, _getWatchlistStock(tk));
        if (!m.loaded) return;
        if (m.changePct !== null) {
            if (m.changePct > 0) advancers++;
            else if (m.changePct < 0) decliners++;
            if (!topMover || Math.abs(m.changePct) > Math.abs(topMover.changePct)) {
                topMover = { ticker: tk, changePct: m.changePct };
            }
        }
        if (m.conviction !== null) {
            convSum += m.conviction;
            convCount++;
        }
        if (m.hasCatalyst) catalystCount++;
    });

    if (advDecEl) {
        advDecEl.innerHTML = `<span class="wl-adv">${advancers}</span> / <span class="wl-dec">${decliners}</span>`;
    }
    if (avgConvEl) {
        avgConvEl.textContent = convCount > 0 ? `${Math.round(convSum / convCount)}%` : '--%';
    }
    if (topMoverEl) {
        if (topMover) {
            const sign = topMover.changePct >= 0 ? '+' : '';
            topMoverEl.className = `wl-breadth-val mono ${topMover.changePct >= 0 ? 'wl-adv' : 'wl-dec'}`;
            topMoverEl.textContent = `${topMover.ticker} (${sign}${topMover.changePct.toFixed(2)}%)`;
        } else {
            topMoverEl.className = 'wl-breadth-val mono';
            topMoverEl.textContent = '--';
        }
    }
    if (catalystsEl) {
        catalystsEl.textContent = String(catalystCount);
        catalystsEl.className = `wl-breadth-val mono ${catalystCount > 0 ? 'wl-cat-active' : ''}`;
    }
}

function isWatchlistReorderLocked() {
    _syncWatchlistStateFromDom();
    const sortVal = state._wlSort || 'custom';
    const filterVal = state._wlFilter || 'all';
    const searchVal = (state._wlSearch || '').trim();
    return sortVal !== 'custom' || filterVal !== 'all' || searchVal.length > 0;
}

function getFilteredSortedWatchlistTickers() {
    _syncWatchlistStateFromDom();
    const allTickers = Array.isArray(state.watchlistTickers) ? [...state.watchlistTickers] : [];
    const search = (state._wlSearch || '').trim().toLowerCase();
    const filter = state._wlFilter || 'all';
    const sort = state._wlSort || 'custom';

    const metricsMap = new Map();
    allTickers.forEach(tk => {
        metricsMap.set(tk, getWatchlistMetrics(tk, _getWatchlistStock(tk)));
    });

    const filtered = allTickers.filter(tk => {
        const m = metricsMap.get(tk);
        if (search) {
            const matchTicker = tk.toLowerCase().includes(search);
            const matchName = String(m.companyName || '').toLowerCase().includes(search);
            if (!matchTicker && !matchName) return false;
        }
        if (filter === 'bullish') return m.loaded && m.isBullish;
        if (filter === 'neutral') return m.loaded && m.isNeutral;
        if (filter === 'bearish') return m.loaded && m.isBearish;
        if (filter === 'gainers') return m.loaded && m.isGainer;
        if (filter === 'catalyst') return m.loaded && m.hasCatalyst;
        if (filter === 'oversold') return m.loaded && m.isOversold;
        return true;
    });

    if (sort === 'custom') return filtered;

    const getSortVal = (tk, field) => {
        const m = metricsMap.get(tk);
        if (!m || !m.loaded) return null;
        if (field === 'conviction') return m.conviction;
        if (field === 'change') return m.changePct;
        if (field === 'trend') return m.trendPct;
        if (field === 'price') return m.priceBase;
        if (field === 'rsi') return m.rsi;
        if (field === 'cmf') return m.cmf;
        return tk;
    };

    const tieBreak = (a, b, primaryField) => {
        const ma = metricsMap.get(a);
        const mb = metricsMap.get(b);
        if (primaryField !== 'conviction') {
            const ca = ma?.loaded && ma.conviction !== null ? ma.conviction : -Infinity;
            const cb = mb?.loaded && mb.conviction !== null ? mb.conviction : -Infinity;
            if (cb !== ca) return cb - ca;
        }
        if (primaryField !== 'change') {
            const da = ma?.loaded && ma.changePct !== null ? ma.changePct : -Infinity;
            const db = mb?.loaded && mb.changePct !== null ? mb.changePct : -Infinity;
            if (db !== da) return db - da;
        }
        return a.localeCompare(b);
    };

    const numCmp = (a, b, field, desc = false) => {
        const va = getSortVal(a, field);
        const vb = getSortVal(b, field);
        if (va === null && vb === null) return a.localeCompare(b);
        if (va === null) return 1;
        if (vb === null) return -1;
        const diff = desc ? (vb - va) : (va - vb);
        if (diff !== 0) return diff;
        return tieBreak(a, b, field);
    };

    filtered.sort((a, b) => {
        switch (sort) {
            case 'conviction_desc': return numCmp(a, b, 'conviction', true);
            case 'conviction_asc': return numCmp(a, b, 'conviction', false);
            case 'change_desc': return numCmp(a, b, 'change', true);
            case 'change_asc': return numCmp(a, b, 'change', false);
            case 'trend_desc': return numCmp(a, b, 'trend', true);
            case 'trend_asc': return numCmp(a, b, 'trend', false);
            case 'price_desc': return numCmp(a, b, 'price', true);
            case 'price_asc': return numCmp(a, b, 'price', false);
            case 'rsi_asc': return numCmp(a, b, 'rsi', false);
            case 'rsi_desc': return numCmp(a, b, 'rsi', true);
            case 'cmf_desc': return numCmp(a, b, 'cmf', true);
            case 'cmf_asc': return numCmp(a, b, 'cmf', false);
            case 'ticker_desc': return b.localeCompare(a);
            case 'ticker_asc': return a.localeCompare(b);
            default: return 0;
        }
    });

    return filtered;
}

function updateWatchlistSortIndicators() {
    const sort = state._wlSort || 'custom';
    document.querySelectorAll('.wl-sortable-th').forEach(th => {
        const col = th.dataset.sortCol;
        const ind = th.querySelector('.wl-sort-indicator');
        th.classList.remove('sorted-asc', 'sorted-desc');
        if (!ind) return;
        ind.textContent = '';
        if (sort === `${col}_asc`) {
            th.classList.add('sorted-asc');
            ind.textContent = '▲';
        } else if (sort === `${col}_desc`) {
            th.classList.add('sorted-desc');
            ind.textContent = '▼';
        }
    });
}

function syncWatchlistFilterControls() {
    _syncWatchlistStateFromDom();
    const filter = state._wlFilter || 'all';
    const sort = state._wlSort || 'custom';
    const search = (state._wlSearch || '').trim().toLowerCase();

    const counts = {
        all: 0,
        bullish: 0,
        neutral: 0,
        bearish: 0,
        gainers: 0,
        catalyst: 0,
        oversold: 0,
    };

    const tickers = Array.isArray(state.watchlistTickers) ? state.watchlistTickers : [];
    tickers.forEach(tk => {
        const m = getWatchlistMetrics(tk, _getWatchlistStock(tk));
        if (search) {
            const matchTicker = tk.toLowerCase().includes(search);
            const matchName = String(m.companyName || '').toLowerCase().includes(search);
            if (!matchTicker && !matchName) return;
        }
        counts.all++;
        if (!m.loaded) return;
        if (m.isBullish) counts.bullish++;
        if (m.isNeutral) counts.neutral++;
        if (m.isBearish) counts.bearish++;
        if (m.isGainer) counts.gainers++;
        if (m.hasCatalyst) counts.catalyst++;
        if (m.isOversold) counts.oversold++;
    });

    document.querySelectorAll('.wl-filter-pill').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.wlFilter === filter);
    });
    document.querySelectorAll('[data-wl-count]').forEach(el => {
        const key = el.dataset.wlCount;
        if (key in counts) {
            el.textContent = ` (${counts[key]})`;
        }
    });

    const sortSelect = document.getElementById('watchlistSortSelect');
    if (sortSelect && Array.from(sortSelect.options).some(o => o.value === sort)) {
        sortSelect.value = sort;
    }
    const hint = document.getElementById('watchlistReorderHint');
    if (hint) {
        hint.style.display = isWatchlistReorderLocked() ? 'inline-flex' : 'none';
    }
    updateWatchlistSortIndicators();
}

function setWatchlistFilter(filterKey) {
    state._wlFilter = filterKey || 'all';
    renderWatchlist();
}

function setWatchlistSort(sortKey) {
    state._wlSort = sortKey || 'custom';
    renderWatchlist();
}

function setWatchlistSortColumn(colKey) {
    const cur = state._wlSort || 'custom';
    const defaultsDesc = new Set(['conviction', 'change', 'cmf', 'price', 'trend']);
    if (cur === `${colKey}_desc`) {
        state._wlSort = `${colKey}_asc`;
    } else if (cur === `${colKey}_asc`) {
        state._wlSort = `${colKey}_desc`;
    } else {
        state._wlSort = defaultsDesc.has(colKey) ? `${colKey}_desc` : `${colKey}_asc`;
    }
    renderWatchlist();
}

function handleWatchlistSearch(query) {
    state._wlSearch = String(query || '');
    renderWatchlist();
}

function clearWatchlistFilters() {
    state._wlSearch = '';
    state._wlFilter = 'all';
    state._wlSort = 'custom';
    const input = document.getElementById('watchlistFilterSearch');
    if (input) input.value = '';
    renderWatchlist();
}

function renderWatchlist() {
    try {
        if (!state.watchlistTickers) state.watchlistTickers = [];
        const cardsGrid = document.getElementById('watchlistCardsGrid');
        const tableWrapper = document.getElementById('watchlistTableWrapper');
        const countBadge = document.getElementById('topWatchlistCount');
        if (countBadge) countBadge.textContent = `${state.watchlistTickers.length} Stocks`;
        populateAlertTickerOptions();
        renderBacktestWatchlistPills();
        renderWatchlistBreadthStrip();
        syncWatchlistFilterControls();

        // Ensure toggle buttons state matches active mode
        const btnCards = document.getElementById('btnWatchlistViewCards');
        const btnTable = document.getElementById('btnWatchlistViewTable');
        if (btnCards && btnTable) {
            btnCards.classList.toggle('active', state.watchlistViewMode === 'cards');
            btnTable.classList.toggle('active', state.watchlistViewMode === 'table');
        }

        const displayTickers = getFilteredSortedWatchlistTickers();

        if (state.watchlistViewMode === 'table') {
            if (cardsGrid) cardsGrid.style.display = 'none';
            if (tableWrapper) tableWrapper.style.display = 'block';
            renderWatchlistTable(displayTickers);
        } else {
            if (tableWrapper) tableWrapper.style.display = 'none';
            if (cardsGrid) cardsGrid.style.display = 'grid';
            renderWatchlistCards(displayTickers);
        }
    } catch (err) {
        console.error('[renderWatchlist] Unexpected error:', err);
        // Failsafe: clear spinner and show error state so the page is not stuck
        const cardsGrid = document.getElementById('watchlistCardsGrid');
        if (cardsGrid && cardsGrid.querySelector('.spinner')) {
            cardsGrid.innerHTML = `
                <div class="glass-card" style="grid-column: 1 / -1; padding: 40px; text-align: center; color: var(--text-muted);">
                    <div style="font-size: 0.85rem; color: var(--accent-red); margin-bottom: 8px;">⚠️ Watchlist render error</div>
                    <div style="font-size: 0.78rem;">${err.message || 'Unknown error'}</div>
                </div>
            `;
        }
    }
}

function renderWatchlistTags() {
    // Lightweight count synchronization helper for backwards-compatibility
    const countBadge = document.getElementById('topWatchlistCount');
    if (countBadge) countBadge.textContent = `${state.watchlistTickers.length} Stocks`;
    populateAlertTickerOptions();
    renderBacktestWatchlistPills();
}

function formatShortDate(dateStr) {
    if (!dateStr) return '';
    try {
        const d = new Date(dateStr);
        if (isNaN(d.getTime())) return String(dateStr).slice(5, 10);
        return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    } catch (e) {
        return String(dateStr);
    }
}

function formatTablePeriodChange(timeseries) {
    if (!timeseries || timeseries.length < 2) return '<span style="color: var(--text-muted); font-size: 0.75rem;">--</span>';
    const closes = timeseries.map(p => p.close).filter(c => typeof c === 'number' && !isNaN(c));
    if (closes.length < 2) return '<span style="color: var(--text-muted); font-size: 0.75rem;">--</span>';

    const startPrice = closes[0];
    const endPrice = closes[closes.length - 1];
    const periodChangePct = startPrice > 0 ? ((endPrice - startPrice) / startPrice) * 100 : 0;
    const isBull = periodChangePct >= 0;

    return `
        <span class="badge-pill ${isBull ? 'badge-bullish' : 'badge-bearish'}" style="font-size: 0.75rem; padding: 2px 8px;">
            ${isBull ? '+' : ''}${periodChangePct.toFixed(2)}%
        </span>
    `;
}

function generateTableSparkline(timeseries, isBullish) {
    if (!timeseries || timeseries.length < 2) return '<span style="color: var(--text-muted); font-size: 0.75rem;">--</span>';
    const points = timeseries.slice(-24);
    const closes = points.map(p => p.close).filter(c => c !== null && c !== undefined);
    if (closes.length < 2) return '<span style="color: var(--text-muted); font-size: 0.75rem;">--</span>';

    const min = Math.min(...closes);
    const max = Math.max(...closes);
    const range = max - min || 1;
    const width = 110;
    const height = 28;

    const startPrice = closes[0];
    const endPrice = closes[closes.length - 1];
    const periodChangePct = startPrice > 0 ? ((endPrice - startPrice) / startPrice) * 100 : 0;
    const isPeriodBullish = periodChangePct >= 0;

    const coords = closes.map((val, idx) => {
        const x = (idx / (closes.length - 1)) * width;
        const y = height - ((val - min) / range) * (height - 8) - 4;
        return { x: parseFloat(x.toFixed(1)), y: parseFloat(y.toFixed(1)) };
    });

    const color = isPeriodBullish ? '#10b981' : '#ef4444';
    const fillId = `tbl-grad-${Math.random().toString(36).substr(2, 9)}`;
    const linePath = `M ${coords.map(c => `${c.x},${c.y}`).join(' L ')}`;
    const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;

    return `
        <svg viewBox="0 0 ${width} ${height}" style="width: 105px; height: 26px; overflow: visible; display: block;" preserveAspectRatio="none">
            <defs>
                <linearGradient id="${fillId}" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stop-color="${color}" stop-opacity="0.25" />
                    <stop offset="100%" stop-color="${color}" stop-opacity="0.0" />
                </linearGradient>
            </defs>
            <path d="${areaPath}" fill="url(#${fillId})" />
            <path d="${linePath}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" />
            <circle cx="${coords[coords.length - 1].x}" cy="${coords[coords.length - 1].y}" r="2.5" fill="${color}" stroke="#0f172a" stroke-width="1" />
        </svg>
    `;
}

function generateSvgSparkline(timeseries, isBullish) {
    if (!timeseries || timeseries.length < 2) return '';
    const points = timeseries.slice(-30);
    const closes = points.map(p => p.close).filter(c => c !== null && c !== undefined);
    if (closes.length < 2) return '';

    const min = Math.min(...closes);
    const max = Math.max(...closes);
    const range = max - min || 1;
    const width = 320;
    const height = 50;

    const startPoint = points[0];
    const endPoint = points[points.length - 1];

    const startDateStr = formatShortDate(startPoint.time);
    const endDateStr = formatShortDate(endPoint.time);

    const startPrice = closes[0];
    const endPrice = closes[closes.length - 1];
    const periodChangePct = startPrice > 0 ? ((endPrice - startPrice) / startPrice) * 100 : 0;
    const isPeriodBullish = periodChangePct >= 0;
    const periodDays = points.length;

    const coords = closes.map((val, idx) => {
        const x = (idx / (closes.length - 1)) * width;
        const y = height - ((val - min) / range) * (height - 14) - 7;
        return { x: parseFloat(x.toFixed(1)), y: parseFloat(y.toFixed(1)) };
    });

    const color = isPeriodBullish ? '#10b981' : '#ef4444';
    const fillId = `grad-${Math.random().toString(36).substr(2, 9)}`;
    const linePath = `M ${coords.map(c => `${c.x},${c.y}`).join(' L ')}`;
    const areaPath = `${linePath} L ${width},${height} L 0,${height} Z`;

    const lastCoord = coords[coords.length - 1];
    const startY = coords[0].y;

    return `
        <div class="sparkline-wrapper">
            <div class="sparkline-svg-container">
                <svg viewBox="0 0 ${width} ${height}" style="width: 100%; height: 100%; overflow: visible;" preserveAspectRatio="none">
                    <defs>
                        <linearGradient id="${fillId}" x1="0%" y1="0%" x2="0%" y2="100%">
                            <stop offset="0%" stop-color="${color}" stop-opacity="0.25" />
                            <stop offset="100%" stop-color="${color}" stop-opacity="0.0" />
                        </linearGradient>
                    </defs>
                    <!-- Baseline start price reference line -->
                    <line x1="0" y1="${startY}" x2="${width}" y2="${startY}" stroke="rgba(255,255,255,0.1)" stroke-dasharray="3,3" stroke-width="1" />
                    <!-- Area & Price Line -->
                    <path d="${areaPath}" fill="url(#${fillId})" />
                    <path d="${linePath}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
                    <!-- Latest point marker dot -->
                    <circle cx="${lastCoord.x}" cy="${lastCoord.y}" r="3.5" fill="${color}" stroke="#0f172a" stroke-width="1.5" />
                </svg>
                <div class="sparkline-range-labels">
                    <span>$${max.toFixed(1)}</span>
                    <span>$${min.toFixed(1)}</span>
                </div>
            </div>

            <!-- Timeframe & % Change Axis -->
            <div class="sparkline-axis-bar">
                <span class="sparkline-axis-time" title="Start of visible chart (${startDateStr})">${startDateStr}</span>
                <span class="sparkline-axis-badge ${isPeriodBullish ? 'bullish' : 'bearish'}" title="${periodDays}-session return from ${startDateStr} to ${endDateStr}">
                    ${periodDays}D Trend: ${isPeriodBullish ? '+' : ''}${periodChangePct.toFixed(2)}%
                </span>
                <span class="sparkline-axis-time" title="Latest bar (${endDateStr})">${endDateStr}</span>
            </div>
        </div>
    `;
}

function detectWatchlistCatalyst(ticker, stock) {
    if (!stock || stock.error) return null;

    // 1. Direct viral catalyst if already computed (e.g. from scanner dataset)
    if (stock.viralCatalyst) return stock.viralCatalyst;

    const profile = stock.profile || {};
    const signals = stock.signals || {};
    const ai = stock.aiAnalysis || {};
    const indicators = signals.indicators || {};
    const changePercent = profile.changePercent || 0;
    const volRatio = profile.volumeRatio || 1.0;
    const news = stock.news || [];
    const rsiVal = indicators.RSI ? indicators.RSI.value : (indicators.RSI?.val || null);

    // 2. High-impact catalyst keyword detection in breaking news items
    const catalystKeywords = [
        'takeover', 'buyout', 'acquisition', 'surge', 'soar', 'skyrocket',
        'short squeeze', 'rally', 'beat', 'record profit', 'fda approval',
        'breakout', 'partnership', 'expansion', 'ai platform', 'upgrade', 'contract', 'growth'
    ];

    let foundNews = null;
    for (const n of news.slice(0, 8)) {
        const title = (n.title || '').toLowerCase();
        for (const kw of catalystKeywords) {
            if (title.includes(kw)) {
                foundNews = n;
                break;
            }
        }
        if (foundNews) break;
    }

    if (foundNews && (volRatio >= 1.15 || Math.abs(changePercent) >= 1.5)) {
        return {
            catalystType: '🔥 Viral Catalyst',
            headline: foundNews.title,
            summary: foundNews.summary || foundNews.description || '',
            publisher: foundNews.publisher || 'Financial Wire',
            time: foundNews.time || 'Active Session',
            volRatio: `${volRatio.toFixed(1)}x Vol`
        };
    }

    // 3. Heavy Institutional Volume Surge or Massive Session Price Mover
    if (volRatio >= 1.35 || Math.abs(changePercent) >= 3.0) {
        return {
            catalystType: '⚡ Volume Surge',
            headline: `Heavy Session Momentum (${changePercent >= 0 ? '+' : ''}${changePercent.toFixed(2)}% | ${volRatio.toFixed(1)}x Vol)`,
            summary: `Significant institutional activity detected (${volRatio.toFixed(1)}x vs 20-day SMA) with ${changePercent >= 0 ? '+' : ''}${changePercent.toFixed(2)}% session price movement.`,
            publisher: 'Exchange Tape Flow',
            time: 'Active Session',
            volRatio: `${volRatio.toFixed(1)}x Vol`
        };
    }

    // 4. Extreme RSI Oversold Mean-Reversion setup
    if (rsiVal !== null && rsiVal <= 28) {
        return {
            catalystType: '💎 Deep Oversold',
            headline: `Deep RSI Oversold Extreme (${rsiVal.toFixed(1)})`,
            summary: `RSI dropped to ${rsiVal.toFixed(1)}, entering historic oversold territory for asymmetric mean-reversion opportunity.`,
            publisher: 'Quantitative Scanner',
            time: 'Active Signal',
            volRatio: `${volRatio.toFixed(1)}x Vol`
        };
    }

    return null;
}

function renderWatchlistCards(tickersToRender = null) {
    const grid = document.getElementById('watchlistCardsGrid');
    if (!grid) return;

    grid.innerHTML = '';

    if (!state.watchlistTickers || state.watchlistTickers.length === 0) {
        grid.innerHTML = `
            <div class="glass-card" style="grid-column: 1 / -1; padding: 40px; text-align: center; color: var(--text-muted);">
                Your watchlist is currently empty. Use the "Add Stock" button above to add assets.
            </div>
        `;
        return;
    }

    const list = Array.isArray(tickersToRender) ? tickersToRender : state.watchlistTickers;
    if (list.length === 0) {
        grid.innerHTML = `
            <div class="glass-card" style="grid-column: 1 / -1; padding: 36px; text-align: center; color: var(--text-muted);">
                <div style="font-weight: 700; color: var(--text-primary); margin-bottom: 6px;">No tracked assets match your current search or filter</div>
                <button type="button" class="btn-watchlist-reset" style="margin: 8px auto 0 auto;" onclick="clearWatchlistFilters()">
                    <span>Clear Filters &amp; Show All</span>
                </button>
            </div>
        `;
        return;
    }

    const reorderLocked = isWatchlistReorderLocked();

    list.forEach(ticker => {
        const stock = state.watchlistData[ticker];
        const card = document.createElement('div');
        card.className = 'watchlist-card';
        if (reorderLocked) card.classList.add('drag-disabled');
        setupCardDragAndDrop(card, ticker, reorderLocked);
        const dragTitle = reorderLocked ? 'Reset sort & filters to drag-reorder' : 'Drag to reorder';
        const safeTicker = escapeHtml(ticker);

        if (!stock) {
            const compName = escapeHtml(getAssetCompanyName(ticker, null));
            card.innerHTML = `
                <div class="watchlist-card-header">
                    <div class="watchlist-card-title-col">
                        <div style="display: flex; align-items: center; gap: 6px;">
                            <div class="card-drag-handle${reorderLocked ? ' is-locked' : ''}" title="${dragTitle}" aria-label="${dragTitle}">
                                <i data-lucide="grip-vertical" style="width: 14px; height: 14px;"></i>
                            </div>
                            <span class="watchlist-card-symbol">${safeTicker}</span>
                        </div>
                        <div class="watchlist-card-name" title="${compName}">${compName}</div>
                    </div>
                    <div class="watchlist-card-price-col">
                        <div class="skeleton skeleton-line short" style="width: 68px; height: 18px;"></div>
                    </div>
                </div>
                <div style="display: flex; flex-direction: column; gap: 10px; padding: 10px 0;">
                    <div class="skeleton skeleton-chart"></div>
                    <div class="skeleton skeleton-line"></div>
                    <div class="skeleton skeleton-line short"></div>
                </div>
                <button type="button" class="btn-deep-dive" onclick="openStockDeepDive('${safeTicker}')">
                    <span>Open Deep-Dive</span>
                </button>
            `;
            grid.appendChild(card);
            return;
        }

        if (stock.error) {
            card.innerHTML = `
                <div class="watchlist-card-header">
                    <div class="watchlist-card-title-col">
                        <div style="display: flex; align-items: center; gap: 6px;">
                            <div class="card-drag-handle${reorderLocked ? ' is-locked' : ''}" title="${dragTitle}" aria-label="${dragTitle}">
                                <i data-lucide="grip-vertical" style="width: 14px; height: 14px;"></i>
                            </div>
                            <span class="watchlist-card-symbol">${safeTicker}</span>
                        </div>
                        <div class="watchlist-card-name" style="color: var(--accent-red);">Data Unavailable</div>
                    </div>
                    <div class="watchlist-card-price-col">
                        <span class="badge-pill badge-bearish">Error</span>
                    </div>
                </div>
                <div style="font-size: 0.8rem; color: var(--text-muted); padding: 16px 0;">
                    ${escapeHtml(stock.error || 'Unable to download market data for this symbol.')}
                </div>
                <button type="button" class="btn-deep-dive" onclick="openStockDeepDive('${safeTicker}')">
                    <span>Try Deep-Dive</span>
                </button>
            `;
            grid.appendChild(card);
            return;
        }

        const m = getWatchlistMetrics(ticker, stock);
        const profile = stock.profile || {};
        const signals = stock.signals || {};
        const ai = stock.aiAnalysis || {};
        const indicators = signals.indicators || {};
        const timeseries = (stock.timeseries && stock.timeseries.length > 0) ? stock.timeseries : (stock.sparkline || []);
        const changePercent = m.changePct ?? 0;
        const isBullish = changePercent >= 0;
        const conviction = m.conviction ?? 50;
        const bias = ai.directionalBias || signals.overall || 'Neutral';
        const stanceColor = m.stance;
        const instCurr = profile.currency || 'USD';
        const baseCurr = getUserBaseCurrency();
        const isDiffCurr = instCurr.toUpperCase() !== baseCurr.toUpperCase();
        const priceDisplay = formatPrice(profile.currentPrice, instCurr, baseCurr);

        const rsiVal = indicators.RSI ? indicators.RSI.value : '--';
        const stStatus = indicators.SuperTrend ? (indicators.SuperTrend.status === 'bullish' ? '🟢 Bull' : '🔴 Bear') : '--';
        const cmfVal = profile.cmf !== null && profile.cmf !== undefined ? `${profile.cmf > 0 ? '+' : ''}${profile.cmf.toFixed(2)}` : '--';
        const vwapVal = profile.vwap ? formatPrice(profile.vwap, instCurr, baseCurr) : '--';

        const sparklineHtml = generateSvgSparkline(timeseries, isBullish);
        const synthText = ai.newsSynthesis?.summary || ai.executiveThesis || (ai.error
            ? `Live quotes active for ${ticker}. Limited historical bars available for full technical modeling.`
            : (stock.isFastHydration
                ? '⚡ Live quotes, sparklines & indicators loaded. Synthesizing AI catalysts & backtests in background...'
                : `Technical indicators and quantitative momentum signals are actively tracked for ${ticker}.`));

        const compName = getAssetCompanyName(ticker, stock);
        const catalyst = detectWatchlistCatalyst(ticker, stock);

        card.innerHTML = `
            <div class="watchlist-card-header">
                <div class="watchlist-card-title-col">
                    <div style="display: flex; align-items: center; gap: 6px;">
                        <div class="card-drag-handle${reorderLocked ? ' is-locked' : ''}" title="${dragTitle}" aria-label="${dragTitle}">
                            <i data-lucide="grip-vertical" style="width: 14px; height: 14px;"></i>
                        </div>
                        <span class="watchlist-card-symbol">${safeTicker}</span>
                        ${catalyst ? `
                        <div class="catalyst-indicator-wrapper" onmouseenter="positionCatalystPopover(this)" onclick="handleScannerCatalystClick('${ticker}', event)" title="View Catalyst News">
                            <span class="catalyst-dot-pulse" aria-label="Market Catalyst Active"></span>
                            <div class="catalyst-hover-popover">
                                <div class="popover-cat-header">
                                    <span class="popover-cat-tag">${catalyst.catalystType || '🔥 Catalyst'}</span>
                                    <span class="popover-cat-vol mono">${catalyst.volRatio || ''}</span>
                                </div>
                                <div class="popover-cat-headline">${escapeHtml(catalyst.headline || '')}</div>
                                ${catalyst.summary ? `<div class="popover-cat-summary">${escapeHtml(catalyst.summary)}</div>` : ''}
                                <div class="popover-cat-footer">
                                    <span>${escapeHtml(catalyst.publisher || 'Wire')} • ${escapeHtml(catalyst.time || 'Active')}</span>
                                    <button type="button" class="popover-cat-btn" onclick="handleScannerCatalystClick('${ticker}', event)" title="Open Full News Story">
                                        <span>View News</span>
                                        <i data-lucide="external-link" style="width: 10px; height: 10px;"></i>
                                    </button>
                                </div>
                            </div>
                        </div>
                        ` : ''}
                    </div>
                    <div class="watchlist-card-name" title="${compName}">${compName}</div>
                </div>

                <div class="watchlist-card-price-col">
                    <div style="display: flex; align-items: center; gap: 6px; justify-content: flex-end;">
                        <span class="watchlist-card-price mono">${priceDisplay}</span>
                        <button type="button" class="btn-card-remove" onclick="removeWatchlistTicker('${ticker}')" title="Remove ${ticker} from Watchlist" aria-label="Remove ${ticker}">
                            <i data-lucide="x" style="width: 13px; height: 13px;"></i>
                        </button>
                    </div>
                    <div class="watchlist-card-meta-row">
                        <span class="badge-pill ${isBullish ? 'badge-bullish' : 'badge-bearish'} watchlist-card-1d-badge" title="Daily Session Change">
                            1D: ${isBullish ? '+' : ''}${changePercent.toFixed(2)}%
                        </span>
                        <span class="watchlist-card-native-price mono" title="Native Price in ${instCurr}">
                            ${isDiffCurr && profile.currentPrice !== null && profile.currentPrice !== undefined ? `${formatPrice(profile.currentPrice, instCurr, instCurr)}` : '&nbsp;'}
                        </span>
                    </div>
                </div>
            </div>

            <!-- Trend Sparkline with Timeframe Axis -->
            ${sparklineHtml}

            <!-- AI Conviction & Recommendation -->
            <div class="card-conviction-row">
                <div>
                    <span style="font-size: 0.68rem; color: var(--text-muted); font-weight: 700; text-transform: uppercase;">AI Conviction</span>
                    <div style="font-size: 1.1rem; font-weight: 800; color: ${stanceColor === 'bullish' ? 'var(--accent-green)' : (stanceColor === 'bearish' ? 'var(--accent-red)' : 'var(--accent-blue)')};" class="mono">${conviction}%</div>
                </div>
                <span class="badge-pill ${stanceColor === 'bullish' ? 'badge-bullish' : (stanceColor === 'bearish' ? 'badge-bearish' : 'badge-neutral')}" style="font-size: 0.78rem;">
                    ${bias}
                </span>
            </div>

            ${typeof renderConfluenceGauge === 'function' && ai.confluence ? renderConfluenceGauge(ai.confluence) : ''}

            <!-- Key Indicators Bar -->
            <div class="card-indicators-bar">
                <div class="card-ind-item">
                    <div class="card-ind-label">RSI(14)</div>
                    <div class="card-ind-val mono" style="color: ${rsiVal > 70 ? 'var(--accent-red)' : (rsiVal < 30 ? 'var(--accent-green)' : 'var(--text-primary)')};">${rsiVal}</div>
                </div>
                <div class="card-ind-item">
                    <div class="card-ind-label">SuperTrend</div>
                    <div class="card-ind-val mono">${stStatus}</div>
                </div>
                <div class="card-ind-item">
                    <div class="card-ind-label">CMF Flow</div>
                    <div class="card-ind-val mono" style="color: ${profile.cmf > 0.05 ? 'var(--accent-green)' : (profile.cmf < -0.05 ? 'var(--accent-red)' : 'var(--text-primary)')};">${cmfVal}</div>
                </div>
                <div class="card-ind-item">
                    <div class="card-ind-label">VWAP</div>
                    <div class="card-ind-val mono">${vwapVal}</div>
                </div>
            </div>

            <!-- Synthesis Brief -->
            <div style="display: flex; justify-content: space-between; align-items: center; margin-top: 2px;">
                <span style="font-size: 0.7rem; font-weight: 700; color: var(--accent-cyan); text-transform: uppercase; display: flex; align-items: center; gap: 4px;">
                    <i data-lucide="newspaper" style="width: 12px; height: 12px;"></i>
                    <span>News & Market Synthesis</span>
                </span>
                ${ai.newsSynthesis?.sentiment ? `<span class="badge-pill ${ai.newsSynthesis.sentiment.toLowerCase().includes('bull') ? 'badge-bullish' : (ai.newsSynthesis.sentiment.toLowerCase().includes('bear') ? 'badge-neutral' : 'badge-neutral')}" style="font-size: 0.68rem; padding: 1px 6px;">${ai.newsSynthesis.sentiment}</span>` : ''}
            </div>
            <div class="card-synthesis-box">
                ${formatMarkdownResponse(synthText)}
            </div>

            <!-- Deep Dive Button -->
            <button type="button" class="btn-deep-dive" onclick="openStockDeepDive('${ticker}')">
                <i data-lucide="arrow-right-circle" style="width: 15px; height: 15px;"></i>
                <span>Deep-Dive Single Stock Analysis</span>
            </button>
        `;

        grid.appendChild(card);
    });

    if (typeof refreshIcons === 'function') refreshIcons(grid);
}

function formatTableSynthesis(ai, stock) {
    if (!stock) return '<span style="color: var(--text-muted); font-size: 0.75rem;">--</span>';

    if (stock.isFastHydration && (!ai || !ai.newsSynthesis)) {
        return `
            <div style="display: flex; justify-content: center;" title="Live quote loaded. Synthesizing AI catalysts in background...">
                <span class="badge-pill badge-neutral" style="font-size: 0.72rem; padding: 2px 8px;">⚡ Syncing</span>
            </div>
        `;
    }

    const news = ai?.newsSynthesis || {};
    const sentiment = news.sentiment || ai?.directionalBias || 'Neutral';
    const summary = news.summary || ai?.executiveThesis || `Technical momentum and news catalysts actively tracked.`;

    const sLower = sentiment.toLowerCase();
    const isBull = sLower.includes('bull');
    const isBear = sLower.includes('bear');
    const badgeClass = isBull ? 'badge-bullish' : (isBear ? 'badge-bearish' : 'badge-neutral');
    const label = isBull ? 'Bullish' : (isBear ? 'Bearish' : 'Neutral');

    // Clean tooltip text for mouse hover
    const cleanTooltip = summary
        .replace(/#{1,6}\s+/g, '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/\*([^*]+)\*/g, '$1')
        .replace(/`([^`]+)`/g, '$1')
        .replace(/\s+/g, ' ')
        .trim();

    return `
        <div style="display: flex; justify-content: center;" title="${escapeHtml(cleanTooltip)}">
            <span class="badge-pill ${badgeClass}" style="font-size: 0.72rem; padding: 2px 8px; cursor: help;">
                ${label}
            </span>
        </div>
    `;
}

function renderWatchlistTable(tickersToRender = null) {
    const tbody = document.getElementById('watchlistTableBody');
    if (!tbody) return;

    tbody.innerHTML = '';

    if (!state.watchlistTickers || state.watchlistTickers.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="11" style="text-align: center; padding: 40px; color: var(--text-muted);">
                    Your watchlist is currently empty. Use the "Add Stock" button above to add assets.
                </td>
            </tr>
        `;
        return;
    }

    const list = Array.isArray(tickersToRender) ? tickersToRender : state.watchlistTickers;
    if (list.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="11" style="text-align: center; padding: 36px; color: var(--text-muted);">
                    <div style="font-weight: 700; color: var(--text-primary); margin-bottom: 6px;">No tracked assets match your current search or filter</div>
                    <button type="button" class="btn-watchlist-reset" style="margin: 8px auto 0 auto;" onclick="clearWatchlistFilters()">
                        <span>Clear Filters &amp; Show All</span>
                    </button>
                </td>
            </tr>
        `;
        return;
    }

    const reorderLocked = isWatchlistReorderLocked();
    const dragTitle = reorderLocked ? 'Reset sort & filters to drag-reorder' : 'Drag to reorder';

    list.forEach(ticker => {
        const stock = state.watchlistData[ticker];
        const tr = document.createElement('tr');
        tr.className = 'watchlist-table-row';
        if (reorderLocked) tr.classList.add('drag-disabled');
        setupTableRowDragAndDrop(tr, ticker, reorderLocked);
        const safeTicker = escapeHtml(ticker);

        if (!stock || stock.error) {
            tr.innerHTML = `
                <td class="col-sticky-drag" style="width: 32px; padding: 12px 4px 12px 12px; text-align: center;">
                    <div class="table-drag-handle${reorderLocked ? ' is-locked' : ''}" title="${dragTitle}" aria-label="${dragTitle}">
                        <i data-lucide="grip-vertical" style="width: 14px; height: 14px;"></i>
                    </div>
                </td>
                <td class="col-sticky-asset">
                    <div style="display: flex; align-items: center; gap: 8px;">
                        <span class="watchlist-table-ticker">${safeTicker}</span>
                        <span style="font-size: 0.8rem; color: var(--accent-red);">Data Unavailable</span>
                    </div>
                </td>
                <td colspan="8" style="font-size: 0.8rem; color: var(--text-muted);">
                    ${escapeHtml(stock?.error || 'Unable to download market data for this symbol.')}
                </td>
                <td style="text-align: center;">
                    <div style="display: flex; align-items: center; justify-content: center; gap: 6px;">
                        <button type="button" class="btn-table-action" onclick="openStockDeepDive('${safeTicker}')" title="Try Deep Dive">
                            <i data-lucide="arrow-right" style="width: 13px; height: 13px;"></i>
                        </button>
                        <button type="button" class="btn-table-remove" onclick="removeWatchlistTicker('${safeTicker}')" title="Remove ${safeTicker}" aria-label="Remove ${safeTicker}">
                            <i data-lucide="x" style="width: 14px; height: 14px;"></i>
                        </button>
                    </div>
                </td>
            `;
            tbody.appendChild(tr);
            return;
        }

        const m = getWatchlistMetrics(ticker, stock);
        const profile = stock.profile || {};
        const signals = stock.signals || {};
        const ai = stock.aiAnalysis || {};
        const indicators = signals.indicators || {};
        const timeseries = (stock.timeseries && stock.timeseries.length > 0) ? stock.timeseries : (stock.sparkline || []);
        const changePercent = m.changePct ?? 0;
        const isBullish = changePercent >= 0;
        const conviction = m.conviction ?? 50;
        const bias = ai.directionalBias || signals.overall || 'Neutral';
        const stanceColor = m.stance;
        const instCurr = profile.currency || 'USD';
        const baseCurr = getUserBaseCurrency();
        const isDiffCurr = instCurr.toUpperCase() !== baseCurr.toUpperCase();
        const priceDisplay = formatPrice(profile.currentPrice, instCurr, baseCurr);

        const rsiVal = indicators.RSI ? indicators.RSI.value : '--';
        const stStatus = indicators.SuperTrend ? (indicators.SuperTrend.status === 'bullish' ? '🟢 Bull' : '🔴 Bear') : '--';
        const cmfVal = profile.cmf !== null && profile.cmf !== undefined ? `${profile.cmf > 0 ? '+' : ''}${profile.cmf.toFixed(2)}` : '--';

        const sixMonthHtml = formatTablePeriodChange(timeseries);
        const synthHtml = formatTableSynthesis(ai, stock);
        const catalyst = detectWatchlistCatalyst(ticker, stock);

        const compName = getAssetCompanyName(ticker, stock);
        const safeCompName = escapeHtml(compName);
        tr.innerHTML = `
            <td class="col-sticky-drag" style="width: 32px; padding: 12px 4px 12px 12px; text-align: center;">
                <div class="table-drag-handle${reorderLocked ? ' is-locked' : ''}" title="${dragTitle}" aria-label="${dragTitle}">
                    <i data-lucide="grip-vertical" style="width: 14px; height: 14px;"></i>
                </div>
            </td>
            <td class="col-sticky-asset">
                <div style="display: flex; flex-direction: column; gap: 1px; min-width: 0;">
                    <span class="watchlist-table-ticker">${safeTicker}</span>
                    <span class="watchlist-table-name" title="${safeCompName}">${safeCompName}</span>
                    <span class="watchlist-table-sector">${escapeHtml(profile.sector || 'Equities')}</span>
                </div>
            </td>
            <td style="text-align: right;">
                <div class="mono" style="font-weight: 700; font-size: 0.88rem; color: var(--text-primary);">${priceDisplay}</div>
                ${isDiffCurr && profile.currentPrice !== null && profile.currentPrice !== undefined ? `<div style="font-size: 0.68rem; color: var(--text-muted);">${formatPrice(profile.currentPrice, instCurr, instCurr)} (${instCurr})</div>` : ''}
            </td>
            <td style="text-align: right;">
                <span class="badge-pill ${isBullish ? 'badge-bullish' : 'badge-bearish'}" style="font-size: 0.75rem; padding: 2px 8px;">
                    ${isBullish ? '+' : ''}${changePercent.toFixed(2)}%
                </span>
            </td>
            <td style="text-align: center;">
                ${sixMonthHtml}
            </td>
            <td style="text-align: center;">
                <span class="badge-pill ${indicators.SuperTrend?.status === 'bullish' ? 'badge-bullish' : 'badge-bearish'}" style="font-size: 0.72rem; padding: 2px 7px;">
                    ${stStatus}
                </span>
            </td>
            <td style="text-align: center;">
                <span class="mono" style="font-weight: 700; font-size: 0.82rem; color: ${rsiVal > 70 ? 'var(--accent-red)' : (rsiVal < 30 ? 'var(--accent-green)' : 'var(--text-primary)')};">${rsiVal}</span>
            </td>
            <td style="text-align: center;">
                <span class="mono" style="font-weight: 600; font-size: 0.82rem; color: ${profile.cmf > 0.05 ? 'var(--accent-green)' : (profile.cmf < -0.05 ? 'var(--accent-red)' : 'var(--text-muted)')};">${cmfVal}</span>
            </td>
            <td style="text-align: center;">
                <div style="display: flex; flex-direction: column; align-items: center; gap: 2px;">
                    <span class="mono" style="font-weight: 800; font-size: 0.88rem; color: ${stanceColor === 'bullish' ? 'var(--accent-green)' : (stanceColor === 'bearish' ? 'var(--accent-red)' : 'var(--accent-blue)')};">${conviction}%</span>
                    <div style="display: flex; align-items: center; justify-content: center; gap: 4px;">
                        <span class="badge-pill ${stanceColor === 'bullish' ? 'badge-bullish' : (stanceColor === 'bearish' ? 'badge-bearish' : 'badge-neutral')}" style="font-size: 0.65rem; padding: 1px 6px;">${bias}</span>
                        ${catalyst ? `
                        <div class="catalyst-indicator-wrapper" onmouseenter="positionCatalystPopover(this)" onclick="handleScannerCatalystClick('${ticker}', event)" title="View Market Catalyst">
                            <span class="catalyst-dot-pulse" style="width: 8px; height: 8px;" aria-label="Market Catalyst Active"></span>
                            <div class="catalyst-hover-popover" style="text-align: left;">
                                <div class="popover-cat-header">
                                    <span class="popover-cat-tag">${catalyst.catalystType || '🔥 Catalyst'}</span>
                                    <span class="popover-cat-vol mono">${catalyst.volRatio || ''}</span>
                                </div>
                                <div class="popover-cat-headline">${escapeHtml(catalyst.headline || '')}</div>
                                ${catalyst.summary ? `<div class="popover-cat-summary">${escapeHtml(catalyst.summary)}</div>` : ''}
                                <div class="popover-cat-footer">
                                    <span>${escapeHtml(catalyst.publisher || 'Wire')} • ${escapeHtml(catalyst.time || 'Active')}</span>
                                    <button type="button" class="popover-cat-btn" onclick="handleScannerCatalystClick('${ticker}', event)" title="Open Full News Story">
                                        <span>View News</span>
                                        <i data-lucide="external-link" style="width: 10px; height: 10px;"></i>
                                    </button>
                                </div>
                            </div>
                        </div>
                        ` : ''}
                    </div>
                </div>
            </td>
            <td style="text-align: center;">
                ${synthHtml}
            </td>
            <td style="text-align: center;">
                <div style="display: flex; align-items: center; justify-content: center; gap: 6px;">
                    <button type="button" class="btn-table-action" onclick="openStockDeepDive('${ticker}')" title="Deep-Dive Single Stock Analysis">
                        <i data-lucide="arrow-right-circle" style="width: 14px; height: 14px;"></i>
                        <span>Deep Dive</span>
                    </button>
                    <button type="button" class="btn-table-remove" onclick="removeWatchlistTicker('${ticker}')" title="Remove ${ticker} from Watchlist" aria-label="Remove ${ticker}">
                        <i data-lucide="x" style="width: 14px; height: 14px;"></i>
                    </button>
                </div>
            </td>
        `;

        tbody.appendChild(tr);
    });

    if (typeof lucide !== 'undefined') lucide.createIcons();
}

// =============================================================
// WATCHLIST DRAG & DROP REORDERING CONTROLLERS
// =============================================================

let watchlistDragState = {
    draggedTicker: null,
    draggedType: null
};

function setupCardDragAndDrop(card, ticker, disabled = false) {
    card.dataset.ticker = ticker;
    if (disabled) {
        card.setAttribute('draggable', 'false');
        return;
    }
    card.setAttribute('draggable', 'true');

    card.addEventListener('dragstart', (e) => {
        watchlistDragState.draggedTicker = ticker;
        watchlistDragState.draggedType = 'card';
        card.classList.add('is-dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', ticker);
    });

    card.addEventListener('dragover', (e) => {
        if (!watchlistDragState.draggedTicker || watchlistDragState.draggedTicker === ticker) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';

        const rect = card.getBoundingClientRect();
        const midX = rect.left + rect.width / 2;
        const isAfter = e.clientX > midX;

        card.classList.toggle('drag-over-before', !isAfter);
        card.classList.toggle('drag-over-after', isAfter);
    });

    card.addEventListener('dragleave', () => {
        card.classList.remove('drag-over-before', 'drag-over-after');
    });

    card.addEventListener('drop', async (e) => {
        e.preventDefault();
        const dragged = watchlistDragState.draggedTicker;
        card.classList.remove('drag-over-before', 'drag-over-after');

        if (!dragged || dragged === ticker) return;

        const rect = card.getBoundingClientRect();
        const midX = rect.left + rect.width / 2;
        const isAfter = e.clientX > midX;

        reorderWatchlistTickers(dragged, ticker, isAfter);
    });

    card.addEventListener('dragend', () => {
        card.classList.remove('is-dragging', 'drag-over-before', 'drag-over-after');
        document.querySelectorAll('.watchlist-card').forEach(c => {
            c.classList.remove('is-dragging', 'drag-over-before', 'drag-over-after');
        });
        watchlistDragState.draggedTicker = null;
        watchlistDragState.draggedType = null;
    });
}

function setupTableRowDragAndDrop(row, ticker, disabled = false) {
    row.dataset.ticker = ticker;
    if (disabled) {
        row.setAttribute('draggable', 'false');
        return;
    }
    row.setAttribute('draggable', 'true');

    row.addEventListener('dragstart', (e) => {
        watchlistDragState.draggedTicker = ticker;
        watchlistDragState.draggedType = 'table';
        row.classList.add('is-table-dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', ticker);
    });

    row.addEventListener('dragover', (e) => {
        if (!watchlistDragState.draggedTicker || watchlistDragState.draggedTicker === ticker) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';

        const rect = row.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        const isAfter = e.clientY > midY;

        row.classList.toggle('drag-over-top', !isAfter);
        row.classList.toggle('drag-over-bottom', isAfter);
    });

    row.addEventListener('dragleave', () => {
        row.classList.remove('drag-over-top', 'drag-over-bottom');
    });

    row.addEventListener('drop', async (e) => {
        e.preventDefault();
        const dragged = watchlistDragState.draggedTicker;
        row.classList.remove('drag-over-top', 'drag-over-bottom');

        if (!dragged || dragged === ticker) return;

        const rect = row.getBoundingClientRect();
        const midY = rect.top + rect.height / 2;
        const isAfter = e.clientY > midY;

        reorderWatchlistTickers(dragged, ticker, isAfter);
    });

    row.addEventListener('dragend', () => {
        row.classList.remove('is-table-dragging', 'drag-over-top', 'drag-over-bottom');
        document.querySelectorAll('.watchlist-table-row').forEach(r => {
            r.classList.remove('is-table-dragging', 'drag-over-top', 'drag-over-bottom');
        });
        watchlistDragState.draggedTicker = null;
        watchlistDragState.draggedType = null;
    });
}

async function reorderWatchlistTickers(draggedTicker, targetTicker, isAfter) {
    if (!draggedTicker || !targetTicker || draggedTicker === targetTicker) return;

    const fromIdx = state.watchlistTickers.indexOf(draggedTicker);
    if (fromIdx === -1) return;

    state.watchlistTickers.splice(fromIdx, 1);
    let toIdx = state.watchlistTickers.indexOf(targetTicker);
    if (toIdx === -1) {
        state.watchlistTickers.push(draggedTicker);
    } else {
        if (isAfter) toIdx++;
        state.watchlistTickers.splice(toIdx, 0, draggedTicker);
    }

    renderWatchlist();
    await saveWatchlistServer();
}

async function openStockDeepDive(ticker, targetSubtab = null) {
    if (!ticker) return;
    ticker = normalizeTicker(ticker.trim().toUpperCase());

    if (state.activeTicker !== ticker) {
        state._renderedChartsTicker = null;
        state._renderedChartsKey = null;
        if (typeof clearDeepDiveCharts === 'function') {
            clearDeepDiveCharts();
        }
    }
    state.activeTicker = ticker;

    const tickerInput = document.getElementById('tickerInput');
    if (tickerInput) tickerInput.value = ticker;

    // Seed from watchlist cache prior to switching views
    if (!state.stocksData[ticker] && state.watchlistData && state.watchlistData[ticker] && !state.watchlistData[ticker].error) {
        state.stocksData[ticker] = { ...state.watchlistData[ticker] };
    }

    // Render stock selector immediately with the requested ticker tab active
    renderStockSelector([ticker]);

    // Switch to Terminal top tab without redundant auto-analyze
    switchTopTab('terminal', { skipAutoAnalyze: true });
    if (targetSubtab) {
        switchMainTab(targetSubtab);
    }

    const currentStock = state.stocksData[ticker];
    const hasCandles = typeof hasValidCandleTimeseries === 'function'
        ? hasValidCandleTimeseries(currentStock, state.currentPeriod)
        : Boolean(currentStock && !currentStock.error && currentStock.timeseries && currentStock.timeseries.length > 0);
    const hasFullData = Boolean(currentStock && !currentStock.error && hasCandles && currentStock.aiAnalysis && currentStock.isFastHydration !== true);

    if (hasFullData) {
        renderActiveStock();
    } else {
        if (currentStock && currentStock.profile && !currentStock.error) {
            renderActiveStock();
        }
        await handleAnalyze({ forceRefresh: false, cancelInFlight: true });
    }

    // Scroll to dashboard content
    document.getElementById('dashboardContent')?.scrollIntoView({ behavior: 'smooth' });
}

async function handleScannerCatalystClick(ticker, event) {
    if (event) {
        event.stopPropagation();
    }
    if (!ticker) return;
    const cleanTicker = ticker.trim().toUpperCase();

    const opp = state.scannerResults?.opportunities?.find(o => o.ticker === cleanTicker);
    const catalyst = opp?.viralCatalyst || null;

    // 1. Set active ticker for modal context
    state.activeTicker = cleanTicker;

    // 2. Open Global News Modal with catalyst preloaded (stays on current scanner page)
    const headlineQuery = catalyst?.headline ? catalyst.headline.slice(0, 32) : '';
    openGlobalNewsModal(cleanTicker, headlineQuery, 'all', catalyst);
}

function positionCatalystPopover(wrapper) {
    if (!wrapper) return;
    const popover = wrapper.querySelector('.catalyst-hover-popover');
    if (!popover) return;

    // Reset inline styles to read natural layout dimensions
    popover.style.left = '0px';
    popover.style.right = 'auto';

    const rect = popover.getBoundingClientRect();
    const viewportWidth = window.innerWidth || document.documentElement.clientWidth;
    const pad = 14;

    // If popover bleeds past the right viewport boundary:
    if (rect.right > viewportWidth - pad) {
        const overflow = rect.right - (viewportWidth - pad);
        popover.style.left = `-${Math.ceil(overflow)}px`;
    }

    // Check if adjustment causes left overflow:
    const adjustedRect = popover.getBoundingClientRect();
    if (adjustedRect.left < pad) {
        popover.style.left = `${Math.ceil(pad - rect.left)}px`;
    }
}

async function removeWatchlistTicker(ticker) {
    if (!ticker) return;
    const cleanTicker = ticker.trim().toUpperCase();
    state.watchlistTickers = state.watchlistTickers.filter(t => t !== cleanTicker);

    if (state.watchlistData && state.watchlistData[cleanTicker]) {
        delete state.watchlistData[cleanTicker];
        saveWatchlistLocalCache(state.watchlistData);
    }

    renderWatchlist();
    await saveWatchlistServer();
}

async function resetWatchlistDefaults() {
    state.watchlistTickers = ["NVDA", "MSFT", "IFX.DE", "TSM", "SPCX", "EXXT.DE", "XDWT.DE", "NEL.OL"];
    saveWatchlistTickersLocal(state.watchlistTickers);
    renderWatchlist();
    await saveWatchlistServer();
    await fetchWatchlistAnalysis();
}

function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

function openImportExportModal(target = 'watchlist') {
    const modal = document.getElementById('importExportModal');
    if (!modal) return;
    const targetInput = document.getElementById('importExportTarget');
    const titleEl = document.getElementById('importExportTitleText');
    const rawTa = document.getElementById('importRawTextarea');
    const fileInput = document.getElementById('importFileInput');
    const fileNameEl = document.getElementById('importFileNameDisplay');
    const defaultFileLabel = 'No file selected (.csv, .json, .txt)';
    const cleanTarget = (target === 'scanner' || target === 'universe') ? 'scanner' : 'watchlist';
    if (targetInput) targetInput.value = cleanTarget;
    if (titleEl) {
        titleEl.textContent = cleanTarget === 'scanner'
            ? 'Scanner Universe — Export & Import'
            : 'Watchlist — Export & Import';
    }
    if (rawTa) rawTa.value = '';
    if (fileNameEl) {
        fileNameEl.textContent = defaultFileLabel;
        fileNameEl.classList.remove('has-file');
        fileNameEl.removeAttribute('title');
    }
    if (fileInput) {
        fileInput.value = '';
        fileInput.onchange = () => {
            const f = fileInput.files && fileInput.files[0];
            if (!f) {
                if (fileNameEl) {
                    fileNameEl.textContent = defaultFileLabel;
                    fileNameEl.classList.remove('has-file');
                    fileNameEl.removeAttribute('title');
                }
                return;
            }
            if (fileNameEl) {
                fileNameEl.textContent = f.name;
                fileNameEl.classList.add('has-file');
                fileNameEl.title = f.name;
            }
            const reader = new FileReader();
            reader.onload = () => {
                if (rawTa) rawTa.value = String(reader.result || '');
            };
            reader.readAsText(f);
        };
    }
    if (typeof openAccessibleModal === 'function') {
        openAccessibleModal(modal, 'flex');
    } else {
        modal.style.display = 'flex';
    }
    if (typeof refreshIcons === 'function') refreshIcons(modal);
}

function closeImportExportModal() {
    const modal = document.getElementById('importExportModal');
    if (!modal) return;
    if (typeof closeAccessibleModal === 'function') {
        closeAccessibleModal(modal);
    } else {
        modal.style.display = 'none';
    }
}

async function handleExportData(format = 'json') {
    if (state.isDemoMode || !state.user) {
        if (typeof showToast === 'function') showToast('Sign in to export synced Watchlist or Scanner files.', 'warning');
        return;
    }
    const target = document.getElementById('importExportTarget')?.value || 'watchlist';
    const fmt = format === 'csv' ? 'csv' : 'json';
    const endpoint = target === 'scanner'
        ? `/api/scanner/universe/export?format=${fmt}`
        : `/api/watchlist/export?format=${fmt}`;

    try {
        const res = await fetch(endpoint);
        if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            throw new Error(err.error || `Export failed (${res.status})`);
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `findashiq_${target}.${fmt}`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        if (typeof showToast === 'function') showToast(`Downloaded ${target}.${fmt}`, 'success');
    } catch (err) {
        if (typeof showToast === 'function') showToast(err.message || 'Export error.', 'error');
    }
}

async function handleImportData() {
    if (state.isDemoMode || !state.user) {
        if (typeof showToast === 'function') showToast('Sign in to import tickers to your account.', 'warning');
        return;
    }
    const target = document.getElementById('importExportTarget')?.value || 'watchlist';
    const mode = document.getElementById('importModeSelect')?.value || 'merge';
    const rawText = document.getElementById('importRawTextarea')?.value.trim() || '';
    if (!rawText) {
        if (typeof showToast === 'function') showToast('Paste tickers or select a CSV/JSON file first.', 'warning');
        return;
    }

    let payload = { mode };
    try {
        const parsed = JSON.parse(rawText);
        if (Array.isArray(parsed)) {
            payload.tickers = parsed;
        } else if (parsed && Array.isArray(parsed.tickers)) {
            payload.tickers = parsed.tickers;
        } else {
            payload.text = rawText;
            payload.rawText = rawText;
        }
    } catch (_err) {
        payload.text = rawText;
        payload.rawText = rawText;
    }

    const endpoint = target === 'scanner' ? '/api/scanner/universe/import' : '/api/watchlist/import';
    try {
        const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
            throw new Error(data.error || 'Import failed.');
        }

        if (target === 'watchlist' && Array.isArray(data.tickers)) {
            state.watchlistTickers = data.tickers;
            saveWatchlistTickersLocal(state.watchlistTickers);
            renderWatchlist();
            fetchWatchlistAnalysis(false);
        } else if (target === 'scanner' && typeof initScanner === 'function') {
            initScanner(true);
        }

        const importedCount = data.importedCount ?? (Array.isArray(data.added) ? data.added.length : 0);
        closeImportExportModal();
        if (typeof showToast === 'function') {
            showToast(`Imported ${importedCount} ticker(s) into ${target}.`, 'success');
        }
    } catch (err) {
        if (typeof showToast === 'function') showToast(err.message || 'Import error.', 'error');
    }
}

if (typeof window !== 'undefined') {
    window.openImportExportModal = openImportExportModal;
    window.closeImportExportModal = closeImportExportModal;
    window.handleExportData = handleExportData;
    window.handleImportData = handleImportData;
    window.setWatchlistFilter = setWatchlistFilter;
    window.setWatchlistSort = setWatchlistSort;
    window.setWatchlistSortColumn = setWatchlistSortColumn;
    window.handleWatchlistSearch = handleWatchlistSearch;
    window.clearWatchlistFilters = clearWatchlistFilters;
    window.loadMacroPulseRibbon = loadMacroPulseRibbon;
    window.toggleMacroPulseRibbon = toggleMacroPulseRibbon;
}

