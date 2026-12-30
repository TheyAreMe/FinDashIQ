# ⚡ FinDashIQ

**Self-Hosted Quantitative AI Financial Terminal, Watchlist Hub, Stock Scanner & Backtesting Studio (`v0.2.0`)**

> ⚠️ **Primary Purpose & Disclaimer**: FinDashIQ is designed primarily as a **self-hosted, private personal financial dashboard with artificial intelligence for private usage**. This platform is developed strictly for personal utility, educational exploration, and quantitative market research. **No liability or responsibility is assumed** for any financial, trading, or investment decisions, outcomes, losses, or software inaccuracies. Always perform your own due diligence.

<details>
  <summary><b>🌙 Dark Mode (Default)</b> <i>(Click to collapse / expand)</i></summary>
  <p align="center">
    <img src="static/img/dashboard_dark.png?v=0.2.0" alt="FinDashIQ Dashboard - Dark Mode" width="100%">
  </p>
</details>

<details>
  <summary><b>☀️ Bright Mode</b> <i>(Click to expand / switch)</i></summary>
  <p align="center">
    <img src="static/img/dashboard_light.png?v=0.2.0" alt="FinDashIQ Dashboard - Bright Mode" width="100%">
  </p>
</details>

FinDashIQ provides a privacy-first, sovereign, web-based financial analytics terminal combining multi-factor quantitative indicators, persistent watchlist intelligence, institutional strategy backtesting, autonomous stock scanning, multi-source financial news aggregation, **9-provider streaming AI synthesis** (with Built-in Quantitative AI fallback), and real-time signal change notification rules. Built with a modular Python/Flask backend, Gunicorn production configuration, minified asset bundling, PWA offline shell support, ApexCharts, and Lucide Icons.

---

## 🌟 Key Architecture & Features

### 1. 📊 Watchlist & Market Intelligence Hub (Tab 1)

<p align="center">
  <img src="static/img/tab_watchlist.png?v=0.2.0" alt="Watchlist & Market Intelligence Hub" width="100%">
</p>

* **Global Macro & Volatility Regime Ribbon**: Collapsible top pulse bar backed by 5-minute cached `GET /api/market/macro-pulse` (with singleflight locking, retries, raw `%` precision, and inverted VIX polarity) tracking `SPY`, `QQQ`, `^VIX` (**Calm / Elevated / High Fear** regime), `10Y Yield`, `Gold`, and `BTC`.
* **Portfolio Breadth Strip, Filtering & Sorting**: Real-time Advancers/Decliners, Average Conviction, Top Mover, and Active Catalysts summary; instant search, mutually exclusive stance/signal filter pills (`All`, `Bullish`, `Neutral`, `Bearish`, `1D Gainers`, `Catalyst`, `Oversold RSI<35`) with live counts, full bidirectional sort dropdown, clickable Table column headers, and drag-and-drop custom reordering.
* **Persistent Server-Side Storage & Portability**: Tracked assets survive browser clears (`data/users.json`), with themed **CSV / JSON Export & Import** modal.
* **Live Quotes, Sparklines & Confluence Gauge**: 3-stage progressive hydration (supporting newly listed IPOs with 1–4 bars), 30-day SVG sparklines, 6-oscillator **Technical Confluence Gauge**, SuperTrend, RSI(14), CMF, and VWAP.
* **Multi-Currency & Forex Engine**: Real-time price and capital conversion across USD, EUR, GBP, CHF, JPY, CAD, AUD, SEK, DKK, and NOK.

---

### 2. 🛰️ Autonomous Stock Scanner (Tab 2)

<p align="center">
  <img src="static/img/tab_scanner.png?v=0.2.0" alt="Autonomous Stock Scanner" width="100%">
</p>

