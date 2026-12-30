
function setPreset(tickerString) {
    if (!tickerString) return;

    // Sanitize preset tickers
    const rawTickers = tickerString.split(',').map(t => t.trim().toUpperCase()).filter(Boolean);
    const newTickers = rawTickers.map(t => normalizeTicker(t));
    const cleanTickerString = newTickers.join(', ');

    const tickerInput = document.getElementById('tickerInput');
    if (tickerInput) tickerInput.value = cleanTickerString;

    // Highlight active preset chip in UI
    document.querySelectorAll('.preset-chip').forEach(btn => {
        const onClickAttr = btn.getAttribute('onclick') || '';
        btn.classList.toggle('active', onClickAttr.includes(tickerString) || onClickAttr.includes(cleanTickerString));
    });

    if (newTickers.length > 0) {
        state.activeTicker = newTickers[0];
        state._renderedChartsTicker = null;
        state._renderedChartsKey = null;
        if (!hasValidCandleTimeseries(state.stocksData[state.activeTicker], state.currentPeriod) && typeof clearDeepDiveCharts === 'function') {
            clearDeepDiveCharts();
        }
        // Render immediate skeleton/cached tabs so active stock selector updates at 0ms
        renderStockSelector(newTickers);
    }

    handleAnalyze({ forceRefresh: false, cancelInFlight: true });
}

function showChartLoading(period) {
    const overlay = document.getElementById('chartLoadingOverlay');
    const titleEl = document.getElementById('chartLoadingTimeframe');
    if (overlay) {
        overlay.style.display = 'flex';
        overlay.style.opacity = '1';
        if (titleEl) {
            const periodLabels = {
                '1mo': '1-Month (1M)',
                '3mo': '3-Month (3M)',
                '6mo': '6-Month (6M)',
                '1y': '1-Year (1Y)',
                '2y': '2-Year (2Y)',
                '5y': '5-Year (5Y)',
                'max': 'All-Time History (MAX)'
            };
            titleEl.textContent = `Loading ${periodLabels[period] || (period ? period.toUpperCase() : 'Chart')} Data...`;
        }
    }
}

function hideChartLoading() {
    const overlay = document.getElementById('chartLoadingOverlay');
    if (overlay) {
        overlay.style.opacity = '0';
        setTimeout(() => {
            if (overlay && overlay.style.opacity === '0') {
                overlay.style.display = 'none';
            }
        }, 200);
    }
}

function setTimeframe(period) {
    state.currentPeriod = period;
    document.querySelectorAll('[data-period]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.period === period);
    });

    state._renderedChartsTicker = null;
    state._renderedChartsKey = null;
    showChartLoading(period);

    handleAnalyze({ forceRefresh: false, cancelInFlight: true });
}

function setChartType(type) {
    state.chartType = type;
    document.getElementById('typeCandleBtn')?.classList.toggle('active', type === 'candlestick');
    document.getElementById('typeLineBtn')?.classList.toggle('active', type === 'area');
    const stock = state.stocksData[state.activeTicker] || state.watchlistData?.[state.activeTicker];
    if (stock && stock.timeseries && stock.timeseries.length > 0) {
        renderPrimaryChart(stock.timeseries);
    }
}

function toggleOverlay(indicatorKey) {
    if (!state.overlays) state.overlays = {};
    state.overlays[indicatorKey] = !state.overlays[indicatorKey];

    const btnMap = {
        superTrend: 'toggleSuperTrend',
        sma20: 'toggleSMA20',
        sma50: 'toggleSMA50',
        vwap: 'toggleVWAP',
        bb: 'toggleBB',
        kc: 'toggleKC',
        aiTargets: 'toggleAITargets'
    };

    const btn = document.getElementById(btnMap[indicatorKey]);
    if (btn) {
        btn.classList.toggle('active', Boolean(state.overlays[indicatorKey]));
    }

    const stock = state.stocksData[state.activeTicker] || state.watchlistData?.[state.activeTicker];
    if (stock && stock.timeseries && stock.timeseries.length > 0) {
        renderPrimaryChart(stock.timeseries);
    }
}

function setBacktestStrategy(strategyKey) {
    state.backtestStrategy = strategyKey;
    document.getElementById('stratQuantBtn')?.classList.toggle('active', strategyKey === 'quant');
    document.getElementById('stratSuperBtn')?.classList.toggle('active', strategyKey === 'supertrend');
    document.getElementById('stratMomBtn')?.classList.toggle('active', strategyKey === 'momentum');

    renderBacktest();
}

async function switchActiveStock(ticker) {
    if (!ticker) return;
    ticker = normalizeTicker(ticker.trim().toUpperCase());
    if (state.activeTicker !== ticker) {
        state._renderedChartsTicker = null;
        state._renderedChartsKey = null;
    }
    state.activeTicker = ticker;

    document.querySelectorAll('.ticker-tab').forEach(tab => {
        tab.classList.toggle('active', tab.dataset.ticker === ticker);
    });

    const stock = state.stocksData[ticker] || state.watchlistData?.[ticker];
    const alreadyFetchingBatch = _isAnalyzing && _analyzingTickersSet.has(ticker) && _analyzingPeriod === state.currentPeriod;

    if (stock && stock.profile && !stock.error) {
        if (!state.stocksData[ticker]) {
            state.stocksData[ticker] = { ...stock };
        }
        const activeStock = state.stocksData[ticker];
        const hasCandles = hasValidCandleTimeseries(activeStock, state.currentPeriod);
        if (!hasCandles && typeof clearDeepDiveCharts === 'function') {
            clearDeepDiveCharts();
        }
        renderActiveStock();
        const needsFullAI = !activeStock.aiAnalysis || activeStock.isFastHydration === true;
        if ((!hasCandles || needsFullAI) && !alreadyFetchingBatch) {
            handleAnalyze({ forceRefresh: false, cancelInFlight: true });
        }
    } else {
        if (typeof clearDeepDiveCharts === 'function') {
            clearDeepDiveCharts();
        }
        if (!alreadyFetchingBatch) {
            handleAnalyze({ forceRefresh: false, cancelInFlight: true });
        }
    }
}

function hasValidCandleTimeseries(stock, expectedPeriod = null) {
    if (!stock || !Array.isArray(stock.timeseries) || stock.timeseries.length === 0) {
        return false;
    }
    if (expectedPeriod && stock.period && String(stock.period).toLowerCase() !== String(expectedPeriod).toLowerCase()) {
        return false;
    }
    const first = stock.timeseries[0];
    const last = stock.timeseries[stock.timeseries.length - 1];
    return (
        typeof first?.open === 'number' && Number.isFinite(first.open) &&
        typeof first?.close === 'number' && Number.isFinite(first.close) &&
        typeof last?.open === 'number' && Number.isFinite(last.open) &&
        typeof last?.close === 'number' && Number.isFinite(last.close)
    );
}

function switchMainTab(tabKey) {
    state.activeMainTab = tabKey;

    document.querySelectorAll('.nav-tab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.tab === tabKey);
    });

    updateMobileTabState(tabKey);

    document.querySelectorAll('.tab-pane').forEach(pane => {
        pane.classList.toggle('active', pane.id === `tabPane-${tabKey}`);
    });

    const stock = state.stocksData[state.activeTicker];

    // Re-render subtab content strictly client-side without re-triggering network analysis
    if (tabKey === 'charts') {
        const hasCandles = hasValidCandleTimeseries(stock, state.currentPeriod);
        if (hasCandles) {
            const activePeriod = stock.period || state.currentPeriod;
            const expectedKey = (typeof buildChartRenderKey === 'function')
                ? buildChartRenderKey(state.activeTicker, stock.timeseries, activePeriod)
                : `${state.activeTicker}|${activePeriod}|${stock.timeseries.length}`;

            // Only re-render if charts haven't been rendered yet for this ticker/period/dataset
            if (!(state.charts.primary && state._renderedChartsTicker === state.activeTicker && state._renderedChartsKey === expectedKey)) {
                if (typeof renderAllDeepDiveCharts === 'function') {
                    renderAllDeepDiveCharts(state.activeTicker, stock.timeseries, activePeriod);
                }
            } else {
                if (!_isAnalyzing) {
                    hideChartLoading();
                }
                requestAnimationFrame(() => {
                    setTimeout(() => {
                        window.dispatchEvent(new Event('resize'));
                    }, 60);
                });
            }
        } else {
            if (state._renderedChartsTicker && state._renderedChartsTicker !== state.activeTicker) {
                if (typeof clearDeepDiveCharts === 'function') {
                    clearDeepDiveCharts();
                }
            }
            if (stock && (stock.error || (stock.isFastHydration === false && Array.isArray(stock.timeseries) && stock.timeseries.length === 0))) {
                hideChartLoading();
                const primaryContainer = document.querySelector('#primaryChartContainer');
                if (primaryContainer) {
                    primaryContainer.innerHTML = '<div style="padding: 36px 20px; text-align: center; color: var(--text-muted); font-size: 0.85rem;">No historical chart bars available for this asset.</div>';
                }
            } else {
                // Full candle timeseries is still calculating in background; show spinner overlay
                showChartLoading(state.currentPeriod);
                if (!_isAnalyzing) {
                    handleAnalyze({ forceRefresh: false, cancelInFlight: false });
                }
            }
        }
    } else if (tabKey === 'ai') {
        renderAIIntelligence(stock ? stock.aiAnalysis : null);
        if (stock) {
            renderNewsIntelligence(stock);
        }
    } else if (tabKey === 'fundamentals') {
        if (stock && stock.signals) {
            renderTechnicalSignals(stock.signals);
        }
        seedPeerComparisonDefaults();
    }

    if (typeof lucide !== 'undefined') lucide.createIcons();
}

function toggleMobileSubtabMenu(event) {
    if (event) {
        event.stopPropagation();
    }
    const dropdown = document.getElementById('mobileCustomTabDropdown');
    if (dropdown) {
        dropdown.classList.toggle('open');
        lucide.createIcons();
    }
}

function selectMobileSubtab(tabKey) {
    const dropdown = document.getElementById('mobileCustomTabDropdown');
    if (dropdown) {
        dropdown.classList.remove('open');
    }
    switchMainTab(tabKey);
}

function updateMobileTabState(tabKey) {
    const tab = tabKey || state.activeMainTab || 'ai';

    const labelMap = {
        'ai': 'AI Intelligence',
        'charts': 'Charts',
        'backtest': 'Backtesting',
        'fundamentals': 'Fundamentals'
    };

    const iconMap = {
        'ai': 'sparkles',
        'charts': 'line-chart',
        'backtest': 'play-circle',
        'fundamentals': 'layers'
    };

    const mobileLabel = document.getElementById('mobileActiveTabLabel');
    if (mobileLabel) {
        mobileLabel.textContent = labelMap[tab] || 'AI Intelligence';
    }

    const mobileIcon = document.getElementById('mobileActiveTabIcon');
    if (mobileIcon) {
        mobileIcon.setAttribute('data-lucide', iconMap[tab] || 'sparkles');
    }

    document.querySelectorAll('.custom-tab-dropdown-item').forEach(item => {
        item.classList.toggle('active', item.dataset.tab === tab);
    });

    if (typeof lucide !== 'undefined') {
        lucide.createIcons();
    }
}



let _isAnalyzing = false;
let _analyzeRequestId = 0;
let _analyzeAbortController = null;
let _analyzingTickersSet = new Set();
let _analyzingPeriod = null;

async function handleAnalyze(optionsOrForce = false) {
    const opts = (typeof optionsOrForce === 'object' && optionsOrForce !== null)
        ? optionsOrForce
        : { forceRefresh: Boolean(optionsOrForce), cancelInFlight: Boolean(optionsOrForce) };
    const forceRefresh = Boolean(opts.forceRefresh);
    const bypassAiCache = Boolean(opts.bypassAiCache);
    const cancelInFlight = Boolean(opts.cancelInFlight || opts.forceRefresh || bypassAiCache);

    if (_isAnalyzing && !cancelInFlight && !forceRefresh) {
        return;
    }

    // Cancel any previous in-flight analysis request
    if (_analyzeAbortController) {
        try {
            _analyzeAbortController.abort();
        } catch (e) { }
        _analyzeAbortController = null;
    }
    _analyzeAbortController = new AbortController();
    const abortSignal = _analyzeAbortController.signal;

    const myRequestId = ++_analyzeRequestId;
    _isAnalyzing = true;

    // Immediately dismiss suggestions dropdown and cancel pending search
    const dropdown = document.getElementById('deepDiveSearchDropdown');
    if (dropdown) dropdown.style.display = 'none';
    deepDiveSelectedIndex = -1;
    if (deepDiveSearchDebounceTimer) {
        clearTimeout(deepDiveSearchDebounceTimer);
        deepDiveSearchDebounceTimer = null;
    }
    if (deepDiveActiveAbortController) {
        deepDiveActiveAbortController.abort();
        deepDiveActiveAbortController = null;
    }

    const inputVal = document.getElementById('tickerInput')?.value.trim();
    if (!inputVal) {
        _isAnalyzing = false;
        return;
    }

    const errorAlert = document.getElementById('errorAlert');
    const loadingOverlay = document.getElementById('loadingOverlay');
    const dashboardContent = document.getElementById('dashboardContent');

    if (errorAlert) errorAlert.style.display = 'none';

    let tickers = inputVal.split(',').map(t => t.trim()).filter(Boolean);
    if (tickers.length === 0) {
        _isAnalyzing = false;
        return;
    }

    try {
        // Fast sanitize tickers
        let cleanedTickers = tickers.map(t => normalizeTicker(t.toUpperCase()));

        // Check if any entered token is a company name (matches backend len > 5 resolution)
        const needsResolution = tickers.some(t => t.includes(' ') || (t.length > 5 && !t.includes('.') && !t.includes('-')));
        if (needsResolution) {
            try {
                const resolveResp = await fetch('/api/stocks/resolve', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ queries: tickers }),
                    signal: abortSignal
                });
                if (resolveResp.ok) {
                    const resolveData = await resolveResp.json();
                    if (myRequestId !== _analyzeRequestId) return;
                    if (resolveData.success && resolveData.tickers && resolveData.tickers.length > 0) {
                        cleanedTickers = resolveData.tickers.map(t => normalizeTicker(t));
                        const input = document.getElementById('tickerInput');
                        if (input) input.value = resolveData.tickerString;
                    }
                }
            } catch (e) {
                if (e.name === 'AbortError') return;
                cleanedTickers = tickers.map(t => normalizeTicker(t.toUpperCase()));
            }
        }

        if (myRequestId !== _analyzeRequestId) return;

        tickers = [...new Set(cleanedTickers.map(t => normalizeTicker(t)))];
        const normalizedInput = tickers.join(', ');
        const input = document.getElementById('tickerInput');
        if (input && input.value !== normalizedInput && inputVal.split(',').some(t => normalizeTicker(t.trim().toUpperCase()) !== t.trim().toUpperCase())) {
            input.value = normalizedInput;
        }

        _analyzingTickersSet = new Set(tickers);
        _analyzingPeriod = state.currentPeriod;

        // Ensure activeTicker is valid and points to one of the current tickers
        if (!state.activeTicker || !tickers.includes(state.activeTicker)) {
            state.activeTicker = tickers[0];
        }

        // Stage 0: Instant Rendering from existing state/watchlist data
        renderStockSelector(tickers);

        tickers.forEach(t => {
            if (!state.stocksData[t] && state.watchlistData && state.watchlistData[t]) {
                state.stocksData[t] = { ...state.watchlistData[t] };
            }
        });

        const initialActiveStock = state.stocksData[state.activeTicker];
        if (!hasValidCandleTimeseries(initialActiveStock, state.currentPeriod)) {
            if (typeof clearDeepDiveCharts === 'function') {
                clearDeepDiveCharts();
            }
            if (state.activeMainTab === 'charts') {
                showChartLoading(state.currentPeriod);
            }
        }

        if (initialActiveStock && !initialActiveStock.error) {
            renderActiveStock();
        } else {
            if (loadingOverlay) loadingOverlay.style.display = 'block';
            if (dashboardContent) dashboardContent.style.opacity = '0.4';
        }

        // =========================================================
        // STAGE 1: Fast-Path Hydration (Quotes, Price Banner, Chart Timeseries in <200ms)
        // =========================================================
        const fastResponse = await fetch('/api/analyze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                tickers: tickers,
                period: state.currentPeriod,
                interval: '1d',
                forceRefresh: forceRefresh,
                phase: 'fast',
                includeTimeseries: true
            }),
            signal: abortSignal
        });

        if (myRequestId !== _analyzeRequestId) return;

        if (fastResponse.ok) {
            const fastData = await fastResponse.json();
            if (myRequestId !== _analyzeRequestId) return;

            if (Array.isArray(fastData?.tickers) && fastData.tickers.length > 0) {
                const serverTickers = fastData.tickers.map(t => normalizeTicker(String(t || '').trim().toUpperCase())).filter(Boolean);
                if (serverTickers.length > 0) {
                    const changed = serverTickers.join(',') !== tickers.join(',');
                    tickers = [...new Set(serverTickers)];
                    _analyzingTickersSet = new Set(tickers);
                    const inputEl = document.getElementById('tickerInput');
                    if (changed && inputEl) {
                        inputEl.value = tickers.join(', ');
                    }
                }
            }

            if (fastData && fastData.stocks) {
                Object.keys(fastData.stocks).forEach(tk => {
                    const existing = state.stocksData[tk] || {};
                    const fastStock = fastData.stocks[tk] || {};
                    const fastHasTs = Array.isArray(fastStock.timeseries) && fastStock.timeseries.length > 0 && typeof fastStock.timeseries[0]?.open === 'number';
                    const existingMatchesPeriod = !existing.period || existing.period === state.currentPeriod;
                    const existingHasTs = existingMatchesPeriod && Array.isArray(existing.timeseries) && existing.timeseries.length > 0 && typeof existing.timeseries[0]?.open === 'number';
                    const resolvedTs = fastHasTs ? fastStock.timeseries : (existingHasTs ? existing.timeseries : []);
                    const resolvedPeriod = fastStock.period || fastData.period || (fastHasTs ? state.currentPeriod : existing.period);

                    state.stocksData[tk] = {
                        ...existing,
                        ...fastStock,
                        period: resolvedPeriod,
                        sparkline: fastStock.sparkline || existing.sparkline || [],
                        timeseries: resolvedTs,
                        aiAnalysis: existing.aiAnalysis || fastStock.aiAnalysis || null
                    };
                });

                if (!tickers.includes(state.activeTicker)) {
                    state.activeTicker = tickers[0];
                }

                if (loadingOverlay) loadingOverlay.style.display = 'none';
                if (dashboardContent) dashboardContent.style.opacity = '1';

                renderStockSelector(tickers);
                renderActiveStock();
            }
        }

        // =========================================================
        // STAGE 2: Full Deep Hydration (Candlesticks, Backtests, Oscillators, AI Copilot)
        // =========================================================
        const aiCfg = (typeof getActiveAIRequestConfig === 'function')
            ? getActiveAIRequestConfig()
            : { provider: 'gemini', apiKey: state.aiSettings?.apiKey || '', model: state.aiSettings?.model || 'gemini-4-hydrogen' };

        const fullResponse = await fetch('/api/analyze', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                tickers: tickers,
                period: state.currentPeriod,
                interval: '1d',
                forceRefresh: forceRefresh,
                bypassAiCache: bypassAiCache,
                phase: 'full',
                provider: aiCfg.provider,
                apiKey: aiCfg.apiKey,
                model: aiCfg.model
            }),
            signal: abortSignal
        });

        if (myRequestId !== _analyzeRequestId) return;

        let fullData = null;
        try {
            fullData = await fullResponse.json();
        } catch (_parseErr) {
            fullData = null;
        }
        if (myRequestId !== _analyzeRequestId) return;

        if (fullResponse.ok && fullData && fullData.stocks) {
            if (Array.isArray(fullData.tickers) && fullData.tickers.length > 0) {
                const serverFullTickers = fullData.tickers.map(t => normalizeTicker(String(t || '').trim().toUpperCase())).filter(Boolean);
                if (serverFullTickers.length > 0) {
                    const changed = serverFullTickers.join(',') !== tickers.join(',');
                    tickers = [...new Set(serverFullTickers)];
                    _analyzingTickersSet = new Set(tickers);
                    const inputEl = document.getElementById('tickerInput');
                    if (changed && inputEl) {
                        inputEl.value = tickers.join(', ');
                    }
                }
            }

            Object.keys(fullData.stocks).forEach(tk => {
                const existing = state.stocksData[tk] || {};
                const stockObj = fullData.stocks[tk] || {};
                if (stockObj && stockObj.fullTimeseries && stockObj.timeseries) {
                    delete stockObj.fullTimeseries;
                }
                const fullHasTs = Array.isArray(stockObj.timeseries) && stockObj.timeseries.length > 0 && typeof stockObj.timeseries[0]?.open === 'number';
                const existingMatchesPeriod = !existing.period || existing.period === state.currentPeriod;
                const existingHasTs = existingMatchesPeriod && Array.isArray(existing.timeseries) && existing.timeseries.length > 0 && typeof existing.timeseries[0]?.open === 'number';
                if (!fullHasTs && existingHasTs && !stockObj.error) {
                    stockObj.timeseries = existing.timeseries;
                }
                stockObj.period = stockObj.period || fullData.period || state.currentPeriod;
                state.stocksData[tk] = stockObj;
            });

            if (!tickers.includes(state.activeTicker)) {
                state.activeTicker = tickers[0] || 'AAPL';
            }
            trimClientStockCache();

            const updatedActive = state.stocksData[state.activeTicker];
            const nextKey = (updatedActive && typeof buildChartRenderKey === 'function')
                ? buildChartRenderKey(state.activeTicker, updatedActive.timeseries, updatedActive.period || state.currentPeriod)
                : null;
            if (!nextKey || nextKey !== state._renderedChartsKey) {
                state._renderedChartsTicker = null;
                state._renderedChartsKey = null;
            }

            renderStockSelector(tickers);
            renderActiveStock();
            evaluateAlertRules(state.stocksData);
        } else {
            const activeStockNow = state.stocksData[state.activeTicker];
            if (hasValidCandleTimeseries(activeStockNow, state.currentPeriod)) {
                if (typeof showToast === 'function') {
                    showToast(fullData?.error || 'Full AI analysis unavailable; live chart data loaded.', 'warning');
                }
            } else {
                throw new Error(fullData?.error || `Failed to analyze requested stocks (HTTP ${fullResponse.status}).`);
            }
        }

    } catch (err) {
        if (err.name === 'AbortError') return;
        if (myRequestId !== _analyzeRequestId) return;
        console.error('Analyze error:', err);
        if (errorAlert) {
            errorAlert.textContent = err.message || 'An error occurred while analyzing stocks.';
            errorAlert.style.display = 'block';
        }
    } finally {
        if (myRequestId === _analyzeRequestId) {
            _isAnalyzing = false;
            _analyzingTickersSet.clear();
            _analyzingPeriod = null;
            if (loadingOverlay) loadingOverlay.style.display = 'none';
            if (dashboardContent) dashboardContent.style.opacity = '1';
            hideChartLoading();
            if (typeof lucide !== 'undefined') lucide.createIcons();
        }
    }
}

