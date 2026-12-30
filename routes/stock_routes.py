import concurrent.futures
import csv
import io
import json
import re
import threading
import time
from datetime import datetime, timezone
import pandas as pd
import yfinance as yf
from flask import Blueprint, Response, jsonify, request, session
from services.stock_service import stock_service, normalize_ticker, sanitize_for_json
from services.currency_service import currency_service
from services.ai_service import ai_service
from services.news_service import news_service
from routes.helpers import (
    load_users, save_users, get_current_user_data_from_session,
    get_decrypted_user_ai_settings, require_auth_json, DEFAULT_WATCHLIST
)

stock_bp = Blueprint('stock', __name__)

_MACRO_PULSE_CACHE = {'ts': 0.0, 'ttl': 300.0, 'payload': None}
_MACRO_PULSE_LOCK = threading.Lock()
_MACRO_PULSE_FETCH_LOCK = threading.Lock()
_MACRO_PULSE_TTL_SECONDS = 300.0
_MACRO_PULSE_PARTIAL_TTL_SECONDS = 15.0
_MACRO_PULSE_SYMBOLS = [
    {'symbol': 'SPY', 'label': 'S&P 500', 'unit': '$', 'invertColor': False},
    {'symbol': 'QQQ', 'label': 'NASDAQ', 'unit': '$', 'invertColor': False},
    {'symbol': '^VIX', 'label': 'VIX', 'unit': '', 'invertColor': True},
    {'symbol': '^TNX', 'label': '10Y Yield', 'unit': '%', 'invertColor': False},
    {'symbol': 'GC=F', 'label': 'Gold', 'unit': '$', 'invertColor': False},
    {'symbol': 'BTC-USD', 'label': 'Bitcoin', 'unit': '$', 'invertColor': False},
]


def get_current_user_data():
    return get_current_user_data_from_session(session)


@stock_bp.route('/api/forex/rates', methods=['GET'])
def api_get_forex_rates():
    """Returns current cached exchange rates against USD."""
    try:
        rates = currency_service.get_rates()
        return jsonify({
            'success': True,
            'base': 'USD',
            'rates': rates,
            'timestamp': currency_service._last_fetch
        }), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@stock_bp.route('/api/forex/convert', methods=['GET', 'POST'])
def api_convert_currency():
    """Converts a given amount from one currency to another."""
    try:
        if request.method == 'POST':
            data = request.get_json(silent=True) or {}
            amount = float(data.get('amount', 0))
            from_curr = data.get('from') or data.get('from_currency') or data.get('from_curr') or 'USD'
            to_curr = data.get('to') or data.get('to_currency') or data.get('to_curr') or 'USD'
        else:
            amount = float(request.args.get('amount', 0))
            from_curr = request.args.get('from') or request.args.get('from_currency') or request.args.get('from_curr') or 'USD'
            to_curr = request.args.get('to') or request.args.get('to_currency') or request.args.get('to_curr') or 'USD'

        converted = currency_service.convert(amount, from_curr, to_curr)
        return jsonify({
            'success': True,
            'amount': amount,
            'from': from_curr,
            'to': to_curr,
            'result': converted
        }), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@stock_bp.route('/api/stocks/search', methods=['GET'])
def api_search_stocks():
    """Endpoint for real-time company name and ticker search with multi-exchange disambiguation."""
    query = request.args.get('q') or request.args.get('query') or ''
    try:
        limit = min(int(request.args.get('limit', 12)), 30)
    except (ValueError, TypeError):
        limit = 12

    try:
        results = stock_service.search_stocks(query, limit=limit)
        return jsonify({
            'success': True,
            'query': query,
            'count': len(results),
            'results': results
        }), 200
    except Exception as e:
        return jsonify({
            'success': False,
            'error': str(e),
            'query': query,
            'results': []
        }), 500


