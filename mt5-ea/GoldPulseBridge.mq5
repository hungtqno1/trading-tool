//+------------------------------------------------------------------+
//|                                             GoldPulseBridge.mq5  |
//|              GoldPulse Desktop — EA cau noi App <-> MT5 (S3)      |
//|                                                    ADR-0052 §6   |
//+------------------------------------------------------------------+
//| CHI thuc thi lenh app gui — khong co logic giao dich, khong tu   |
//| mo lenh theo chi bao / thoi gian / tin tuc. Khong luu mat khau,  |
//| khong luu sessionToken vao Experts log (log chi ghi clientOrderId|
//| + retcode + ticket). Chi noi 127.0.0.1, khong DLL ngoai (chi      |
//| Socket native — khong can bat "Allow DLL imports").               |
//|                                                                  |
//| Giao thuc: JSON-lines, envelope {protocol:1, id, type, auth,     |
//| payload} (xem packages/providers/src/mt5/protocol.ts). EA gui    |
//| PING moi 5s; Rust tra PONG. HELLO gui lai sau moi lan reconnect. |
//|                                                                  |
//| Session file — Q-01: EA doc lai file truoc MOI lan reconnect va  |
//| doc lai + thu lai 1 lan khi nhan AUTH_FAILED. File nam o MT5     |
//| Common Files (FILE_COMMON):                                      |
//|   %APPDATA%\MetaQuotes\Terminal\Common\Files\                    |
//|   GoldPulse-mt5-session.json                                     |
//| LECH thiet ke §1.3/§6.2 (ghi %APPDATA%\GoldPulse\mt5-session.    |
//| json): MQL5 FileOpen chi doc duoc MQL5\Files hoac Common\Files   |
//| (MQL5 Reference "File Functions": "Work with files from other   |
//| directories is prohibited") — duong dan %APPDATA%\GoldPulse     |
//| khong doc duoc tu EA thuan MQL5 neu khong dung DLL (bi cam o    |
//| §6.1). Rust ghi file vao Common Files (xem mt5_server.rs); cung  |
//| bien bao mat %APPDATA% cua user. EA kiem tra `port` trong file   |
//| khop cong da cau hinh truoc khi noi (bao ve multi-terminal).     |
//|                                                                  |
//| O-S3-5 — DA XAC MINH (2026-12-07, PR B): retcode 10019 =         |
//| TRADE_RETCODE_NO_MONEY ("There is not enough money to complete  |
//| the request") — MQL5 Reference, "Return Codes of the Trade       |
//| Server" (mql5.com/en/docs/constants/errorswarnings/              |
//| enum_trade_return_codes). Day du bang: 10004 REQUOTE, 10006      |
//| REJECT, 10008 PLACED, 10009 DONE, 10010 DONE_PARTIAL, 10011      |
//| ERROR, 10012 TIMEOUT, 10013 INVALID, 10014 INVALID_VOLUME,      |
//| 10015 INVALID_PRICE, 10016 INVALID_STOPS, 10017 TRADE_DISABLED, |
//| 10018 MARKET_CLOSED, 10019 NO_MONEY — khop bang §2.4 thiet ke   |
//| va packages/providers/src/mt5/retcodes.ts (PR A).                |
//|                                                                  |
//| Comment MT5 gioi han 31 ky tu: cat GIU DAU "gp-<uuid>..." (§6.4).|
//| Magic 20261130 tren moi lenh. Deviation mac dinh 10 (3-50).      |
//| EA version 1.0.0 (lech version -> VERSION_MISMATCH).              |
//|                                                                  |
//| Delta is_demo (R3 07/12, ADR-0052 §5.1, PR C): HELLO + GET_ACCOUNT|
//| tra them tradeMode tho = AccountInfoInteger(ACCOUNT_TRADE_MODE)   |
//| (0 DEMO / 1 CONTEST / 2 REAL) — app map DEMO/CONTEST -> demo o TS;|
//| EA khong biet demo/that (chi tra so tho).                        |
//+------------------------------------------------------------------+
#property version   "1.00"
#property description "GoldPulse Bridge — executes orders sent by GoldPulse Desktop (S3, ADR-0052)"

input int InpEaPort    = 17342; // Cong TCP cua Rust server (phai khop app)
input int InpDeviation = 10;    // Do lech gia cho phep (point, 3-50)

#define EA_VERSION "1.0.0"
#define GOLD_PULSE_MAGIC 20261130
#define SESSION_FILE "GoldPulse-mt5-session.json" // FILE_COMMON (Common\Files)
#define MAX_LINE_BYTES 65536
#define PING_INTERVAL_MS 5000
#define MAX_DEALS_PER_RESPONSE 200 // giu response duoi gioi han dong 64KB

//--- Trang thai ket noi
string g_token = "";            // session token (chi trong bo nho — KHONG log)
int    g_sessionPort = 0;       // port doc tu session file
int    g_socket = INVALID_HANDLE;
bool   g_connected = false;
ulong  g_nextConnectAt = 0;     // GetTickCount64 ms
ulong  g_lastPingSentMs = 0;
ulong  g_lastPongMs = 0;       // lan cuoi nhan du lieu hop le tu server
int    g_backoffIndex = 0;      // 0:1s, 1:2s, 2:5s, 3:30s (toi da)
bool   g_authRetryUsed = false; // da thu lai 1 lan sau AUTH_FAILED chua (Q-01)
string g_recvBuffer = "";
ulong  g_msgSeq = 0;

//+------------------------------------------------------------------+
//| JSON toi thieu (MQL5 khong co JSON parser san co)                |
//+------------------------------------------------------------------+
bool JsonGetString(string json, string key, string &out)
{
   string pat = "\"" + key + "\":\"";
   int i = StringFind(json, pat);
   if(i < 0)
      return(false);
   int start = i + StringLen(pat);
   int end = StringFind(json, "\"", start);
   if(end < 0)
      return(false);
   out = StringSubstr(json, start, end - start);
   return(true);
}

