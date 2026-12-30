from datetime import datetime, timezone
from flask import Blueprint, jsonify, request, session
from services.notification_service import notification_service
from routes.helpers import load_users, save_users, require_auth_json

alert_bp = Blueprint('alert', __name__)

_ALERT_HISTORY_CAP = 100


def _clamp_cooldown_minutes(val, default=60) -> int:
    try:
        parsed = int(val)
    except (ValueError, TypeError):
        return default
    return max(0, min(10080, parsed))


def _append_alert_history(users: dict, username: str, entry: dict) -> dict:
    """Prepends an enriched dispatch record into users[username]['alertHistory'], capped at 100."""
    history = list(users[username].get('alertHistory', []))
    history.insert(0, entry)
    users[username]['alertHistory'] = history[:_ALERT_HISTORY_CAP]
    return entry


def _classify_dispatch_status(channel: str, dispatch_report: dict) -> str:
    if not dispatch_report:
        return 'failed'
    raw_status = str(dispatch_report.get('status', '')).lower()
    if dispatch_report.get('simulated') is True or 'simulat' in raw_status:
        return 'simulated'
    if dispatch_report.get('delivered', False):
        return 'delivered'
    if channel == 'Browser Push':
        return 'delivered'
    return 'failed'


def _build_history_entry(
    alert_id: str | None,
    ticker: str,
    signal_name: str,
    signal_type: str,
    category: str,
    threshold: str,
    channel: str,
    channel_target: str,
    status: str,
    title: str,
    message: str,
    metrics: dict | None = None,
    error: str = '',
    is_global_watchlist: bool = False,
    news_meta: dict | None = None,
    delivered: bool | None = None,
    status_detail: str = '',
) -> dict:
    metrics = metrics if isinstance(metrics, dict) else {}
    news_meta = news_meta if isinstance(news_meta, dict) else {}
    now_iso = datetime.now(timezone.utc).isoformat()
    entry_id = f"hist-{int(datetime.now().timestamp() * 1000)}-{abs(hash((ticker, signal_name, now_iso))) % 10000}"
    if delivered is None:
        delivered = status in ('delivered', 'simulated')

    return {
        "id": entry_id,
        "alertId": alert_id or "",
        "ticker": ticker,
        "isGlobalWatchlist": bool(is_global_watchlist),
        "signalName": signal_name,
        "signalType": signal_type or signal_name,
        "category": category or "Technical",
        "threshold": threshold or "",
        "channel": channel,
        "channelTarget": channel_target,
        "triggerPrice": metrics.get('price'),
        "rsi": metrics.get('rsi'),
        "cmf": metrics.get('cmf'),
        "convictionScore": metrics.get('convictionScore'),
        "status": status,
        "statusDetail": status_detail or status,
        "delivered": bool(delivered),
        "error": error or "",
        "timestamp": now_iso,
        "title": title,
        "message": message,
        "newsHeadline": news_meta.get('newsHeadline'),
        "newsSummary": news_meta.get('newsSummary'),
        "newsPublisher": news_meta.get('newsPublisher'),
        "newsUrl": news_meta.get('newsUrl'),
    }


def _parse_iso_timestamp(ts_str: str | None) -> float | None:
    if not ts_str:
        return None
    try:
        dt = datetime.fromisoformat(str(ts_str).replace('Z', '+00:00'))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.timestamp()
    except Exception:
        return None


