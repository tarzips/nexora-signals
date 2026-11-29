
const express = require("express");
const { Pool } = require("pg");
const { fetchPrice, SYMBOLS } = require("./market");

const app = express();
app.use(express.json({ limit: "32kb" }));

const PORT = process.env.PORT || 10000;
const API_KEY = process.env.NEXORA_API_KEY;
const MT5_KEY = process.env.MT5_INGEST_KEY;
const DATABASE_URL = process.env.DATABASE_URL;

const latestQuotes = {};

const pool = DATABASE_URL
  ? new Pool({
      connectionString: DATABASE_URL,
      ssl: process.env.PGSSLMODE === "require"
        ? { rejectUnauthorized: false }
        : false
    })
  : null;

app.use((req, res, next) => {
  res.setHeader(
    "Access-Control-Allow-Origin",
    "https://tarzips.github.io"
  );
  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, OPTIONS"
  );
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, x-api-key, x-mt5-key"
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
    version: "3.0.0",
    mode: "execution-bridge-development"
  });
});

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

function authenticate(req, res, next) {
  if (!API_KEY) {
    return res.status(503).json({
      error: "API key not configured"
    });
  }

  if (req.headers["x-api-key"] !== API_KEY) {
    return res.status(401).json({
      error: "Unauthorized"
    });
  }

  next();
}

function authenticateMT5(req, res, next) {
  if (!MT5_KEY) {
    return res.status(503).json({
      error: "MT5 key not configured"
    });
  }

  if (req.headers["x-mt5-key"] !== MT5_KEY) {
    return res.status(401).json({
      error: "Unauthorized MT5 connector"
    });
  }

  next();
}

function requireDatabase(req, res, next) {
  if (!pool) {
    return res.status(503).json({
      error: "Database not configured"
    });
  }

  next();
}

const ALLOWED_SYMBOLS = [
  "XAUUSD.m",
  "EURUSD.m",
  "GBPUSD.m",
  "USDJPY.m",
  "BTCUSD.m",
  "US30.std"
];

const ALLOWED_ACTIONS = ["BUY", "SELL"];

const ALLOWED_ACCOUNTS = ["demo", "live"];

// Initialize persistent command storage
async function initializeDatabase() {
  if (!pool) {
    throw new Error("DATABASE_URL is missing");
  }

  await pool.query(`
    CREATE TABLE IF NOT EXISTS nexora_commands (
      id BIGSERIAL PRIMARY KEY,
      request_id VARCHAR(100) UNIQUE NOT NULL,
      account_type VARCHAR(10) NOT NULL,
      symbol VARCHAR(30) NOT NULL,
      action VARCHAR(10) NOT NULL,
      volume NUMERIC(12,4) NOT NULL,
      stop_loss NUMERIC(18,8) NOT NULL,
      take_profit NUMERIC(18,8) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      result TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS nexora_commands_status_idx
    ON nexora_commands(status, created_at)
  `);

  console.log("NEXORA database initialized");
}

// Diagnostic status
app.get("/api/mt5/status", (req, res) => {
  res.json({
    connector: "ready",
    ingestKeyConfigured: Boolean(MT5_KEY),
    databaseConfigured: Boolean(pool),
    quotesReceived: Object.keys(latestQuotes).length,
    mode: "read-only quote receiver"
  });
});