function renderStockSelector(tickers) {
    const container = document.getElementById('tickerTabsList');
    if (!container) return;
    container.innerHTML = '';

    if (!tickers || tickers.length === 0) return;

    // Clean and deduplicate tickers
    const cleanTickers = [...new Set(tickers.map(t => String(t || '').trim().toUpperCase()).filter(Boolean))];
    if (cleanTickers.length === 0) return;

    // Ensure state.activeTicker is valid and in list
    if (!state.activeTicker || !cleanTickers.includes(state.activeTicker)) {
        state.activeTicker = cleanTickers[0];
    }

    cleanTickers.forEach(ticker => {
        const stock = state.stocksData[ticker] || state.watchlistData?.[ticker];
        const tab = document.createElement('div');
        tab.className = `ticker-tab ${ticker === state.activeTicker ? 'active' : ''}`;
        tab.dataset.ticker = ticker;

        if (stock && stock.profile && !stock.error) {
            const profile = stock.profile || {};
            const changePercent = typeof profile.changePercent === 'number' ? profile.changePercent : 0;
            const isBullish = changePercent >= 0;
            const compName = getAssetCompanyName(ticker, stock);
            const instCurr = profile.currency || 'USD';
            const baseCurr = getUserBaseCurrency();
            const displayPrice = typeof profile.currentPrice === 'number' ? formatPrice(profile.currentPrice, instCurr, baseCurr) : '--';

            tab.innerHTML = `
                <div style="display: flex; flex-direction: column; align-items: flex-start; min-width: 0;">
                    <span class="ticker-tab-symbol">${ticker}</span>
                    <span class="ticker-tab-name" title="${compName}">${compName}</span>
                </div>
                <div style="display: flex; align-items: center; gap: 6px; margin-left: 6px;">
                    <span class="ticker-tab-price mono">${displayPrice}</span>
                    <span class="badge-pill ${isBullish ? 'badge-bullish' : 'badge-bearish'}">
                        ${isBullish ? '+' : ''}${changePercent.toFixed(2)}%
                    </span>
                </div>
            `;
        } else {
            // Skeleton / placeholder tab while data is hydrating
            const compName = getAssetCompanyName(ticker, null) || ticker;
            tab.innerHTML = `
                <div style="display: flex; flex-direction: column; align-items: flex-start; min-width: 0;">
                    <span class="ticker-tab-symbol">${ticker}</span>
                    <span class="ticker-tab-name" title="${compName}">${compName}</span>
                </div>
                <div style="display: flex; align-items: center; gap: 6px; margin-left: 6px;">
                    <span class="ticker-tab-price mono" style="opacity: 0.6;">Loading...</span>
                    <span class="badge-pill badge-neutral" style="opacity: 0.7;">--%</span>
                </div>
            `;
        }

        tab.onclick = () => switchActiveStock(ticker);
        container.appendChild(tab);
    });
}

function renderActiveStock() {
    const stock = state.stocksData[state.activeTicker];
    const errorAlert = document.getElementById('errorAlert');

    if (!stock) {
        // Active ticker data not loaded yet; safely return without flashing error banner
        return;
    }

    if (stock.error) {
        if (errorAlert) {
            errorAlert.textContent = stock.error || `No data found for ${state.activeTicker}`;
            errorAlert.style.display = 'block';
        }
        return;
    }

    if (errorAlert) {
        errorAlert.style.display = 'none';
    }

    const profile = stock.profile || {};
    const signals = stock.signals || {};
    const timeseries = stock.timeseries || [];
    const aiAnalysis = stock.aiAnalysis || {};

    const instCurr = profile.currency || 'USD';
    const baseCurr = getUserBaseCurrency();
    const isDiffCurr = instCurr.toUpperCase() !== baseCurr.toUpperCase();

    // 1. Update Header Quote & Tab Section Titles with Company Name
    const compName = getAssetCompanyName(state.activeTicker, stock);
    const subTitleText = (compName && compName.toUpperCase() !== state.activeTicker.toUpperCase())
        ? `${state.activeTicker} (${compName})`
        : state.activeTicker;

    setText('quoteSymbol', state.activeTicker);
    setText('quoteName', compName);
    setText('quoteSector', profile.sector || 'Equities');
    setText('mainChartTitle', `${state.activeTicker} - Price Action & Quantitative Overlays (${instCurr})`);
    setText('mainChartSubtitle', compName);
    setText('fundamentalsSubtitle', subTitleText);
    setText('valuationSubtitle', subTitleText);
    setText('backtestSubtitle', subTitleText);
    setText('aiHeaderSubtitle', subTitleText);
    setText('aiNewsSidebarSubtitle', subTitleText);

    const price = typeof profile.currentPrice === 'number' ? formatPrice(profile.currentPrice, instCurr, baseCurr) : '--';
    setText('quotePrice', price);

    const nativePriceEl = document.getElementById('quoteNativePrice');
    if (nativePriceEl) {
        if (isDiffCurr && typeof profile.currentPrice === 'number') {
            nativePriceEl.style.display = 'block';
            nativePriceEl.textContent = `Native: ${formatPrice(profile.currentPrice, instCurr, instCurr)} (${instCurr})`;
        } else {
            nativePriceEl.style.display = 'none';
        }
    }

    const change = typeof profile.change === 'number' ? profile.change : 0;
    const changePercent = typeof profile.changePercent === 'number' ? profile.changePercent : 0;
    const isUp = change >= 0;

    const changeBadge = document.getElementById('quoteChangeBadge');
    if (changeBadge) {
        changeBadge.className = `change-badge ${isUp ? 'badge-bullish' : 'badge-bearish'} mono`;
        changeBadge.innerHTML = `
            <i data-lucide="${isUp ? 'trending-up' : 'trending-down'}" style="width: 16px;"></i>
            ${isUp ? '+' : ''}${change.toFixed(2)} (${isUp ? '+' : ''}${changePercent.toFixed(2)}%)
        `;
    }

    const dayLow = typeof profile.dayLow === 'number' ? formatPrice(profile.dayLow, instCurr, baseCurr) : '--';
    const dayHigh = typeof profile.dayHigh === 'number' ? formatPrice(profile.dayHigh, instCurr, baseCurr) : '--';
    setText('quoteDayRange', `${dayLow} - ${dayHigh}`);
    setText('quotePrevClose', typeof profile.previousClose === 'number' ? formatPrice(profile.previousClose, instCurr, baseCurr) : '--');
    setText('quoteVolume', formatCompactNumber(profile.volume));
    setText('quoteVWAP', typeof profile.vwap === 'number' ? formatPrice(profile.vwap, instCurr, baseCurr) : '--');
    setText('quoteATR', typeof profile.atr === 'number' ? `±${formatPrice(profile.atr, instCurr, baseCurr)}` : '--');

    // 2. Update Stats Grid
    setText('stockCurrencyBadge', `${baseCurr}${isDiffCurr ? ` (Native: ${instCurr})` : ''}`);
    setText('statMarketCap', typeof profile.marketCap === 'number' ? formatCompactPrice(profile.marketCap, instCurr, baseCurr) : 'N/A');
    setText('statPE', profile.peRatio ? `${profile.peRatio}x` : 'N/A');
    setText('statForwardPE', profile.forwardPE ? `${profile.forwardPE}x` : 'N/A');
    setText('statATR', typeof profile.atr === 'number' ? formatPrice(profile.atr, instCurr, baseCurr) : 'N/A');
    setText('statCMF', typeof profile.cmf === 'number' ? `${profile.cmf > 0 ? '+' : ''}${profile.cmf.toFixed(3)}` : 'N/A');
    setText('statBeta', profile.beta ? `${profile.beta}` : 'N/A');
    setText('statDivYield', profile.dividendYield !== null && profile.dividendYield !== undefined ? `${profile.dividendYield}%` : '0.00%');
    setText('statAvgVolume', formatCompactNumber(profile.avgVolume));

    // 52-Week Range Bar
    const low52 = profile.fiftyTwoWeekLow;
    const high52 = profile.fiftyTwoWeekHigh;
    const curPrice = profile.currentPrice;
    const stat52Progress = document.getElementById('stat52Progress');

    if (typeof low52 === 'number' && typeof high52 === 'number' && typeof curPrice === 'number' && high52 > low52) {
        const pct = Math.min(100, Math.max(0, ((curPrice - low52) / (high52 - low52)) * 100));
        if (stat52Progress) stat52Progress.style.width = `${pct}%`;
        setText('stat52Position', `Position: ${pct.toFixed(0)}%`);
        setText('stat52Low', `Low: ${formatPrice(low52, instCurr, baseCurr)}`);
        setText('stat52High', `High: ${formatPrice(high52, instCurr, baseCurr)}`);
    } else {
        if (stat52Progress) stat52Progress.style.width = '0%';
        setText('stat52Position', 'Position: N/A');
        setText('stat52Low', 'Low: N/A');
        setText('stat52High', 'High: N/A');
    }

    // 3. Update Technical Signals & Rating
    renderTechnicalSignals(signals);

    // 4. Update AI Financial Intelligence Panel & News Intelligence
    renderAIIntelligence(aiAnalysis);
    renderNewsIntelligence(stock);
    seedPeerComparisonDefaults();

    // 5. Activate and render only the currently active subtab
    switchMainTab(state.activeMainTab || 'ai');
    lucide.createIcons();
}

function renderNewsIntelligence(stock) {
    if (!stock) return;
    const news = stock.news || [];
    const ai = stock.aiAnalysis || {};
    const synth = ai.newsSynthesis || {};

    // 1. Update News Count & Sentiment Badge
    const sentimentBadge = document.getElementById('aiNewsSentimentBadge');
    if (sentimentBadge) {
        const sentiment = synth.sentiment || 'Neutral';
        const score = synth.sentimentScore || 50;
        const color = synth.sentimentColor || 'neutral';
        sentimentBadge.textContent = synth.sentimentBadge || `${sentiment} (${score}%)`;
        sentimentBadge.className = `badge-pill ${color === 'bullish' ? 'badge-bullish' : (color === 'bearish' ? 'badge-bearish' : 'badge-neutral')}`;
    }

    // Update Conviction Delta Badge
    const deltaBadge = document.getElementById('aiNewsDeltaBadge');
    if (deltaBadge) {
        const delta = synth.convictionDelta || 0.0;
        if (delta > 0) {
            deltaBadge.textContent = `+${delta.toFixed(1)}% Conviction Boost`;
            deltaBadge.className = 'badge-pill badge-bullish';
            deltaBadge.style.display = 'inline-block';
        } else if (delta < 0) {
            deltaBadge.textContent = `${delta.toFixed(1)}% Conviction Drag`;
            deltaBadge.className = 'badge-pill badge-bearish';
            deltaBadge.style.display = 'inline-block';
        } else {
            deltaBadge.textContent = `+0.0% Neutral Flow`;
            deltaBadge.className = 'badge-pill badge-neutral';
            deltaBadge.style.display = 'inline-block';
        }
    }

    const countEl = document.getElementById('aiNewsCount');
    if (countEl) {
        countEl.textContent = `${news.length}`;
    }

    // 2. Render AI News Summary & Catalyst Takeaway Bullets
    const summaryEl = document.getElementById('aiNewsSummaryText');
    if (summaryEl) {
        if (synth.summary) {
            summaryEl.innerHTML = formatMarkdownResponse(synth.summary);
        } else {
            summaryEl.innerHTML = `<em>Synthesizing global financial headlines and macroeconomic market impact...</em>`;
        }
    }

    const bulletsContainer = document.getElementById('aiNewsCatalystBulletsContainer');
    const bulletsList = document.getElementById('aiNewsCatalystBullets');
    if (bulletsContainer && bulletsList) {
        const bullets = synth.catalystBullets || [];
        if (bullets.length > 0) {
            bulletsContainer.style.display = 'block';
            bulletsList.innerHTML = bullets.map(item => {
                let flag = '🌐';
                let publisher = 'Market Wire';
                let headline = '';
                let url = '#';
                let timeAgo = '';

                if (typeof item === 'object' && item !== null) {
                    flag = item.flag || '🌐';
                    publisher = item.publisher || 'Financial Wire';
                    headline = item.headline || item.title || '';
                    url = item.url || '#';
                    timeAgo = item.timeAgo || '';
                } else if (typeof item === 'string') {
                    // Extract regex match if legacy format: **[🇺🇸 MarketWatch]** Headline
                    const match = item.match(/\*\*\[(.*?)\]\*\*\s*(.*)/);
                    if (match) {
                        const tag = match[1].trim();
                        const parts = tag.split(' ');
                        flag = parts[0] || '🌐';
                        publisher = parts.slice(1).join(' ') || 'News';
                        headline = match[2].trim();
                    } else {
                        headline = item;
                    }
                }

                return `
                    <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer" class="catalyst-takeaway-card">
                        <div class="catalyst-takeaway-header">
                            <span class="catalyst-tag">${getCountryFlagHtml(flag, publisher)} <span>${escapeHtml(publisher)}</span></span>
                            ${timeAgo ? `<span class="catalyst-time">${escapeHtml(timeAgo)}</span>` : ''}
                        </div>
                        <div class="catalyst-takeaway-title">${formatMarkdownResponse(headline)}</div>
                    </a>
                `;
            }).join('');
        } else {
            bulletsContainer.style.display = 'none';
        }
    }

    // Refresh modal list if modal is currently open
    const modal = document.getElementById('globalNewsModal');
    if (modal && modal.style.display === 'flex') {
        renderGlobalNewsModalList();
    }
}