// Tim "key":<so> — tra false khi key vang mat, gia tri null, hoac
// khong phai so. Chap nhan ca dang khoa hoc (1e-7).
bool JsonGetNumber(string json, string key, string &out)
{
   string pat = "\"" + key + "\":";
   int i = StringFind(json, pat);
   if(i < 0)
      return(false);
   int start = i + StringLen(pat);
   while(start < StringLen(json) && StringGetCharacter(json, start) == ' ')
      start++;
   if(StringSubstr(json, start, 4) == "null")
      return(false);
   int end = start;
   while(end < StringLen(json))
     {
      ushort c = StringGetCharacter(json, end);
      if((c >= '0' && c <= '9') || c == '-' || c == '+' || c == '.' || c == 'e' || c == 'E')
         end++;
      else
         break;
     }
   if(end == start)
      return(false);
   out = StringSubstr(json, start, end - start);
   return(true);
}

bool JsonGetDouble(string json, string key, double &out)
{
   string num = "";
   if(!JsonGetNumber(json, key, num))
      return(false);
   out = StringToDouble(num);
   return(true);
}

bool JsonGetLong(string json, string key, long &out)
{
   string num = "";
   if(!JsonGetNumber(json, key, num))
      return(false);
   out = StringToInteger(num);
   return(true);
}

// Escape gia tri chuoi khi ghep JSON (broker comment co the chua
// dau ngoac kep — khong escape se vo JSON).
string JsonEscape(string s)
{
   string out = s;
   StringReplace(out, "\\", "\\\\");
   StringReplace(out, "\"", "\\\"");
   StringReplace(out, "\n", "\\n");
   StringReplace(out, "\r", "\\r");
   StringReplace(out, "\t", "\\t");
   return(out);
}

// So JSON: 8 chu so thap phan (du cho gia/volume; JSON hop le).
string Num(const double v)
{
   return(DoubleToString(v, 8));
}

// Gia tri chuoi JSON: "null" hoac "\"...\"" (da escape).
string JsonStringOrNull(string s)
{
   if(s == "")
      return("null");
   return("\"" + JsonEscape(s) + "\"");
}

//+------------------------------------------------------------------+
//| Retcode — ten ma + text tra ve (O-S3-5: 10019 = NO_MONEY)        |
//+------------------------------------------------------------------+
string RetcodeName(const int retcode)
{
   switch(retcode)
     {
      case 10004: return("TRADE_RETCODE_REQUOTE");
      case 10006: return("TRADE_RETCODE_REJECT");
      case 10008: return("TRADE_RETCODE_PLACED");
      case 10009: return("TRADE_RETCODE_DONE");
      case 10010: return("TRADE_RETCODE_DONE_PARTIAL");
      case 10011: return("TRADE_RETCODE_ERROR");
      case 10012: return("TRADE_RETCODE_TIMEOUT");
      case 10013: return("TRADE_RETCODE_INVALID");
      case 10014: return("TRADE_RETCODE_INVALID_VOLUME");
      case 10015: return("TRADE_RETCODE_INVALID_PRICE");
      case 10016: return("TRADE_RETCODE_INVALID_STOPS");
      case 10017: return("TRADE_RETCODE_TRADE_DISABLED");
      case 10018: return("TRADE_RETCODE_MARKET_CLOSED");
      case 10019: return("TRADE_RETCODE_NO_MONEY");
      case 10020: return("TRADE_RETCODE_PRICE_CHANGED");
      case 10021: return("TRADE_RETCODE_PRICE_OFF");
      case 10030: return("TRADE_RETCODE_INVALID_FILL");
      default:    return("TRADE_RETCODE_" + IntegerToString(retcode));
     }
}

// retcodeText = ten ma nguyen van + comment broker (neu co).
string RetcodeText(const int retcode, string brokerComment)
{
   string text = RetcodeName(retcode);
   if(brokerComment != "")
      text += " | " + brokerComment;
   return(text);
}

// Comment MT5 gioi han 31 ky tu — cat GIU DAU "gp-<uuid>..." (§6.4).
string TruncateComment(string comment)
{
   if(StringLen(comment) <= 31)
      return(comment);
   return(StringSubstr(comment, 0, 31));
}

// Filling mode theo symbol (IOC uu tien, roi FOK, cuoi cung RETURN).
ENUM_ORDER_TYPE_FILLING FillingMode(string symbol)
{
   uint mode = (uint)SymbolInfoInteger(symbol, SYMBOL_FILLING_MODE);
   if((mode & SYMBOL_FILLING_IOC) != 0)
      return(ORDER_FILLING_IOC);
   if((mode & SYMBOL_FILLING_FOK) != 0)
      return(ORDER_FILLING_FOK);
   return(ORDER_FILLING_RETURN);
}

//+------------------------------------------------------------------+
//| Session file + gui/nhan socket                                   |
//+------------------------------------------------------------------+
bool ReadSessionFile(string &outToken, int &outPort)
{
   ResetLastError();
   int h = FileOpen(SESSION_FILE, FILE_READ | FILE_TXT | FILE_ANSI | FILE_COMMON);
   if(h == INVALID_HANDLE)
      return(false);
   string content = "";
   while(!FileIsEnding(h))
      content += FileReadString(h);
   FileClose(h);
   string token = "";
   long port = 0;
   if(!JsonGetString(content, "token", token))
      return(false);
   if(!JsonGetLong(content, "port", port))
      return(false);
   outToken = token;
   outPort = (int)port;
   return(true);
}

string NewId(string prefix)
{
   g_msgSeq++;
   return(prefix + "-" + IntegerToString((long)g_msgSeq));
}

string Envelope(string id, string type, string payloadJson)
{
   return(StringFormat("{\"protocol\":1,\"id\":\"%s\",\"type\":\"%s\",\"auth\":\"%s\",\"payload\":%s}",
                       id, type, JsonEscape(g_token), payloadJson));
}