@stock_bp.route('/api/stocks/resolve', methods=['POST'])
def api_resolve_stocks():
    """Resolves a batch of mixed tickers and/or company names into validated ticker symbols."""
    _, _, auth_err = require_auth_json(session)
    if auth_err:
        return auth_err

    data = request.get_json(silent=True) or {}
    raw_queries = data.get('queries') or data.get('query') or []
    if isinstance(raw_queries, str):
        query_list = [q.strip() for q in raw_queries.split(',') if q.strip()]
    elif isinstance(raw_queries, list):
        query_list = [str(q).strip() for q in raw_queries if str(q).strip()]
    else:
        query_list = []

    if not query_list:
        return jsonify({'success': False, 'error': 'No queries provided.', 'resolved': [], 'tickers': []}), 400

    resolved_list = []
    final_tickers = []
    seen = set()

    for item in query_list:
        clean_item = item.strip()
        if not clean_item:
            continue

        search_results = stock_service.search_stocks(clean_item, limit=5)
        if search_results:
            top_match = None
            for cand in search_results:
                if cand.get('ticker', '').upper() == clean_item.upper():
                    top_match = cand
                    break
            if not top_match:
                top_match = search_results[0]

            resolved_ticker = top_match.get('ticker')
            if resolved_ticker and resolved_ticker not in seen:
                seen.add(resolved_ticker)
                final_tickers.append(resolved_ticker)
                resolved_list.append({
                    'query': clean_item,
                    'ticker': resolved_ticker,
                    'name': top_match.get('name', resolved_ticker),
                    'exchange': top_match.get('exchange', 'Global'),
                    'type': top_match.get('type', 'EQUITY'),
                    'isExactTicker': bool(clean_item.upper() == resolved_ticker.upper()),
                    'allMatches': search_results
                })
        else:
            fallback_ticker = clean_item.upper()
            if fallback_ticker not in seen:
                seen.add(fallback_ticker)
                final_tickers.append(fallback_ticker)
                resolved_list.append({
                    'query': clean_item,
                    'ticker': fallback_ticker,
                    'name': fallback_ticker,
                    'exchange': 'Global',
                    'type': 'EQUITY',
                    'isExactTicker': True,
                    'allMatches': []
                })

    return jsonify({
        'success': True,
        'resolved': resolved_list,
        'tickers': final_tickers,
        'tickerString': ", ".join(final_tickers)
    }), 200


@stock_bp.route('/api/stocks/<path:ticker>', methods=['GET'])
def api_get_single_stock(ticker):
    """Returns single stock dataset with full timeseries and indicators for backtesting and deep analysis."""
    clean_ticker = (ticker or '').strip().upper()
    if not clean_ticker:
        return jsonify({'error': 'Ticker required'}), 400

    period = request.args.get('period', 'max')
    interval = request.args.get('interval', '1d')
    force_refresh = request.args.get('forceRefresh', '').lower() in ('true', '1', 'yes')

    valid_periods = {'1mo', '3mo', '6mo', '1y', '2y', '5y', 'ytd', 'max'}
    if period not in valid_periods:
        period = 'max'

    include_backtests = request.args.get('includeBacktests', 'false').lower() in ('true', '1')

    try:
        results = stock_service.fetch_full_stock_analysis([clean_ticker], period=period, interval=interval, force_refresh=force_refresh, phase='full', include_backtests=include_backtests)
        stocks = results.get('stocks', {})
        stock_data = stocks.get(clean_ticker) or stocks.get(normalize_ticker(clean_ticker))
        if not stock_data:
            return jsonify({'error': f'Could not retrieve market data for {clean_ticker}'}), 404
        if 'error' in stock_data and not stock_data.get('timeseries'):
            return jsonify({'error': stock_data['error']}), 404

        return jsonify(sanitize_for_json({
            'success': True,
            'ticker': clean_ticker,
            'period': period,
            'interval': interval,
            'profile': stock_data.get('profile', {}),
            'currentPrice': stock_data.get('currentPrice') or (stock_data.get('profile', {}).get('currentPrice', 0)),
            'timeseries': stock_data.get('timeseries', []),
            'signals': stock_data.get('signals', {}),
            'backtests': stock_data.get('backtests', {})
        })), 200
    except Exception as e:
        return jsonify({'error': str(e)}), 500


