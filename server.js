
const express = require("express");
const { fetchPrice, SYMBOLS } = require("./market");

const app = express();
app.use(express.json({ limit: "32kb" }));

const PORT = process.env.PORT || 10000;
const API_KEY = process.env.NEXORA_API_KEY;
const MT5_KEY = process.env.MT5_INGEST_KEY;

const latestQuotes = {};

app.use((req, res, next) => {
  res.setHeader(
    "Access-Control-Allow-Origin",
    "https://tarzips.github.io"
  );
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, x-api-key"
  );

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  next();
});

app.get("/", (req, res) => {
  res.json({
    app: "NEXORA SIGNALS",
    status: "online",
    version: "2.0.0",
    mt5Connector: "ready"
  });
});

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

function authenticate(req, res, next) {
  if (!API_KEY) {
    return res.status(503).json({ error: "API key not configured" });
  }
  if (req.headers["x-api-key"] !== API_KEY) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
}

function authenticateMT5(req, res, next) {
  if (!MT5_KEY) {
    return res.status(503).json({ error: "MT5 key not configured" });
  }
  if (req.headers["x-mt5-key"] !== MT5_KEY) {
    return res.status(401).json({ error: "Unauthorized MT5 connector" });
  }
  next();
}

// Receive read-only broker quotes from MT5
app.post("/api/mt5/quotes", authenticateMT5, (req, res) => {
  const { accountType, symbol, bid, ask, quoteTime } = req.body || {};

  if (!["demo", "live"].includes(accountType)) {
    return res.status(400).json({ error: "Invalid account type" });
  }

  const allowedSymbols = [
    "XAUUSD.m",
    "EURUSD.m",
    "GBPUSD.m",
    "USDJPY.m",
    "BTCUSD.m",
    "US30.std"
  ];

  if (!allowedSymbols.includes(symbol)) {
    return res.status(400).json({ error: "Unsupported broker symbol" });
  }

  if (
    !Number.isFinite(bid) ||
    !Number.isFinite(ask) ||
    bid <= 0 ||
    ask <= 0 ||
    ask < bid
  ) {
    return res.status(400).json({ error: "Invalid quote prices" });
  }

  const key = accountType + ":" + symbol;

  latestQuotes[key] = {
    accountType,
    symbol,
    bid,
    ask,
    quoteTime: quoteTime || null,
    receivedAt: new Date().toISOString()
  };

  res.json({
    success: true,
    message: "Quote received",
    symbol,
    accountType
  });
});

// Read latest quotes for the NEXORA app
app.get("/api/mt5/quotes", authenticate, (req, res) => {
  res.json({
    source: "JustMarkets MT5",
    mode: "read-only",
    quotes: Object.values(latestQuotes)
  });
});

app.get("/api/symbols", authenticate, (req, res) => {
  res.json({ symbols: Object.keys(SYMBOLS) });
});

app.get("/api/prices", authenticate, async (req, res) => {
  const results = await Promise.all(
    Object.keys(SYMBOLS).map(async symbol => {
      try {
        return await fetchPrice(symbol);
      } catch (error) {
        return { symbol, error: "Price unavailable" };
      }
    })
  );

  res.json({ prices: results });
});

app.get("/api/prices/:symbol", authenticate, async (req, res) => {
  const symbol = req.params.symbol.toUpperCase();

  if (!SYMBOLS[symbol]) {
    return res.status(400).json({ error: "Unsupported symbol" });
  }

  try {
    res.json(await fetchPrice(symbol));
  } catch (error) {
    res.status(502).json({ error: "Market data unavailable", symbol });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("NEXORA SIGNALS v2.0.0 running on port " + PORT);
});
app.get("/api/mt5/status", (req, res) => {
  res.json({
    connector: "ready",
    ingestKeyConfigured: Boolean(MT5_KEY),
    quotesReceived: Object.keys(latestQuotes).length,
    mode: "read-only"
  });
});