bool SendLine(string line)
{
   if(!g_connected || g_socket == INVALID_HANDLE)
      return(false);
   uchar bytes[];
   int n = StringToCharArray(line + "\n", bytes, 0, WHOLE_ARRAY, CP_UTF8);
   if(n <= 1)
      return(false);
   // n gom ca ky tu ket thuc \0
   return(SocketSend(g_socket, bytes, n - 1) == n - 1);
}

void SendHello()
{
   long login = AccountInfoInteger(ACCOUNT_LOGIN);
   long build = TerminalInfoInteger(TERMINAL_BUILD);
   // Delta is_demo (R3 07/12, ADR-0052 §5.1): HELLO mang tradeMode tho
   // (ACCOUNT_TRADE_MODE: 0 DEMO / 1 CONTEST / 2 REAL) — app dung ngay
   // luc noi de biet loai tai khoan, khong co cua so "chua biet".
   long tradeMode = AccountInfoInteger(ACCOUNT_TRADE_MODE);
   string payload = StringFormat("{\"eaVersion\":\"%s\",\"accountLogin\":%I64d,\"terminalBuild\":%I64d,\"port\":%d,\"tradeMode\":%I64d}",
                                 EA_VERSION, login, build, InpEaPort, tradeMode);
   bool helloOk = SendLine(Envelope(NewId("hello"), "HELLO", payload));
   PrintFormat("GoldPulseBridge: HELLO send %s (lastError %d)", helloOk ? "ok" : "FAILED", GetLastError());
   PrintFormat("GoldPulseBridge: HELLO sent (login %I64d, build %I64d, tradeMode %I64d)", login, build, tradeMode);
}

bool SendPing()
{
   bool ok = SendLine(Envelope(NewId("ping"), "PING", "{}"));
   g_lastPingSentMs = GetTickCount64();
   return(ok);
}

void ScheduleBackoff()
{
   // 1s, 2s, 5s, toi da 30s (thiet ke §6.3).
   int delays[4] = {1000, 2000, 5000, 30000};
   ulong delay = (ulong)delays[g_backoffIndex];
   if(g_backoffIndex < 3)
      g_backoffIndex++;
   g_nextConnectAt = GetTickCount64() + delay;
}

void HandleDisconnect()
{
   if(g_socket != INVALID_HANDLE)
     {
      SocketClose(g_socket);
      g_socket = INVALID_HANDLE;
     }
   g_connected = false;
   g_recvBuffer = "";
}

// Q-01: doc lai session file truoc MOI lan connect (ke ca lan dau
// sau OnInit va moi lan reconnect). Khong bao gio gui token cu/rong.
void TryConnect(const bool isAuthRetry)
{
   if(!isAuthRetry)
      g_authRetryUsed = false;
   if(!ReadSessionFile(g_token, g_sessionPort) || g_token == "")
     {
      // App dang tat (file chua co / da bi xoa) — cho trong backoff.
      ScheduleBackoff();
      return;
     }
   if(g_sessionPort != InpEaPort)
     {
      // File cua server khac cong (multi-terminal) — khong noi nham.
      PrintFormat("GoldPulseBridge: session port %d != EA port %d — waiting", g_sessionPort, InpEaPort);
      ScheduleBackoff();
      return;
     }
   g_socket = SocketCreate();
   if(g_socket == INVALID_HANDLE)
     {
      ScheduleBackoff();
      return;
     }
   SocketTimeouts(g_socket, 100, 1000);
   ResetLastError();
   if(!SocketConnect(g_socket, "127.0.0.1", (uint)InpEaPort, 5000))
     {
      int err = GetLastError();
      PrintFormat("GoldPulseBridge: connect failed, error %d", err);
      SocketClose(g_socket);
      g_socket = INVALID_HANDLE;
      ScheduleBackoff();
      return;
     }
   g_connected = true;
   g_backoffIndex = 0; // noi duoc: reset backoff
   g_lastPingSentMs = GetTickCount64();
   g_lastPongMs = GetTickCount64();
   g_recvBuffer = "";
   SendHello();
}

//+------------------------------------------------------------------+
//| Xu ly dong nhan duoc + loi tu Rust                               |
//+------------------------------------------------------------------+
void HandleRustError(string code)
{
   if(code == "AUTH_FAILED")
     {
      // Q-01: doc lai file + thu lai 1 lan ngay (ngoai lich backoff).
      if(!g_authRetryUsed)
        {
         g_authRetryUsed = true;
         Print("GoldPulseBridge: AUTH_FAILED — re-reading session file and retrying once");
         HandleDisconnect();
         TryConnect(true);
         return;
        }
      Print("GoldPulseBridge: AUTH_FAILED again — backoff");
     }
   else if(code == "VERSION_MISMATCH")
     {
      Print("GoldPulseBridge: VERSION_MISMATCH — EA protocol version differs from the app; update the EA");
     }
   else if(code == "ALREADY_CONNECTED")
     {
      Print("GoldPulseBridge: ALREADY_CONNECTED — another EA is connected; waiting");
     }
   HandleDisconnect();
   ScheduleBackoff();
}