@alert_bp.route('/api/alerts', methods=['GET', 'POST'])
def api_alerts():
    """Endpoint for signal change alert configurations with strict per-user auth & isolation."""
    user, username, err_resp = require_auth_json(session)
    if err_resp:
        return err_resp

    users = load_users()
    if username not in users:
        return jsonify({"success": False, "error": "User record not found."}), 404

    if request.method == 'POST':
        data = request.get_json(silent=True) or {}
        alerts = list(users[username].get('alerts', []))

        new_alert = {
            "id": f"alert-{int(datetime.now().timestamp() * 1000)}",
            "ticker": str(data.get('ticker', 'NVDA')).strip().upper(),
            "signalType": data.get('signalType', 'supertrend_bull'),
            "signalName": data.get('signalName', 'SuperTrend Bullish Flip'),
            "category": data.get('category', 'Trend & Volatility'),
            "condition": data.get('condition', 'direction_flip'),
            "threshold": data.get('threshold', 'Uptrend Confirmation'),
            "channel": data.get('channel', 'Telegram Bot'),
            "channelTarget": data.get('channelTarget', '@quant_trader'),
            "cooldownMinutes": _clamp_cooldown_minutes(data.get('cooldownMinutes', 60), default=60),
            "lastTriggeredAt": None,
            "active": True,
            "createdAt": datetime.now(timezone.utc).isoformat()
        }
        alerts.insert(0, new_alert)
        users[username]['alerts'] = alerts
        save_users(users)
        return jsonify({"success": True, "alert": new_alert, "alerts": alerts}), 201

    return jsonify({"success": True, "alerts": users[username].get('alerts', [])}), 200


@alert_bp.route('/api/alerts/<alert_id>', methods=['DELETE', 'PATCH'])
def api_alert_item(alert_id):
    """Toggle or delete a signal alert rule with strict per-user auth & isolation."""
    user, username, err_resp = require_auth_json(session)
    if err_resp:
        return err_resp

    users = load_users()
    if username not in users:
        return jsonify({"success": False, "error": "User record not found."}), 404

    alerts = list(users[username].get('alerts', []))
    if request.method == 'DELETE':
        alerts = [a for a in alerts if a.get('id') != alert_id]
        users[username]['alerts'] = alerts
        save_users(users)
        return jsonify({"success": True, "alerts": alerts}), 200

    data = request.get_json(silent=True) or {}
    for a in alerts:
        if a.get('id') == alert_id:
            if 'active' in data:
                a['active'] = bool(data['active'])
            if 'cooldownMinutes' in data:
                a['cooldownMinutes'] = _clamp_cooldown_minutes(data.get('cooldownMinutes'), default=60)
            if 'lastTriggeredAt' in data:
                a['lastTriggeredAt'] = data.get('lastTriggeredAt')
            break
    users[username]['alerts'] = alerts
    save_users(users)
    return jsonify({"success": True, "alerts": alerts}), 200


@alert_bp.route('/api/alerts/history', methods=['GET'])
def api_alerts_history():
    """Returns persisted alert dispatch history for the authenticated user."""
    _, username, err_resp = require_auth_json(session)
    if err_resp:
        return err_resp

    users = load_users()
    if username not in users:
        return jsonify({"success": False, "error": "User record not found."}), 404

    return jsonify({"success": True, "history": users[username].get('alertHistory', [])}), 200


