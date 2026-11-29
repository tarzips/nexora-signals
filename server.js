
const express = require("express");

const app = express();
app.use(express.json({ limit: "32kb" }));

const PORT = process.env.PORT || 10000;
const API_KEY = process.env.NEXORA_API_KEY;

app.get("/", (req, res) => {
  res.json({
    app: "NEXORA SIGNALS",
    status: "online",
    version: "1.0.0"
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

app.get("/api/market", authenticate, (req, res) => {
  res.json({
    message: "Market data endpoint ready",
    symbols: [
      "XAUUSD",
      "EURUSD",
      "GBPUSD",
      "USDJPY",
      "BTCUSD",
      "US30"
    ]
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("NEXORA SIGNALS running on port " + PORT);
});