@stock_bp.route('/api/analyze', methods=['POST'])
def api_analyze():
    """Primary API endpoint to analyze stock tickers and generate AI Intelligence."""
    user, _, auth_err = require_auth_json(session)
    if auth_err:
        return auth_err

    data = request.get_json(silent=True)
    if not data or 'tickers' not in data:
        return jsonify({"error": "Missing 'tickers' list in request body."}), 400

    raw_tickers = data.get('tickers')
    if isinstance(raw_tickers, str):
        tickers = [t.strip() for t in raw_tickers.split(',') if t.strip()]
    elif isinstance(raw_tickers, list):
        tickers = [str(t).strip() for t in raw_tickers if str(t).strip()]
    else:
        return jsonify({"error": "Invalid format for 'tickers'. Must be an array or comma-separated string."}), 400

    if not tickers:
        return jsonify({"error": "Please provide at least one valid stock ticker."}), 400

    resolved_tickers = []
    for t in tickers:
        clean_t = t.strip()
        if len(clean_t) > 5 and '.' not in clean_t:
            s_res = stock_service.search_stocks(clean_t, limit=1)
            if s_res and s_res[0].get('ticker'):
                resolved_tickers.append(s_res[0]['ticker'])
                continue
        resolved_tickers.append(clean_t.upper())
    tickers = resolved_tickers

    period = data.get('period', '6mo')
    interval = data.get('interval', '1d')
    force_refresh = bool(data.get('forceRefresh', False))
    bypass_ai_cache = bool(data.get('bypassAiCache', False))
    phase = str(data.get('phase', 'full')).strip().lower()
    include_timeseries = bool(data.get('includeTimeseries', False))
    user_ai = get_decrypted_user_ai_settings(user)
    reasoning_effort = data.get('reasoningEffort') or user_ai.get('reasoningEffort')
    custom_base_url = data.get('customBaseUrl') or user_ai.get('customBaseUrl')

    raw_model = str(data.get('model') or user_ai.get('customModel') or user_ai.get('model') or '').strip()
    provider = ai_service.normalize_provider(data.get('provider') or user_ai.get('provider'), raw_model)
    model = raw_model or ai_service.get_default_model(provider)

    api_keys = dict(user_ai.get('apiKeys') or {})
    if isinstance(data.get('apiKeys'), dict):
        for k, v in data['apiKeys'].items():
            clean_v = str(v or '').strip()
            if clean_v and '••' not in clean_v and '...' not in clean_v:
                api_keys[ai_service.normalize_provider(k)] = clean_v

    explicit_key = str(data.get('apiKey') or '').strip()
    if '••' in explicit_key or '...' in explicit_key:
        explicit_key = ''
    api_key = explicit_key or api_keys.get(provider, '')

    valid_periods = {'1mo', '3mo', '6mo', '1y', '2y', '5y', 'ytd', 'max'}
    if period not in valid_periods:
        period = '6mo'

    try:
        results = stock_service.fetch_full_stock_analysis(
            tickers,
            period=period,
            interval=interval,
            force_refresh=force_refresh,
            phase=phase,
            include_timeseries=include_timeseries,
        )

        if 'error' in results and not results.get('stocks'):
            return jsonify({"error": results['error']}), 500

        current_prices = {}
        analysis_summary = {}

        if phase == 'fast':
            for ticker, sdata in results.get('stocks', {}).items():
                if 'error' in sdata:
                    current_prices[ticker] = {'price': None, 'status': sdata['error']}
                    analysis_summary[ticker] = {'error': sdata['error']}
                    continue

                profile = sdata.get('profile', {})
                signals = sdata.get('signals', {})
                indicators_info = signals.get('indicators', {})

                c_score, bias, stance_color, _ = ai_service.compute_conviction_score(
                    profile=profile,
                    signals=signals,
                    backtest_data=sdata.get('backtests'),
                    news=sdata.get('news', [])
                )
                confluence = ai_service.compute_technical_confluence(signals, profile)
                sdata['aiAnalysis'] = {
                    'convictionScore': c_score,
                    'directionalBias': bias,
                    'stanceColor': stance_color,
                    'confluence': confluence,
                }

                current_prices[ticker] = {
                    'price': profile.get('currentPrice'),
                    'change': profile.get('change'),
                    'changePercent': profile.get('changePercent'),
                    'currency': profile.get('currency', 'USD'),
                    'status': 'Success'
                }
                analysis_summary[ticker] = {
                    'overall': signals.get('overall', 'Neutral'),
                    'score': signals.get('score', 0),
                    'RSI': indicators_info.get('RSI', {}).get('value'),
                    'MACD': indicators_info.get('MACD', {}).get('value'),
                    'SuperTrend': indicators_info.get('SuperTrend', {}).get('value'),
                    'ConvictionScore': c_score
                }

            return jsonify(sanitize_for_json({
                'success': True,
                'phase': 'fast',
                'isFastHydration': True,
                'period': results.get('period', period),
                'tickers': results.get('tickers', tickers),
                'stocks': results.get('stocks', {}),
                'current_prices': current_prices,
                'analysis': analysis_summary,
                'timestamp': results.get('timestamp', datetime.now().isoformat())
            })), 200

        is_single_stock = (len(tickers) == 1)
        allow_batch_llm = data.get('allowLLM', is_single_stock)

        def _enrich_single_stock_ai(item):
            ticker, sdata = item
            if 'error' in sdata:
                return ticker, sdata, {'price': None, 'status': sdata['error']}, {'error': sdata['error']}

            profile = sdata.get('profile', {})
            signals = sdata.get('signals', {})
            timeseries = sdata.get('timeseries', [])
            backtests = sdata.get('backtests', {})

            cached_memo_key = f"memo:{ticker}:{provider}:{model}"
            is_cached = bool(ai_service._get_cached(cached_memo_key)) and not bypass_ai_cache
            item_allow_llm = allow_batch_llm or is_cached or is_single_stock

            if not force_refresh and not bypass_ai_cache and sdata.get('aiAnalysis') and not sdata['aiAnalysis'].get('error'):
                ai_analysis = sdata['aiAnalysis']
            else:
                ai_analysis = ai_service.generate_ai_analysis(
                    profile=profile,
                    timeseries=timeseries,
                    signals=signals,
                    backtest_data=backtests,
                    news=sdata.get('news', []),
                    api_key=api_key,
                    provider=provider,
                    model=model,
                    api_keys=api_keys,
                    allow_llm=item_allow_llm,
                    force_refresh=force_refresh or bypass_ai_cache,
                    bypass_cache=bypass_ai_cache,
                    reasoning_effort=reasoning_effort,
                    custom_base_url=custom_base_url,
                )
                sdata['aiAnalysis'] = ai_analysis
            sdata['isFastHydration'] = False

            c_price = {
                'price': profile.get('currentPrice'),
                'change': profile.get('change'),
                'changePercent': profile.get('changePercent'),
                'currency': profile.get('currency', 'USD'),
                'status': 'Success'
            }
            
            indicators_info = signals.get('indicators', {})
            a_summary = {
                'overall': signals.get('overall', 'Neutral'),
                'score': signals.get('score', 0),
                'RSI': indicators_info.get('RSI', {}).get('value'),
                'MACD': indicators_info.get('MACD', {}).get('value'),
                'Signal': indicators_info.get('MACD', {}).get('signal_line'),
                'MACD_Hist': indicators_info.get('MACD', {}).get('hist'),
                'SuperTrend': indicators_info.get('SuperTrend', {}).get('value'),
                'ConvictionScore': ai_analysis.get('convictionScore', 50)
            }
            return ticker, sdata, c_price, a_summary

        stock_items = list(results.get('stocks', {}).items())
        max_ai_workers = min(len(stock_items), 12) if stock_items else 1

        with concurrent.futures.ThreadPoolExecutor(max_workers=max_ai_workers) as executor:
            future_to_item = {executor.submit(_enrich_single_stock_ai, item): item for item in stock_items}
            for future in concurrent.futures.as_completed(future_to_item):
                try:
                    ticker, sdata, c_price, a_summary = future.result()
                    results['stocks'][ticker] = sdata
                    current_prices[ticker] = c_price
                    analysis_summary[ticker] = a_summary
                except Exception:
                    pass

        response = {
            'success': True,
            'phase': 'full',
            'isFastHydration': False,
            'message': 'Stock analysis, indicators, backtests, and AI intelligence successfully generated.',
            'period': period,
            'interval': interval,
            'tickers': results.get('tickers', tickers),
            'stocks': results.get('stocks', {}),
            'current_prices': current_prices,
            'analysis': analysis_summary,
            'timestamp': results.get('timestamp', datetime.now().isoformat())
        }

        return jsonify(sanitize_for_json(response)), 200

    except Exception as e:
        return jsonify({"error": f"Internal analysis error: {str(e)}"}), 500