// Global News Modal Functions
let currentModalNewsFilter = 'all';
let currentModalNewsQuery = '';
let currentModalCatalystItem = null;

function openGlobalNewsModal(customTicker = null, initialQuery = '', initialFilter = 'all', catalystItem = null) {
    const modal = document.getElementById('globalNewsModal');
    if (!modal) return;

    if (customTicker) {
        state.activeTicker = customTicker;
    }

    currentModalCatalystItem = catalystItem || null;

    const stock = state.stocksData[state.activeTicker] || state.watchlistData[state.activeTicker];
    const compName = getAssetCompanyName(state.activeTicker, stock);
    const badgeEl = document.getElementById('newsModalStockBadge');
    if (badgeEl) {
        badgeEl.textContent = `${state.activeTicker} (${compName})`;
    }

    const searchInput = document.getElementById('globalNewsSearchInput');
    if (searchInput) {
        searchInput.value = initialQuery || '';
    }
    currentModalNewsQuery = String(initialQuery || '').trim().toLowerCase();
    currentModalNewsFilter = initialFilter || 'all';

    ['newsFilterAllBtn', 'newsFilterCatalystsBtn', 'newsFilterTier1Btn'].forEach(id => {
        document.getElementById(id)?.classList.remove('active');
    });
    if (initialFilter === 'catalysts') {
        document.getElementById('newsFilterCatalystsBtn')?.classList.add('active');
    } else if (initialFilter === 'tier1') {
        document.getElementById('newsFilterTier1Btn')?.classList.add('active');
    } else {
        document.getElementById('newsFilterAllBtn')?.classList.add('active');
    }

    renderGlobalNewsModalList();
    modal.style.display = 'flex';
    if (typeof lucide !== 'undefined') lucide.createIcons();
}

function closeGlobalNewsModal() {
    const modal = document.getElementById('globalNewsModal');
    if (modal) modal.style.display = 'none';
}

function setNewsModalFilter(filterType) {
    currentModalNewsFilter = filterType;
    ['newsFilterAllBtn', 'newsFilterCatalystsBtn', 'newsFilterTier1Btn'].forEach(id => {
        document.getElementById(id)?.classList.remove('active');
    });
    if (filterType === 'all') document.getElementById('newsFilterAllBtn')?.classList.add('active');
    if (filterType === 'catalysts') document.getElementById('newsFilterCatalystsBtn')?.classList.add('active');
    if (filterType === 'tier1') document.getElementById('newsFilterTier1Btn')?.classList.add('active');

    renderGlobalNewsModalList();
}

function filterGlobalNewsModal(query) {
    currentModalNewsQuery = String(query || '').trim().toLowerCase();
    renderGlobalNewsModalList();
}

function renderGlobalNewsModalList() {
    const container = document.getElementById('globalNewsModalList');
    const footerCount = document.getElementById('globalNewsModalFooterCount');
    if (!container) return;

    const stock = state.stocksData[state.activeTicker] || state.watchlistData[state.activeTicker];
    let news = stock?.news ? [...stock.news] : [];

    if (currentModalCatalystItem) {
        const headline = currentModalCatalystItem.headline || '';
        const exists = news.some(n => (n.title || '').toLowerCase() === headline.toLowerCase());
        if (!exists && headline) {
            news.unshift({
                title: currentModalCatalystItem.headline,
                publisher: currentModalCatalystItem.publisher || 'Financial Wire',
                time: currentModalCatalystItem.time || 'Active Session',
                summary: currentModalCatalystItem.summary || `Breaking market catalyst event detected with relative volume of ${currentModalCatalystItem.volRatio || 'elevated'}.`,
                url: currentModalCatalystItem.link || `https://finance.yahoo.com/quote/${state.activeTicker}/news`,
                country: 'US',
                flag: '🇺🇸'
            });
        }
    }

    let filtered = news.filter(item => {
        if (currentModalNewsQuery) {
            const title = (item.title || '').toLowerCase();
            const summary = (item.summary || '').toLowerCase();
            const pub = (item.publisher || '').toLowerCase();
            if (!title.includes(currentModalNewsQuery) && !summary.includes(currentModalNewsQuery) && !pub.includes(currentModalNewsQuery)) {
                return false;
            }
        }
        if (currentModalNewsFilter === 'catalysts') {
            const t = (item.title || '').toLowerCase();
            const isCat = t.includes('earnings') || t.includes('revenue') || t.includes('deal') || t.includes('ai') || t.includes('upgrade') || t.includes('sec') || t.includes('investigation') || t.includes('price target') || t.includes('surge') || t.includes('plunge');
            if (!isCat) return false;
        }
        if (currentModalNewsFilter === 'tier1') {
            const pub = (item.publisher || '').toLowerCase();
            const isTier1 = pub.includes('reuters') || pub.includes('bloomberg') || pub.includes('dow jones') || pub.includes('marketwatch') || pub.includes('handelsblatt') || pub.includes('nikkei') || pub.includes('ft') || pub.includes('financial times') || pub.includes('cnbc');
            if (!isTier1) return false;
        }
        return true;
    });

    if (footerCount) {
        footerCount.textContent = `Showing ${filtered.length} of ${news.length} wire articles`;
    }

    if (filtered.length === 0) {
        container.innerHTML = `
            <div style="font-size: 0.85rem; color: var(--text-muted); text-align: center; padding: 48px 20px;">
                <i data-lucide="newspaper" style="width: 32px; height: 32px; margin: 0 auto 10px auto; opacity: 0.4; display: block;"></i>
                No matching news articles found for current filter.
            </div>
        `;
        if (typeof lucide !== 'undefined') lucide.createIcons();
        return;
    }

    container.innerHTML = filtered.map(item => {
        const flag = item.flag || '🌐';
        const country = item.country || 'Global';
        const publisher = item.publisher || 'Financial Wire';
        const timeAgo = item.timeAgo || item.time || 'Recent';
        const title = escapeHtml(item.title || '');
        const summary = escapeHtml(item.summary || '');
        const url = escapeHtml(item.url || item.link || '#');

        return `
            <div class="news-modal-card" style="background: var(--bg-card); border: 1px solid var(--border-subtle); border-radius: 8px; padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; transition: border-color 0.2s ease;">
                <div style="display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap;">
                    <div style="display: flex; align-items: center; gap: 6px;">
                        <span class="news-origin-badge" style="font-size: 0.72rem; display: inline-flex; align-items: center; gap: 4px;">${getCountryFlagHtml(flag || country, country)} <span>${escapeHtml(country)}</span></span>
                        <span class="news-publisher-tag" style="font-size: 0.72rem; font-weight: 700; color: var(--accent-cyan);">${publisher}</span>
                    </div>
                    <span style="font-size: 0.7rem; color: var(--text-muted); font-family: 'JetBrains Mono', monospace;">${timeAgo}</span>
                </div>
                <div style="font-size: 0.90rem; font-weight: 700; color: var(--text-primary); line-height: 1.4;">${title}</div>
                ${summary ? `<div class="news-modal-summary">${summary}</div>` : ''}
                <div style="display: flex; justify-content: flex-end; margin-top: 2px;">
                    <a href="${url}" target="_blank" rel="noopener noreferrer" style="font-size: 0.76rem; color: var(--accent-blue); text-decoration: none; display: inline-flex; align-items: center; gap: 4px; font-weight: 600;">
                        <span>Read Original Article</span>
                        <i data-lucide="external-link" style="width: 12px; height: 12px;"></i>
                    </a>
                </div>
            </div>
        `;
    }).join('');

    if (typeof lucide !== 'undefined') lucide.createIcons();
}

function renderAIIntelligence(ai) {
    if (!ai) {
        const thesisEl = document.getElementById('aiThesisText');
        if (thesisEl) {
            thesisEl.innerHTML = '<span style="color: var(--text-muted); font-style: italic;">Generating quantitative AI investment thesis &amp; market synthesis...</span>';
        }
        const scoreEl = document.getElementById('aiConvictionScore');
        if (scoreEl) scoreEl.textContent = '--%';
        const biasEl = document.getElementById('aiDirectionalBias');
        if (biasEl) {
            biasEl.textContent = 'Analyzing...';
            biasEl.className = 'badge-pill badge-neutral';
        }
        const barEl = document.getElementById('aiConvictionBar');
        if (barEl) barEl.style.width = '0%';
        const bdEl = document.getElementById('aiConvictionBreakdown');
        if (bdEl) bdEl.innerHTML = '';
        return;
    }

    const score = ai.convictionScore || 50;
    const bias = ai.directionalBias || 'Neutral';
    const stanceColor = ai.stanceColor || 'neutral';

    const scoreEl = document.getElementById('aiConvictionScore');
    if (scoreEl) {
        scoreEl.textContent = `${score}%`;
        scoreEl.style.color = stanceColor === 'bullish' ? 'var(--accent-green)' : (stanceColor === 'bearish' ? 'var(--accent-red)' : 'var(--accent-blue)');
    }

    const biasEl = document.getElementById('aiDirectionalBias');
    if (biasEl) {
        biasEl.textContent = bias;
        biasEl.className = `badge-pill ${stanceColor === 'bullish' ? 'badge-bullish' : (stanceColor === 'bearish' ? 'badge-bearish' : 'badge-neutral')}`;
    }

    const barEl = document.getElementById('aiConvictionBar');
    if (barEl) {
        barEl.style.width = `${score}%`;
        barEl.style.background = stanceColor === 'bullish' ? 'linear-gradient(90deg, #3b82f6, #10b981)' : (stanceColor === 'bearish' ? 'linear-gradient(90deg, #f59e0b, #ef4444)' : 'linear-gradient(90deg, #64748b, #3b82f6)');
    }

    const bdEl = document.getElementById('aiConvictionBreakdown');
    if (bdEl) {
        bdEl.innerHTML = '';
        const bd = ai.convictionBreakdown || {};
        const labels = {
            'trend': 'Trend',
            'momentum': 'Momentum',
            'flow': 'Money Flow',
            'price': 'Price Action',
            'news': 'Catalysts',
            'volatility': 'Volatility',
            'backtest': 'Backtest'
        };
        Object.keys(bd).forEach(k => {
            const val = bd[k];
            if (val !== 0) {
                const span = document.createElement('span');
                const isPos = val > 0;
                span.style.cssText = `display: inline-flex; align-items: center; gap: 2px; padding: 1px 6px; border-radius: 4px; font-size: 0.68rem; font-family: var(--font-mono); font-weight: 600; background: ${isPos ? 'rgba(16, 185, 129, 0.12)' : 'rgba(239, 68, 68, 0.12)'}; color: ${isPos ? '#34d399' : '#f87171'}; border: 1px solid ${isPos ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)'};`;
                span.textContent = `${labels[k] || k}: ${isPos ? '+' : ''}${val}`;
                bdEl.appendChild(span);
            }
        });
    }

    const confluenceEl = document.getElementById('aiConfluenceContainer');
    if (confluenceEl && typeof renderConfluenceGauge === 'function') {
        confluenceEl.innerHTML = ai.confluence ? renderConfluenceGauge(ai.confluence) : '';
    }

    const metaBadge = document.getElementById('aiEngineMetaBadge');
    if (metaBadge) {
        const meta = ai.aiMeta || {};
        const modelLabel = (typeof formatModelName === 'function')
            ? formatModelName(meta.model || 'builtin-quant', meta.provider)
            : (meta.model || 'Built-in Quant');
        metaBadge.textContent = meta.enhanced ? `${modelLabel}` : 'Built-in Quant';
    }

    const genAtEl = document.getElementById('aiGeneratedAtLabel');
    if (genAtEl) {
        const genTs = ai.generatedAt || ai.aiMeta?.generatedAt || null;
        genAtEl.textContent = formatRelativeTimestamp(genTs);
        if (genTs) {
            genAtEl.title = `Synthesized: ${String(genTs)}`;
        }
    }

    // 2. Executive Thesis Narrative (HTML Markdown Rendered)
    const thesisEl = document.getElementById('aiThesisText');
    if (thesisEl) {
        thesisEl.innerHTML = formatMarkdownResponse(ai.executiveThesis || 'AI thesis computed.');
    }

    // Catalysts
    const catList = document.getElementById('aiCatalystsList');
    if (catList) {
        catList.innerHTML = '';
        (ai.catalysts || []).forEach(cat => {
            const li = document.createElement('li');
            li.style.display = 'flex';
            li.style.alignItems = 'flex-start';
            li.style.gap = '8px';
            li.innerHTML = `<span style="color: var(--accent-green); flex-shrink: 0; margin-top: 1px;">✔</span> <span>${formatMarkdownResponse(cat)}</span>`;
            catList.appendChild(li);
        });
    }

    // Risks
    const riskList = document.getElementById('aiRisksList');
    if (riskList) {
        riskList.innerHTML = '';
        (ai.risks || []).forEach(r => {
            const li = document.createElement('li');
            li.style.display = 'flex';
            li.style.alignItems = 'flex-start';
            li.style.gap = '8px';
            li.innerHTML = `<span style="color: var(--accent-red); flex-shrink: 0; margin-top: 1px;">⚠</span> <span>${formatMarkdownResponse(r)}</span>`;
            riskList.appendChild(li);
        });
    }

    // Trade Levels Matrix
    const stock = state.stocksData[state.activeTicker];
    const instCurr = stock?.profile?.currency || 'USD';
    const baseCurr = getUserBaseCurrency();

    const levels = ai.tradeLevels || {};
    const entryDisplay = (levels.entryLow !== undefined && levels.entryHigh !== undefined)
        ? `${formatPrice(levels.entryLow, instCurr, baseCurr)} – ${formatPrice(levels.entryHigh, instCurr, baseCurr)}`
        : formatPriceOrRange(levels.entryZone, instCurr, baseCurr);

    const riskDisplay = (levels.riskPerShareNum !== undefined)
        ? formatPrice(levels.riskPerShareNum, instCurr, baseCurr)
        : formatPriceOrRange(levels.riskPerShare, instCurr, baseCurr);

    const rewardDisplay = (levels.rewardPerShareNum !== undefined)
        ? formatPrice(levels.rewardPerShareNum, instCurr, baseCurr)
        : formatPriceOrRange(levels.rewardPerShare, instCurr, baseCurr);

    setText('aiEntryZone', entryDisplay);
    setText('aiStopLoss', typeof levels.stopLoss === 'number' ? formatPrice(levels.stopLoss, instCurr, baseCurr) : formatPriceOrRange(levels.stopLoss, instCurr, baseCurr));
    setText('aiTarget1', typeof levels.target1 === 'number' ? formatPrice(levels.target1, instCurr, baseCurr) : formatPriceOrRange(levels.target1, instCurr, baseCurr));
    setText('aiTarget2', typeof levels.target2 === 'number' ? formatPrice(levels.target2, instCurr, baseCurr) : formatPriceOrRange(levels.target2, instCurr, baseCurr));
    setText('aiRiskReward', levels.riskRewardRatio || '2.5:1');
    setText('aiRiskAmt', riskDisplay);
    setText('aiRewardAmt', rewardDisplay);

    // Update AI Tab Badge
    const tabBadgeAI = document.getElementById('tabBadgeAI');
    const mobileBadgeAI = document.getElementById('mobileBadgeAI');
    if (tabBadgeAI) {
        tabBadgeAI.textContent = `${score}% ${bias}`;
        tabBadgeAI.className = `tab-mini-badge ${stanceColor === 'bullish' ? 'badge-bullish' : (stanceColor === 'bearish' ? 'badge-bearish' : 'badge-neutral')}`;
    }
    if (mobileBadgeAI) {
        mobileBadgeAI.textContent = `${score}% ${bias}`;
        mobileBadgeAI.className = `tab-mini-badge ${stanceColor === 'bullish' ? 'badge-bullish' : (stanceColor === 'bearish' ? 'badge-bearish' : 'badge-neutral')}`;
    }
    updateMobileTabState(state.activeMainTab);


    // Scenarios
    const sc = ai.scenario30d || {};
    if (sc.bullCase) {
        setText('scenarioBullProb', `${sc.bullCase.probability ?? '--'}% Prob`);
        setText('scenarioBullPrice', typeof sc.bullCase.target === 'number' ? formatPrice(sc.bullCase.target, instCurr, baseCurr) : '$--');
        setText('scenarioBullReturn', typeof sc.bullCase.returnPct === 'number' ? `+${sc.bullCase.returnPct}% Expected Upside` : '--');
    } else {
        setText('scenarioBullProb', '--% Prob');
        setText('scenarioBullPrice', '$--');
        setText('scenarioBullReturn', '-- Expected Upside');
    }
    if (sc.baseCase) {
        setText('scenarioBaseProb', `${sc.baseCase.probability ?? '--'}% Prob`);
        setText('scenarioBasePrice', typeof sc.baseCase.target === 'number' ? formatPrice(sc.baseCase.target, instCurr, baseCurr) : '$--');
        setText('scenarioBaseReturn', typeof sc.baseCase.returnPct === 'number' ? `${sc.baseCase.returnPct >= 0 ? '+' : ''}${sc.baseCase.returnPct}% Expected Drift` : '--');
    } else {
        setText('scenarioBaseProb', '--% Prob');
        setText('scenarioBasePrice', '$--');
        setText('scenarioBaseReturn', '-- Expected Drift');
    }
    if (sc.bearCase) {
        setText('scenarioBearProb', `${sc.bearCase.probability ?? '--'}% Prob`);
        setText('scenarioBearPrice', typeof sc.bearCase.target === 'number' ? formatPrice(sc.bearCase.target, instCurr, baseCurr) : '$--');
        setText('scenarioBearReturn', typeof sc.bearCase.returnPct === 'number' ? `${sc.bearCase.returnPct}% Downside Exposure` : '--');
    } else {
        setText('scenarioBearProb', '--% Prob');
        setText('scenarioBearPrice', '$--');
        setText('scenarioBearReturn', '-- Downside Exposure');
    }

    updateATRPositionSizer();
}

