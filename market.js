
const https = require("https");

const SYMBOLS = {
  XAUUSD: "GC=F",
  EURUSD: "EURUSD=X",
  GBPUSD: "GBPUSD=X",
  USDJPY: "USDJPY=X",
  BTCUSD: "BTC-USD",
  US30: "^DJI"
};

function fetchPrice(symbol) {
  return new Promise((resolve, reject) => {
    const ticker = SYMBOLS[symbol];

    if (!ticker) {
      return reject(new Error("Unsupported symbol"));
    }

    const url =
      "https://query1.finance.yahoo.com/v8/finance/chart/" +
      encodeURIComponent(ticker) +
      "?interval=1m&range=1d";

    https.get(url, (response) => {
      let data = "";

      response.on("data", chunk => data += chunk);
      response.on("end", () => {
        try {
          const parsed = JSON.parse(data);
          const result = parsed.chart.result?.[0];

          if (!result) {
            return reject(new Error("No market data"));
          }

          const closes = result.indicators.quote[0].close;
          const price = closes.filter(v => v !== null).at(-1);

          resolve({
            symbol,
            providerSymbol: ticker,
            price,
            currency: result.meta.currency || null,
            timestamp: new Date().toISOString()
          });
        } catch (error) {
          reject(error);
        }
      });
    }).on("error", reject);
  });
}

module.exports = { fetchPrice, SYMBOLS };