@stock_bp.route('/api/stocks/<path:ticker>/news', methods=['GET'])
def api_get_stock_news(ticker):
    """Returns multi-source global financial news for a specific stock."""
    user, _, auth_err = require_auth_json(session)
    if auth_err:
        return auth_err

    clean_ticker = str(ticker).strip().upper()
    force_refresh = request.args.get('forceRefresh', '').lower() in ('true', '1')
    company_name = request.args.get('name', '').strip()
    limit = int(request.args.get('limit', 35))

    news_items = news_service.fetch_global_news(
        ticker=clean_ticker,
        company_name=company_name,
        limit=limit,
        force_refresh=force_refresh
    )

    user_ai = get_decrypted_user_ai_settings(user)
    provider = user_ai.get('provider', 'gemini')
    model = user_ai.get('customModel') or user_ai.get('model') or ai_service.get_default_model(provider)
    api_key = user_ai.get('apiKey') or ''
    api_keys = user_ai.get('apiKeys') or {}

    synthesis = ai_service.synthesize_news_sentiment(
        ticker=clean_ticker,
        company_name=company_name or clean_ticker,
        current_price=100.0,
        news_items=news_items,
        api_key=api_key,
        provider=provider,
        model=model,
        api_keys=api_keys,
        reasoning_effort=user_ai.get('reasoningEffort'),
        custom_base_url=user_ai.get('customBaseUrl'),
    )

    return jsonify({
        "success": True,
        "ticker": clean_ticker,
        "newsCount": len(news_items),
        "news": news_items,
        "synthesis": synthesis,
        "timestamp": datetime.now().isoformat()
    }), 200