function formatRelativeTimestamp(ts) {
    if (!ts) return 'Quantitative snapshot';
    let ms = null;
    if (typeof ts === 'number' && Number.isFinite(ts)) {
        ms = ts < 1e12 ? ts * 1000 : ts;
    } else {
        const parsed = Date.parse(String(ts));
        if (!isNaN(parsed)) ms = parsed;
    }
    if (ms === null) return 'Synthesized recently';
    const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diffSec < 60) return 'Synthesized just now';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `Synthesized ${diffMin}m ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `Synthesized ${diffHr}h ago`;
    const diffDay = Math.floor(diffHr / 24);
    return `Synthesized ${diffDay}d ago`;
}

function forceResynthesizeAI() {
    const btn = document.getElementById('btnForceResynthesizeAI');
    const icon = btn?.querySelector('svg, i');
    if (icon) icon.classList.add('spin-animation');
    if (btn) btn.disabled = true;
    const p = handleAnalyze({ forceRefresh: true, bypassAiCache: true, cancelInFlight: true });
    Promise.resolve(p).finally(() => {
        if (icon) icon.classList.remove('spin-animation');
        if (btn) btn.disabled = false;
    });
}

function _parseNumericPrice(val) {
    if (typeof val === 'number' && Number.isFinite(val)) return val;
    if (typeof val === 'string') {
        const m = val.replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
        if (m) {
            const n = parseFloat(m[0]);
            return Number.isFinite(n) ? n : null;
        }
    }
    return null;
}

function updateATRPositionSizer() {
    const stock = state.stocksData?.[state.activeTicker] || state.watchlistData?.[state.activeTicker];
    const profile = stock?.profile || {};
    const ai = stock?.aiAnalysis || {};
    const levels = ai.tradeLevels || {};
    const instCurr = profile.currency || 'USD';
    const baseCurr = (typeof getUserBaseCurrency === 'function') ? getUserBaseCurrency() : 'USD';

    const accountInput = document.getElementById('sizerAccountSize');
    const riskInput = document.getElementById('sizerRiskPct');
    const accountSize = Math.max(0, parseFloat(accountInput?.value) || 10000);
    const riskPct = Math.min(10, Math.max(0.1, parseFloat(riskInput?.value) || 1.0));

    let entryLow = _parseNumericPrice(levels.entryLow);
    let entryHigh = _parseNumericPrice(levels.entryHigh);
    if ((entryLow === null || entryHigh === null) && typeof levels.entryZone === 'string') {
        const parts = levels.entryZone.split(/[\–\—\-]/).map(s => _parseNumericPrice(s)).filter(n => n !== null);
        if (parts.length >= 2) {
            entryLow = parts[0];
            entryHigh = parts[1];
        } else if (parts.length === 1) {
            entryLow = parts[0];
            entryHigh = parts[0];
        }
    }

    const currentPrice = _parseNumericPrice(profile.currentPrice);
    const entryNative = (entryLow !== null && entryHigh !== null)
        ? (entryLow + entryHigh) / 2
        : (entryLow ?? entryHigh ?? currentPrice);

    const atrNative = _parseNumericPrice(profile.atr);
    let stopNative = _parseNumericPrice(levels.stopLoss);
    let usedAtrFallback = false;
    if (stopNative === null && entryNative !== null) {
        if (atrNative !== null && atrNative > 0) {
            stopNative = Math.max(0.01, entryNative - 1.5 * atrNative);
            usedAtrFallback = true;
        } else {
            stopNative = entryNative * 0.95;
            usedAtrFallback = true;
        }
    }

    const fmtBase = (val) => (typeof formatPrice === 'function')
        ? formatPrice(val, baseCurr, baseCurr)
        : `$${Number(val || 0).toFixed(2)}`;

    if (entryNative === null || stopNative === null || entryNative <= 0) {
        setText('sizerShares', '--');
        setText('sizerCapital', '--');
        setText('sizerMaxLoss', '--');
        setText('sizerR1', '--');
        setText('sizerR2', '--');
        setText('sizerR3', '--');
        setText('sizerBasisLabel', 'Awaiting price levels');
        return;
    }

    const entryBase = (typeof convertPrice === 'function') ? (convertPrice(entryNative, instCurr, baseCurr) ?? entryNative) : entryNative;
    const stopBase = (typeof convertPrice === 'function') ? (convertPrice(stopNative, instCurr, baseCurr) ?? stopNative) : stopNative;
    const riskPerShare = Math.abs(entryBase - stopBase);

    if (!Number.isFinite(riskPerShare) || riskPerShare <= 0) {
        setText('sizerShares', '0');
        setText('sizerCapital', fmtBase(0));
        setText('sizerMaxLoss', fmtBase(0));
        setText('sizerR1', '--');
        setText('sizerR2', '--');
        setText('sizerR3', '--');
        setText('sizerBasisLabel', 'Invalid stop distance');
        return;
    }

    const riskAmt = accountSize * (riskPct / 100);
    const rawShares = riskAmt / riskPerShare;
    const useFractional = rawShares > 0 && rawShares < 1;
    const shares = useFractional ? Number(rawShares.toFixed(3)) : Math.floor(rawShares);
    const capital = shares * entryBase;
    const actualMaxLoss = shares * riskPerShare;

    const dir = stopBase <= entryBase ? 1 : -1;
    const r1 = entryBase + dir * riskPerShare * 1;
    const r2 = entryBase + dir * riskPerShare * 2;
    const r3 = entryBase + dir * riskPerShare * 3;

    setText('sizerShares', useFractional ? shares.toFixed(3) : shares.toLocaleString());
    setText('sizerCapital', fmtBase(capital));
    setText('sizerMaxLoss', fmtBase(actualMaxLoss));
    setText('sizerR1', fmtBase(r1));
    setText('sizerR2', fmtBase(r2));
    setText('sizerR3', fmtBase(r3));
    setText(
        'sizerBasisLabel',
        `Entry ${fmtBase(entryBase)} | Stop ${fmtBase(stopBase)}${usedAtrFallback ? ' (1.5×ATR)' : ''}`
    );
}

const _COPILOT_PERSONA_PLACEHOLDERS = {
    copilot: 'Ask AI Copilot about price targets, risk levels, momentum, or backtests...',
    analyst: 'Ask Quant Analyst to dissect factor scores, momentum, volatility, and valuation...',
    advisor: 'Ask Risk Advisor about stop-loss placement, sizing, drawdowns, and invalidation...',
    strategist: 'Ask Macro Strategist about sector rotation, rates, catalysts, and 30-day scenarios...',
    signals: 'Ask Signal Planner for concrete entry triggers, confirmations, and TP/SL staging...'
};

function setCopilotPersona(persona) {
    const valid = ['copilot', 'analyst', 'advisor', 'strategist', 'signals'];
    const clean = valid.includes(String(persona || '').toLowerCase()) ? String(persona).toLowerCase() : 'copilot';
    state.copilotPersona = clean;

    document.querySelectorAll('#copilotPersonaBar .copilot-persona-pill').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.persona === clean);
    });

    const input = document.getElementById('copilotInput');
    if (input && _COPILOT_PERSONA_PLACEHOLDERS[clean]) {
        input.placeholder = _COPILOT_PERSONA_PLACEHOLDERS[clean];
    }
}

function seedPeerComparisonDefaults() {
    const input = document.getElementById('peerCompareInput');
    if (!input) return;
    const active = String(state.activeTicker || '').trim().toUpperCase();
    if (!active) return;

    const currentTokens = input.value
        .split(',')
        .map(t => t.trim().toUpperCase())
        .filter(Boolean);

    if (currentTokens.length > 0 && currentTokens.includes(active)) {
        return;
    }

    const candidates = [active];
    const watchlist = Array.isArray(state.watchlistTickers) ? state.watchlistTickers : [];
    const fallbacks = ['MSFT', 'NVDA', 'AMD', 'AVGO', 'AAPL', 'GOOGL'];

    for (const sym of [...watchlist, ...fallbacks]) {
        const clean = String(sym || '').trim().toUpperCase();
        if (clean && !candidates.includes(clean)) {
            candidates.push(clean);
        }
        if (candidates.length >= 4) break;
    }

    input.value = candidates.join(', ');
}

function _peerCorrelationColor(val) {
    if (typeof val !== 'number' || !Number.isFinite(val)) {
        return { bg: 'transparent', color: 'var(--text-muted)' };
    }
    const clamped = Math.max(-1, Math.min(1, val));
    if (clamped >= 0.999) {
        return { bg: 'rgba(139, 92, 246, 0.22)', color: 'var(--text-primary)' };
    }
    if (clamped >= 0) {
        const alpha = (0.08 + clamped * 0.42).toFixed(2);
        return { bg: `rgba(16, 185, 129, ${alpha})`, color: clamped > 0.6 ? '#ecfdf5' : 'var(--text-primary)' };
    }
    const alpha = (0.08 + Math.abs(clamped) * 0.42).toFixed(2);
    return { bg: `rgba(239, 68, 68, ${alpha})`, color: Math.abs(clamped) > 0.6 ? '#fef2f2' : 'var(--text-primary)' };
}

async function runPeerComparison() {
    const input = document.getElementById('peerCompareInput');
    const periodEl = document.getElementById('peerComparePeriod');
    const statusEl = document.getElementById('peerCompareStatus');
    const btn = document.getElementById('btnRunPeerCompare');
    const chartContainer = document.getElementById('peerComparisonChart');
    const corrContainer = document.getElementById('peerCorrelationTable');
    const scoreContainer = document.getElementById('peerScorecardTable');

    const raw = input?.value || '';
    const tickers = [...new Set(
        raw.split(',')
            .map(t => (typeof normalizeTicker === 'function' ? normalizeTicker(t.trim().toUpperCase()) : t.trim().toUpperCase()))
            .filter(Boolean)
    )].slice(0, 8);

    const period = periodEl?.value || '6mo';

    const setStatus = (msg, kind = 'info') => {
        if (!statusEl) return;
        statusEl.style.display = 'block';
        statusEl.className = `peer-compare-status ${kind}`;
        statusEl.textContent = msg;
    };

    if (tickers.length < 2) {
        const msg = 'Enter at least 2 comma-separated ticker symbols (e.g. NVDA, MSFT, AMD).';
        setStatus(msg, 'warning');
        if (typeof showToast === 'function') showToast(msg, 'warning');
        return;
    }

    if (input) input.value = tickers.join(', ');
    if (btn) btn.disabled = true;
    setStatus(`Comparing ${tickers.join(', ')} over ${period.toUpperCase()}...`, 'loading');

    try {
        const res = await fetch('/api/stocks/compare', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ tickers, period })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(data.error || data.message || `Peer comparison failed (HTTP ${res.status})`);
        }

        // 1. Render Normalized % Return Chart
        await ensureApexChartsLoaded();
        if (!state.charts) state.charts = {};
        if (state.charts.peerCompare) {
            try { state.charts.peerCompare.destroy(); } catch (_e) { }
            state.charts.peerCompare = null;
        }

        const palette = ['#06b6d4', '#10b981', '#c084fc', '#f59e0b', '#3b82f6', '#ec4899', '#ef4444', '#84cc16'];
        const rawSeries = data.normalizedSeries || data.series || data.comparison || [];
        const apexSeries = [];

        if (Array.isArray(rawSeries)) {
            rawSeries.forEach(item => {
                const name = String(item.ticker || item.name || '').toUpperCase();
                const pts = item.data || item.points || item.values || [];
                const mapped = pts.map(pt => {
                    if (Array.isArray(pt) && pt.length >= 2) {
                        const tx = typeof pt[0] === 'number' ? pt[0] : Date.parse(pt[0]);
                        return { x: tx, y: Number(pt[1]) };
                    }
                    const tx = pt.x ?? pt.timestamp ?? Date.parse(pt.time || pt.date || '');
                    const ty = pt.y ?? pt.returnPct ?? pt.pct ?? pt.value;
                    return { x: tx, y: Number(ty) };
                }).filter(pt => Number.isFinite(pt.x) && Number.isFinite(pt.y));
                if (name && mapped.length > 0) {
                    apexSeries.push({ name, data: mapped });
                }
            });
        } else if (rawSeries && typeof rawSeries === 'object') {
            Object.entries(rawSeries).forEach(([ticker, pts]) => {
                if (!Array.isArray(pts)) return;
                const mapped = pts.map(pt => {
                    const tx = pt.x ?? pt.timestamp ?? Date.parse(pt.time || pt.date || '');
                    const ty = pt.y ?? pt.returnPct ?? pt.pct ?? pt.value;
                    return { x: tx, y: Number(ty) };
                }).filter(pt => Number.isFinite(pt.x) && Number.isFinite(pt.y));
                if (mapped.length > 0) {
                    apexSeries.push({ name: ticker.toUpperCase(), data: mapped });
                }
            });
        }

        if (chartContainer) {
            chartContainer.innerHTML = '';
            if (apexSeries.length > 0) {
                const themeOpts = (typeof getChartThemeDefaults === 'function')
                    ? getChartThemeDefaults()
                    : { themeMode: 'dark', labelColor: '#94a3b8', axisBorderColor: 'rgba(255,255,255,0.08)', gridBorderColor: 'rgba(255,255,255,0.05)', tooltipTheme: 'dark' };
                const options = {
                    series: apexSeries,
                    chart: {
                        id: 'peerComparisonChartInstance',
                        type: 'line',
                        height: 300,
                        background: 'transparent',
                        toolbar: { show: true, tools: { download: true, zoom: true, pan: true, reset: true } },
                        animations: { enabled: false }
                    },
                    theme: { mode: themeOpts.themeMode },
                    colors: palette,
                    stroke: { width: 2.3, curve: 'smooth' },
                    annotations: {
                        yaxis: [{ y: 0, borderColor: 'rgba(148, 163, 184, 0.45)', strokeDashArray: 4 }]
                    },
                    xaxis: {
                        type: 'datetime',
                        labels: { style: { colors: themeOpts.labelColor, fontSize: '10px', fontFamily: 'JetBrains Mono' } },
                        axisBorder: { color: themeOpts.axisBorderColor }
                    },
                    yaxis: {
                        labels: {
                            style: { colors: themeOpts.labelColor, fontSize: '10px', fontFamily: 'JetBrains Mono' },
                            formatter: val => `${Number(val) > 0 ? '+' : ''}${Number(val).toFixed(1)}%`
                        }
                    },
                    grid: { borderColor: themeOpts.gridBorderColor, strokeDashArray: 3 },
                    legend: { position: 'top', labels: { colors: themeOpts.labelColor } },
                    tooltip: {
                        theme: themeOpts.tooltipTheme,
                        shared: true,
                        x: { format: 'dd MMM yyyy' },
                        y: { formatter: val => `${Number(val) > 0 ? '+' : ''}${Number(val).toFixed(2)}%` }
                    }
                };
                state.charts.peerCompare = new ApexCharts(chartContainer, options);
                await state.charts.peerCompare.render();
            } else {
                chartContainer.innerHTML = '<div class="peer-empty-hint">No overlapping normalized price history returned for the selected tickers.</div>';
            }
        }

        // 2. Render Pearson Correlation Matrix Table
        const corrSource = data.correlationMatrix || data.correlations || data.correlation || null;
        if (corrContainer) {
            let labels = [];
            let getCell = () => null;

            if (corrSource && Array.isArray(corrSource.matrix) && Array.isArray(corrSource.tickers)) {
                labels = corrSource.tickers.map(t => String(t).toUpperCase());
                getCell = (r, c) => corrSource.matrix[r]?.[c];
            } else if (corrSource && typeof corrSource === 'object' && !Array.isArray(corrSource)) {
                labels = Object.keys(corrSource).map(t => String(t).toUpperCase());
                getCell = (r, c) => {
                    const rk = Object.keys(corrSource)[r];
                    const ck = Object.keys(corrSource)[c];
                    return corrSource[rk]?.[ck];
                };
            }

            if (labels.length > 0) {
                const headerCells = labels.map(sym => `<th>${escapeHtml(sym)}</th>`).join('');
                const bodyRows = labels.map((rowSym, rIdx) => {
                    const cells = labels.map((_, cIdx) => {
                        const rawVal = getCell(rIdx, cIdx);
                        const num = typeof rawVal === 'number' && Number.isFinite(rawVal) ? rawVal : null;
                        const styleObj = _peerCorrelationColor(num);
                        return `<td class="mono peer-corr-cell" style="background: ${styleObj.bg}; color: ${styleObj.color};">${num !== null ? num.toFixed(2) : '--'}</td>`;
                    }).join('');
                    return `<tr><th class="mono">${escapeHtml(rowSym)}</th>${cells}</tr>`;
                }).join('');
                corrContainer.innerHTML = `<table class="peer-data-table peer-corr-table"><thead><tr><th></th>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table>`;
            } else {
                corrContainer.innerHTML = '<div class="peer-empty-hint">Insufficient overlapping daily returns to calculate correlation matrix.</div>';
            }
        }

        // 3. Render Factor Scorecard Table
        const rawScorecard = data.scorecard || data.peers || data.summaries || data.metrics || [];
        let rows = [];
        if (Array.isArray(rawScorecard)) {
            rows = rawScorecard;
        } else if (rawScorecard && typeof rawScorecard === 'object') {
            rows = Object.entries(rawScorecard).map(([ticker, info]) => ({ ticker, ...(info || {}) }));
        }

        if (scoreContainer) {
            if (rows.length > 0) {
                const baseCurr = (typeof getUserBaseCurrency === 'function') ? getUserBaseCurrency() : 'USD';
                const rowHtml = rows.map(r => {
                    const sym = String(r.ticker || r.symbol || '').toUpperCase();
                    const curr = r.currency || 'USD';
                    const priceVal = typeof r.price === 'number' ? r.price : (typeof r.currentPrice === 'number' ? r.currentPrice : null);
                    const priceStr = (priceVal !== null && typeof formatPrice === 'function') ? formatPrice(priceVal, curr, baseCurr) : '--';
                    const perPct = typeof r.periodReturnPct === 'number' ? r.periodReturnPct : (typeof r.periodPct === 'number' ? r.periodPct : null);
                    const dayPct = typeof r.changePercent === 'number' ? r.changePercent : (typeof r.dayPct === 'number' ? r.dayPct : null);
                    const peVal = r.peRatio ?? r.pe ?? null;
                    const peStr = (typeof peVal === 'number' && Number.isFinite(peVal)) ? `${peVal.toFixed(1)}x` : '--';
                    const mcapVal = typeof r.marketCap === 'number' ? r.marketCap : null;
                    const mcapStr = (mcapVal !== null && typeof formatCompactPrice === 'function') ? formatCompactPrice(mcapVal, curr, baseCurr) : '--';
                    const rsiVal = typeof r.rsi === 'number' && Number.isFinite(r.rsi) ? r.rsi.toFixed(1) : '--';
                    const cmfVal = typeof r.cmf === 'number' && Number.isFinite(r.cmf) ? `${r.cmf > 0 ? '+' : ''}${r.cmf.toFixed(3)}` : '--';
                    const convVal = typeof r.convictionScore === 'number' ? r.convictionScore : (typeof r.conviction === 'number' ? r.conviction : null);
                    const convStr = convVal !== null ? `${convVal.toFixed(0)}%` : '--';
                    const perColor = perPct === null ? 'var(--text-muted)' : (perPct >= 0 ? 'var(--accent-green)' : 'var(--accent-red)');
                    const dayColor = dayPct === null ? 'var(--text-muted)' : (dayPct >= 0 ? 'var(--accent-green)' : 'var(--accent-red)');

                    return `
                        <tr>
                            <td class="mono" style="font-weight: 700;">${escapeHtml(sym)}</td>
                            <td class="mono">${escapeHtml(priceStr)}</td>
                            <td class="mono" style="color: ${perColor}; font-weight: 700;">${perPct !== null ? `${perPct >= 0 ? '+' : ''}${perPct.toFixed(2)}%` : '--'}</td>
                            <td class="mono" style="color: ${dayColor};">${dayPct !== null ? `${dayPct >= 0 ? '+' : ''}${dayPct.toFixed(2)}%` : '--'}</td>
                            <td class="mono">${escapeHtml(peStr)}</td>
                            <td class="mono">${escapeHtml(mcapStr)}</td>
                            <td class="mono">${escapeHtml(rsiVal)}</td>
                            <td class="mono">${escapeHtml(cmfVal)}</td>
                            <td class="mono">${escapeHtml(convStr)}</td>
                        </tr>
                    `;
                }).join('');

                scoreContainer.innerHTML = `
                    <table class="peer-data-table peer-scorecard-table">
                        <thead>
                            <tr>
                                <th>Ticker</th>
                                <th>Price</th>
                                <th>Period %</th>
                                <th>1D %</th>
                                <th>P/E</th>
                                <th>Mkt Cap</th>
                                <th>RSI</th>
                                <th>CMF</th>
                                <th>Conviction</th>
                            </tr>
                        </thead>
                        <tbody>${rowHtml}</tbody>
                    </table>`;
            } else {
                scoreContainer.innerHTML = '<div class="peer-empty-hint">No peer scorecard metrics returned.</div>';
            }
        }

        const loadedCount = apexSeries.length || rows.length || tickers.length;
        setStatus(`Compared ${loadedCount} assets over ${period.toUpperCase()} period.`, 'success');
    } catch (err) {
        console.error('[runPeerComparison] Error:', err);
        setStatus(err.message || 'Unable to complete peer comparison.', 'error');
        if (typeof showToast === 'function') showToast(err.message || 'Peer comparison failed.', 'error');
    } finally {
        if (btn) btn.disabled = false;
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }
}

if (typeof window !== 'undefined') {
    window.setCopilotPersona = setCopilotPersona;
    window.forceResynthesizeAI = forceResynthesizeAI;
    window.updateATRPositionSizer = updateATRPositionSizer;
    window.seedPeerComparisonDefaults = seedPeerComparisonDefaults;
    window.runPeerComparison = runPeerComparison;
}

async function handleCopilotSubmit() {
    const input = document.getElementById('copilotInput');
    const question = input?.value.trim();
    if (!question) return;

    if (input) input.value = '';
    await askCopilot(question);
}

function askCopilotPrompt(question) {
    askCopilot(question);
}

function clearCopilotChat() {
    if (state.copilotHistory && state.activeTicker) {
        state.copilotHistory[state.activeTicker] = [];
    }
    const container = document.getElementById('copilotMessages');
    if (!container) return;
    container.innerHTML = `
        <div class="chat-bubble chat-bubble-ai">
            👋 Hello! I am your <strong>FinDashIQ AI Copilot</strong>. I analyze real-time technical indicators, momentum oscillators, institutional capital flow, and historical backtests. Ask me anything about the selected stock!
        </div>
    `;
}

function formatInlineMarkdown(str) {
    let out = str;
    const inlineCodes = [];
    out = out.replace(/`([^`\n]+)`/g, (_m, code) => {
        const idx = inlineCodes.length;
        inlineCodes.push(`<code class="copilot-inline-code">${code}</code>`);
        return `@@INLINECODE_${idx}@@`;
    });
    out = out.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    inlineCodes.forEach((html, idx) => {
        out = out.replace(`@@INLINECODE_${idx}@@`, html);
    });
    return out;
}