void HandleLine(string line)
{
   // Rust la server local dang tin; chi kiem protocol (khong kiem
   // lai auth chieu ve — EA khong can xac thuc Rust).
   long proto = 0;
   if(!JsonGetLong(line, "protocol", proto) || proto != 1)
      return;
   string type = "";
   if(!JsonGetString(line, "type", type))
      return;
   string id = "";
   JsonGetString(line, "id", id);
   g_lastPongMs = GetTickCount64(); // moi dong hop le = server con song
   if(type == "PONG")
      return; // socket con song — khong can lam gi
   if(type == "ERROR")
     {
      // Rust ERROR: {protocol:1,type:"ERROR",code,message} (code o
      // top-level, khong phai payload — xem mt5_server.rs).
      string code = "";
      JsonGetString(line, "code", code);
      HandleRustError(code);
      return;
     }
   // Chan doan Buoc D: log type request nhan duoc (chi type,
   // khong log noi dung/auth) de biet app gui gi truoc khi ngat.
   PrintFormat("GoldPulseBridge: request %s", type);
   // Request tu app: dispatch theo type (id tra lai nguyen ven).
   if(type == "PLACE_ORDER")
      HandlePlaceOrder(id, line);
   else if(type == "GET_SYMBOL_SPEC")
      HandleGetSymbolSpec(id, line);
   else if(type == "GET_SYMBOLS")
      HandleGetSymbols(id, line);
   else if(type == "GET_POSITIONS")
      HandleGetPositions(id, line);
   else if(type == "GET_ACCOUNT")
      HandleGetAccount(id, line);
   else if(type == "CLOSE_POSITION")
      HandleClosePosition(id, line);
   else if(type == "MODIFY_ORDER")
      HandleModifyOrder(id, line);
   else if(type == "GET_DEALS")
      HandleGetDeals(id, line);
   // Type la: bo qua (tuong thich ve sau).
}

void ProcessRecvBuffer()
{
   while(true)
     {
      int nl = StringFind(g_recvBuffer, "\n");
      if(nl < 0)
        {
         // Chua du 1 dong. Qua gioi han 64KB ma van chua thay \n:
         // dong loi — ngat ket noi (tranh bo nho phinh).
         if(StringLen(g_recvBuffer) > MAX_LINE_BYTES)
           {
            HandleDisconnect();
            ScheduleBackoff();
           }
         return;
        }
      string line = StringSubstr(g_recvBuffer, 0, nl);
      g_recvBuffer = StringSubstr(g_recvBuffer, nl + 1);
      StringTrimRight(line); // bo \r cuoi dong (neu co) — sua tai cho, tra ve so ky tu da cat
      if(StringLen(line) == 0)
         continue;
      HandleLine(line);
      if(!g_connected)
         return; // HandleLine co the da ngat ket noi (vd. AUTH_FAILED)
     }
}

//+------------------------------------------------------------------+
//| Tra loi cac message (moi response kem dung id da nhan)           |
//+------------------------------------------------------------------+
void RespondOrderResult(string id, string clientOrderId, const int retcode,
                        string retcodeText, string ticket,
                        const double volume, const double price,
                        const double bid, const double ask, string comment)
{
   string payload = StringFormat(
      "{\"clientOrderId\":\"%s\",\"retcode\":%d,\"retcodeText\":\"%s\",\"ticket\":%s,\"volume\":%s,\"price\":%s,\"bid\":%s,\"ask\":%s,\"comment\":%s}",
      JsonEscape(clientOrderId), retcode, JsonEscape(retcodeText),
      JsonStringOrNull(ticket), Num(volume), Num(price), Num(bid), Num(ask),
      JsonStringOrNull(comment));
   SendLine(Envelope(id, "ORDER_RESULT", payload));
}

void HandlePlaceOrder(string id, string line)
{
   string clientOrderId = "", symbol = "", side = "", comment = "";
   double volume = 0, sl = 0, tp = 0;
   long deviation = 0, magic = 0;
   bool hasSl = false, hasTp = false;
   JsonGetString(line, "clientOrderId", clientOrderId);
   JsonGetString(line, "symbol", symbol);
   JsonGetString(line, "side", side);
   JsonGetDouble(line, "volume", volume);
   hasSl = JsonGetDouble(line, "stopLoss", sl);
   hasTp = JsonGetDouble(line, "takeProfit", tp);
   JsonGetLong(line, "deviation", deviation);
   JsonGetLong(line, "magic", magic);
   JsonGetString(line, "comment", comment);

   // Symbol phai ton tai tren broker (service da map truoc khi gui).
   if(!SymbolSelect(symbol, true))
     {
      RespondOrderResult(id, clientOrderId, 10013, "TRADE_RETCODE_INVALID | symbol not found",
                         "", 0, 0, 0, 0, "");
      PrintFormat("GoldPulseBridge: PLACE_ORDER %s symbol not found: %s", clientOrderId, symbol);
      return;
     }
   // Chuan hoa volume (lam tron XUONG theo step — khong vuot khoi
   // luong risk da tinh) va gia (theo digits). TS da lam tron truoc;
   // EA kiem lai lop 2 — khong tu sua gia am tham.
   long digits = SymbolInfoInteger(symbol, SYMBOL_DIGITS);
   double step = SymbolInfoDouble(symbol, SYMBOL_VOLUME_STEP);
   if(step > 0)
      volume = MathFloor(volume / step) * step;
   volume = NormalizeDouble(volume, 8);
   double price = (side == "BUY") ? SymbolInfoDouble(symbol, SYMBOL_ASK)
                                  : SymbolInfoDouble(symbol, SYMBOL_BID);
   price = NormalizeDouble(price, (int)digits);
   double slPrice = hasSl ? NormalizeDouble(sl, (int)digits) : 0;
   double tpPrice = hasTp ? NormalizeDouble(tp, (int)digits) : 0;

   MqlTradeRequest req;
   MqlTradeResult res;
   ZeroMemory(req);
   ZeroMemory(res);
   req.action = TRADE_ACTION_DEAL;
   req.symbol = symbol;
   req.volume = volume;
   req.type = (side == "BUY") ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
   req.price = price;
   req.sl = slPrice;
   req.tp = tpPrice;
   req.deviation = (deviation > 0) ? (ulong)deviation : (ulong)InpDeviation;
   req.magic = (magic != 0) ? (ulong)magic : (ulong)GOLD_PULSE_MAGIC;
   req.comment = TruncateComment(comment);
   req.type_filling = FillingMode(symbol);
   req.type_time = ORDER_TIME_GTC;

   // OrderCheck truoc moi OrderSend: fail -> tra loi ngay, khong gui broker.
   MqlTradeCheckResult check;
   ZeroMemory(check);
   if(!OrderCheck(req, check))
     {
      RespondOrderResult(id, clientOrderId, (int)check.retcode,
                         RetcodeText((int)check.retcode, check.comment),
                         "", 0, 0, 0, 0, check.comment);
      PrintFormat("GoldPulseBridge: PLACE_ORDER %s OrderCheck failed retcode=%d", clientOrderId, (int)check.retcode);
      return;
     }
   ResetLastError();
   if(!OrderSend(req, res))
     {
      int rc = (res.retcode != 0) ? (int)res.retcode : 10011;
      RespondOrderResult(id, clientOrderId, rc,
                         RetcodeText(rc, res.comment),
                         "", 0, 0, 0, 0, res.comment);
      PrintFormat("GoldPulseBridge: PLACE_ORDER %s OrderSend failed retcode=%d", clientOrderId, rc);
      return;
     }
   // Thanh cong (DONE / DONE_PARTIAL / PLACED): ticket uu tien deal
   // (vi the that tren broker), roi moi order.
   string ticket = (res.deal != 0) ? IntegerToString((long)res.deal)
                                  : IntegerToString((long)res.order);
   double bid = SymbolInfoDouble(symbol, SYMBOL_BID);
   double ask = SymbolInfoDouble(symbol, SYMBOL_ASK);
   RespondOrderResult(id, clientOrderId, (int)res.retcode,
                      RetcodeText((int)res.retcode, res.comment),
                      ticket, res.volume, res.price, bid, ask, res.comment);
   PrintFormat("GoldPulseBridge: PLACE_ORDER %s retcode=%d ticket=%s", clientOrderId, (int)res.retcode, ticket);
}