* **Autonomous Background Screening**: Background engine screens 276+ global equities on configurable admin intervals without frontend dependencies.
* **Multi-Market, Strategy & ETF Presets**: Screen by region (US, Europe, Asia-Pacific, Emerging Markets, Clean Energy, Global ETFs), sector, strategy, and parent ETF baskets (`SPY`, `QQQ`, `SMH`, `ICLN`, etc.).
* **Sorting & Batch Watchlist Actions**: Sort results by Conviction, Volume Surge, 1D Return, or RSI; multi-select cards with checkboxes for **Add Selected** or **Add Top 5** to Watchlist, plus **CSV / JSON Universe Export & Import**.
* **Smart Delta Caching & Timezone Sync**: Fast delta updates and "Last Scan / Next Due" countdown timers formatted in your local browser timezone.

---

### 3. 🔍 Stock Deep-Dive & Quantitative Terminal (Tab 3)

<p align="center">
  <img src="static/img/tab_deepdive.png?v=0.2.0" alt="Stock Deep-Dive & Quantitative Terminal" width="100%">
</p>

* **AI Investment Synthesis, Personas & Streaming Copilot**: Execution matrix (entry zone, volatility stop-loss, TP1/TP2), 30-day probabilistic scenarios, **1-click Force AI Re-Synthesize** with relative generation timestamp, **5 specialized Copilot Personas** (`Copilot`, `Quant Analyst`, `Risk Advisor`, `Macro Strategist`, `Signal Planner`), and real-time **SSE token streaming** (`/api/ai-chat/stream`) with multi-turn per-ticker chat history.
* **ATR Position Sizer & Risk Calculator**: Live sizing widget inside the Tactical Execution panel computing share count, capital allocation, max loss at stop, and `1R`/`2R`/`3R` targets in the active display currency.
* **Interactive Charts & AI Target Overlays**: ApexCharts candlestick & area views with SuperTrend, SMA 20/50, VWAP, Bollinger Bands, Keltner Channels, toggleable **AI Targets** horizontal annotations, Historical AI Conviction Score chart, and synchronized Stochastic, RSI, MACD, and CMF sub-panels.
* **Peer Comparison & Correlation Matrix**: Compare 2–6 tickers side-by-side (`POST /api/stocks/compare`) with normalized `%` return chart overlay, color-coded Pearson daily return correlation heatmap, and multi-factor valuation scorecard.
* **Breaking News & Catalyst Wire**: Multi-source financial news aggregation with AI catalyst synthesis and SWR caching.

---

### 4. 📈 Quantitative Backtesting Studio (Tab 4)

<p align="center">
  <img src="static/img/tab_backtest.png?v=0.2.0" alt="Quantitative Backtesting Studio" width="100%">
</p>

* **Dual-Pane Equity & Underwater Drawdown Charts**: Plot algorithmic strategy growth against Buy & Hold with Buy/Sell markers and toggle the lower pane between **`% Net Return`** and **`Underwater Drawdown %`**.
* **8-Strategy Web Worker Engine & Leaderboard**: Off-thread simulation (`backtest_worker.js`) across **8 strategies** (*Omni-Consensus Ensemble*, *AI Conviction*, *SuperTrend*, *EMA 9/21 Cross*, *Bollinger Mean Reversion*, *MACD + RSI Momentum*, *Stochastic Cross*, *CMF Breakout*), plus a **Compare All 8 Strategies** ranked leaderboard with 1-click strategy loading.
* **Institutional Risk Metrics & CSV Export**: Strategy Return, Benchmark, Alpha, Sharpe, **Sortino**, **Calmar**, **Profit Factor**, **Expectancy per Trade**, Win Rate, Max Drawdown, Forward Paper Trading ledger, and **Export Trades CSV**.
* **Short-History & Zero-Latency Slicing**: Handles both newly listed IPOs (`2+` bars with clamped date axes) and multi-year histories (`1M` to `MAX`).

---

### 5. 🔔 Signal Alerts & Notifications Hub (Tab 5)

<p align="center">
  <img src="static/img/tab_notifications.png?v=0.2.0" alt="Signal Alerts & Notifications Hub" width="100%">
</p>

