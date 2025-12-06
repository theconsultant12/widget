class StockTickerStream extends HTMLElement {
  static get observedAttributes() {
    return ["ws-url"];
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });

    this.state = {
      tickers: [],   // user-selected tickers (filter)
      quotes: {},    // latest quotes by symbol
      status: "disconnected",
      error: null,
    };

    this.socket = null;
    this.reconnectTimer = null;

    this.onAddTickers = this.onAddTickers.bind(this);
    this.onRemoveTicker = this.onRemoveTicker.bind(this);
  }

  get wsUrl() {
    return this.getAttribute("ws-url") || "";
  }

  connectedCallback() {
    this.render();
    this.connectSocket();
  }

  disconnectedCallback() {
    this.cleanupSocket();
  }

  attributeChangedCallback(name, oldValue, newValue) {
    if (oldValue === newValue) return;
    if (name === "ws-url") {
      this.cleanupSocket();
      this.connectSocket();
    }
  }

  setState(partial) {
    this.state = { ...this.state, ...partial };
    this.render();
  }

  cleanupSocket() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      this.socket.onopen = null;
      this.socket.onclose = null;
      this.socket.onerror = null;
      this.socket.onmessage = null;
      try {
        this.socket.close();
      } catch (_) {}
      this.socket = null;
    }
  }

  connectSocket() {
    if (!this.wsUrl) {
      this.setState({ status: "no-url", error: "No ws-url provided" });
      return;
    }

    this.cleanupSocket();
    this.setState({ status: "connecting", error: null });

    try {
      const socket = new WebSocket(this.wsUrl);
      this.socket = socket;

      socket.onopen = () => {
        this.setState({ status: "connected", error: null });
      };

      socket.onclose = () => {
        this.setState({ status: "disconnected" });
        // Auto-reconnect after a short delay
        this.reconnectTimer = setTimeout(() => this.connectSocket(), 3000);
      };

      socket.onerror = (err) => {
        console.error("WebSocket error:", err);
        this.setState({ error: "WebSocket error" });
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          this.handleIncomingQuote(msg);
        } catch (e) {
          console.error("Bad message from server:", event.data);
        }
      };
    } catch (err) {
      console.error("Failed to connect:", err);
      this.setState({ status: "error", error: String(err) });
    }
  }

  handleIncomingQuote(msg) {
    const symbol = (msg.symbol || msg.ticker || "").toUpperCase();
    if (!symbol) return;

    const prev = this.state.quotes[symbol] || {};
    const price = msg.price ?? prev.price ?? null;

    // Optional crude change calculation
    let change = prev.change ?? null;
    let percent = prev.percent ?? null;

    if (price != null && prev.price != null && prev.price !== price) {
      change = price - prev.price;
      percent = prev.price ? (change / prev.price) * 100 : null;
    }

    const ts = msg.ts || msg.time || msg.timestamp || Date.now();

    const updated = {
      ...prev,
      symbol,
      price,
      change,
      percent,
      ts,
      raw: msg.raw || msg,
    };

    const quotes = { ...this.state.quotes, [symbol]: updated };
    this.setState({ quotes });
  }

  onAddTickers(event) {
    event.preventDefault();
    const input = this.shadowRoot.querySelector("#ticker-input");
    if (!input) return;

    const raw = input.value.trim();
    if (!raw) return;

    const newTickers = raw
      .split(/[,\s]+/)
      .map((t) => t.toUpperCase())
      .filter(Boolean);

    const uniqueTickers = Array.from(
      new Set([...this.state.tickers, ...newTickers])
    );

    this.setState({ tickers: uniqueTickers });
    input.value = "";
  }

  onRemoveTicker(symbol) {
    const nextTickers = this.state.tickers.filter((t) => t !== symbol);
    this.setState({ tickers: nextTickers });
  }

  formatNumber(value, decimals = 2) {
    if (value === null || value === undefined || Number.isNaN(Number(value))) {
      return "-";
    }
    return Number(value).toFixed(decimals);
  }

  render() {
    const { tickers, quotes, status, error } = this.state;
    const shadow = this.shadowRoot;
    shadow.innerHTML = "";

    const wrapper = document.createElement("div");
    wrapper.className = "widget";

    const header = document.createElement("div");
    header.className = "header";
    header.textContent = "Live Stock Stream";

    const form = document.createElement("form");
    form.className = "ticker-form";

    const input = document.createElement("input");
    input.type = "text";
    input.id = "ticker-input";
    input.placeholder = "Add tickers (e.g. AAPL, MSFT, TSLA)";

    const btn = document.createElement("button");
    btn.type = "submit";
    btn.textContent = "Add";

    form.appendChild(input);
    form.appendChild(btn);
    form.addEventListener("submit", this.onAddTickers);

    const metaRow = document.createElement("div");
    metaRow.className = "meta-row";

    const connSpan = document.createElement("span");
    connSpan.className = "meta";
    connSpan.textContent = `WS: ${status}`;

    const urlSpan = document.createElement("span");
    urlSpan.className = "meta";
    urlSpan.textContent = this.wsUrl ? this.wsUrl : "No ws-url";

    metaRow.appendChild(connSpan);
    metaRow.appendChild(urlSpan);

    const statusDiv = document.createElement("div");
    statusDiv.className = "status";
    if (error) {
      statusDiv.textContent = `Error: ${error}`;
      statusDiv.classList.add("status-error");
    } else if (status === "connecting") {
      statusDiv.textContent = "Connecting to stream…";
    } else if (status === "connected") {
      statusDiv.textContent = tickers.length
        ? "Streaming live quotes."
        : "Streaming live quotes (add tickers to view).";
    } else if (status === "disconnected") {
      statusDiv.textContent = "Disconnected, retrying…";
    } else if (status === "no-url") {
      statusDiv.textContent = "Set ws-url attribute to connect.";
    }

    const list = document.createElement("div");
    list.className = "ticker-list";

    // Only display quotes for user-selected tickers
    tickers.forEach((symbol) => {
      const card = document.createElement("div");
      card.className = "ticker-card";

      const headerRow = document.createElement("div");
      headerRow.className = "ticker-header";

      const symSpan = document.createElement("span");
      symSpan.className = "ticker-symbol";
      symSpan.textContent = symbol;

      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "remove-btn";
      removeBtn.textContent = "×";
      removeBtn.title = "Remove";
      removeBtn.addEventListener("click", () => this.onRemoveTicker(symbol));

      headerRow.appendChild(symSpan);
      headerRow.appendChild(removeBtn);

      const q = quotes[symbol] || {};
      const price = this.formatNumber(q.price);
      const change = this.formatNumber(q.change);
      const percent = this.formatNumber(q.percent);

      const priceRow = document.createElement("div");
      priceRow.className = "price-row";
      priceRow.textContent = price !== "-" ? `$${price}` : "-";

      const changeRow = document.createElement("div");
      changeRow.className = "change-row";
      if (q.price != null && q.change != null && q.percent != null) {
        const sign = q.change > 0 ? "+" : "";
        changeRow.textContent = `${sign}${change} (${sign}${percent}%)`;
      } else {
        changeRow.textContent = "-";
      }

      if (q.change > 0) {
        card.classList.add("up");
      } else if (q.change < 0) {
        card.classList.add("down");
      }

      const tsRow = document.createElement("div");
      tsRow.className = "timestamp-row";
      if (q.ts) {
        const d = new Date(Number.isFinite(q.ts) ? q.ts * 1000 : q.ts);
        tsRow.textContent = d.toLocaleTimeString();
      } else {
        tsRow.textContent = "";
      }

      card.appendChild(headerRow);
      card.appendChild(priceRow);
      card.appendChild(changeRow);
      card.appendChild(tsRow);
      list.appendChild(card);
    });

    const style = document.createElement("style");
    style.textContent = `
      .widget {
        font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        border: 1px solid #e2e2e2;
        border-radius: 12px;
        padding: 12px 16px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        max-width: 420px;
        background: #ffffff;
        box-shadow: 0 2px 8px rgba(0,0,0,0.04);
      }
      .header {
        font-size: 0.95rem;
        font-weight: 600;
      }
      .ticker-form {
        display: flex;
        gap: 8px;
      }
      .ticker-form input {
        flex: 1;
        padding: 6px 8px;
        border-radius: 8px;
        border: 1px solid #d4d4d4;
        font-size: 0.9rem;
      }
      .ticker-form button {
        border-radius: 8px;
        border: none;
        padding: 6px 10px;
        cursor: pointer;
        font-size: 0.9rem;
        font-weight: 500;
      }
      .meta-row {
        display: flex;
        justify-content: space-between;
        font-size: 0.7rem;
        color: #666;
      }
      .status {
        font-size: 0.8rem;
        color: #555;
      }
      .status-error {
        color: #b00020;
      }
      .ticker-list {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
        gap: 8px;
      }
      .ticker-card {
        border-radius: 10px;
        border: 1px solid #e2e2e2;
        padding: 6px 8px;
        font-size: 0.8rem;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .ticker-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      .ticker-symbol {
        font-weight: 600;
        font-size: 0.8rem;
      }
      .remove-btn {
        border: none;
        background: transparent;
        cursor: pointer;
        font-size: 0.9rem;
        line-height: 1;
      }
      .price-row {
        font-size: 1.0rem;
        font-weight: 600;
      }
      .change-row {
        font-size: 0.75rem;
      }
      .timestamp-row {
        font-size: 0.7rem;
        color: #777;
        text-align: right;
      }
      .ticker-card.up {
        border-color: #c4f0c2;
        background: #f2fff2;
      }
      .ticker-card.down {
        border-color: #f7c5c5;
        background: #fff5f5;
      }
    `;

    wrapper.appendChild(header);
    wrapper.appendChild(form);
    wrapper.appendChild(metaRow);
    wrapper.appendChild(statusDiv);
    wrapper.appendChild(list);

    shadow.appendChild(style);
    shadow.appendChild(wrapper);
  }
}

customElements.define("stock-ticker-stream", StockTickerStream);