@alert_bp.route('/api/alerts/retry/<history_id>', methods=['POST'])
def api_retry_alert_history(history_id):
    """Re-dispatches a saved alert history entry with force=True and logs the retry."""
    _, username, err_resp = require_auth_json(session)
    if err_resp:
        return err_resp

    users = load_users()
    if username not in users:
        return jsonify({"success": False, "error": "User record not found."}), 404

    history = list(users[username].get('alertHistory', []))
    source = next((item for item in history if item.get('id') == history_id), None)
    if not source:
        return jsonify({"success": False, "error": "History entry not found."}), 404

    ticker = str(source.get('ticker', 'NVDA')).strip().upper()
    is_global_watchlist = bool(source.get('isGlobalWatchlist'))
    signal_name = source.get('signalName') or source.get('signalType') or 'Signal Trigger'
    signal_type = source.get('signalType') or signal_name
    category = source.get('category') or 'Technical'
    threshold = source.get('threshold') or 'Trigger Level Reached'
    channel = source.get('channel') or 'Telegram Bot'
    channel_target = source.get('channelTarget') or ''
    title = source.get('title') or f"🚨 {ticker} Signal Triggered: {signal_name}"
    message = source.get('message') or f"Retry dispatch for {ticker} ({signal_name})."
    metrics = {
        'price': source.get('triggerPrice'),
        'rsi': source.get('rsi'),
        'cmf': source.get('cmf'),
        'convictionScore': source.get('convictionScore'),
    }
    news_meta = {
        'newsHeadline': source.get('newsHeadline'),
        'newsSummary': source.get('newsSummary'),
        'newsPublisher': source.get('newsPublisher'),
        'newsUrl': source.get('newsUrl'),
    }

    dispatch_report = notification_service.dispatch_alert({
        "ticker": ticker,
        "isGlobalWatchlist": is_global_watchlist,
        "signalName": signal_name,
        "signalType": signal_type,
        "category": category,
        "threshold": threshold,
        "channel": channel,
        "channelTarget": channel_target,
        "title": title,
        "message": message,
        "newsHeadline": news_meta.get('newsHeadline'),
        "newsSummary": news_meta.get('newsSummary'),
        "newsPublisher": news_meta.get('newsPublisher'),
        "newsUrl": news_meta.get('newsUrl'),
        "metrics": metrics,
        "force": True,
    })

    status = _classify_dispatch_status(channel, dispatch_report)
    err_msg = '' if dispatch_report.get('delivered', False) else (dispatch_report.get('details') or dispatch_report.get('status') or '')
    entry = _build_history_entry(
        alert_id=source.get('alertId'),
        ticker=ticker,
        signal_name=signal_name,
        signal_type=signal_type,
        category=category,
        threshold=threshold,
        channel=channel,
        channel_target=channel_target,
        status=status,
        title=title,
        message=message,
        metrics=metrics,
        error=err_msg,
        is_global_watchlist=is_global_watchlist,
        news_meta=news_meta,
        delivered=bool(dispatch_report.get('delivered', False)),
        status_detail=str(dispatch_report.get('status') or status),
    )

    # Update lastTriggeredAt on matching rule if present
    matched_alert_id = source.get('alertId')
    if matched_alert_id:
        for rule in users[username].get('alerts', []):
            if rule.get('id') == matched_alert_id:
                rule['lastTriggeredAt'] = entry['timestamp']
                break

    _append_alert_history(users, username, entry)
    save_users(users)
    return jsonify({
        "success": True,
        "notification": dispatch_report,
        "historyEntry": entry,
    }), 200