* **Multi-Factor & Global Watchlist Triggers**: Rules for SuperTrend flips, Moving Average crosses, Bollinger breakouts, RSI/Stochastic extremes, CMF/VWAP shifts, breaking catalyst wires, and AI conviction changes — including `*WATCHLIST*` portfolio-wide monitoring.
* **Cooldown Deduplication**: Configurable per-rule cooldowns (`15m`, `1h`, `4h`, `24h`) prevent duplicate alert storms during choppy sessions.
* **Omnichannel Delivery (SSRF-Guarded)**: Telegram Bot, Discord Webhooks, SMTP Email, Browser Push, and Custom Webhooks with strict outbound URL/DNS validation.
* **Enriched Audit Ledger & 1-Click Retry**: Persisted dispatch history (`GET /api/alerts/history`) with trigger context pills (Price, RSI, CMF, Conviction), search/status filters (`All`, `Delivered`, `Failed`, `Simulated`), and 1-click retry (`POST /api/alerts/retry/<id>`).

---

### 6. 🧠 9-Provider BYOK AI Engine, Security & Multi-User Isolation

* **9 Supported AI Providers (Latest-Only Catalog + Built-in Quant Fallback)**:
  - **Google Gemini**: `gemini-helium` (default), `gemini-4-hydrogen`, `gemini-4-neon`, `gemini-4-argon`, `gemini-4-carbon`
  - **Anthropic Claude**: `claude-sonnet-5-6` (default), `claude-opus-5-6`, `claude-fable-5-2`, `claude-haiku-5-5`
  - **OpenAI GPT**: `gpt-6.2-sol` (default), `gpt-6.3-astra`, `gpt-6.1-terra`, `gpt-6-luna`
  - **xAI Grok**: `grok-4.7`, `grok-4.3`, `grok-4.20`
  - **DeepSeek**: `deepseek-flash`, `deepseek-v4-pro`
  - **Mistral AI**: `mistral-5-0-flash`, `mistral-large-2512`, `mistral-5-0-nano`
  - **Groq LPU**: `qwen/qwen3.8-27b`, `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `llama-3.3-70b-versatile`
  - **OpenRouter**: `deepseek/deepseek-v4.1`, `google/gemini-helium`, `google/gemini-4-neon`, `anthropic/claude-opus-5.6`, `openai/gpt-6.3-astra`
  - **Custom / Local Ollama**: SSRF-guarded custom OpenAI-compatible endpoint (`ALLOW_LOCAL_AI_ENDPOINTS=1` or `admin` role for loopback URLs)
* **Dynamic Catalog, Reasoning Effort & Automatic Migrations**: UI hydrates live from `/api/ai/catalog`, includes custom model overrides, live `/models` discovery, **Reasoning Effort** (`auto`, `low`, `medium`, `high`), and automatic migration of retired model IDs.
* **Security & Hardening**: Role-based multi-user isolation, **Fernet-encrypted BYOK API keys** at rest, 12-character minimum password policy, CSRF token + origin validation, sliding-window API rate limits, progressive login lockout, optional Cloudflare Turnstile, nonce-based CSP, conditional HSTS, SRI-pinned CDN scripts, and read-only **Live Demo Mode** (`/api/demo/showcase`).

---

## 📁 Modular Project Structure

```text
FinDashIQ/
├── app.py                         # Flask app factory, CSP/HSTS/gzip middleware & blueprint registration
├── gunicorn.conf.py               # Gunicorn cluster config & memory watchdog
├── requirements.txt               # Pinned Python dependencies
├── .env.example                   # Environment template (server AI keys, SMTP, Turnstile, security flags)
├── routes/                        # Modular Flask blueprints (ai, alert, auth, i18n, paper_trade, scanner, stock, admin)
├── scripts/
│   └── build_assets.py            # CSS/JS minifier & bundler generating static/dist/
├── services/
│   ├── ai_service.py              # 9-provider AI adapter, SSE streaming, Copilot personas & Built-in Quant
│   ├── cache_utils.py             # Bounded LRU/TTL caching & garbage collection helpers
│   ├── currency_service.py        # Multi-currency forex conversion rates & caching
│   ├── i18n_service.py            # Localization & translation engine
│   ├── maintenance_service.py     # Admin cluster telemetry & rolling Gunicorn worker recycling
│   ├── news_service.py            # Global multi-source breaking news aggregator
│   ├── notification_service.py    # SSRF-guarded multi-channel dispatcher
│   ├── scanner_service.py         # Autonomous quantitative screening engine & universe filters
│   ├── scanner_universe_data.py   # Global equity & ETF screening universe definitions
│   ├── security_service.py        # Fernet encryption, SSRF/URL guards, CSRF, rate limiter & login backoff
│   ├── stock_service.py           # Quotes, technical indicators, warmup daemon & delta CSV cache
│   └── update_service.py          # App version constant & GitHub Releases update checker
├── static/
│   ├── manifest.json              # PWA Web App Manifest
│   ├── sw.js                      # Service Worker offline shell & static cache
│   ├── css/style.css              # Dark/Bright glassmorphism theme & responsive layouts
│   ├── dist/                      # Generated minified bundles (style.min.css, app.bundle.min.js)
│   ├── img/                       # Brand SVGs & dashboard screenshots
│   └── js/
│       ├── app.js                 # Application lifecycle bootstrapper
│       ├── backtest_worker.js     # Web Worker for 8-strategy backtesting & leaderboard comparison
│       └── modules/               # Domain modules (core, auth, watchlist, terminal, backtest, scanner, alerts)
├── templates/
│   ├── index.html                 # Master layout & SRI-pinned asset loader
│   ├── components/                # Header + macro pulse ribbon, nav, footer & modals (AI, profile, help, overlays)
│   └── tabs/                      # Watchlist, Scanner, Deep-Dive (AI/Charts/Fundamentals), Backtest & Alerts tabs
├── tests/                         # Automated pytest suites (AI adapters, endpoints, security & v0.2.0 features)
└── wiki/                          # Extended platform guides & integration docs
```

---

## 💻 Installation & Setup Guide

### Prerequisites & Recommended Server Resources

#### 🖥️ Server & Hardware Recommendations
FinDashIQ is lightweight and optimized with server-side CSV disk caching, background pre-hydration, incremental delta downloads, minified asset bundling, and Gunicorn worker recycling.
* **CPU**: **2 Cores** (recommended for concurrent indicator calculations, background scanner jobs, and delta synchronization)
* **RAM**: **2 – 4 GB RAM** (recommended for Python/Pandas dataframes, Gunicorn worker threads, and AI synthesis pipelines)
* **Storage**: **~1 – 2 GB free disk space** (for Python virtualenv dependencies and persistent cache files in `data/cache/`)

#### 📦 Software Prerequisites
* **Python 3.10+** (verified on Python 3.14)
* Modern web browser (Google Chrome, Microsoft Edge, Firefox, Brave, Safari)

---

### 🪟 Windows Installation (PowerShell / Command Prompt)

1. **Open PowerShell or Terminal** and navigate to your project directory:
   ```powershell
   cd C:\path\to\your\projects\FinDashIQ
   ```

2. **Create and activate a virtual environment**:
   ```powershell
   python -m venv venv
   .\venv\Scripts\Activate.ps1
   ```
   *(In `cmd.exe`, run `venv\Scripts\activate.bat`. If PowerShell blocks script execution, run `Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass`.)*

3. **Upgrade pip and install dependencies**:
   ```powershell
   python -m pip install --upgrade pip
   pip install -r requirements.txt
   ```

4. **Configure environment variables**:
   ```powershell
   Copy-Item .env.example .env
   # Optionally set ADMIN_BOOTSTRAP_PASSWORD, server AI API keys, SMTP, Turnstile, etc.
   ```

5. **Build minified frontend bundles (optional for dev, recommended for production)**:
   ```powershell
   python scripts/build_assets.py
   ```

6. **Start the application and sign in**:
   ```powershell
   python app.py
   ```
   Visit `http://localhost:5000`.
   * First-boot account: **`admin`** / **`admin123`** (a startup banner prints on first run; please change it immediately after first login via **Avatar → My Profile & Preferences → Password & Security**, minimum 12 characters).
   * To override the initial password before first boot, set `ADMIN_BOOTSTRAP_PASSWORD` in `.env`.