@stock_bp.route('/api/market/macro-pulse', methods=['GET'])
def api_market_macro_pulse():
    """Returns cached global macro indices & VIX regime (5m TTL for complete, 15s for partial)."""
    _, _, auth_err = require_auth_json(session)
    if auth_err:
        return auth_err

    force_refresh = request.args.get('refresh', '').lower() in ('1', 'true', 'yes') or (
        request.args.get('forceRefresh', '').lower() in ('1', 'true', 'yes')
    )

    def _get_fresh_cached():
        now_ts = time.time()
        with _MACRO_PULSE_LOCK:
            cached_payload = _MACRO_PULSE_CACHE.get('payload')
            cached_ttl = float(_MACRO_PULSE_CACHE.get('ttl') or _MACRO_PULSE_TTL_SECONDS)
            cached_age = now_ts - float(_MACRO_PULSE_CACHE.get('ts') or 0.0)
            if cached_payload and cached_age < cached_ttl:
                return {**cached_payload, 'cached': True}
        return None

    if not force_refresh:
        hit = _get_fresh_cached()
        if hit is not None:
            return jsonify(hit), 200

    # Singleflight lock so concurrent boot requests reuse one upstream fetch
    with _MACRO_PULSE_FETCH_LOCK:
        if not force_refresh:
            hit = _get_fresh_cached()
            if hit is not None:
                return jsonify(hit), 200

        def _fetch_macro_symbol(meta: dict) -> dict:
            sym = meta['symbol']
            price = None
            change_pct = None
            for attempt in range(2):
                try:
                    # 10d window avoids weekend/holiday 1-bar frames where 1D % cannot be computed
                    try:
                        hist = yf.Ticker(sym).history(period='10d', interval='1d')
                    except TypeError:
                        hist = yf.Ticker(sym).history(period='5d', interval='1d')
                    if hist is not None and not hist.empty and 'Close' in hist.columns:
                        closes = hist['Close'].dropna()
                        if len(closes) >= 1:
                            raw_last = float(closes.iloc[-1])
                            if pd.notna(raw_last):
                                price = round(raw_last, 2)
                                if len(closes) >= 2:
                                    raw_prev = float(closes.iloc[-2])
                                    if pd.notna(raw_prev) and raw_prev != 0:
                                        change_pct = round(((raw_last - raw_prev) / raw_prev) * 100.0, 2)
                                        break
                except Exception:
                    pass
                if attempt == 0:
                    time.sleep(0.35)
            return {
                'symbol': sym,
                'label': meta['label'],
                'price': price,
                'changePct': change_pct,
                'unit': meta['unit'],
                'invertColor': bool(meta.get('invertColor', False)),
            }

        items_by_sym = {}
        with concurrent.futures.ThreadPoolExecutor(max_workers=len(_MACRO_PULSE_SYMBOLS)) as executor:
            futures = {executor.submit(_fetch_macro_symbol, m): m['symbol'] for m in _MACRO_PULSE_SYMBOLS}
            for future in concurrent.futures.as_completed(futures):
                sym = futures[future]
                try:
                    items_by_sym[sym] = future.result()
                except Exception:
                    meta = next((x for x in _MACRO_PULSE_SYMBOLS if x['symbol'] == sym), {'symbol': sym, 'label': sym, 'unit': '', 'invertColor': False})
                    items_by_sym[sym] = {
                        'symbol': sym,
                        'label': meta['label'],
                        'price': None,
                        'changePct': None,
                        'unit': meta['unit'],
                        'invertColor': bool(meta.get('invertColor', False)),
                    }

        items = [items_by_sym[m['symbol']] for m in _MACRO_PULSE_SYMBOLS]
        is_complete = all(it.get('price') is not None and it.get('changePct') is not None for it in items)
        vix_item = items_by_sym.get('^VIX', {})
        vix_val = vix_item.get('price')
        if vix_val is None:
            regime = {'label': 'Neutral', 'level': 'calm', 'vix': None}
        elif vix_val < 16:
            regime = {'label': 'Calm', 'level': 'calm', 'vix': round(float(vix_val), 2)}
        elif vix_val < 25:
            regime = {'label': 'Elevated', 'level': 'elevated', 'vix': round(float(vix_val), 2)}
        else:
            regime = {'label': 'High Fear', 'level': 'fear', 'vix': round(float(vix_val), 2)}

        payload = sanitize_for_json({
            'success': True,
            'timestamp': datetime.now(timezone.utc).isoformat(),
            'cached': False,
            'complete': is_complete,
            'regime': regime,
            'items': items,
        })

        if any(it.get('price') is not None for it in items):
            with _MACRO_PULSE_LOCK:
                _MACRO_PULSE_CACHE['ts'] = time.time()
                _MACRO_PULSE_CACHE['ttl'] = _MACRO_PULSE_TTL_SECONDS if is_complete else _MACRO_PULSE_PARTIAL_TTL_SECONDS
                _MACRO_PULSE_CACHE['payload'] = payload

        return jsonify(payload), 200