function formatMarkdownResponse(text) {
    if (!text) return '';

    const escaped = (typeof escapeHtml === 'function')
        ? escapeHtml(text)
        : String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');

    // Protect fenced code blocks first
    const codeBlocks = [];
    const withPlaceholders = escaped.replace(/```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g, (_m, lang, body) => {
        const idx = codeBlocks.length;
        const cleanLang = lang || 'code';
        codeBlocks.push(
            `<div class="copilot-code-block">` +
            `<div class="copilot-code-header"><span class="mono">${cleanLang}</span></div>` +
            `<pre><code>${body.replace(/\n$/, '')}</code></pre>` +
            `</div>`
        );
        return `\n@@CODEBLOCK_${idx}@@\n`;
    });

    const lines = withPlaceholders.split(/\r?\n/);
    const htmlParts = [];
    let i = 0;

    while (i < lines.length) {
        const rawLine = lines[i];
        const trimmed = rawLine.trim();

        const blockMatch = trimmed.match(/^@@CODEBLOCK_(\d+)@@$/);
        if (blockMatch) {
            htmlParts.push(codeBlocks[Number(blockMatch[1])] || '');
            i++;
            continue;
        }

        // Markdown tables
        if (
            trimmed.startsWith('|') &&
            i + 1 < lines.length &&
            /^\|?[\s:\-|]+\|?$/.test(lines[i + 1].trim()) &&
            lines[i + 1].includes('-')
        ) {
            const parseRow = (rowStr) => rowStr.replace(/^\||\|$/g, '').split('|').map(c => formatInlineMarkdown(c.trim()));
            const headers = parseRow(trimmed);
            i += 2;
            const bodyRows = [];
            while (i < lines.length && lines[i].trim().startsWith('|')) {
                bodyRows.push(parseRow(lines[i].trim()));
                i++;
            }
            const thHtml = headers.map(h => `<th>${h}</th>`).join('');
            const trHtml = bodyRows.map(cols => `<tr>${cols.map(c => `<td>${c}</td>`).join('')}</tr>`).join('');
            htmlParts.push(`<table class="copilot-table"><thead><tr>${thHtml}</tr></thead><tbody>${trHtml}</tbody></table>`);
            continue;
        }

        // Headings
        const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
        if (hMatch) {
            const level = Math.min(4, Math.max(2, hMatch[1].length));
            htmlParts.push(`<h${level}>${formatInlineMarkdown(hMatch[2])}</h${level}>`);
            i++;
            continue;
        }

        // Unordered list
        if (/^(?:[-*•])\s+/.test(trimmed)) {
            const items = [];
            while (i < lines.length && /^(?:[-*•])\s+/.test(lines[i].trim())) {
                items.push(`<li>${formatInlineMarkdown(lines[i].trim().replace(/^(?:[-*•])\s+/, ''))}</li>`);
                i++;
            }
            htmlParts.push(`<ul>${items.join('')}</ul>`);
            continue;
        }

        // Ordered list
        if (/^\d+\.\s+/.test(trimmed)) {
            const items = [];
            while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
                items.push(`<li>${formatInlineMarkdown(lines[i].trim().replace(/^\d+\.\s+/, ''))}</li>`);
                i++;
            }
            htmlParts.push(`<ol>${items.join('')}</ol>`);
            continue;
        }

        if (!trimmed) {
            i++;
            continue;
        }

        const paraLines = [];
        while (
            i < lines.length &&
            lines[i].trim() &&
            !/^(#{1,4})\s+/.test(lines[i].trim()) &&
            !/^(?:[-*•])\s+/.test(lines[i].trim()) &&
            !/^\d+\.\s+/.test(lines[i].trim()) &&
            !/^@@CODEBLOCK_(\d+)@@$/.test(lines[i].trim())
        ) {
            paraLines.push(formatInlineMarkdown(lines[i].trim()));
            i++;
        }
        htmlParts.push(`<p style="margin: 0 0 6px;">${paraLines.join('<br>')}</p>`);
    }

    return `<div class="copilot-md">${htmlParts.join('')}</div>`;
}

function attachCopilotToolbar(bubbleEl, rawAnswer, metaLabel = '') {
    if (!bubbleEl) return;
    const oldBar = bubbleEl.querySelector('.copilot-msg-toolbar');
    if (oldBar) oldBar.remove();

    const bar = document.createElement('div');
    bar.className = 'copilot-msg-toolbar';

    const metaSpan = document.createElement('span');
    metaSpan.textContent = metaLabel || '';

    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'copilot-copy-btn';
    copyBtn.innerHTML = '<i data-lucide="copy" style="width: 11px; height: 11px;"></i><span>Copy</span>';
    copyBtn.addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText(rawAnswer || bubbleEl.innerText || '');
            copyBtn.innerHTML = '<i data-lucide="check" style="width: 11px; height: 11px;"></i><span>Copied</span>';
            if (typeof showToast === 'function') showToast('Answer copied to clipboard.', 'success', 2200);
        } catch (_err) {
            if (typeof showToast === 'function') showToast('Could not access clipboard.', 'warning', 2500);
        }
        if (typeof refreshIcons === 'function') refreshIcons(copyBtn);
    });

    bar.appendChild(metaSpan);
    bar.appendChild(copyBtn);
    bubbleEl.appendChild(bar);
    if (typeof refreshIcons === 'function') refreshIcons(bar);
}

async function askCopilot(question) {
    const container = document.getElementById('copilotMessages');
    if (!container) return;

    const ticker = (state.activeTicker || 'STOCK').toUpperCase();
    if (!state.copilotHistory || Array.isArray(state.copilotHistory)) {
        state.copilotHistory = {};
    }
    const tickerHistory = Array.isArray(state.copilotHistory[ticker]) ? state.copilotHistory[ticker] : [];

    const userBubble = document.createElement('div');
    userBubble.className = 'chat-bubble chat-bubble-user';
    userBubble.textContent = question;
    container.appendChild(userBubble);

    const aiBubble = document.createElement('div');
    aiBubble.className = 'chat-bubble chat-bubble-ai copilot-streaming-cursor';
    aiBubble.innerHTML = '<em>Streaming quantitative insights...</em>';
    container.appendChild(aiBubble);
    container.scrollTop = container.scrollHeight;

    const stock = state.stocksData[ticker] || {};
    if (state.isDemoMode || !state.user) {
        const ai = stock.aiAnalysis || {};
        const demoReply = ai.executiveThesis
            ? `${ai.executiveThesis}

*(Live multi-provider streaming requires signing in.)*`
            : `Demo mode preview loaded for **${ticker}**. Sign in to stream multi-provider AI answers.`;
        aiBubble.classList.remove('copilot-streaming-cursor');
        aiBubble.innerHTML = formatMarkdownResponse(demoReply);
        attachCopilotToolbar(aiBubble, demoReply, 'Demo Mode');
        return;
    }

    const aiCfg = (typeof getActiveAIRequestConfig === 'function')
        ? getActiveAIRequestConfig()
        : { provider: 'gemini', apiKey: state.aiSettings?.apiKey || '', model: state.aiSettings?.model || 'gemini-4-hydrogen', hasKey: Boolean(state.aiSettings?.hasKey) };

    const reqPayload = {
        ticker: ticker,
        question: question,
        persona: state.copilotPersona || 'copilot',
        stockData: stock,
        chatHistory: tickerHistory.slice(-8),
        provider: aiCfg.provider,
        apiKey: aiCfg.apiKey,
        model: aiCfg.model
    };

    try {
        let answerRaw = '';
        let activeMeta = `${aiCfg.provider || 'builtin'} · ${aiCfg.model || 'quant'}`;

        const response = await fetch('/api/ai-chat/stream', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(reqPayload)
        });

        if (response.ok && response.body && typeof response.body.getReader === 'function') {
            const reader = response.body.getReader();
            const decoder = new TextDecoder('utf-8');
            let buffer = '';

            while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const parts = buffer.split('\n\n');
                buffer = parts.pop() || '';

                for (const block of parts) {
                    const line = block.trim();
                    if (!line.startsWith('data:')) continue;
                    try {
                        const evt = JSON.parse(line.slice(5).trim());
                        if (evt.type === 'meta') {
                            activeMeta = `${evt.provider || aiCfg.provider} · ${evt.model || aiCfg.model}`;
                        } else if (evt.type === 'delta' && evt.delta) {
                            answerRaw += evt.delta;
                            aiBubble.innerHTML = formatMarkdownResponse(answerRaw);
                            container.scrollTop = container.scrollHeight;
                        } else if (evt.type === 'done') {
                            if (evt.answer) answerRaw = evt.answer;
                            if (evt.model) activeMeta = `${evt.provider || aiCfg.provider} · ${evt.model}`;
                        } else if (evt.type === 'error' && evt.error) {
                            answerRaw = answerRaw || `⚠️ ${evt.error}`;
                        }
                    } catch (_parseErr) { }
                }
            }
        } else {
            const fallbackRes = await fetch('/api/ai-chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(reqPayload)
            });
            const data = await fallbackRes.json();
            answerRaw = data.answer || data.error || 'I could not generate an answer.';
        }

        if (!answerRaw) answerRaw = 'I could not generate an answer.';

        if (answerRaw.includes('quota') || answerRaw.includes('429') || answerRaw.includes('Quota exceeded')) {
            if (aiCfg.hasKey || (aiCfg.apiKey && aiCfg.apiKey.length > 6)) updateAIBadges('quota_exceeded');
        } else if (aiCfg.hasKey || (aiCfg.apiKey && aiCfg.apiKey.length > 6)) {
            updateAIBadges('active');
        }

        aiBubble.classList.remove('copilot-streaming-cursor');
        aiBubble.innerHTML = formatMarkdownResponse(answerRaw);
        attachCopilotToolbar(aiBubble, answerRaw, activeMeta);

        tickerHistory.push({ role: 'user', content: question });
        tickerHistory.push({ role: 'assistant', content: answerRaw });
        state.copilotHistory[ticker] = tickerHistory.slice(-12);
    } catch (err) {
        aiBubble.classList.remove('copilot-streaming-cursor');
        const safeErr = (typeof escapeHtml === 'function') ? escapeHtml(err.message) : String(err.message || '');
        aiBubble.innerHTML = `<span style="color: var(--accent-red);">Error querying AI: ${safeErr}</span>`;
    }

    container.scrollTop = container.scrollHeight;
}

function renderTechnicalSignals(signals) {
    const overall = signals.overall || 'Neutral';
    const bullish = signals.bullishCount || 0;
    const bearish = signals.bearishCount || 0;
    const neutral = signals.neutralCount || 0;
    const total = Math.max(1, bullish + bearish + neutral);

    const overallBadge = document.getElementById('overallRatingBadge');
    const countBadge = document.getElementById('signalsCountBadge');

    let badgeClass = 'badge-neutral';
    let iconName = 'minus';
    if (overall.includes('Buy')) {
        badgeClass = 'badge-bullish';
        iconName = 'trending-up';
    } else if (overall.includes('Sell')) {
        badgeClass = 'badge-bearish';
        iconName = 'trending-down';
    }

    if (overallBadge) {
        overallBadge.className = `overall-rating-badge ${badgeClass}`;
        overallBadge.innerHTML = `<i data-lucide="${iconName}"></i> <span>${overall}</span>`;
    }

    if (countBadge) {
        countBadge.className = `badge-pill ${badgeClass}`;
        countBadge.textContent = `${bullish} Bullish / ${bearish} Bearish`;
    }

    // Update Fundamentals Tab Badge
    const tabBadgeSignals = document.getElementById('tabBadgeSignals');
    const mobileBadgeSignals = document.getElementById('mobileBadgeSignals');
    if (tabBadgeSignals) {
        tabBadgeSignals.textContent = overall;
        tabBadgeSignals.className = `tab-mini-badge ${badgeClass}`;
    }
    if (mobileBadgeSignals) {
        mobileBadgeSignals.textContent = overall;
        mobileBadgeSignals.className = `tab-mini-badge ${badgeClass}`;
    }
    updateMobileTabState(state.activeMainTab);


    setText('bullishCount', bullish);
    setText('neutralCount', neutral);
    setText('bearishCount', bearish);

    const meterBullish = document.getElementById('meterBullish');
    const meterNeutral = document.getElementById('meterNeutral');
    const meterBearish = document.getElementById('meterBearish');

    if (meterBullish) meterBullish.style.width = `${(bullish / total) * 100}%`;
    if (meterNeutral) meterNeutral.style.width = `${(neutral / total) * 100}%`;
    if (meterBearish) meterBearish.style.width = `${(bearish / total) * 100}%`;

    // Render Individual Signal Rows
    const listContainer = document.getElementById('signalsList');
    if (listContainer) {
        listContainer.innerHTML = '';
        const indicators = signals.indicators || {};
        const stock = state.stocksData[state.activeTicker];
        const instCurr = stock?.profile?.currency || 'USD';
        const baseCurr = getUserBaseCurrency();

        for (const [key, item] of Object.entries(indicators)) {
            const row = document.createElement('div');
            row.className = 'signal-row';

            let statusClass = 'badge-neutral';
            if (item.status === 'bullish') statusClass = 'badge-bullish';
            if (item.status === 'bearish') statusClass = 'badge-bearish';

            let valDisplay = item.value;
            if (typeof item.value === 'number' && (key === 'SuperTrend' || key === 'VWAP' || key === 'SMA_50' || key === 'SMA_20')) {
                valDisplay = formatPrice(item.value, instCurr, baseCurr);
            } else if (typeof item.value === 'string' && item.value.startsWith('ATR: $')) {
                const num = parseFloat(item.value.replace(/[^0-9.]/g, ''));
                if (!isNaN(num)) valDisplay = `ATR: ±${formatPrice(num, instCurr, baseCurr)}`;
            }

            row.innerHTML = `
                <div class="signal-name-desc">
                    <span class="signal-name">${key.replace('_', ' ')}</span>
                    <span class="signal-desc">${item.desc || ''}</span>
                </div>
                <div style="display: flex; align-items: center; gap: 8px;">
                    ${valDisplay !== undefined ? `<span class="mono" style="font-size: 0.85rem; font-weight: 700; color: var(--text-primary);">${valDisplay}</span>` : ''}
                    <span class="badge-pill ${statusClass}">${item.signal}</span>
                </div>
            `;
            listContainer.appendChild(row);
        }
    }
}

// -------------------------------------------------------------
// INSTITUTIONAL QUANTITATIVE BACKTESTING STUDIO & ENGINE
// -------------------------------------------------------------

// Active backtest result cache
let _currentBacktestResult = null;

// Dynamic On-Demand Script Loader for ApexCharts (Reduces Initial Payload by ~455 KiB)
let _apexChartsPromise = null;

// =============================================================
// ADD STOCK & COMPANY SEARCH MODAL CONTROLLER
// =============================================================

let stockSearchDebounceTimer = null;
let activeSearchAbortController = null;

let stockSearchModalMode = 'watchlist'; // 'watchlist' | 'deep-dive' | 'alert' | 'universe' | 'backtest'



function openAddStockModal(mode = 'watchlist', initialQuery = '') {
    stockSearchModalMode = mode;
    const modal = document.getElementById('addStockModal');
    const input = document.getElementById('stockSearchModalInput');
    const clearBtn = document.getElementById('stockSearchClearBtn');
    const spinner = document.getElementById('stockSearchSpinner');
    const resultsList = document.getElementById('stockSearchResultsList');
    const titleEl = document.getElementById('stockSearchModalTitle');
    const subtitleEl = document.getElementById('stockSearchModalSubtitle');
    const iconEl = document.getElementById('stockSearchModalIcon');
    const footerNoteEl = document.getElementById('stockSearchModalFooterNote');
    const doneBtn = document.getElementById('stockSearchDoneBtn') || document.querySelector('#addStockModal .btn-stock-search-done');
    const suggRow = document.getElementById('stockSearchSuggestionsRow');

    if (!modal) return;

    if (mode === 'alert') {
        if (titleEl) titleEl.textContent = 'Search Stock for Signal Alert';
        if (subtitleEl) subtitleEl.textContent = 'Search by company name or ticker symbol to configure signal alert trigger';
        if (iconEl) iconEl.innerHTML = `<i data-lucide="bell-plus" style="color: var(--accent-purple); width: 22px; height: 22px;"></i>`;
        if (footerNoteEl) footerNoteEl.textContent = 'Select any stock or ETF to populate into the Signal Alert Trigger configurator.';
        if (input) input.placeholder = 'e.g. Apple, PayPal, Infineon, SAP, NVDA, TSLA...';
        if (doneBtn) doneBtn.textContent = 'Close';
    } else if (mode === 'deep-dive') {
        if (titleEl) titleEl.textContent = 'Search Stock for Deep Dive';
        if (subtitleEl) subtitleEl.textContent = 'Search by company name or ticker symbol to analyze in Deep-Dive terminal';
        if (iconEl) iconEl.innerHTML = `<i data-lucide="sparkles" style="color: var(--accent-cyan); width: 22px; height: 22px;"></i>`;
        if (footerNoteEl) footerNoteEl.textContent = 'Select any exchange listing to load full technical and AI analysis in the Deep-Dive terminal.';
        if (input) input.placeholder = 'e.g. Apple, PayPal, Infineon, SAP, NVDA, TSLA...';
        if (doneBtn) doneBtn.textContent = 'Close';
    } else if (mode === 'universe' || mode === 'scanner') {
        if (titleEl) titleEl.textContent = 'Add Stock to Monitoring Universe';
        if (subtitleEl) subtitleEl.textContent = 'Search global stocks & ETFs to expand automated background scanner coverage';
        if (iconEl) iconEl.innerHTML = `<i data-lucide="layers-plus" style="color: var(--accent-blue); width: 22px; height: 22px;"></i>`;
        if (footerNoteEl) footerNoteEl.textContent = 'Added stocks are validated via live market data feeds and continuously monitored in background scans.';
        if (input) input.placeholder = 'e.g. Apple, PayPal, Infineon, SAP, NVDA, TSLA...';
        if (doneBtn) doneBtn.textContent = 'Done';

        if (!state.scannerUniverseTickers || state.scannerUniverseTickers.size === 0) {
            loadScannerUniverseTickers();
        }
    } else if (mode === 'backtest') {
        if (titleEl) titleEl.textContent = 'Search Asset for Backtesting';
        if (subtitleEl) subtitleEl.textContent = 'Search global equities & ETFs across international exchanges to run simulation';
        if (iconEl) iconEl.innerHTML = `<i data-lucide="play-circle" style="color: var(--accent-cyan); width: 22px; height: 22px;"></i>`;
        if (footerNoteEl) footerNoteEl.textContent = 'Click any stock or ETF to immediately load historical data and backtest strategies in the Studio.';
        if (input) input.placeholder = 'Search company name or ticker symbol (e.g. NVDA, AAPL, SAP.DE)...';
        if (doneBtn) doneBtn.textContent = 'Close';
        if (suggRow) {
            suggRow.innerHTML = `
                <span class="stock-search-suggestions-label">Quick Assets:</span>
                <button type="button" class="stock-search-chip" onclick="setStockSearchQuery('NVDA')">NVDA</button>
                <button type="button" class="stock-search-chip" onclick="setStockSearchQuery('AAPL')">AAPL</button>
                <button type="button" class="stock-search-chip" onclick="setStockSearchQuery('MSFT')">MSFT</button>
                <button type="button" class="stock-search-chip" onclick="setStockSearchQuery('TSLA')">TSLA</button>
                <button type="button" class="stock-search-chip" onclick="setStockSearchQuery('SAP')">SAP</button>
                <button type="button" class="stock-search-chip" onclick="setStockSearchQuery('PLTR')">PLTR</button>
                <button type="button" class="stock-search-chip" onclick="setStockSearchQuery('SPY')">SPY</button>
                <button type="button" class="stock-search-chip" onclick="setStockSearchQuery('QQQ')">QQQ</button>
            `;
        }
    } else {
        if (titleEl) titleEl.textContent = 'Add Stock to Watchlist';
        if (subtitleEl) subtitleEl.textContent = 'Search by company name or ticker symbol with exchange disambiguation';
        if (iconEl) iconEl.innerHTML = `<i data-lucide="plus-circle" style="color: var(--accent-cyan); width: 22px; height: 22px;"></i>`;
        if (footerNoteEl) footerNoteEl.textContent = 'Added stocks immediately sync to your personalized profile and compute quantitative indicators.';
        if (input) input.placeholder = 'e.g. Apple, PayPal, Infineon, SAP, NVDA, TSLA...';
        if (doneBtn) doneBtn.textContent = 'Done';
        if (suggRow) {
            suggRow.innerHTML = `
                <span class="stock-search-suggestions-label">Popular:</span>
                <button type="button" class="stock-search-chip" onclick="setStockSearchQuery('Apple')">Apple</button>
                <button type="button" class="stock-search-chip" onclick="setStockSearchQuery('NVIDIA')">NVIDIA</button>
                <button type="button" class="stock-search-chip" onclick="setStockSearchQuery('PayPal')">PayPal</button>
                <button type="button" class="stock-search-chip" onclick="setStockSearchQuery('Infineon')">Infineon</button>
                <button type="button" class="stock-search-chip" onclick="setStockSearchQuery('SAP')">SAP</button>
                <button type="button" class="stock-search-chip" onclick="setStockSearchQuery('Microsoft')">Microsoft</button>
                <button type="button" class="stock-search-chip" onclick="setStockSearchQuery('Clean Energy')">Clean Energy</button>
            `;
        }
    }

    // Reset input state
    if (input) input.value = initialQuery || '';
    if (clearBtn) clearBtn.style.display = initialQuery ? 'flex' : 'none';
    if (spinner) spinner.style.display = 'none';

    // Show initial prompt or trigger search
    if (initialQuery) {
        handleStockSearchInput(initialQuery);
    } else if (resultsList) {
        resultsList.innerHTML = `
            <div class="stock-search-empty-state">
                <div class="stock-search-empty-icon">
                    <i data-lucide="search" style="width: 32px; height: 32px; color: var(--text-muted);"></i>
                </div>
                <div class="stock-search-empty-text">Type a company name or ticker symbol to begin searching</div>
                <div class="stock-search-empty-subtext">If multiple listings or international exchanges exist (e.g. Frankfurt, XETRA, NASDAQ), all matching options will be presented for disambiguation.</div>
            </div>
        `;
    }

    modal.style.display = 'flex';
    setTimeout(() => {
        input?.focus();
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }, 50);
}

function closeAddStockModal() {
    const modal = document.getElementById('addStockModal');
    if (modal) modal.style.display = 'none';
    if (activeSearchAbortController) {
        activeSearchAbortController.abort();
        activeSearchAbortController = null;
    }
}

function clearStockSearchInput() {
    const input = document.getElementById('stockSearchModalInput');
    const clearBtn = document.getElementById('stockSearchClearBtn');
    const spinner = document.getElementById('stockSearchSpinner');
    const resultsList = document.getElementById('stockSearchResultsList');

    if (input) {
        input.value = '';
        input.focus();
    }
    if (clearBtn) clearBtn.style.display = 'none';
    if (spinner) spinner.style.display = 'none';

    if (resultsList) {
        resultsList.innerHTML = `
            <div class="stock-search-empty-state">
                <div class="stock-search-empty-icon">
                    <i data-lucide="search" style="width: 32px; height: 32px; color: var(--text-muted);"></i>
                </div>
                <div class="stock-search-empty-text">Type a company name or ticker symbol to begin searching</div>
                <div class="stock-search-empty-subtext">If multiple listings or international exchanges exist (e.g. Frankfurt, XETRA, NASDAQ), all matching options will be presented for disambiguation.</div>
            </div>
        `;
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }
}

function setStockSearchQuery(query) {
    const input = document.getElementById('stockSearchModalInput');
    if (input) {
        input.value = query;
        handleStockSearchInput(query);
    }
}

function handleStockSearchInput(query) {
    const clearBtn = document.getElementById('stockSearchClearBtn');
    const clean = String(query || '').trim();

    if (clearBtn) {
        clearBtn.style.display = clean.length > 0 ? 'flex' : 'none';
    }

    if (stockSearchDebounceTimer) {
        clearTimeout(stockSearchDebounceTimer);
    }

    if (!clean) {
        clearStockSearchInput();
        return;
    }

    stockSearchDebounceTimer = setTimeout(() => {
        performStockSearch(clean);
    }, 250);
}

async function performStockSearch(query) {
    const spinner = document.getElementById('stockSearchSpinner');
    const resultsList = document.getElementById('stockSearchResultsList');
    if (!resultsList) return;

    if (spinner) spinner.style.display = 'flex';

    if (activeSearchAbortController) {
        activeSearchAbortController.abort();
    }
    activeSearchAbortController = new AbortController();

    // Batch resolution for multiple comma-separated companies/tickers
    if (query.includes(',')) {
        try {
            const batchResp = await fetch('/api/stocks/resolve', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ query: query }),
                signal: activeSearchAbortController.signal
            });
            if (batchResp.ok) {
                const batchData = await batchResp.json();
                const rawResolved = batchData.resolved || [];
                const seenBatch = new Set();
                const resolved = [];
                for (const item of rawResolved) {
                    const tk = String(item.ticker || '').toUpperCase().trim();
                    if (tk && !seenBatch.has(tk)) {
                        seenBatch.add(tk);
                        resolved.push(item);
                    }
                }
                if (resolved.length > 0) {
                    const isUniMode = stockSearchModalMode === 'universe' || stockSearchModalMode === 'scanner';
                    const inWatchlist = (t) => state.watchlistTickers.includes(t);
                    const inUniverse = (t) => Boolean(state.scannerUniverseTickers && state.scannerUniverseTickers.has(t.toUpperCase()));

                    const unaddedWatchlist = resolved.filter(r => !inWatchlist(r.ticker));
                    const unaddedUniverse = resolved.filter(r => !inUniverse(r.ticker));

                    let batchHeaderHtml = '';
                    if (stockSearchModalMode === 'watchlist' && unaddedWatchlist.length > 1) {
                        batchHeaderHtml = `
                            <div style="display: flex; align-items: center; justify-content: space-between; padding: 10px 14px; background: rgba(6, 182, 212, 0.08); border: 1px solid rgba(6, 182, 212, 0.2); border-radius: var(--radius-sm); margin-bottom: 8px;">
                                <span style="font-size: 0.82rem; font-weight: 600; color: var(--accent-cyan);">${resolved.length} stocks resolved</span>
                                <button type="button" class="btn-stock-search-add" onclick="handleAddBatchStocksModal(${JSON.stringify(unaddedWatchlist.map(u => u.ticker)).replace(/"/g, '&quot;')})">
                                    <i data-lucide="plus-circle" style="width: 13px; height: 13px;"></i>
                                    <span>Add All (${unaddedWatchlist.length})</span>
                                </button>
                            </div>
                        `;
                    } else if (isUniMode && unaddedUniverse.length > 1) {
                        batchHeaderHtml = `
                            <div style="display: flex; align-items: center; justify-content: space-between; padding: 10px 14px; background: rgba(59, 130, 246, 0.1); border: 1px solid rgba(59, 130, 246, 0.25); border-radius: var(--radius-sm); margin-bottom: 8px;">
                                <span style="font-size: 0.82rem; font-weight: 600; color: var(--accent-blue);">${resolved.length} stocks resolved</span>
                                <button type="button" class="btn-stock-search-add" onclick="handleAddBatchStocksUniverseModal(${JSON.stringify(unaddedUniverse.map(u => u.ticker)).replace(/"/g, '&quot;')})" style="background: linear-gradient(135deg, #3b82f6, #1d4ed8); border-color: transparent; color: #fff;">
                                    <i data-lucide="plus-circle" style="width: 13px; height: 13px;"></i>
                                    <span>Add All to Universe (${unaddedUniverse.length})</span>
                                </button>
                            </div>
                        `;
                    }

                    resultsList.innerHTML = batchHeaderHtml + resolved.map(item => {
                        const ticker = escapeHtml(item.ticker);
                        const name = escapeHtml(item.name || item.ticker);
                        const exchange = escapeHtml(item.exchange || 'Global');
                        const type = escapeHtml(item.type || 'EQUITY');
                        const isTracked = inWatchlist(item.ticker);
                        const isUni = inUniverse(item.ticker);

                        if (stockSearchModalMode === 'alert') {
                            return `
                                <div class="stock-search-item" data-ticker="${ticker}" data-name="${name}" onclick="handleSelectStockForAlertFromEl(this)" style="cursor: pointer;">
                                    <div class="stock-search-item-left">
                                        <div class="stock-search-ticker-badge" style="background: rgba(139, 92, 246, 0.2); color: #c084fc; border-color: rgba(139, 92, 246, 0.4);">${ticker}</div>
                                        <div class="stock-search-details">
                                            <div class="stock-search-company-name" title="${name}">${name}</div>
                                            <div class="stock-search-meta-row">
                                                <span class="stock-search-tag exchange" title="Listing Exchange">${exchange}</span>
                                                <span class="stock-search-tag type">${type}</span>
                                            </div>
                                        </div>
                                    </div>
                                    <div>
                                        <button type="button" class="btn-stock-search-add" data-ticker="${ticker}" data-name="${name}" onclick="event.stopPropagation(); handleSelectStockForAlertFromEl(this)" style="background: linear-gradient(135deg, #8b5cf6, #2563eb); border-color: transparent; color: #fff;">
                                            <i data-lucide="bell-plus" style="width: 13px; height: 13px;"></i>
                                            <span>Select for Alert</span>
                                        </button>
                                    </div>
                                </div>
                            `;
                        }

                        if (stockSearchModalMode === 'deep-dive') {
                            return `
                                <div class="stock-search-item" onclick="handleOpenDeepDiveFromModal('${ticker}')" style="cursor: pointer;">
                                    <div class="stock-search-item-left">
                                        <div class="stock-search-ticker-badge">${ticker}</div>
                                        <div class="stock-search-details">
                                            <div class="stock-search-company-name" title="${name}">${name}</div>
                                            <div class="stock-search-meta-row">
                                                <span class="stock-search-tag exchange" title="Listing Exchange">${exchange}</span>
                                                <span class="stock-search-tag type">${type}</span>
                                            </div>
                                        </div>
                                    </div>
                                    <div>
                                        <button type="button" class="btn-stock-search-add" onclick="event.stopPropagation(); handleOpenDeepDiveFromModal('${ticker}')">
                                            <i data-lucide="sparkles" style="width: 13px; height: 13px;"></i>
                                            <span>Open Deep Dive</span>
                                        </button>
                                    </div>
                                </div>
                            `;
                        }

                        if (stockSearchModalMode === 'backtest') {
                            const isAdded = (state.backtestTickers || []).some(t => String(t || '').toUpperCase().trim() === ticker.toUpperCase());
                            const isActive = ticker.toUpperCase() === (state.backtestTicker || '').toUpperCase();
                            return `
                                <div class="stock-search-item ${isActive ? 'active-backtest-item' : ''}" onclick="handleSelectStockForBacktest('${ticker}')" style="cursor: pointer;">
                                    <div class="stock-search-item-left">
                                        <div class="stock-search-ticker-badge" style="background: rgba(6, 182, 212, 0.2); color: #22d3ee; border-color: rgba(6, 182, 212, 0.4);">${ticker}</div>
                                        <div class="stock-search-details">
                                            <div class="stock-search-company-name" title="${name}">
                                                ${name}
                                                ${isActive ? '<span style="margin-left: 6px; font-size: 0.68rem; font-weight: 700; color: var(--accent-cyan); background: rgba(6, 182, 212, 0.15); border: 1px solid rgba(6, 182, 212, 0.3); padding: 1px 6px; border-radius: 4px;">CURRENTLY LOADED</span>' : (isAdded ? '<span style="margin-left: 6px; font-size: 0.68rem; font-weight: 600; color: var(--text-muted); background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border-subtle); padding: 1px 6px; border-radius: 4px;">IN STUDIO</span>' : '')}
                                            </div>
                                            <div class="stock-search-meta-row">
                                                <span class="stock-search-tag exchange" title="Listing Exchange">${exchange}</span>
                                                <span class="stock-search-tag type">${type}</span>
                                            </div>
                                        </div>
                                    </div>
                                    <div style="display: flex; align-items: center; gap: 6px;">
                                        ${isAdded ? `
                                            <button type="button" class="btn-table-remove btn-icon" onclick="event.stopPropagation(); removeBacktestTicker('${ticker}', event); performStockSearch(document.getElementById('stockSearchInput')?.value || '');" title="Remove ${ticker} from Backtest Studio" aria-label="Remove ${ticker}" style="width: 30px; height: 30px;">
                                                <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                                            </button>
                                        ` : ''}
                                        ${isActive ? `
                                            <button type="button" class="btn-stock-search-add added" disabled style="opacity: 0.9; background: rgba(6, 182, 212, 0.18); color: var(--accent-cyan); border-color: rgba(6, 182, 212, 0.4);">
                                                <i data-lucide="check" style="width: 13px; height: 13px;"></i>
                                                <span>Active</span>
                                            </button>
                                        ` : `
                                            <button type="button" class="btn-stock-search-add" onclick="event.stopPropagation(); handleSelectStockForBacktest('${ticker}')" style="background: linear-gradient(135deg, #06b6d4, #3b82f6); border-color: transparent; color: #fff;">
                                                <i data-lucide="play-circle" style="width: 13px; height: 13px;"></i>
                                                <span>${isAdded ? 'Load in Studio' : 'Select for Backtest'}</span>
                                            </button>
                                        `}
                                    </div>
                                </div>
                            `;
                        }

                        if (isUniMode) {
                            return `
                                <div class="stock-search-item">
                                    <div class="stock-search-item-left">
                                        <div class="stock-search-ticker-badge" style="background: rgba(59, 130, 246, 0.15); color: #60a5fa; border-color: rgba(59, 130, 246, 0.35);">${ticker}</div>
                                        <div class="stock-search-details">
                                            <div class="stock-search-company-name" title="${name}">${name}</div>
                                            <div class="stock-search-meta-row">
                                                <span class="stock-search-tag exchange" title="Listing Exchange">${exchange}</span>
                                                <span class="stock-search-tag type">${type}</span>
                                            </div>
                                        </div>
                                    </div>
                                    <div>
                                        ${isUni ? `
                                            <button type="button" class="btn-stock-search-add added" disabled>
                                                <i data-lucide="check" style="width: 13px; height: 13px;"></i>
                                                <span>In Universe</span>
                                            </button>
                                        ` : `
                                            <button type="button" class="btn-stock-search-add" onclick="handleAddStockToUniverseFromModal('${ticker}', this)" style="background: linear-gradient(135deg, #3b82f6, #1d4ed8); border-color: transparent; color: #fff;">
                                                <i data-lucide="plus" style="width: 13px; height: 13px;"></i>
                                                <span>Add to Universe</span>
                                            </button>
                                        `}
                                    </div>
                                </div>
                            `;
                        }

                        return `
                            <div class="stock-search-item">
                                <div class="stock-search-item-left">
                                    <div class="stock-search-ticker-badge">${ticker}</div>
                                    <div class="stock-search-details">
                                        <div class="stock-search-company-name" title="${name}">${name}</div>
                                        <div class="stock-search-meta-row">
                                            <span class="stock-search-tag exchange" title="Listing Exchange">${exchange}</span>
                                            <span class="stock-search-tag type">${type}</span>
                                        </div>
                                    </div>
                                </div>
                                <div>
                                    ${isTracked ? `
                                        <button type="button" class="btn-stock-search-add added" disabled>
                                            <i data-lucide="check" style="width: 13px; height: 13px;"></i>
                                            <span>In Watchlist</span>
                                        </button>
                                    ` : `
                                        <button type="button" class="btn-stock-search-add" onclick="handleAddStockFromModal('${ticker}', this)">
                                            <i data-lucide="plus" style="width: 13px; height: 13px;"></i>
                                            <span>Add</span>
                                        </button>
                                    `}
                                </div>
                            </div>
                        `;
                    }).join('');
                    if (spinner) spinner.style.display = 'none';
                    if (typeof lucide !== 'undefined') lucide.createIcons();
                    return;
                }
            }
        } catch (err) {
            if (err.name === 'AbortError') return;
        }
    }

    try {
        const response = await fetch(`/api/stocks/search?q=${encodeURIComponent(query)}&limit=15`, {
            signal: activeSearchAbortController.signal
        });

        if (!response.ok) {
            throw new Error(`Server returned HTTP ${response.status}`);
        }

        const data = await response.json();
        const rawResults = data.results || [];
        const seenTickers = new Set();
        const results = [];
        for (const item of rawResults) {
            const tk = String(item.ticker || '').toUpperCase().trim();
            if (tk && !seenTickers.has(tk)) {
                seenTickers.add(tk);
                results.push(item);
            }
        }

        if (results.length === 0) {
            resultsList.innerHTML = `
                <div class="stock-search-empty-state">
                    <div class="stock-search-empty-icon">
                        <i data-lucide="alert-circle" style="width: 30px; height: 30px; color: var(--accent-amber);"></i>
                    </div>
                    <div class="stock-search-empty-text">No stocks found for "${escapeHtml(query)}"</div>
                    <div class="stock-search-empty-subtext">Try searching by exact ticker symbol (e.g. <code>NVDA</code>, <code>SAP.DE</code>) or full company name.</div>
                </div>
            `;
        } else {
            resultsList.innerHTML = results.map(item => {
                const ticker = escapeHtml(item.ticker);
                const name = escapeHtml(item.name || item.ticker);
                const exchange = escapeHtml(item.exchange || 'Global');
                const type = escapeHtml(item.type || 'EQUITY');
                const sector = item.sector ? escapeHtml(item.sector) : '';
                const isTracked = state.watchlistTickers.includes(item.ticker);
                const isUni = Boolean(state.scannerUniverseTickers && state.scannerUniverseTickers.has(item.ticker.toUpperCase()));
                const isUniMode = stockSearchModalMode === 'universe' || stockSearchModalMode === 'scanner';

                if (stockSearchModalMode === 'alert') {
                    return `
                        <div class="stock-search-item" data-ticker="${ticker}" data-name="${name}" onclick="handleSelectStockForAlertFromEl(this)" style="cursor: pointer;">
                            <div class="stock-search-item-left">
                                <div class="stock-search-ticker-badge" style="background: rgba(139, 92, 246, 0.2); color: #c084fc; border-color: rgba(139, 92, 246, 0.4);">${ticker}</div>
                                <div class="stock-search-details">
                                    <div class="stock-search-company-name" title="${name}">${name}</div>
                                    <div class="stock-search-meta-row">
                                        <span class="stock-search-tag exchange" title="Listing Exchange">${exchange}</span>
                                        <span class="stock-search-tag type">${type}</span>
                                        ${sector ? `<span class="stock-search-tag sector">${sector}</span>` : ''}
                                    </div>
                                </div>
                            </div>
                            <div>
                                <button type="button" class="btn-stock-search-add" data-ticker="${ticker}" data-name="${name}" onclick="event.stopPropagation(); handleSelectStockForAlertFromEl(this)" style="background: linear-gradient(135deg, #8b5cf6, #2563eb); border-color: transparent; color: #fff;">
                                    <i data-lucide="bell-plus" style="width: 13px; height: 13px;"></i>
                                    <span>Select for Alert</span>
                                </button>
                            </div>
                        </div>
                    `;
                }

                if (stockSearchModalMode === 'deep-dive') {
                    return `
                        <div class="stock-search-item" onclick="handleOpenDeepDiveFromModal('${ticker}')" style="cursor: pointer;">
                            <div class="stock-search-item-left">
                                <div class="stock-search-ticker-badge">${ticker}</div>
                                <div class="stock-search-details">
                                    <div class="stock-search-company-name" title="${name}">${name}</div>
                                    <div class="stock-search-meta-row">
                                        <span class="stock-search-tag exchange" title="Listing Exchange">${exchange}</span>
                                        <span class="stock-search-tag type">${type}</span>
                                        ${sector ? `<span class="stock-search-tag sector">${sector}</span>` : ''}
                                    </div>
                                </div>
                            </div>
                            <div>
                                <button type="button" class="btn-stock-search-add" onclick="event.stopPropagation(); handleOpenDeepDiveFromModal('${ticker}')">
                                    <i data-lucide="sparkles" style="width: 13px; height: 13px;"></i>
                                    <span>Open Deep Dive</span>
                                </button>
                            </div>
                        </div>
                    `;
                }

                if (stockSearchModalMode === 'backtest') {
                    const isAdded = (state.backtestTickers || []).some(t => String(t || '').toUpperCase().trim() === ticker.toUpperCase());
                    const isActive = ticker.toUpperCase() === (state.backtestTicker || '').toUpperCase();
                    return `
                        <div class="stock-search-item ${isActive ? 'active-backtest-item' : ''}" onclick="handleSelectStockForBacktest('${ticker}')" style="cursor: pointer;">
                            <div class="stock-search-item-left">
                                <div class="stock-search-ticker-badge" style="background: rgba(6, 182, 212, 0.2); color: #22d3ee; border-color: rgba(6, 182, 212, 0.4);">${ticker}</div>
                                <div class="stock-search-details">
                                    <div class="stock-search-company-name" title="${name}">
                                        ${name}
                                        ${isActive ? '<span style="margin-left: 6px; font-size: 0.68rem; font-weight: 700; color: var(--accent-cyan); background: rgba(6, 182, 212, 0.15); border: 1px solid rgba(6, 182, 212, 0.3); padding: 1px 6px; border-radius: 4px;">CURRENTLY LOADED</span>' : (isAdded ? '<span style="margin-left: 6px; font-size: 0.68rem; font-weight: 600; color: var(--text-muted); background: rgba(255, 255, 255, 0.05); border: 1px solid var(--border-subtle); padding: 1px 6px; border-radius: 4px;">IN STUDIO</span>' : '')}
                                    </div>
                                    <div class="stock-search-meta-row">
                                        <span class="stock-search-tag exchange" title="Listing Exchange">${exchange}</span>
                                        <span class="stock-search-tag type">${type}</span>
                                        ${sector ? `<span class="stock-search-tag sector">${sector}</span>` : ''}
                                    </div>
                                </div>
                            </div>
                            <div style="display: flex; align-items: center; gap: 6px;">
                                ${isAdded ? `
                                    <button type="button" class="btn-table-remove btn-icon" onclick="event.stopPropagation(); removeBacktestTicker('${ticker}', event); performStockSearch(document.getElementById('stockSearchInput')?.value || '');" title="Remove ${ticker} from Backtest Studio" aria-label="Remove ${ticker}" style="width: 30px; height: 30px;">
                                        <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" class="lucide lucide-x"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
                                    </button>
                                ` : ''}
                                ${isActive ? `
                                    <button type="button" class="btn-stock-search-add added" disabled style="opacity: 0.9; background: rgba(6, 182, 212, 0.18); color: var(--accent-cyan); border-color: rgba(6, 182, 212, 0.4);">
                                        <i data-lucide="check" style="width: 13px; height: 13px;"></i>
                                        <span>Active</span>
                                    </button>
                                ` : `
                                    <button type="button" class="btn-stock-search-add" onclick="event.stopPropagation(); handleSelectStockForBacktest('${ticker}')" style="background: linear-gradient(135deg, #06b6d4, #3b82f6); border-color: transparent; color: #fff;">
                                        <i data-lucide="play-circle" style="width: 13px; height: 13px;"></i>
                                        <span>${isAdded ? 'Load in Studio' : 'Select for Backtest'}</span>
                                    </button>
                                `}
                            </div>
                        </div>
                    `;
                }

                if (isUniMode) {
                    return `
                        <div class="stock-search-item">
                            <div class="stock-search-item-left">
                                <div class="stock-search-ticker-badge" style="background: rgba(59, 130, 246, 0.15); color: #60a5fa; border-color: rgba(59, 130, 246, 0.35);">${ticker}</div>
                                <div class="stock-search-details">
                                    <div class="stock-search-company-name" title="${name}">${name}</div>
                                    <div class="stock-search-meta-row">
                                        <span class="stock-search-tag exchange" title="Listing Exchange">${exchange}</span>
                                        <span class="stock-search-tag type">${type}</span>
                                        ${sector ? `<span class="stock-search-tag sector">${sector}</span>` : ''}
                                    </div>
                                </div>
                            </div>
                            <div>
                                ${isUni ? `
                                    <button type="button" class="btn-stock-search-add added" disabled>
                                        <i data-lucide="check" style="width: 13px; height: 13px;"></i>
                                        <span>In Universe</span>
                                    </button>
                                ` : `
                                    <button type="button" class="btn-stock-search-add" onclick="handleAddStockToUniverseFromModal('${ticker}', this)" style="background: linear-gradient(135deg, #3b82f6, #1d4ed8); border-color: transparent; color: #fff;">
                                        <i data-lucide="plus" style="width: 13px; height: 13px;"></i>
                                        <span>Add to Universe</span>
                                    </button>
                                `}
                            </div>
                        </div>
                    `;
                }

                return `
                    <div class="stock-search-item">
                        <div class="stock-search-item-left">
                            <div class="stock-search-ticker-badge">${ticker}</div>
                            <div class="stock-search-details">
                                <div class="stock-search-company-name" title="${name}">${name}</div>
                                <div class="stock-search-meta-row">
                                    <span class="stock-search-tag exchange" title="Listing Exchange">${exchange}</span>
                                    <span class="stock-search-tag type">${type}</span>
                                    ${sector ? `<span class="stock-search-tag sector">${sector}</span>` : ''}
                                </div>
                            </div>
                        </div>
                        <div>
                            ${isTracked ? `
                                <button type="button" class="btn-stock-search-add added" disabled>
                                    <i data-lucide="check" style="width: 13px; height: 13px;"></i>
                                    <span>In Watchlist</span>
                                </button>
                            ` : `
                                <button type="button" class="btn-stock-search-add" onclick="handleAddStockFromModal('${ticker}', this)">
                                    <i data-lucide="plus" style="width: 13px; height: 13px;"></i>
                                    <span>Add</span>
                                </button>
                            `}
                        </div>
                    </div>
                `;
            }).join('');
        }
    } catch (err) {
        if (err.name === 'AbortError') return;
        resultsList.innerHTML = `
            <div class="stock-search-empty-state">
                <div class="stock-search-empty-icon">
                    <i data-lucide="wifi-off" style="width: 30px; height: 30px; color: #ef4444;"></i>
                </div>
                <div class="stock-search-empty-text">Search failed</div>
                <div class="stock-search-empty-subtext">${escapeHtml(err.message || 'Unable to connect to search service.')}</div>
            </div>
        `;
    } finally {
        if (spinner) spinner.style.display = 'none';
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }
}

async function handleAddStockFromModal(ticker, btnElement) {
    if (!ticker) return;
    const cleanTicker = ticker.trim().toUpperCase();

    if (!state.watchlistTickers.includes(cleanTicker)) {
        state.watchlistTickers.push(cleanTicker);

        if (btnElement) {
            btnElement.classList.add('added');
            btnElement.disabled = true;
            btnElement.innerHTML = `<i data-lucide="check" style="width: 13px; height: 13px;"></i><span>In Watchlist</span>`;
            if (typeof lucide !== 'undefined') lucide.createIcons();
        }

        renderWatchlistTags();
        await saveWatchlistServer();
        await fetchWatchlistAnalysis();
    }
}

function updateScannerUniverseDisplay(count) {
    if (!count || isNaN(count) || count <= 0) return;
    const num = parseInt(count, 10);
    state.totalUniverseCount = num;
    
    const statUni = document.getElementById('scanStatUniverse');
    const uniCountBadge = document.getElementById('scanUniverseCountBadge');
    if (statUni) statUni.textContent = `${num} Assets`;
    if (uniCountBadge) uniCountBadge.textContent = `${num} Stocks`;

    if (state.scannerResults) {
        state.scannerResults.totalUniverseScanned = num;
        state.scannerResults.totalUniverse = num;
        state.scannerResults.totalAssets = num;
    }
    try {
        const cachedRaw = localStorage.getItem('findashiq_scanner_cache');
        if (cachedRaw) {
            const cached = JSON.parse(cachedRaw);
            if (cached && cached.results) {
                cached.results.totalUniverseScanned = num;
                cached.results.totalUniverse = num;
                cached.results.totalAssets = num;
                localStorage.setItem('findashiq_scanner_cache', JSON.stringify(cached));
            }
        }
    } catch (e) { }
}

async function handleAddBatchStocksModal(tickers) {
    if (!Array.isArray(tickers) || tickers.length === 0) return;
    let added = false;
    for (const t of tickers) {
        const cleanTicker = t.trim().toUpperCase();
        if (!state.watchlistTickers.includes(cleanTicker)) {
            state.watchlistTickers.push(cleanTicker);
            added = true;
        }
    }
    if (added) {
        renderWatchlistTags();
        await saveWatchlistServer();
        closeAddStockModal();
        await fetchWatchlistAnalysis();
    }
}

async function handleAddBatchStocksUniverseModal(tickers) {
    if (!Array.isArray(tickers) || tickers.length === 0) return;
    let addedCount = 0;
    let lastTotal = 0;
    for (const t of tickers) {
        const clean = t.trim().toUpperCase();
        try {
            const res = await fetch('/api/scanner/universe/add', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ ticker: clean })
            });
            const data = await res.json();
            if (res.ok && data.success) {
                addedCount++;
                if (data.totalUniverse) lastTotal = data.totalUniverse;
                if (state.scannerUniverseTickers) state.scannerUniverseTickers.add(clean);
            }
        } catch (e) { }
    }
    if (lastTotal > 0) {
        updateScannerUniverseDisplay(lastTotal);
    }
    closeAddStockModal();
    showAddUniverseAlert(`Added ${addedCount} stock${addedCount === 1 ? '' : 's'} to universe.`, 'success');
}

async function handleAddStockToUniverseFromModal(ticker, btnElement) {
    if (!ticker) return;
    const cleanTicker = ticker.trim().toUpperCase();

    if (btnElement) {
        btnElement.disabled = true;
        btnElement.innerHTML = `<div class="spinner-sm" style="width: 12px; height: 12px; border-width: 2px;"></div> <span>Adding...</span>`;
    }

    try {
        const res = await fetch('/api/scanner/universe/add', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ticker: cleanTicker })
        });
        const data = await res.json();

        if (res.status === 409 || (!res.ok && data.message && data.message.includes('already in monitoring universe'))) {
            if (state.scannerUniverseTickers) state.scannerUniverseTickers.add(cleanTicker);
            showAddUniverseAlert(data.message || `Stock ${cleanTicker} is already in monitoring universe`, 'duplicate');
            if (btnElement) {
                btnElement.classList.add('added');
                btnElement.disabled = true;
                btnElement.innerHTML = `<i data-lucide="check" style="width: 13px; height: 13px;"></i> <span>In Universe</span>`;
            }
            return;
        }

        if (!res.ok || !data.success) {
            throw new Error(data.message || `Failed to add ${cleanTicker} to universe.`);
        }

        if (state.scannerUniverseTickers) state.scannerUniverseTickers.add(cleanTicker);

        if (btnElement) {
            btnElement.classList.add('added');
            btnElement.disabled = true;
            btnElement.innerHTML = `<i data-lucide="check" style="width: 13px; height: 13px;"></i> <span>In Universe</span>`;
        }

        if (data.totalUniverse) {
            updateScannerUniverseDisplay(data.totalUniverse);
        }

        // Close the modal so the user can see the scanner page and the success alert.
        // The new stock is queued for background analysis — it will appear after the next scan.
        closeAddStockModal();

        // Show the success alert on the now-visible scanner page.
        showAddUniverseAlert(
            `${data.message || `Added ${cleanTicker} to universe`} — it will appear in results after the next background scan.`,
            'success'
        );

        // Clear any stale ticker search query so results render in full.
        const searchInput = document.getElementById('scannerSearchQuery');
        if (searchInput) searchInput.value = '';

        // Immediately re-render existing results from memory — the new stock isn't in
        // the opportunity cache yet, but the existing ones should display right away.
        const currentOpps = state.allScannerOpportunities || state.scannerResults?.opportunities || [];
        if (currentOpps.length > 0) {
            renderScannerResults(currentOpps);
        } else {
            // Fallback: hit the server if local state is empty (e.g. cold-start edge case).
            await silentRefreshScannerCache();
        }

    } catch (err) {
        console.error('Add stock to universe error:', err);
        showAddUniverseAlert(err.message || 'Error adding stock to universe', 'error');
        if (btnElement) {
            btnElement.disabled = false;
            btnElement.innerHTML = `<i data-lucide="plus" style="width: 13px; height: 13px;"></i> <span>Add to Universe</span>`;
        }
    } finally {
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }
}

async function handleOpenDeepDiveFromModal(ticker) {
    if (!ticker) return;
    const cleanTicker = normalizeTicker(ticker.trim().toUpperCase());
    closeAddStockModal();

    if (state.activeTicker !== cleanTicker) {
        state._renderedChartsTicker = null;
        state._renderedChartsKey = null;
        if (typeof clearDeepDiveCharts === 'function') {
            clearDeepDiveCharts();
        }
    }
    state.activeTicker = cleanTicker;

    // Set input and immediately render tab selector
    const input = document.getElementById('tickerInput');
    if (input) input.value = cleanTicker;
    renderStockSelector([cleanTicker]);

    // Switch to deep dive tab if needed without redundant auto-analyze
    if (state.activeTopTab !== 'terminal') {
        switchTopTab('terminal', { skipAutoAnalyze: true });
    }

    await handleAnalyze({ forceRefresh: false, cancelInFlight: true });
}

function handleSelectStockForBacktest(ticker) {
    if (!ticker) return;
    const cleanTicker = ticker.trim().toUpperCase();
    closeAddStockModal();

    if (state.activeTopTab !== 'backtest') {
        switchTopTab('backtest');
    }

    setBacktestTicker(cleanTicker);
}

function handleSelectStockForAlert(ticker, name = '') {
    if (!ticker) return;
    const cleanTicker = ticker.trim().toUpperCase();
    closeAddStockModal();

    if (state.activeTopTab !== 'notifications') {
        switchTopTab('notifications');
    }

    const tickerSelect = document.getElementById('alertTickerSelect');
    const customInput = document.getElementById('alertCustomTicker');

    if (tickerSelect) {
        let optExists = Array.from(tickerSelect.options).some(opt => opt.value.toUpperCase() === cleanTicker);
        if (!optExists) {
            const newOpt = document.createElement('option');
            newOpt.value = cleanTicker;
            newOpt.textContent = name ? `${cleanTicker} — ${name}` : cleanTicker;
            newOpt.selected = true;
            tickerSelect.insertBefore(newOpt, tickerSelect.firstChild);
        }
        tickerSelect.value = cleanTicker;
    }

    if (customInput) {
        customInput.value = cleanTicker;
    }

    updateAlertPreview();

    const formEl = document.getElementById('createAlertForm');
    if (formEl) {
        formEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
}

function populateAlertTickerOptions() {
    const tickerSelect = document.getElementById('alertTickerSelect');
    if (!tickerSelect) return;
    const currentVal = tickerSelect.value;

    const trackedOptgroup = document.getElementById('alertWatchlistOptgroup') || tickerSelect.querySelector('optgroup[label*="Tracked"]') || tickerSelect.querySelector('optgroup');
    if (trackedOptgroup) {
        if (state.watchlistTickers && state.watchlistTickers.length > 0) {
            trackedOptgroup.innerHTML = state.watchlistTickers.map(ticker => {
                const stock = state.watchlistData?.[ticker] || state.stocksData?.[ticker];
                const name = stock?.profile?.name || stock?.name || ticker;
                return `<option value="${ticker}">${ticker} — ${name}</option>`;
            }).join('');
        } else {
            trackedOptgroup.innerHTML = `<option value="" disabled>(No stocks currently in watchlist)</option>`;
        }
    }

    if (currentVal && Array.from(tickerSelect.options).some(o => o.value === currentVal)) {
        tickerSelect.value = currentVal;
    } else {
        const firstValid = Array.from(tickerSelect.options).find(o => !o.disabled && o.value);
        if (firstValid) {
            tickerSelect.value = firstValid.value;
        }
    }
    updateAlertPreview();
}

// =============================================================
// DEEP DIVE LIVE AUTOCOMPLETE & SEARCH DROPDOWN CONTROLLER
// =============================================================

let deepDiveSearchDebounceTimer = null;
let deepDiveActiveAbortController = null;
let deepDiveSelectedIndex = -1;
let deepDiveCurrentResults = [];

function getActiveDeepDiveToken(fullInput) {
    if (!fullInput) return '';
    const parts = fullInput.split(',');
    return parts[parts.length - 1].trim();
}

function handleDeepDiveSearchFocus() {
    const inputVal = document.getElementById('tickerInput')?.value || '';
    const cleanToken = getActiveDeepDiveToken(inputVal);
    if (cleanToken.length >= 2) {
        handleDeepDiveSearchInput(inputVal);
    }
}

function handleDeepDiveSearchInput(fullValue) {
    const clearBtn = document.getElementById('tickerInputClearBtn');
    const dropdown = document.getElementById('deepDiveSearchDropdown');
    const spinner = document.getElementById('deepDiveSearchSpinner');

    if (clearBtn) {
        clearBtn.style.display = fullValue.trim().length > 0 ? 'flex' : 'none';
    }

    const token = getActiveDeepDiveToken(fullValue);

    if (deepDiveSearchDebounceTimer) {
        clearTimeout(deepDiveSearchDebounceTimer);
    }

    if (!token || token.length < 1) {
        if (dropdown) dropdown.style.display = 'none';
        if (spinner) spinner.style.display = 'none';
        deepDiveSelectedIndex = -1;
        deepDiveCurrentResults = [];
        return;
    }

    deepDiveSearchDebounceTimer = setTimeout(() => {
        performDeepDiveInlineSearch(token);
    }, 220);
}

async function performDeepDiveInlineSearch(token) {
    const dropdown = document.getElementById('deepDiveSearchDropdown');
    const resultsList = document.getElementById('deepDiveSearchResultsList');
    const spinner = document.getElementById('deepDiveSearchSpinner');

    if (!resultsList || !dropdown) return;

    if (spinner) spinner.style.display = 'flex';

    if (deepDiveActiveAbortController) {
        deepDiveActiveAbortController.abort();
    }
    deepDiveActiveAbortController = new AbortController();

    try {
        const response = await fetch(`/api/stocks/search?q=${encodeURIComponent(token)}&limit=10`, {
            signal: deepDiveActiveAbortController.signal
        });

        if (!response.ok) throw new Error('Search failed');

        const data = await response.json();
        const results = data.results || [];
        deepDiveCurrentResults = results;
        deepDiveSelectedIndex = -1;

        if (results.length === 0) {
            resultsList.innerHTML = `
                <div style="padding: 16px 12px; text-align: center; color: var(--text-muted); font-size: 0.82rem;">
                    No matching companies or tickers found for "<strong>${escapeHtml(token)}</strong>".
                </div>
            `;
        } else {
            resultsList.innerHTML = results.map((item, idx) => {
                const ticker = escapeHtml(item.ticker);
                const name = escapeHtml(item.name || item.ticker);
                const exchange = escapeHtml(item.exchange || 'Global');
                const type = escapeHtml(item.type || 'EQUITY');
                const sector = item.sector ? escapeHtml(item.sector) : '';

                return `
                    <div class="deep-dive-result-item" data-index="${idx}" onmouseenter="deepDiveSetHoverIndex(${idx})" onclick="selectDeepDiveStock('${ticker}', event)">
                        <div class="deep-dive-result-item-left">
                            <div class="stock-search-ticker-badge">${ticker}</div>
                            <div class="deep-dive-result-details">
                                <div class="deep-dive-result-name" title="${name}">${name}</div>
                                <div class="deep-dive-result-meta">
                                    <span class="stock-search-tag exchange">${exchange}</span>
                                    <span class="stock-search-tag type">${type}</span>
                                    ${sector ? `<span class="stock-search-tag sector">${sector}</span>` : ''}
                                </div>
                            </div>
                        </div>
                        <button type="button" class="deep-dive-result-btn" onclick="event.stopPropagation(); selectDeepDiveStock('${ticker}', event)">
                            <i data-lucide="sparkles" style="width: 12px; height: 12px;"></i>
                            <span>Analyze</span>
                        </button>
                    </div>
                `;
            }).join('');
        }

        dropdown.style.display = 'flex';
        if (typeof lucide !== 'undefined') lucide.createIcons();
    } catch (err) {
        if (err.name === 'AbortError') return;
        resultsList.innerHTML = `
            <div style="padding: 14px; text-align: center; color: var(--accent-red); font-size: 0.8rem;">
                Search error: ${escapeHtml(err.message)}
            </div>
        `;
        dropdown.style.display = 'flex';
    } finally {
        if (spinner) spinner.style.display = 'none';
    }
}

function deepDiveSetHoverIndex(idx) {
    deepDiveSelectedIndex = idx;
    updateDeepDiveSelectedHighlight();
}

function updateDeepDiveSelectedHighlight() {
    const items = document.querySelectorAll('#deepDiveSearchResultsList .deep-dive-result-item');
    items.forEach((el, idx) => {
        el.classList.toggle('is-selected', idx === deepDiveSelectedIndex);
        if (idx === deepDiveSelectedIndex) {
            el.scrollIntoView({ block: 'nearest' });
        }
    });
}

function handleDeepDiveSearchKeyDown(event) {
    const dropdown = document.getElementById('deepDiveSearchDropdown');
    const isVisible = dropdown && dropdown.style.display !== 'none';

    if (event.key === 'ArrowDown') {
        if (isVisible && deepDiveCurrentResults.length > 0) {
            event.preventDefault();
            deepDiveSelectedIndex = (deepDiveSelectedIndex + 1) % deepDiveCurrentResults.length;
            updateDeepDiveSelectedHighlight();
        }
    } else if (event.key === 'ArrowUp') {
        if (isVisible && deepDiveCurrentResults.length > 0) {
            event.preventDefault();
            deepDiveSelectedIndex = (deepDiveSelectedIndex - 1 + deepDiveCurrentResults.length) % deepDiveCurrentResults.length;
            updateDeepDiveSelectedHighlight();
        }
    } else if (event.key === 'Enter') {
        if (isVisible && deepDiveSelectedIndex >= 0 && deepDiveSelectedIndex < deepDiveCurrentResults.length) {
            event.preventDefault();
            const item = deepDiveCurrentResults[deepDiveSelectedIndex];
            selectDeepDiveStock(item.ticker);
        } else {
            // Dismiss suggestions dropdown immediately on Enter
            if (dropdown) dropdown.style.display = 'none';
            deepDiveSelectedIndex = -1;
            if (deepDiveSearchDebounceTimer) {
                clearTimeout(deepDiveSearchDebounceTimer);
                deepDiveSearchDebounceTimer = null;
            }
            if (deepDiveActiveAbortController) {
                deepDiveActiveAbortController.abort();
                deepDiveActiveAbortController = null;
            }
            handleAnalyze(true);
        }
    } else if (event.key === 'Escape') {
        if (dropdown) dropdown.style.display = 'none';
        deepDiveSelectedIndex = -1;
    }
}

function selectDeepDiveStock(ticker, event) {
    if (event) event.stopPropagation();
    const dropdown = document.getElementById('deepDiveSearchDropdown');
    if (dropdown) dropdown.style.display = 'none';
    deepDiveSelectedIndex = -1;

    const input = document.getElementById('tickerInput');
    if (!input || !ticker) return;

    const cleanTicker = normalizeTicker(ticker.trim().toUpperCase());
    const fullVal = input.value || '';
    const parts = fullVal.split(',').map(p => p.trim()).filter(Boolean);

    if (parts.length <= 1) {
        input.value = cleanTicker;
        if (state.activeTicker !== cleanTicker) {
            state._renderedChartsTicker = null;
            state._renderedChartsKey = null;
        }
        state.activeTicker = cleanTicker;
        renderStockSelector([cleanTicker]);
    } else {
        parts[parts.length - 1] = cleanTicker;
        const deduplicated = [...new Set(parts.map(p => normalizeTicker(p.toUpperCase())))];
        input.value = deduplicated.join(', ');
        if (state.activeTicker !== cleanTicker) {
            state._renderedChartsTicker = null;
            state._renderedChartsKey = null;
        }
        state.activeTicker = cleanTicker;
        renderStockSelector(deduplicated);
    }

    if (!hasValidCandleTimeseries(state.stocksData[cleanTicker], state.currentPeriod) && typeof clearDeepDiveCharts === 'function') {
        clearDeepDiveCharts();
    }

    const clearBtn = document.getElementById('tickerInputClearBtn');
    if (clearBtn) clearBtn.style.display = 'flex';

    // Clear active preset buttons
    document.querySelectorAll('.preset-chip').forEach(btn => btn.classList.remove('active'));

    handleAnalyze({ forceRefresh: false, cancelInFlight: true });
}

function clearDeepDiveSearchInput() {
    const input = document.getElementById('tickerInput');
    const clearBtn = document.getElementById('tickerInputClearBtn');
    const dropdown = document.getElementById('deepDiveSearchDropdown');
    const spinner = document.getElementById('deepDiveSearchSpinner');

    if (input) {
        input.value = '';
        input.focus();
    }
    if (clearBtn) clearBtn.style.display = 'none';
    if (spinner) spinner.style.display = 'none';
    if (dropdown) dropdown.style.display = 'none';
}

async function handleAddWatchlistTicker() {
    // Legacy fallback wrapper
    openAddStockModal();
}

async function refreshWatchlistData() {
    const refreshBtn = document.querySelector('.btn-watchlist-refresh');
    const refreshIcon = refreshBtn?.querySelector('i[data-lucide="refresh-cw"]');
    if (refreshIcon) refreshIcon.classList.add('spin-animation');
    if (refreshBtn) refreshBtn.classList.add('refreshing');

    try {
        setWatchlistSyncStatus('syncing', 'Refreshing live quotes...');
        await fetchWatchlistAnalysis(true);
    } finally {
        if (refreshIcon) refreshIcon.classList.remove('spin-animation');
        if (refreshBtn) refreshBtn.classList.remove('refreshing');
        if (typeof lucide !== 'undefined') lucide.createIcons();
    }
}