---

### 🐧 Linux (Ubuntu / Debian) Installation

1. **Update package lists and install Python prerequisites**:
   ```bash
   sudo apt update
   sudo apt install -y python3 python3-pip python3-venv git
   ```

2. **Navigate into the project directory, create a venv, and install dependencies**:
   ```bash
   cd /path/to/FinDashIQ
   python3 -m venv venv
   source venv/bin/activate
   python -m pip install --upgrade pip
   pip install -r requirements.txt
   ```

3. **Configure `.env`, build assets, and start**:
   ```bash
   cp .env.example .env
   # Optionally set ADMIN_BOOTSTRAP_PASSWORD, server AI API keys, SMTP, etc.
   python scripts/build_assets.py
   python3 app.py
   ```
   Visit `http://localhost:5000`.
   * First-boot account: **`admin`** / **`admin123`** (a startup banner prints on first run; change it immediately after first login under **Profile & Preferences → Password & Security**, minimum 12 characters). Set `ADMIN_BOOTSTRAP_PASSWORD` in `.env` beforehand to override.

#### 🛡️ Optional: Running as a Background Service with Systemd (Ubuntu)

```ini
[Unit]
Description=FinDashIQ Sovereign Financial Dashboard
After=network.target

[Service]
User=ubuntu
WorkingDirectory=/home/ubuntu/FinDashIQ
ExecStart=/home/ubuntu/FinDashIQ/venv/bin/gunicorn -c gunicorn.conf.py app:app
Restart=always
RestartSec=5
Environment=PYTHONUNBUFFERED=1
Environment=MALLOC_ARENA_MAX=2

[Install]
WantedBy=multi-user.target
```