@stock_bp.route('/api/stocks/compare', methods=['POST'])
def api_compare_stocks():
    """Compares 2 to 6 tickers: normalized returns, correlation matrix, and scorecard."""
    _, _, auth_err = require_auth_json(session)
    if auth_err:
        return auth_err

    data = request.get_json(silent=True) or {}
    raw_tickers = data.get('tickers')
    if isinstance(raw_tickers, str):
        tokens = [t.strip() for t in raw_tickers.split(',') if t.strip()]
    elif isinstance(raw_tickers, list):
        tokens = [str(t).strip() for t in raw_tickers if str(t).strip()]
    else:
        tokens = []

    tickers = []
    seen = set()
    for tok in tokens:
        norm = normalize_ticker(tok)
        if not norm or not re.fullmatch(r'[A-Z0-9.\-^=]{1,16}', norm):
            continue
        if norm not in seen:
            seen.add(norm)
            tickers.append(norm)

    if len(tickers) < 2 or len(tickers) > 6:
        return jsonify({
            'success': False,
            'error': 'Please provide between 2 and 6 valid tickers to compare.'
        }), 400

    period = str(data.get('period', '6mo')).strip().lower()
    valid_periods = {'1mo', '3mo', '6mo', '1y', '2y', '5y', 'max'}
    if period not in valid_periods:
        period = '6mo'

    # Fetch fast multi-factor metadata for scorecard
    fast_stocks = {}
    try:
        fast_res = stock_service.fetch_full_stock_analysis(
            tickers,
            period=period,
            interval='1d',
            force_refresh=False,
            phase='fast',
            include_backtests=False,
            include_timeseries=True,
        )
        fast_stocks = fast_res.get('stocks', {}) if isinstance(fast_res, dict) else {}
    except Exception:
        fast_stocks = {}

    def _load_history(sym: str):
        df = None
        try:
            df = stock_service.get_historical_dataframe(sym, period=period, interval='1d')
        except Exception:
            df = None

        if df is not None and not df.empty and 'Close' in df.columns:
            closes = df['Close'].dropna()
            if len(closes) >= 2:
                return sym, closes

        # Fallback to fast_stocks timeseries if dataframe unavailable
        sdata = fast_stocks.get(sym) or {}
        ts = sdata.get('timeseries') or []
        if len(ts) >= 2:
            idx = []
            vals = []
            for pt in ts:
                t_str = pt.get('time') or pt.get('date')
                c_val = pt.get('close')
                if t_str is not None and c_val is not None:
                    idx.append(pd.to_datetime(str(t_str)[:10]))
                    vals.append(float(c_val))
            if len(vals) >= 2:
                s = pd.Series(vals, index=idx, dtype=float).sort_index()
                s = s[~s.index.duplicated(keep='last')]
                return sym, s
        return sym, None

    close_series_map = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=len(tickers)) as executor:
        futures = [executor.submit(_load_history, sym) for sym in tickers]
        for future in concurrent.futures.as_completed(futures):
            try:
                sym, s = future.result()
                if s is not None and len(s) >= 2:
                    close_series_map[sym] = s
            except Exception:
                pass

    series_list = []
    period_returns = {}
    aligned_closes = {}
    max_points = 250

    for sym in tickers:
        s = close_series_map.get(sym)
        if s is None or len(s) < 2:
            series_list.append({'ticker': sym, 'points': []})
            period_returns[sym] = None
            continue

        s = s.sort_index()
        # Normalize index to YYYY-MM-DD strings
        date_index = pd.to_datetime(s.index).tz_localize(None).normalize() if getattr(s.index, 'tz', None) is not None else pd.to_datetime(s.index).normalize()
        clean_s = pd.Series(s.values, index=date_index, dtype=float)
        clean_s = clean_s[~clean_s.index.duplicated(keep='last')]
        aligned_closes[sym] = clean_s

        base_price = float(clean_s.iloc[0])
        if base_price == 0 or pd.isna(base_price):
            series_list.append({'ticker': sym, 'points': []})
            period_returns[sym] = None
            continue

        total_len = len(clean_s)
        if total_len > max_points:
            step = (total_len - 1) / float(max_points - 1)
            indices = sorted({int(round(i * step)) for i in range(max_points)})
            sampled = clean_s.iloc[indices]
        else:
            sampled = clean_s

        points = []
        for dt, val in sampled.items():
            pct = ((float(val) - base_price) / base_price) * 100.0
            points.append({
                'time': dt.strftime('%Y-%m-%d'),
                'pct': round(pct, 2),
            })

        period_returns[sym] = round(((float(clean_s.iloc[-1]) - base_price) / base_price) * 100.0, 2)
        series_list.append({'ticker': sym, 'points': points})

    # Compute correlation matrix on aligned daily percentage returns
    corr_tickers = [t for t in tickers if t in aligned_closes]
    corr_matrix = []
    if len(corr_tickers) >= 2:
        df_close = pd.DataFrame({t: aligned_closes[t] for t in corr_tickers})
        df_rets = df_close.pct_change().dropna(how='any')
        if len(df_rets) >= 5:
            corr_df = df_rets.corr()
            for r_t in corr_tickers:
                row_vals = []
                for c_t in corr_tickers:
                    val = corr_df.loc[r_t, c_t]
                    if pd.isna(val):
                        row_vals.append(None)
                    else:
                        row_vals.append(round(float(val), 3))
                corr_matrix.append(row_vals)
        else:
            corr_matrix = [[1.0 if r == c else None for c in corr_tickers] for r in corr_tickers]
    elif len(corr_tickers) == 1:
        corr_matrix = [[1.0]]

    # Build comparison scorecard
    scorecard = []
    for sym in tickers:
        sdata = fast_stocks.get(sym) or {}
        if 'error' in sdata and not sdata.get('profile'):
            scorecard.append({
                'ticker': sym,
                'name': sym,
                'price': None,
                'changePct': None,
                'currency': 'USD',
                'pe': None,
                'forwardPE': None,
                'marketCap': None,
                'rsi': None,
                'cmf': None,
                'superTrendDir': None,
                'convictionScore': None,
                'periodReturnPct': period_returns.get(sym),
            })
            continue

        profile = sdata.get('profile') or {}
        signals = sdata.get('signals') or {}
        indicators = signals.get('indicators') or {}
        st_info = indicators.get('SuperTrend') or {}
        rsi_info = indicators.get('RSI') or {}
        c_score = None
        try:
            c_score, _, _, _ = ai_service.compute_conviction_score(
                profile=profile,
                signals=signals,
                backtest_data=sdata.get('backtests'),
                news=sdata.get('news', []),
            )
        except Exception:
            c_score = None

        scorecard.append({
            'ticker': sym,
            'name': profile.get('name') or sym,
            'price': profile.get('currentPrice'),
            'changePct': profile.get('changePercent'),
            'currency': profile.get('currency') or 'USD',
            'pe': profile.get('peRatio') if profile.get('peRatio') is not None else profile.get('trailingPE'),
            'forwardPE': profile.get('forwardPE'),
            'marketCap': profile.get('marketCap'),
            'rsi': rsi_info.get('value'),
            'cmf': profile.get('cmf'),
            'superTrendDir': st_info.get('status') or st_info.get('direction'),
            'convictionScore': c_score,
            'periodReturnPct': period_returns.get(sym),
        })

    return jsonify(sanitize_for_json({
        'success': True,
        'period': period,
        'tickers': tickers,
        'series': series_list,
        'correlation': {
            'tickers': corr_tickers,
            'matrix': corr_matrix,
        },
        'scorecard': scorecard,
    })), 200