@alert_bp.route('/api/alerts/test-trigger', methods=['POST'])
def api_test_trigger_alert():
    """Executes live or simulated notification dispatch across validated channels (Auth Required)."""
    _, username, err_resp = require_auth_json(session)
    if err_resp:
        return err_resp

    users = load_users()
    if username not in users:
        return jsonify({"success": False, "error": "User record not found."}), 404

    data = request.get_json(silent=True) or {}
    raw_ticker = str(data.get('ticker', 'NVDA')).strip().upper()
    is_global_watchlist = raw_ticker in ('*WATCHLIST*', 'WATCHLIST', 'ALL_WATCHLIST', 'PORTFOLIO')
    ticker = 'NVDA' if is_global_watchlist else raw_ticker

    alert_id = str(data.get('alertId') or '').strip()
    force = bool(data.get('force', False))
    metrics = data.get('metrics') if isinstance(data.get('metrics'), dict) else {}

    signal_name = data.get('signalName') or data.get('signalType', 'SuperTrend Bullish Flip')
    signal_type = data.get('signalType') or signal_name
    threshold = data.get('threshold', 'Trigger Level Reached')
    channel = data.get('channel', 'Telegram Bot')
    channel_target = data.get('channelTarget', '@quant_desk')
    category = data.get('category', 'Technical')

    # Cooldown enforcement for existing user alert rules when force is False
    alerts = list(users[username].get('alerts', []))
    matched_rule = next((r for r in alerts if alert_id and r.get('id') == alert_id), None)
    if matched_rule and not force:
        cooldown_mins = _clamp_cooldown_minutes(matched_rule.get('cooldownMinutes', 60), default=60)
        if cooldown_mins > 0:
            last_ts = _parse_iso_timestamp(matched_rule.get('lastTriggeredAt'))
            if last_ts is not None:
                elapsed = datetime.now(timezone.utc).timestamp() - last_ts
                cooldown_secs = cooldown_mins * 60
                if elapsed < cooldown_secs:
                    remaining = max(1, int(cooldown_secs - elapsed))
                    title = f"🚨 {'[Portfolio Alert] ' if is_global_watchlist else ''}{ticker} Signal Cooldown: {signal_name}"
                    message = f"Skipped dispatch due to active {cooldown_mins}m cooldown ({remaining}s remaining)."
                    entry = _build_history_entry(
                        alert_id=alert_id,
                        ticker=ticker,
                        signal_name=signal_name,
                        signal_type=signal_type,
                        category=category,
                        threshold=threshold,
                        channel=channel,
                        channel_target=channel_target,
                        status='cooldown_skipped',
                        title=title,
                        message=message,
                        metrics=metrics,
                        error=f'Cooldown active ({remaining}s remaining)',
                        is_global_watchlist=is_global_watchlist,
                        delivered=False,
                        status_detail=f'Cooldown skipped ({remaining}s left)',
                    )
                    _append_alert_history(users, username, entry)
                    save_users(users)
                    return jsonify({
                        "success": True,
                        "skipped": True,
                        "reason": "cooldown",
                        "remainingSeconds": remaining,
                        "historyEntry": entry,
                    }), 200

    is_news = 'news' in str(signal_name).lower() or category == 'News & Catalyst'
    news_headline = data.get('newsHeadline')
    news_summary = data.get('newsSummary')
    news_publisher = data.get('newsPublisher')
    news_url = data.get('newsUrl')

    if is_news and not news_headline:
        try:
            from services.stock_service import stock_service
            raw_news = stock_service.fetch_stock_news(ticker, limit=3)
            if raw_news and len(raw_news) > 0:
                top_art = raw_news[0]
                news_headline = top_art.get('title')
                news_summary = top_art.get('summary') or news_headline
                news_publisher = top_art.get('publisher') or 'Financial Wire'
                news_url = top_art.get('url') or '#'
        except Exception:
            pass

    if is_global_watchlist:
        title = f"🚨 [Portfolio Alert] {ticker} Triggered: {signal_name}"
    else:
        title = f"🚨 {ticker} Signal Triggered: {signal_name}"

    if is_news and news_headline:
        message = f"📰 BREAKING CATALYST WIRE ({news_publisher or 'Wire'}): \"{news_headline}\"\n\n{news_summary or 'Real-time breaking market catalyst and corporate filing.'}\n\n🔗 Direct Link: {news_url or '#'}"
    else:
        message = f"Quantitative Multi-Factor Engine triggered condition [{threshold}] for {ticker}. Algorithmic momentum, volume-weighted metrics, and volatility bands indicate actionable execution bias."

    dispatch_report = notification_service.dispatch_alert({
        "ticker": ticker,
        "isGlobalWatchlist": is_global_watchlist,
        "signalName": signal_name,
        "signalType": signal_type,
        "category": category,
        "condition": data.get('condition', ''),
        "threshold": threshold,
        "channel": channel,
        "channelTarget": channel_target,
        "title": title,
        "message": message,
        "newsHeadline": news_headline,
        "newsSummary": news_summary,
        "newsPublisher": news_publisher,
        "newsUrl": news_url,
        "metrics": metrics,
    })

    status = _classify_dispatch_status(channel, dispatch_report)
    err_msg = '' if dispatch_report.get('delivered', False) else (dispatch_report.get('details') or dispatch_report.get('status') or '')
    news_meta = {
        'newsHeadline': news_headline,
        'newsSummary': news_summary,
        'newsPublisher': news_publisher,
        'newsUrl': news_url,
    }
    entry = _build_history_entry(
        alert_id=alert_id or None,
        ticker=ticker,
        signal_name=signal_name,
        signal_type=signal_type,
        category=category,
        threshold=threshold,
        channel=channel,
        channel_target=channel_target,
        status=status,
        title=title,
        message=message,
        metrics=metrics,
        error=err_msg,
        is_global_watchlist=is_global_watchlist,
        news_meta=news_meta,
        delivered=bool(dispatch_report.get('delivered', False)),
        status_detail=str(dispatch_report.get('status') or status),
    )

    if matched_rule:
        matched_rule['lastTriggeredAt'] = entry['timestamp']
        users[username]['alerts'] = alerts

    _append_alert_history(users, username, entry)
    save_users(users)

    return jsonify({
        "success": True,
        "notification": dispatch_report,
        "historyEntry": entry,
    }), 200