// Receive read-only MT5 quotes
app.post("/api/mt5/quotes", authenticateMT5, (req, res) => {
  const { accountType, symbol, bid, ask, quoteTime } = req.body || {};

  if (!ALLOWED_ACCOUNTS.includes(accountType)) {
    return res.status(400).json({
      error: "Invalid account type"
    });
  }

  if (!ALLOWED_SYMBOLS.includes(symbol)) {
    return res.status(400).json({
      error: "Unsupported broker symbol"
    });
  }

  if (
    !Number.isFinite(bid) ||
    !Number.isFinite(ask) ||
    bid <= 0 ||
    ask <= 0 ||
    ask < bid
  ) {
    return res.status(400).json({
      error: "Invalid quote prices"
    });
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

// Read quotes from the mobile app
app.get("/api/mt5/quotes", authenticate, (req, res) => {
  res.json({
    source: "JustMarkets MT5",
    mode: "read-only",
    quotes: Object.values(latestQuotes)
  });
});

// Submit an order command from NEXORA mobile
app.post(
  "/api/commands",
  authenticate,
  requireDatabase,
  async (req, res) => {
    try {
      const {
        requestId,
        accountType,
        symbol,
        action,
        volume,
        stopLoss,
        takeProfit
      } = req.body || {};

      if (
        typeof requestId !== "string" ||
        requestId.length < 1 ||
        requestId.length > 100
      ) {
        return res.status(400).json({
          error: "Invalid requestId"
        });
      }

      if (!ALLOWED_ACCOUNTS.includes(accountType)) {
        return res.status(400).json({
          error: "Invalid account type"
        });
      }

      if (!ALLOWED_SYMBOLS.includes(symbol)) {
        return res.status(400).json({
          error: "Unsupported symbol"
        });
      }

      if (!ALLOWED_ACTIONS.includes(action)) {
        return res.status(400).json({
          error: "Unsupported action"
        });
      }

      if (
        !Number.isFinite(volume) ||
        volume <= 0 ||
        volume > 0.10
      ) {
        return res.status(400).json({
          error: "Volume must be greater than 0 and at most 0.10 lots"
        });
      }

      if (
        !Number.isFinite(stopLoss) ||
        !Number.isFinite(takeProfit) ||
        stopLoss <= 0 ||
        takeProfit <= 0
      ) {
        return res.status(400).json({
          error: "Valid Stop Loss and Take Profit are required"
        });
      }

      const result = await pool.query(
        `INSERT INTO nexora_commands
        (request_id, account_type, symbol, action,
         volume, stop_loss, take_profit)
        VALUES ($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (request_id) DO NOTHING
        RETURNING id, request_id, status, created_at`,
        [
          requestId,
          accountType,
          symbol,
          action,
          volume,
          stopLoss,
          takeProfit
        ]
      );

      if (result.rows.length === 0) {
        const existing = await pool.query(
          `SELECT id, request_id, status, created_at
           FROM nexora_commands
           WHERE request_id = $1`,
          [requestId]
        );

        return res.json({
          success: true,
          duplicate: true,
          command: existing.rows[0]
        });
      }

      res.status(201).json({
        success: true,
        command: result.rows[0]
      });
    } catch (error) {
      console.error("Command submission error:", error.message);

      res.status(500).json({
        error: "Command submission failed"
      });
    }
  }
);

// MT5 bridge retrieves pending commands for its account
app.get(
  "/api/mt5/commands",
  authenticateMT5,
  requireDatabase,
  async (req, res) => {
    try {
      const accountType = req.query.accountType;

      if (!ALLOWED_ACCOUNTS.includes(accountType)) {
        return res.status(400).json({
          error: "Invalid account type"
        });
      }

      const result = await pool.query(
        `SELECT id, request_id, account_type, symbol,
                action, volume, stop_loss, take_profit,
                created_at
         FROM nexora_commands
         WHERE status = 'pending'
           AND account_type = $1
         ORDER BY created_at ASC
         LIMIT 10`,
        [accountType]
      );

      res.json({
        commands: result.rows
      });
    } catch (error) {
      console.error("Command retrieval error:", error.message);

      res.status(500).json({
        error: "Command retrieval failed"
      });
    }
  }
);

// MT5 bridge reports execution results
app.post(
  "/api/mt5/commands/:id/result",
  authenticateMT5,
  requireDatabase,
  async (req, res) => {
    try {
      const id = Number(req.params.id);
      const { status, result } = req.body || {};

      if (!Number.isSafeInteger(id) || id <= 0) {
        return res.status(400).json({
          error: "Invalid command ID"
        });
      }

      if (!["executed", "rejected"].includes(status)) {
        return res.status(400).json({
          error: "Invalid result status"
        });
      }

      const updated = await pool.query(
        `UPDATE nexora_commands
         SET status = $1,
             result = $2,
             updated_at = NOW()
         WHERE id = $3
           AND status = 'pending'
         RETURNING id, status`,
        [
          status,
          typeof result === "string"
            ? result.substring(0, 1000)
            : null,
          id
        ]
      );

      if (updated.rows.length === 0) {
        return res.status(404).json({
          error: "Pending command not found"
        });
      }

      res.json({
        success: true,
        command: updated.rows[0]
      });
    } catch (error) {
      console.error("Command result error:", error.message);

      res.status(500).json({
        error: "Result update failed"
      });
    }
  }
);

// Supported symbols
app.get("/api/symbols", authenticate, (req, res) => {
  res.json({
    symbols: ALLOWED_SYMBOLS
  });
});

// External market data fallback
app.get("/api/prices", authenticate, async (req, res) => {
  const results = await Promise.all(
    Object.keys(SYMBOLS).map(async symbol => {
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

  res.json({
    prices: results
  });
});

app.get(
  "/api/prices/:symbol",
  authenticate,
  async (req, res) => {
    const symbol = req.params.symbol.toUpperCase();

    if (!SYMBOLS[symbol]) {
      return res.status(400).json({
        error: "Unsupported symbol"
      });
    }

    try {
      res.json(await fetchPrice(symbol));
    } catch (error) {
      res.status(502).json({
        error: "Market data unavailable",
        symbol
      });
    }
  }
);

// Start server after database initialization
async function startServer() {
  try {
    await initializeDatabase();

    app.listen(PORT, "0.0.0.0", () => {
      console.log(
        "NEXORA SIGNALS v3.0.0 running on port " + PORT
      );
    });
  } catch (error) {
    console.error("Startup failed:", error.message);
    process.exit(1);
  }
}

startServer();