---

## 🧪 Running Tests

```bash
python -m pytest -v
```

---

## 🛠️ Tech Stack

- **Backend**: Python 3.10+ (tested on 3.14), Flask 3.1, Werkzeug 3.1, Pandas 3.1, NumPy 2.6, yfinance 1.9, Requests 2.34, Cryptography 51, python-dotenv 1.2, Packaging 26, Gunicorn 27
- **Frontend**: HTML5, Vanilla CSS (CSS Grid, Flexbox, Dark/Bright theme tokens, Glassmorphism), Vanilla JS (ES6+) with Web Workers, PWA Service Worker & minified bundles (`scripts/build_assets.py`)
- **Visualization & Icons**: [ApexCharts](https://apexcharts.com/) (`8.10.2`, lazy-loaded with SHA-384 SRI), inline SVG sparklines, and [Lucide Icons](https://lucide.dev/) (`1.97.0`, SHA-384 SRI)

---

## 📖 Documentation & Project Wiki

Comprehensive documentation, architectural guides, and integration tutorials are available in the official **[FinDashIQ GitHub Wiki](https://github.com/TheyAreMe/FinDashIQ/tree/main/wiki)**:

- 📖 **[Project Wiki Home](https://github.com/TheyAreMe/FinDashIQ/tree/main/wiki/Home.md)** — Full knowledge base, setup walk-throughs, and architecture overviews.
- 📈 **[Strategy Backtesting Guide](https://github.com/TheyAreMe/FinDashIQ/tree/main/wiki/Strategy-Backtesting-Guide.md)** — Algorithmic strategy formulas, risk parameters, metrics definitions, and optimization workflows.
- 📊 **[Watchlist & Market Hub](https://github.com/TheyAreMe/FinDashIQ/tree/main/wiki/Watchlist-and-Market-Hub.md)** — Watchlist management, sparklines, conviction calculations, and pre-hydration caching.
- 🛰️ **[AI Stock Scanner Guide](https://github.com/TheyAreMe/FinDashIQ/tree/main/wiki/AI-Stock-Scanner-Guide.md)** — Autonomous screening engine, universe customization, and high-conviction alerts.
- 🔍 **[Stock Deep-Dive Terminal](https://github.com/TheyAreMe/FinDashIQ/tree/main/wiki/Stock-Deep-Dive-Terminal.md)** — Candlestick overlays, technical indicators, valuation multiples, and AI Copilot.
- 🔔 **[Configuring Notifications & Global Watchlist](https://github.com/TheyAreMe/FinDashIQ/tree/main/wiki/Configuring-Notifications.md)** — Multi-factor indicator alerts, portfolio-wide watchlist monitoring (`*WATCHLIST*`), and rule lifecycles.
- 📱 **[Telegram Bot Setup Guide](https://github.com/TheyAreMe/FinDashIQ/tree/main/wiki/Telegram-Bot-Setup.md)** — Setting up bots via `@BotFather`, obtaining Chat IDs, and direct server messaging.
- 💬 **[Discord Webhook Integration](https://github.com/TheyAreMe/FinDashIQ/tree/main/wiki/Discord-Webhook-Setup.md)** — Setting up webhooks and formatting Discord trading channel embeds.
- 📧 **[Email & SMTP Setup Guide](https://github.com/TheyAreMe/FinDashIQ/tree/main/wiki/Email-and-SMTP-Setup.md)** — Direct SMTP outbound configuration (`.env`) and HTML executive memos.
- 🔔 **[Browser Push & Audio Alerts](https://github.com/TheyAreMe/FinDashIQ/tree/main/wiki/Browser-Push-and-Audio-Alerts.md)** — HTML5 desktop notifications and Web Audio synthesizer chimes.
- 🌐 **[Custom REST API Webhooks](https://github.com/TheyAreMe/FinDashIQ/tree/main/wiki/Custom-API-Webhooks.md)** — JSON payload schemas and connecting to external trading bots, Zapier, and n8n.
- 💱 **[Multi-Currency & Forex Engine](https://github.com/TheyAreMe/FinDashIQ/tree/main/wiki/Multi-Currency-and-Forex-Engine.md)** — Base currency selection, real-time forex rates, and multi-asset conversion.
- ⚡ **[Performance, Caching & Architecture](https://github.com/TheyAreMe/FinDashIQ/tree/main/wiki/Performance-Caching-and-Architecture.md)** — Pre-hydration daemon, disk CSV caches, delta syncs, and zero-latency UI design.

---

## ⚠️ Disclaimer & Limitation of Liability

- **Private & Personal Usage Only**: The primary purpose and objective of FinDashIQ is to serve as a **self-hosted, sovereign financial dashboard with intelligence for private personal usage**, self-directed monitoring, and educational quantitative research.
- **No Financial Advice**: FinDashIQ and its generated AI analyses, algorithmic consensus verdicts, technical indicator signals, backtesting models, and alerts do **not** constitute financial, investment, legal, or tax advice.
- **No Liability**: The authors, contributors, and maintainers accept **no liability or responsibility whatsoever** for any direct, indirect, special, or consequential damages, losses, lost profits, or trade outcomes resulting from the use of this software or reliance on any calculations, third-party market data, automated heuristics, or AI responses.
- **Data Accuracy & Verification**: Market quotes, historical data, and fundamentals are fetched from external public APIs. Completeness, uninterrupted service, or real-time precision cannot be guaranteed. Users are strictly responsible for conducting independent due diligence and consulting certified financial professionals before executing financial trades.

---

## 📄 License
This project is open-source and available under the [MIT License](LICENSE).

---

## ☕ Support the Project

If you find FinDashIQ valuable for you, consider supporting its open-source development:

<a href="https://ko-fi.com/theyareme" target="_blank"><img src="https://storage.ko-fi.com/cdn/kofi5.png" height="28" alt="Support with Ko-Fi"></a>&nbsp;&nbsp;<a href="https://www.buymeacoffee.com/theyareme" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" height="28" alt="Buy Me A Coffee"></a>