@stock_bp.route('/api/stock/warmup-status', methods=['GET'])
def api_stock_warmup_status():
    """Returns live metrics about server startup pre-hydration and RAM cache warming."""
    return jsonify(stock_service.get_warmup_status()), 200


@stock_bp.route('/api/stock/warmup', methods=['POST'])
def api_stock_warmup_trigger():
    """Admin-only: Asynchronously triggers a full pre-hydration warmup cycle for all assets."""
    user, _ = get_current_user_data()
    if not user or user.get('role') != 'admin':
        return jsonify({"success": False, "message": "Administrator privileges required."}), 403

    def _async_warmup():
        stock_service.prehydrate_universe(force_refresh=True)

    threading.Thread(target=_async_warmup, daemon=True, name="ManualStockWarmup").start()
    return jsonify({"success": True, "message": "Background universe pre-hydration initiated."}), 200


def _parse_watchlist_import_tokens(raw_tickers) -> list[str]:
    """Extracts and validates normalized ticker symbols from list/CSV/text inputs."""
    candidates = []
    if isinstance(raw_tickers, list):
        for item in raw_tickers:
            if isinstance(item, dict):
                val = item.get('ticker') or item.get('symbol') or ''
            else:
                val = item
            if val:
                candidates.append(str(val))
    elif isinstance(raw_tickers, str):
        for line in raw_tickers.splitlines():
            for part in re.split(r'[,\s;|]+', line.strip()):
                if part:
                    candidates.append(part)

    cleaned = []
    seen = set()
    for token in candidates:
        up = normalize_ticker(token.strip().strip('"').strip("'"))
        if not up or up in ('TICKER', 'SYMBOL', 'ASSET', 'WATCHLIST'):
            continue
        if not re.fullmatch(r'[A-Z0-9.\-^=]{1,16}', up):
            continue
        if up not in seen:
            seen.add(up)
            cleaned.append(up)
    return cleaned