string TradeModeName(const long mode)
{
   switch((int)mode)
     {
      case 0:  return("DISABLED");
      case 1:  return("LONGONLY");
      case 2:  return("SHORTONLY");
      case 3:  return("FULL");
      default: return("UNKNOWN");
     }
}

void HandleGetSymbolSpec(string id, string line)
{
   string symbol = "";
   JsonGetString(line, "symbol", symbol);
   if(!SymbolSelect(symbol, true))
     {
      // Broker khong co symbol nay — transport map thanh SYMBOL_NOT_FOUND.
      string payload = StringFormat(
         "{\"symbol\":\"%s\",\"found\":false,\"digits\":null,\"point\":null,\"tickSize\":null,\"tickValue\":null,\"tickValueProfit\":null,\"tickValueLoss\":null,\"contractSize\":null,\"volumeMin\":null,\"volumeMax\":null,\"volumeStep\":null,\"stopsLevel\":null,\"freezeLevel\":null,\"tradeMode\":null,\"currencyBase\":null,\"currencyProfit\":null,\"currencyMargin\":null}",
         JsonEscape(symbol));
      SendLine(Envelope(id, "SYMBOL_SPEC", payload));
      return;
     }
   string payload = StringFormat(
      "{\"symbol\":\"%s\",\"found\":true,\"digits\":%I64d,\"point\":%s,\"tickSize\":%s,\"tickValue\":%s,\"tickValueProfit\":%s,\"tickValueLoss\":%s,\"contractSize\":%s,\"volumeMin\":%s,\"volumeMax\":%s,\"volumeStep\":%s,\"stopsLevel\":%I64d,\"freezeLevel\":%I64d,\"tradeMode\":\"%s\",\"currencyBase\":\"%s\",\"currencyProfit\":\"%s\",\"currencyMargin\":\"%s\"}",
      JsonEscape(symbol),
      SymbolInfoInteger(symbol, SYMBOL_DIGITS),
      Num(SymbolInfoDouble(symbol, SYMBOL_POINT)),
      Num(SymbolInfoDouble(symbol, SYMBOL_TRADE_TICK_SIZE)),
      Num(SymbolInfoDouble(symbol, SYMBOL_TRADE_TICK_VALUE)),
      Num(SymbolInfoDouble(symbol, SYMBOL_TRADE_TICK_VALUE_PROFIT)),
      Num(SymbolInfoDouble(symbol, SYMBOL_TRADE_TICK_VALUE_LOSS)),
      Num(SymbolInfoDouble(symbol, SYMBOL_TRADE_CONTRACT_SIZE)),
      Num(SymbolInfoDouble(symbol, SYMBOL_VOLUME_MIN)),
      Num(SymbolInfoDouble(symbol, SYMBOL_VOLUME_MAX)),
      Num(SymbolInfoDouble(symbol, SYMBOL_VOLUME_STEP)),
      SymbolInfoInteger(symbol, SYMBOL_TRADE_STOPS_LEVEL),
      SymbolInfoInteger(symbol, SYMBOL_TRADE_FREEZE_LEVEL),
      TradeModeName(SymbolInfoInteger(symbol, SYMBOL_TRADE_MODE)),
      JsonEscape(SymbolInfoString(symbol, SYMBOL_CURRENCY_BASE)),
      JsonEscape(SymbolInfoString(symbol, SYMBOL_CURRENCY_PROFIT)),
      JsonEscape(SymbolInfoString(symbol, SYMBOL_CURRENCY_MARGIN)));
   SendLine(Envelope(id, "SYMBOL_SPEC", payload));
}

void HandleGetSymbols(string id, string line)
{
   int total = SymbolsTotal(true); // chi symbol trong Market Watch
   string arr = "";
   for(int i = 0; i < total; i++)
     {
      string s = SymbolName(i, true);
      if(i > 0)
         arr += ",";
      arr += "\"" + JsonEscape(s) + "\"";
     }
   SendLine(Envelope(id, "SYMBOLS", "{\"symbols\":[" + arr + "]}"));
}

