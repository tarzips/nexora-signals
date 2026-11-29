
const express = require("express");
const { fetchPrice, SYMBOLS } = require("./market");

const app = express();
app.use(express.json({ limit: "32kb" }));
app.use((req, res, next) => {
  const allowedOrigin = "https://tarzips.github.io";

  res.setHeader("Access-Control-Allow-Origin", allowedOrigin);
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, x-api-key"
  );

  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }

  next();
});
const PORT = process.env.PORT || 10000;
const API_KEY = process.env.NEXORA_API_KEY;

app.get("/", (req, res) => {
  res.json({
    app: "NEXORA SIGNALS",
    status: "online",
    version: "1.1.0",
    marketData: "enabled"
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

app.get("/api/symbols", authenticate, (req, res) => {
  res.json({ symbols: Object.keys(SYMBOLS) });
});
app.get("/api/test-market", authenticate, async (req, res) => {
  const results = {};

  for (const symbol of Object.keys(SYMBOLS)) {
    try {
      results[symbol] = await fetchPrice(symbol);
    } catch (error) {
      results[symbol] = {
        status: "unavailable",
        message: error.message
      };
    }
  }

  res.json({
    app: "NEXORA SIGNALS",
    marketTest: "complete",
    results
  });
});
app.get("/api/prices", authenticate, async (req, res) => {
  const symbols = Object.keys(SYMBOLS);

  const results = await Promise.all(
    symbols.map(async symbol => {
      try {
        return await fetchPrice(symbol);
      } catch (error) {
        return {
          symbol,
          error: "Price unavailable"
        };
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
    const price = await fetchPrice(symbol);
    res.json(price);
  } catch (error) {
    res.status(502).json({
      error: "Market data unavailable",
      symbol
    });
  }
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("NEXORA SIGNALS running on port " + PORT);
});