@stock_bp.route('/api/watchlist', methods=['GET', 'POST'])
def api_watchlist():
    """Permanent watchlist endpoint with strict per-user authentication and isolation."""
    user, username, auth_err = require_auth_json(session)
    if auth_err:
        return auth_err

    users = load_users()

    if request.method == 'POST':
        data = request.get_json(silent=True) or {}
        cleaned = _parse_watchlist_import_tokens(data.get('tickers', []))
        if username in users:
            users[username]['watchlist'] = cleaned
            save_users(users)
        return jsonify({"success": True, "tickers": cleaned}), 200

    user_wl = user.get('watchlist')
    if user_wl is None:
        user_wl = list(DEFAULT_WATCHLIST)
    return jsonify({"success": True, "tickers": user_wl}), 200


@stock_bp.route('/api/watchlist/export', methods=['GET'])
def api_watchlist_export():
    """Exports the authenticated user's watchlist as CSV or JSON."""
    user, username, auth_err = require_auth_json(session)
    if auth_err:
        return auth_err

    fmt = request.args.get('format', 'json').strip().lower()
    watchlist = list(user.get('watchlist') if user.get('watchlist') is not None else DEFAULT_WATCHLIST)

    if fmt == 'csv':
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(['ticker'])
        for t in watchlist:
            writer.writerow([t])
        return Response(
            buf.getvalue(),
            mimetype='text/csv',
            headers={
                'Content-Disposition': 'attachment; filename="findashiq_watchlist.csv"',
                'Cache-Control': 'no-store',
            },
        )

    payload = {
        'version': 1,
        'username': username,
        'exportedAt': datetime.now().isoformat(),
        'tickers': watchlist,
    }
    return Response(
        json.dumps(payload, indent=2),
        mimetype='application/json',
        headers={
            'Content-Disposition': 'attachment; filename="findashiq_watchlist.json"',
            'Cache-Control': 'no-store',
        },
    )


@stock_bp.route('/api/watchlist/import', methods=['POST'])
def api_watchlist_import():
    """Imports tickers from CSV/JSON/list into the authenticated user's watchlist."""
    user, username, auth_err = require_auth_json(session)
    if auth_err:
        return auth_err

    data = request.get_json(silent=True)
    mode = 'merge'
    raw_input = None

    if isinstance(data, dict):
        mode = str(data.get('mode', 'merge')).strip().lower()
        raw_input = data.get('tickers') if data.get('tickers') is not None else (
            data.get('csvText') or data.get('rawText') or data.get('content')
        )
    elif 'file' in request.files:
        uploaded = request.files['file']
        text = uploaded.read().decode('utf-8', errors='ignore')
        mode = str(request.form.get('mode', 'merge')).strip().lower()
        try:
            parsed_json = json.loads(text)
            if isinstance(parsed_json, dict) and isinstance(parsed_json.get('tickers'), list):
                raw_input = parsed_json['tickers']
            elif isinstance(parsed_json, list):
                raw_input = parsed_json
            else:
                raw_input = text
        except Exception:
            raw_input = text

    parsed = _parse_watchlist_import_tokens(raw_input)
    if not parsed:
        return jsonify({"success": False, "error": "No valid ticker symbols found to import."}), 400

    users = load_users()
    existing = list(users.get(username, {}).get('watchlist') or DEFAULT_WATCHLIST)

    if mode == 'replace':
        updated = parsed
    else:
        seen = set(existing)
        updated = list(existing)
        for t in parsed:
            if t not in seen:
                seen.add(t)
                updated.append(t)

    added_count = len([t for t in updated if t not in set(existing)])
    if username in users:
        users[username]['watchlist'] = updated
        save_users(users)

    return jsonify({
        "success": True,
        "tickers": updated,
        "importedCount": len(parsed),
        "addedCount": added_count,
    }), 200