void HandleGetPositions(string id, string line)
{
   long magicFilter = 0;
   bool hasMagic = JsonGetLong(line, "magic", magicFilter);
   string arr = "";
   int count = 0;
   int total = PositionsTotal();
   for(int i = 0; i < total; i++)
     {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0)
         continue;
      long magic = PositionGetInteger(POSITION_MAGIC);
      if(hasMagic && magic != magicFilter)
         continue;
      string symbol = PositionGetString(POSITION_SYMBOL);
      long ptype = PositionGetInteger(POSITION_TYPE);
      double volume = PositionGetDouble(POSITION_VOLUME);
      double priceOpen = PositionGetDouble(POSITION_PRICE_OPEN);
      double priceCurrent = PositionGetDouble(POSITION_PRICE_CURRENT);
      double sl = PositionGetDouble(POSITION_SL);
      double tp = PositionGetDouble(POSITION_TP);
      double profit = PositionGetDouble(POSITION_PROFIT);
      string comment = PositionGetString(POSITION_COMMENT);
      long timeSec = PositionGetInteger(POSITION_TIME);
      if(count > 0)
         arr += ",";
      arr += StringFormat("{\"ticket\":\"%s\",\"symbol\":\"%s\",\"type\":\"%s\",\"volume\":%s,\"priceOpen\":%s,\"priceCurrent\":%s,\"sl\":%s,\"tp\":%s,\"profit\":%s,\"magic\":%d,\"comment\":%s,\"time\":%I64d}",
         IntegerToString((long)ticket), JsonEscape(symbol),
         ptype == POSITION_TYPE_BUY ? "BUY" : "SELL",
         Num(volume), Num(priceOpen), Num(priceCurrent), Num(sl), Num(tp), Num(profit),
         (int)magic, JsonStringOrNull(comment), timeSec * 1000);
      count++;
     }
   SendLine(Envelope(id, "POSITIONS", "{\"positions\":[" + arr + "]}"));
}

void HandleGetAccount(string id, string line)
{
   long login = AccountInfoInteger(ACCOUNT_LOGIN);
   string server = AccountInfoString(ACCOUNT_SERVER);
   // Delta is_demo (R3 07/12, ADR-0052 §5.1): ACCOUNT mang tradeMode
   // tho (ACCOUNT_TRADE_MODE: 0 DEMO / 1 CONTEST / 2 REAL) — nguon
   // that lien tuc cho is_demo; GET_ACCOUNT thang khi xung dot HELLO.
   // EA chi tra so tho — map DEMO/CONTEST -> demo o TS (app).
   long tradeMode = AccountInfoInteger(ACCOUNT_TRADE_MODE);
   string payload = StringFormat(
      "{\"login\":%I64d,\"server\":\"%s\",\"balance\":%s,\"equity\":%s,\"margin\":%s,\"freeMargin\":%s,\"profit\":%s,\"currency\":\"%s\",\"leverage\":%I64d,\"tradeMode\":%I64d}",
      login,
      JsonEscape(server),
      Num(AccountInfoDouble(ACCOUNT_BALANCE)),
      Num(AccountInfoDouble(ACCOUNT_EQUITY)),
      Num(AccountInfoDouble(ACCOUNT_MARGIN)),
      Num(AccountInfoDouble(ACCOUNT_MARGIN_FREE)),
      Num(AccountInfoDouble(ACCOUNT_PROFIT)),
      JsonEscape(AccountInfoString(ACCOUNT_CURRENCY)),
      AccountInfoInteger(ACCOUNT_LEVERAGE),
      tradeMode);
   SendLine(Envelope(id, "ACCOUNT", payload));
}

void RespondCloseResult(string id, string ticket, const int retcode,
                        string retcodeText, const double closedVolume, const double price)
{
   string payload = StringFormat(
      "{\"ticket\":\"%s\",\"retcode\":%d,\"retcodeText\":\"%s\",\"closedVolume\":%s,\"price\":%s}",
      JsonEscape(ticket), retcode, JsonEscape(retcodeText), Num(closedVolume), Num(price));
   SendLine(Envelope(id, "CLOSE_RESULT", payload));
}

void HandleClosePosition(string id, string line)
{
   string ticketStr = "";
   double volume = 0;
   bool hasVolume = false;
   JsonGetString(line, "ticket", ticketStr);
   hasVolume = JsonGetDouble(line, "volume", volume);
   ulong ticket = (ulong)StringToInteger(ticketStr);
   if(!PositionSelectByTicket(ticket))
     {
      RespondCloseResult(id, ticketStr, 10013, "TRADE_RETCODE_INVALID | position not found", 0, 0);
      PrintFormat("GoldPulseBridge: CLOSE_POSITION %s position not found", ticketStr);
      return;
     }
   string symbol = PositionGetString(POSITION_SYMBOL);
   long ptype = PositionGetInteger(POSITION_TYPE);
   double posVolume = PositionGetDouble(POSITION_VOLUME);
   string posComment = PositionGetString(POSITION_COMMENT);
   // volume null/0 = dong toan bo; nho hon volume vi the = dong 1 phan.
   double closeVolume = (!hasVolume || volume <= 0) ? posVolume : MathMin(volume, posVolume);
   closeVolume = NormalizeDouble(closeVolume, 8);
   long digits = SymbolInfoInteger(symbol, SYMBOL_DIGITS);
   double price = (ptype == POSITION_TYPE_BUY) ? SymbolInfoDouble(symbol, SYMBOL_BID)
                                               : SymbolInfoDouble(symbol, SYMBOL_ASK);
   MqlTradeRequest req;
   MqlTradeResult res;
   ZeroMemory(req);
   ZeroMemory(res);
   req.action = TRADE_ACTION_DEAL;
   req.position = ticket;
   req.symbol = symbol;
   req.volume = closeVolume;
   req.type = (ptype == POSITION_TYPE_BUY) ? ORDER_TYPE_SELL : ORDER_TYPE_BUY;
   req.price = NormalizeDouble(price, (int)digits);
   req.deviation = (ulong)InpDeviation;
   req.magic = (ulong)GOLD_PULSE_MAGIC;
   req.comment = TruncateComment(posComment); // giu comment goc de doi soat deal
   req.type_filling = FillingMode(symbol);
   req.type_time = ORDER_TIME_GTC;

   MqlTradeCheckResult check;
   ZeroMemory(check);
   if(!OrderCheck(req, check))
     {
      RespondCloseResult(id, ticketStr, (int)check.retcode,
                         RetcodeText((int)check.retcode, check.comment), 0, 0);
      PrintFormat("GoldPulseBridge: CLOSE_POSITION %s OrderCheck failed retcode=%d", ticketStr, (int)check.retcode);
      return;
     }
   ResetLastError();
   if(!OrderSend(req, res))
     {
      int rc = (res.retcode != 0) ? (int)res.retcode : 10011;
      RespondCloseResult(id, ticketStr, rc, RetcodeText(rc, res.comment), 0, 0);
      PrintFormat("GoldPulseBridge: CLOSE_POSITION %s OrderSend failed retcode=%d", ticketStr, rc);
      return;
     }
   RespondCloseResult(id, ticketStr, (int)res.retcode,
                      RetcodeText((int)res.retcode, res.comment), res.volume, res.price);
   PrintFormat("GoldPulseBridge: CLOSE_POSITION %s retcode=%d closedVolume=%s", ticketStr, (int)res.retcode, DoubleToString(res.volume, 2));
}

