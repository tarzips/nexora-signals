
#property strict
#property version "1.00"
#property description "NEXORA JustMarkets Read-Only Quote Connector"

input string IngestKey = "";
input string ServerURL = "https://nexora-signals-api-2026.onrender.com";
input int UpdateIntervalSeconds = 2;

string SymbolsToMonitor[] =
{
   "XAUUSD.m",
   "EURUSD.m",
   "GBPUSD.m",
   "USDJPY.m",
   "BTCUSD.m",
   "US30.std"
};

string GetAccountType()
{
   ENUM_ACCOUNT_TRADE_MODE mode =
      (ENUM_ACCOUNT_TRADE_MODE)AccountInfoInteger(ACCOUNT_TRADE_MODE);

   if(mode == ACCOUNT_TRADE_MODE_DEMO)
      return "demo";

   if(mode == ACCOUNT_TRADE_MODE_REAL)
      return "live";

   return "";
}

bool SendQuote(string symbol)
{
   MqlTick tick;

   if(!SymbolInfoTick(symbol, tick))
   {
      Print("NEXORA: Cannot read quote for ", symbol);
      return false;
   }

   if(tick.bid <= 0 || tick.ask < tick.bid)
      return false;

   string accountType = GetAccountType();

   if(accountType == "")
   {
      Print("NEXORA: Unsupported account type.");
      return false;
   }

   int digits = (int)SymbolInfoInteger(symbol, SYMBOL_DIGITS);

   string quoteTime = TimeToString(
      tick.time,
      TIME_DATE | TIME_SECONDS
   );

   string body = StringFormat(
      "{\"accountType\":\"%s\",\"symbol\":\"%s\","
      "\"bid\":%s,\"ask\":%s,\"quoteTime\":\"%s\"}",
      accountType,
      symbol,
      DoubleToString(tick.bid, digits),
      DoubleToString(tick.ask, digits),
      quoteTime
   );

   char postData[];
   int copied = StringToCharArray(
      body,
      postData,
      0,
      WHOLE_ARRAY,
      CP_UTF8
   );

   if(copied <= 1)
      return false;

   ArrayResize(postData, copied - 1);

   char result[];
   string resultHeaders;

   string headers =
      "Content-Type: application/json\r\n"
      "x-mt5-key: " + IngestKey + "\r\n";

   ResetLastError();

   int response = WebRequest(
      "POST",
      ServerURL + "/api/mt5/quotes",
      headers,
      10000,
      postData,
      result,
      resultHeaders
   );

   if(response == 200)
   {
      Print("NEXORA: Quote sent - ", symbol);
      return true;
   }

   Print(
      "NEXORA: Send failed for ",
      symbol,
      ". HTTP: ",
      response,
      ". Error: ",
      GetLastError()
   );

   return false;
}

int OnInit()
{
   if(IngestKey == "")
   {
      Print("NEXORA: Enter your private MT5 ingest key.");
      return INIT_PARAMETERS_INCORRECT;
   }

   if(GetAccountType() == "")
   {
      Print("NEXORA: Use a Demo or Real account.");
      return INIT_FAILED;
   }

   for(int i = 0; i < ArraySize(SymbolsToMonitor); i++)
   {
      SymbolSelect(SymbolsToMonitor[i], true);
   }

   int interval = MathMax(1, UpdateIntervalSeconds);

   EventSetTimer(interval);

   Print("NEXORA CONNECTOR started. READ-ONLY MODE.");
   Print("Account type: ", GetAccountType());

   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   Print("NEXORA CONNECTOR stopped.");
}

void OnTimer()
{
   for(int i = 0; i < ArraySize(SymbolsToMonitor); i++)
   {
      SendQuote(SymbolsToMonitor[i]);
   }
}