void RespondModifyResult(string id, string ticket, const int retcode,
                         string retcodeText)
{
   string payload = StringFormat(
      "{\"ticket\":\"%s\",\"retcode\":%d,\"retcodeText\":\"%s\"}",
      JsonEscape(ticket), retcode, JsonEscape(retcodeText));
   SendLine(Envelope(id, "MODIFY_RESULT", payload));
}

void HandleModifyOrder(string id, string line)
{
   string ticketStr = "";
   double sl = 0, tp = 0;
   bool hasSl = false, hasTp = false;
   JsonGetString(line, "ticket", ticketStr);
   hasSl = JsonGetDouble(line, "stopLoss", sl);
   hasTp = JsonGetDouble(line, "takeProfit", tp);
   ulong ticket = (ulong)StringToInteger(ticketStr);
   if(!PositionSelectByTicket(ticket))
     {
      RespondModifyResult(id, ticketStr, 10013, "TRADE_RETCODE_INVALID | position not found");
      PrintFormat("GoldPulseBridge: MODIFY_ORDER %s position not found", ticketStr);
      return;
     }
   string symbol = PositionGetString(POSITION_SYMBOL);
   double curSl = PositionGetDouble(POSITION_SL);
   double curTp = PositionGetDouble(POSITION_TP);
   long digits = SymbolInfoInteger(symbol, SYMBOL_DIGITS);
   MqlTradeRequest req;
   MqlTradeResult res;
   ZeroMemory(req);
   ZeroMemory(res);
   req.action = TRADE_ACTION_SLTP;
   req.position = ticket;
   req.symbol = symbol;
   // null = giu nguyen gia tri hien tai.
   req.sl = hasSl ? NormalizeDouble(sl, (int)digits) : curSl;
   req.tp = hasTp ? NormalizeDouble(tp, (int)digits) : curTp;
   req.magic = (ulong)GOLD_PULSE_MAGIC;

   MqlTradeCheckResult check;
   ZeroMemory(check);
   if(!OrderCheck(req, check))
     {
      RespondModifyResult(id, ticketStr, (int)check.retcode,
                          RetcodeText((int)check.retcode, check.comment));
      PrintFormat("GoldPulseBridge: MODIFY_ORDER %s OrderCheck failed retcode=%d", ticketStr, (int)check.retcode);
      return;
     }
   ResetLastError();
   if(!OrderSend(req, res))
     {
      int rc = (res.retcode != 0) ? (int)res.retcode : 10011;
      RespondModifyResult(id, ticketStr, rc, RetcodeText(rc, res.comment));
      PrintFormat("GoldPulseBridge: MODIFY_ORDER %s OrderSend failed retcode=%d", ticketStr, rc);
      return;
     }
   RespondModifyResult(id, ticketStr, (int)res.retcode,
                       RetcodeText((int)res.retcode, res.comment));
   PrintFormat("GoldPulseBridge: MODIFY_ORDER %s retcode=%d", ticketStr, (int)res.retcode);
}

void HandleGetDeals(string id, string line)
{
   long fromMs = 0, toMs = 0;
   JsonGetLong(line, "from", fromMs);
   JsonGetLong(line, "to", toMs);
   datetime from = (datetime)(fromMs / 1000);
   datetime to = (datetime)(toMs / 1000);
   if(!HistorySelect(from, to))
     {
      SendLine(Envelope(id, "DEALS", "{\"deals\":[],\"truncated\":false}"));
      return;
     }
   int total = HistoryDealsTotal();
   string arr = "";
   int count = 0;
   // truncated = true khi cua so con deal BUY/SELL chua tra (lech PR B
   // #4 — R3 chap nhan cap 200 co dieu kien: EA phai bao co cat bot.
   // EA tra 200 deal CU nhat truoc (HistoryDealGetTicket duyet theo
   // thoi gian tang dan); neu cat im lang se mat dung cac deal MOI
   // nhat ma sync buoc 7 can doi soat (MT5-27). Sync thay truncated
   // = true thi chia doi cua so from/to va goi lai toi khi false.)
   bool truncated = false;
   for(int i = 0; i < total; i++)
     {
      ulong deal = HistoryDealGetTicket(i);
      if(deal == 0)
         continue;
      long dtype = HistoryDealGetInteger(deal, DEAL_TYPE);
      // Chi deal mua/ban — bo qua balance/credit/correction.
      if(dtype != DEAL_TYPE_BUY && dtype != DEAL_TYPE_SELL)
         continue;
      // Da du 200 deal: chi quet tiep de biet cua so con deal chua tra
      // khong (khong append them vao response).
      if(count >= MAX_DEALS_PER_RESPONSE)
        {
         truncated = true;
         break;
        }
      string symbol = HistoryDealGetString(deal, DEAL_SYMBOL);
      long magic = HistoryDealGetInteger(deal, DEAL_MAGIC);
      double volume = HistoryDealGetDouble(deal, DEAL_VOLUME);
      double price = HistoryDealGetDouble(deal, DEAL_PRICE);
      double profit = HistoryDealGetDouble(deal, DEAL_PROFIT);
      string comment = HistoryDealGetString(deal, DEAL_COMMENT);
      long timeSec = HistoryDealGetInteger(deal, DEAL_TIME);
      ulong posId = (ulong)HistoryDealGetInteger(deal, DEAL_POSITION_ID);
      if(count > 0)
         arr += ",";
      arr += StringFormat("{\"ticket\":\"%s\",\"positionId\":\"%s\",\"symbol\":\"%s\",\"type\":\"%s\",\"volume\":%s,\"price\":%s,\"profit\":%s,\"magic\":%d,\"comment\":%s,\"time\":%I64d}",
         IntegerToString((long)deal), IntegerToString((long)posId), JsonEscape(symbol),
         dtype == DEAL_TYPE_BUY ? "BUY" : "SELL",
         Num(volume), Num(price), Num(profit),
         (int)magic, JsonStringOrNull(comment), timeSec * 1000);
      count++;
     }
   SendLine(Envelope(id, "DEALS", "{\"deals\":[" + arr + "],\"truncated\":" + (truncated ? "true" : "false") + "}"));
}

//+------------------------------------------------------------------+
//| Vong doi EA: timer 1s — poll socket + heartbeat + reconnect      |
//+------------------------------------------------------------------+
void OnTimer()
{
   if(!g_connected)
     {
      // Chua noi: thu noi khi den lich backoff (khong spam).
      if(GetTickCount64() >= g_nextConnectAt)
         TryConnect(false);
      return;
     }
   // KHONG dung SocketIsConnected de quyet dinh ngat: sau
   // SocketRead timeout ham nay bao chet gia (Buoc D 14/12:
   // disconnect dung 2s sau HELLO, lastError 5273, server khong
   // dong). Giu ket noi theo heartbeat: qua 15s khong nhan du
   // lieu hop le (PONG/request) moi coi la mat ket noi.
   if(GetTickCount64() - g_lastPongMs > 15000)
     {
      int lastErr = GetLastError();
      uchar rest[65536];
      int rn = SocketRead(g_socket, rest, 65536, 100);
      string tail = (rn > 0) ? CharArrayToString(rest, 0, rn, CP_UTF8) : "";
      // Chi trich ma ERROR cua server de log — TUYET DOI khong log
      // tail tho: buffer co the chua request frontend->EA kem
      // truong auth = session token (R7 QC PR #67 D2).
      string errCode = "";
      if(StringFind(tail, "\"type\":\"ERROR\"") >= 0)
         JsonGetString(tail, "code", errCode);
      if(StringLen(errCode) > 0)
         PrintFormat("GoldPulseBridge: heartbeat timeout, server error %s (token length %d, lastError %d)",
                     errCode, StringLen(g_token), lastErr);
      else
         PrintFormat("GoldPulseBridge: heartbeat timeout, no PONG for 15s (token length %d, lastError %d)",
                     StringLen(g_token), lastErr);
      HandleDisconnect();
      ScheduleBackoff();
      return;
     }
   // Chi doc khi SocketIsReadable bao co du lieu, doc dung so
   // byte san co: SocketRead cho du lieu voi timeout het han
   // tra -1/5273 va lam hong socket (Buoc D 14/12: read n=-1
   // lastError=5273 ngay tick dau sau HELLO, PING sau do loi).
   uint readable = SocketIsReadable(g_socket);
   int n = 0;
   uchar buf[65536];
   if(readable > 0)
     {
      uint want = (readable > 65536) ? 65536 : readable;
      ResetLastError();
      n = SocketRead(g_socket, buf, want, 1000);
      PrintFormat("GoldPulseBridge: readable=%u read n=%d lastError=%d", readable, n, GetLastError());
     }
   if(n > 0)
     {
      string chunk = CharArrayToString(buf, 0, n, CP_UTF8);
      g_recvBuffer += chunk;
      ProcessRecvBuffer();
      if(!g_connected)
         return;
     }
   // Heartbeat: PING moi 5s (Rust tra PONG; moi dong hop le tu EA
   // deu cap nhat lastPingAtMs phia server — xem mt5_server.rs).
   if(GetTickCount64() - g_lastPingSentMs >= PING_INTERVAL_MS)
     {
      if(!SendPing())
        {
         PrintFormat("GoldPulseBridge: PING send failed (lastError %d) — reconnecting", GetLastError());
         HandleDisconnect();
         ScheduleBackoff();
        }
     }
}

int OnInit()
{
   PrintFormat("GoldPulseBridge v%s starting (port %d, magic %d)", EA_VERSION, InpEaPort, GOLD_PULSE_MAGIC);
   if(!EventSetTimer(1))
     {
      Print("GoldPulseBridge: EventSetTimer failed");
      return(INIT_FAILED);
     }
   g_nextConnectAt = GetTickCount64(); // noi ngay, khong cho tick timer dau
   TryConnect(false);
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   if(g_connected && g_socket != INVALID_HANDLE)
     {
      // Bao server truoc khi dong (best effort).
      SendLine(Envelope(NewId("bye"), "BYE", "{}"));
      SocketClose(g_socket);
     }
   g_connected = false;
   g_socket = INVALID_HANDLE;
   PrintFormat("GoldPulseBridge: stopped (reason %d)", reason);
}
//+------------------------------------------------------------------+
