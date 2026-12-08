# Hướng dẫn sử dụng — GoldPulse Desktop v0.1.0

> **Không phải khuyến nghị đầu tư.** GoldPulse Desktop v1.0 chỉ phân tích và
> cảnh báo — không tự đặt lệnh giao dịch thật. Mọi con số trong app là thông
> tin tham khảo, không phải lời khuyên mua/bán.
>
> Bản tiếng Anh: [docs/user-guide.md](user-guide.md).

## Mục lục

1. [Cài đặt](#1-cài-đặt)
2. [Lần đầu mở app](#2-lần-đầu-mở-app)
3. [Nhập API key (màn Cài đặt)](#3-nhập-api-key-màn-cài-đặt)
4. [Chọn nguồn dữ liệu Demo / Dùng ngay / Live](#4-chọn-nguồn-dữ-liệu-demo--dùng-ngay--live)
5. [Màn hình chính](#5-màn-hình-chính)
6. [Xem biểu đồ và chỉ báo](#6-xem-biểu-đồ-và-chỉ-báo)
7. [Vẽ lên biểu đồ](#7-vẽ-lên-biểu-đồ)
8. [Tạo quy tắc và cảnh báo](#8-tạo-quy-tắc-và-cảnh-báo)
9. [Đọc thống kê cảnh báo](#9-đọc-thống-kê-cảnh-báo)
10. [Gợi ý SL/TP](#10-gợi-ý-sltp)
11. [Chạy backtest và xuất CSV](#11-chạy-backtest-và-xuất-csv)
12. [Preset và template](#12-preset-và-template)
13. [Khay hệ thống (system tray)](#13-khay-hệ-thống-system-tray)
14. [Phím tắt](#14-phím-tắt)
15. [Xử lý sự cố thường gặp](#15-xử-lý-sự-cố-thường-gặp)
16. [Decision Engine (v1.2 — thử nghiệm nội bộ)](#16-decision-engine-v12--thử-nghiệm-nội-bộ)

## 1. Cài đặt

1. Chạy file `.msi` do nhóm phát hành cung cấp (artifact từ CI) và làm theo
   trình cài đặt Windows.
2. **Windows SmartScreen:** vì bản `.msi` hiện tại **chưa được ký mã** (code
   signing thuộc Giai đoạn 6), Windows có thể hiện cảnh báo "Windows protected
   your PC". Bấm **More info** → **Run anyway** để tiếp tục. Chỉ chạy file
   `.msi` lấy từ nguồn phát hành chính thức của dự án.
3. Yêu cầu hệ thống: Windows 10/11 64-bit. App chạy hoàn toàn trên máy của
   bạn; dữ liệu nến và key lưu cục bộ, không gửi lên máy chủ nào khác ngoài
   nhà cung cấp dữ liệu mà bạn cấu hình.

## 2. Lần đầu mở app

Lần đầu mở app, màn hình chào mừng hiện ra:

- **Cảnh báo rủi ro:** đọc kỹ — giao dịch vàng/coin dùng đòn bẩy có rủi ro
  mất vốn cao.
- **Chọn nguồn dữ liệu:**
  - **Dùng ngay** — lựa chọn mặc định trên bản desktop: coin live ngay qua
    Binance (không cần key), vàng dùng dữ liệu mẫu tới khi bạn nhập key
    Twelve Data. Vàng chuyển sang giá live ngay khi lưu key, coin không
    gián đoạn.
  - **Demo** — dữ liệu mẫu (không phải giá thật), dùng để làm quen với app.
  - **Live** — giá thật từ nhà cung cấp (cần nhập key, xem mục 3).
- **Key còn thiếu:** màn hình liệt kê key nào chưa có để lấy dữ liệu live.
  Bạn vẫn có thể tiếp tục ở chế độ Dùng ngay hoặc Demo và nhập key sau
  (nút **"Nhập key vàng live"** mở thẳng nhóm Twelve Data trong Cài đặt).
- **Áp dụng preset mẫu:** mặc định bật — thêm bộ chỉ báo "Xu hướng + Động
  lượng" vào ô biểu đồ đầu tiên.
- Bấm **"Tôi đã hiểu — tiếp tục"** để vào app. Màn hình này chỉ hiện một
  lần; muốn đổi nguồn dữ liệu sau đó thì dùng nút chọn nguồn trên thanh
  trên cùng.

## 3. Nhập API key (màn Cài đặt)

Mở màn **Cài đặt** bằng nút **Cài đặt** trên thanh trên cùng. Cài đặt chia
2 mục: **"Vàng live — bắt buộc"** (chỉ 1 key: Twelve Data) và **"Tùy chọn"**
(các key còn lại). Mỗi nhóm có link **"Lấy key miễn phí ↗"** tới trang đăng
ký chính thức của nhà cung cấp đó.

### Key nào để làm gì

| Nhóm                          | Dùng cho                                                              |
| ----------------------------- | --------------------------------------------------------------------- |
| Twelve Data                   | Giá vàng live (XAUUSD, XAGUSD) — bắt buộc để có vàng live             |
| AllTick                       | Dự phòng (chưa dùng cho biểu đồ) — hiện chỉ dùng ở "Kiểm tra kết nối" |
| MarketAux                     | Tin tức thị trường (app hiện chưa gọi nguồn này)                      |
| FRED                          | Dữ liệu kinh tế vĩ mô (app hiện chưa gọi nguồn này)                   |
| goldApi.dev                   | Giá vàng đối chiếu — chỉ dùng ở "Kiểm tra kết nối"                    |
| CoinGecko Demo                | Giá coin đối chiếu                                                    |
| Telegram (bot token + chatId) | Gửi cảnh báo qua Telegram                                             |

OANDA đã bỏ khỏi Cài đặt (không còn dùng làm nguồn dữ liệu từ 01/12/2026).

Gói Free của AllTick chỉ gồm demo products — không xem được giá vàng live. Muốn xem giá vàng live miễn phí, lấy key Twelve Data (gói Basic, 800 credit/ngày).

Gói Basic (miễn phí) của Twelve Data **không có dữ liệu bạc (XAG/USD)** — cả giá live lẫn lịch sử. Biểu đồ bạc sẽ trống, giá bạc đứng yên và cảnh báo bạc tạm dừng; app hiện ghi chú 'Bạc không có trong gói Basic' và không gọi thêm. Muốn xem bạc live, nâng gói Twelve Data lên Grow trở lên rồi **khởi động lại app** để thử lại (hoặc nhập lại key ở Cài đặt).

Chỉ cần **Twelve Data** là đã có giá vàng live; coin live dùng Binance
(không cần key riêng cho giá công khai). Các key còn lại là tùy chọn — app
vẫn chạy khi thiếu, chỉ mất nguồn đối chiếu hoặc kênh Telegram.

### Cách nhập

1. Dán key vào ô của nhóm tương ứng rồi bấm **Lưu**.
2. Key đã lưu chỉ hiển thị dạng che (4 ký tự cuối); định danh như Telegram
   chatId hiển thị đủ để đối chiếu.
3. Bấm **Kiểm tra kết nối** để thử gọi nhà cung cấp. Nút này chỉ gọi mạng
   khi bạn đã nhập đủ key của nhóm đó.
4. Muốn xóa key: bấm **Xóa** bên cạnh ô nhập.

### Key được lưu ở đâu — và quy tắc an toàn

- Trên Windows, key lưu trong **Windows Credential Manager** (qua Tauri
  keyring), không lưu trong file cấu hình hay mã nguồn.
- **Không bao giờ gửi key qua chat, email hay bất kỳ kênh nào khác.**
  Người hỗ trợ không bao giờ cần key thật của bạn — chỉ cần biết key đã
  lưu hay chưa (trạng thái "Đã lưu" / "Chưa nhập" trong màn Cài đặt).
- Sau khi lưu key Twelve Data, app tự kiểm tra lại và mở nguồn vàng live.
- Trên bản web demo (không phải bản desktop), ô nhập bị vô hiệu hóa và
  không cho nhập/lưu key thật.

## 4. Chọn nguồn dữ liệu Demo / Dùng ngay / Live

Nút chọn nguồn (**Dùng ngay / Demo / Live**) nằm trên thanh trên cùng (và
trong màn chào mừng lần đầu). Nguồn được quyết theo từng mã:

- **Dùng ngay** (mặc định trên desktop): coin live ngay qua Binance; vàng
  live nếu đã nhập key Twelve Data, chưa có key thì vàng dùng dữ liệu mẫu
  (ô vàng ghi "DEMO — dữ liệu mẫu ngày 27/11/2026, không phải giá live").
  Nhập/xóa key chỉ đổi nguồn vàng, coin không gián đoạn.
- **Demo:** mọi mã đều dùng dữ liệu mẫu phát lại từ file (Replay). Mọi giá,
  tín hiệu và kết quả backtest đều là mẫu — thanh trạng thái và panel
  Backtest ghi rõ "Dữ liệu mẫu (demo)". Chức năng **Phát lại** (nút ▶ trên
  thanh công cụ trái) chỉ bật khi ô đang chọn ở nguồn demo.
- **Live:** giá thật. Vàng lấy từ Twelve Data, coin lấy từ Binance. Nếu
  chưa nhập key Twelve Data mà chọn Live cho vàng, biểu đồ hiện
  "Chưa có dữ liệu" — nhập key theo mục 3 rồi thử lại.

**Lưu ý:** cảnh báo tạm dừng đánh giá trên mã đang ở nguồn demo (thanh
trạng thái ghi "Cảnh báo tạm dừng (dữ liệu demo)") — áp cho cả mã demo
trong chế độ Dùng ngay lẫn chế độ Demo toàn cục. Lệnh Paper trên mã demo
được ghi nhãn **DEMO** trong nhật ký và hộp xác nhận lệnh.

Đổi nguồn không làm mất quy tắc, preset hay template đã lưu.

## 5. Màn hình chính

| Vùng                       | Nội dung                                                                                                                   |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Thanh trên cùng            | Mã, khung thời gian, kiểu nến, bố cục, chỉ báo, cảnh báo, template, nguồn (Dùng ngay/Demo/Live), ngôn ngữ (vi/en), Cài đặt |
| Thanh công cụ trái         | Công cụ vẽ, chuông (cảnh báo tại giá), chụp ảnh, phát lại                                                                  |
| Giữa                       | Lưới biểu đồ 1 / 2 / 4 ô                                                                                                   |
| Panel phải                 | 4 tab: Theo dõi · Luồng tín hiệu · Cảnh báo · Backtest                                                                     |
| Thanh trạng thái dưới cùng | Đèn nguồn, độ trễ, số cảnh báo đang chạy, giờ server (giờ Việt Nam), trạng thái thị trường đóng/mở, phiên bản              |

**Đèn nguồn** (góc trái thanh trạng thái):

- 🟢 **Xanh:** đã kết nối, độ trễ ≤ 1 giây.
- 🟡 **Vàng:** đang kết nối lại, hoặc độ trễ > 1 giây.
- 🟡 **Vàng (WS tạm dừng):** socket vàng rớt liên tiếp 5 lần — app chủ động tạm dừng 60 giây rồi tự thử lại (xem mục 15).
- 🔴 **Đỏ:** provider down / mất mạng (xem mục 15).
- Khi **thị trường đóng cửa** (vàng: thứ Sáu 22:00 UTC → Chủ nhật 22:00
  UTC), thanh trạng thái hiện thêm "Thị trường đóng cửa" và cảnh báo tạm
  dừng.

## 6. Xem biểu đồ và chỉ báo

- **Mã:** XAUUSD, BTCUSDT, ETHUSDT, XAGUSD — đổi ở thanh trên cùng hoặc
  bấm vào ô biểu đồ rồi đổi.
- **Khung thời gian:** M1, M3, M5, M9, M15, M20, M30, M45, H1, H4, D1,
  hoặc khung tùy chỉnh M + số phút (1–1440) nhập ở ô bên cạnh.
- **Kiểu nến:** Nến Nhật, Heikin Ashi, Đường.
- **Bố cục:** 1, 2 hoặc 4 ô biểu đồ; bấm vào một ô để chọn ô đang thao tác
  (ô active có viền đậm).
- **Đồng hồ đếm ngược:** trên đầu mỗi ô hiện "Đóng nến sau MM:SS" (khung
  ≥ H1 hiện HH:MM:SS). Giờ hiển thị theo UTC.
- **Thêm chỉ báo:** bấm `/` hoặc nút **Chỉ báo** để mở thư viện, gõ tên để
  tìm, bấm **Thêm**. Tối đa 10 chỉ báo mỗi ô.
  - Chỉ báo overlay (MA, Bollinger, PSAR…) vẽ trực tiếp lên nến chính.
  - Chỉ báo pane (RSI, MACD, Stochastic…) vẽ ở pane riêng bên dưới, tối
    đa 3 pane; hai chỉ báo pane đầu mỗi cái một pane, các cái sau chung
    pane thứ 3. Kéo đường phân cách để đổi chiều cao pane.
  - Đổi số pane (thêm/bớt chỉ báo pane) **giữ nguyên vùng zoom** đang xem.
- **Cài đặt chỉ báo:** bấm nút **Cài đặt** trên tiêu đề chỉ báo để đổi tham
  số, màu, độ dày đường, ngưỡng; nút **Ẩn/Hiện** để tạm ẩn; nút **Xóa** để
  gỡ.
- **Chụp ảnh biểu đồ:** nút máy ảnh trên thanh công cụ trái lưu ảnh PNG
  của ô đang active.
- **Phát lại (Demo):** nút ▶ chỉ bật khi ô đang chọn ở nguồn demo — phát lại dữ liệu mẫu
  từ đầu để xem tín hiệu hình thành theo thời gian.

## 7. Vẽ lên biểu đồ

Chọn công cụ ở thanh trái rồi bấm/kéo trên biểu đồ:

| Công cụ                                               | Cách dùng                                      |
| ----------------------------------------------------- | ---------------------------------------------- |
| Con trỏ                                               | Xem giá/crosshair; bấm vào một hình để chọn nó |
| Đường ngang / Đường dọc                               | Bấm một điểm để đặt đường                      |
| Đường xu hướng / Hình chữ nhật / Fibonacci / Thước đo | Bấm điểm đầu, bấm điểm cuối                    |
| Chữ                                                   | Bấm một điểm, gõ chữ, Enter để ghi             |
| Xóa (tẩy)                                             | Bấm vào hình để xóa ngay                       |

- Hình đã chọn hiện đậm hơn và có tay nắm ở hai đầu — kéo tay nắm để
  chỉnh.
- **Xóa hình đã chọn:** bấm vào hình để chọn nó (chọn được cả khi đang
  cầm tool vẽ, không riêng tool Con trỏ), rồi bấm phím **Delete** (hoặc
  **Backspace**), hoặc bấm nút **✕ Xóa** hiện cạnh hình. Khi biểu đồ có
  hình vẽ, góc trên phải chart luôn có thanh công cụ **✕ Xóa hình đã
  chọn** / **🗑 Xóa tất cả hình vẽ** (xóa tất cả hỏi xác nhận 2 bước).
  Chuột phải lên một hình vẽ cũng có menu **Xóa hình vẽ này**.
- Đang vẽ dở (đã đặt điểm đầu): phím **Delete** hủy điểm đầu thay vì
  xóa hình đã chọn trước đó.
- Hình vẽ được lưu tự động trên máy (theo mã + khung) và hiện lại khi mở
  app.

## 8. Tạo quy tắc và cảnh báo

### Cảnh báo giá nhanh

Bấm nút **chuông** trên thanh công cụ trái (hoặc **Alt+A**): dialog mở ra
với giá tại vị trí con trỏ (nếu không lấy được thì dùng giá tick mới nhất
— dialog ghi rõ nguồn giá). Nhập giá mục tiêu, chọn hướng Tăng/Giảm và kênh
gửi, bấm **Tạo cảnh báo**.

### Quy tắc theo chỉ báo

Tab **Cảnh báo** ở panel phải → tạo quy tắc từ các mẫu có sẵn:

- **Xu hướng + Động lượng — Tăng / Giảm** (preset mẫu).
- **Cảnh báo giá** (chạm một mức giá).
- **Tùy chỉnh** (điều kiện chỉ báo, ví dụ RSI cắt ngưỡng, giá cắt MA…).

Mỗi quy tắc gồm: mã, khung, hướng, điều kiện, **báo trước (giây)** — thời
gian báo sớm trước khi nến đóng; với khung ≤ M2, lead time tự giảm một nửa
— và **nghỉ sau mỗi lần báo (số nến)**.

### Kênh gửi

Chọn ít nhất một kênh: popup trong app, âm thanh, thông báo Windows
(toast), Telegram (cần bot token + chatId ở mục 3). Nếu toast chưa khả
dụng, app tự gửi popup trong app thay thế và báo rõ.

### Vòng đời cảnh báo

`Chờ → Theo dõi → Sớm (PRE) → Xác nhận / Hủy → Nghỉ (cooldown)`:

- **Sớm:** điều kiện sắp thỏa trước khi nến đóng (trong lead time).
- **Xác nhận:** điều kiện thỏa khi nến đã đóng — đây mới là tín hiệu chính.
- **Hủy:** điều kiện không còn thỏa khi nến đóng.
- Cảnh báo **tạm dừng** khi thị trường đóng cửa, provider down, hoặc nến
  đang thiếu dữ liệu — không báo sai trên dữ liệu không tin cậy.
- Tab **Cảnh báo** liệt kê quy tắc đang chạy, nhật ký các lần kích hoạt và
  nút xóa quy tắc.

## 9. Đọc thống kê cảnh báo

Tab **Cảnh báo** → mục **Thống kê cảnh báo**:

- **Tổng tín hiệu**, **% hủy** (= số lần hủy / số lần báo sớm),
  **% xác nhận** (= số lần xác nhận / số lần báo sớm). Chưa có dữ liệu thì
  hiện "—".
- Bảng theo quy tắc / theo kênh / theo mã / theo khung: số lần đã thử gửi,
  số lần đã gửi thành công, tỷ lệ gửi. Chỉ tính kênh **đã gửi thành công
  thật** — kênh chưa cấu hình không tính vào tỷ lệ.
- Lưu ý: "% đúng hướng sau N nến" **không** tính ở đây (cần dữ liệu nến)
  — xem Backtest ở mục 11.

## 10. Gợi ý SL/TP

Khi tạo cảnh báo, dialog hiện gợi ý **SL = 1,5×ATR(14), TP = 3×ATR(14)**
tính từ biến động thực tế của mã đó.

- Gợi ý chỉ mang tính **tham khảo** — không phải khuyến nghị đặt lệnh.
- Khi chưa đủ dữ liệu ATR(14), dialog báo "Chưa đủ dữ liệu ATR(14) để gợi
  ý SL/TP" thay vì bịa số.
- GoldPulse không đặt lệnh — SL/TP chỉ là con số tham khảo để bạn tự cân
  nhắc ở nơi khác.

## 11. Chạy backtest và xuất CSV

Tab **Backtest** ở panel phải có 2 chế độ. **Backtest chỉ chạy trên dữ
liệu mẫu (demo) hoặc dữ liệu live đã lưu trên máy bạn** — kết quả không
phải hiệu quả thật trên thị trường.

### Chế độ 1 — Backtest cảnh báo (mặc định)

1. Chọn **quy tắc** và khoảng thời gian **Từ → Đến**.
2. Bấm **Chạy backtest**.
3. Kết quả: số lệnh, tỷ lệ thắng, profit factor, drawdown tối đa, số lần
   báo sớm / xác nhận / hủy.
4. Bảng hiện tối đa 100 lệnh đầu; bấm **Tải CSV** để tải file
   `goldpulse-backtest.csv` chứa **toàn bộ** lệnh (thời gian vào/ra, giá
   vào/ra, lãi/lỗ, lý do).

Quy tắc tính toán (để đọc kết quả đúng):

- Vào lệnh tại lúc cảnh báo **xác nhận** (nến đóng), ra tại SL/TP hoặc hết
  khoảng thời gian.
- Chi phí theo mô hình chung: spread không có dữ liệu thì **không cộng
  spread** (ghi rõ trong báo cáo); trượt giá 0; phí 0 mặc định. Lãi/lỗ
  trong bảng này tính theo đơn vị giá (chưa đổi ra USD vì chế độ cũ
  không có khối lượng/spec).
- Kết quả 0 lệnh trong một ngày không có nghĩa là lỗi — có thể quy tắc
  hôm đó không thỏa điều kiện lần nào.

### Chế độ 2 — Backtest quyết định (v1.2)

Chạy lại **Decision Engine** trên dữ liệu quá khứ: cùng điểm số, cùng
cổng kiểm tra, cùng Kế hoạch giao dịch (SL/TP/R:R/khối lượng) như lúc
chạy live.

1. Chọn tab **Backtest quyết định (v1.2)**, khung vào lệnh (M1/M5/M15)
   và nguồn dữ liệu: **Dữ liệu mẫu (miễn phí)** hoặc **Dữ liệu
   live/SQLite (Pro Full)**.
2. Chọn khoảng thời gian **Từ → Đến** (mặc định 45 ngày gần nhất khi
   dùng dữ liệu live) và tỉ lệ chia 3 đoạn (mặc định 60/20/20).
3. Tick **Chạy walk-forward** nếu muốn kiểm độ ổn định qua nhiều cửa
   thời gian (mặc định train 60 ngày / test 15 ngày / trượt 15 ngày).
4. Bấm **Chạy backtest quyết định** — chạy trong Worker riêng nên không
   chặn giao diện.

Kết quả gồm 7 chỉ số (K1): số lệnh, tỷ lệ thắng, profit factor, drawdown
tối đa, lãi ròng, kỳ vọng USD/lệnh, kỳ vọng R/lệnh — tính riêng cho 3
đoạn **train / validation / OOS** (đoạn OOS là dữ liệu chưa từng dùng để
xem xét chiến lược) kèm chênh lệch OOS so với train. Walk-forward (nếu
chạy) hiện từng fold + lãi ròng trung bình / độ lệch chuẩn và ghi chú
ổn định; fold cuối thiếu dữ liệu sẽ bị bỏ qua và ghi rõ số fold đã bỏ.

Lưu ý khi đọc kết quả:

- Dữ liệu mẫu chỉ 1 ngày — **chưa đủ warm-up** (cần ≥ 630 nến khung vào
  lệnh) nên mọi nến đều "CHƯA ĐỦ DỮ LIỆU". Dùng dữ liệu live để chạy có
  ý nghĩa. M15 cần ≥ 100 ngày dữ liệu M1 (warm-up H4 = 600 nến); M5 chỉ
  cần khoảng 25 ngày.
- Lệnh vào tại giá **mở của nến tiếp theo** sau nến xác nhận (không phải
  giá đóng nến xác nhận). Tín hiệu ở nến cuối khoảng chưa khớp được thì
  ghi là "chưa khớp", không tính thành lệnh.
- Nến chạm cả SL lẫn TP trong cùng 1 nến → thoát tại SL và ghi **"mơ hồ"**
  (không biết trong nến giá chạm mức nào trước).
- **Hộp giả định** dưới kết quả ghi đầy đủ: mô hình chi phí, mô hình
  khớp lệnh, fingerprint dữ liệu + cấu hình (để chạy lại giống hệt),
  tỉ lệ chia 3 đoạn, và dòng "Chưa mô hình hóa funding/overnight". CSV cũng chứa các dòng này.
- Mọi lần chạy được lưu vào **Lịch sử backtest** cuối tab — bấm 1 dòng để
  mở lại tóm tắt báo cáo (chỉ số, fingerprint, khoảng chạy).

### Scanner — quét nhiều mã cùng lúc

Tab **Quyết định** còn có **Scanner**: quét tối đa 10 mã/lượt (gói Pro
Full: 8 mã; VIP: 10 mã), chỉ đọc nến đã tải sẵn nên **0 credit/lượt
quét**, tự quét khi 1 nến M15 đóng. Scanner cần gói Pro Full trở lên
(Pro Execution không gồm). Danh sách quét lưu trong Cài đặt.

## 12. Preset và template

**Preset chiến lược** (tab Cảnh báo):

- **Mẫu có sẵn:** "Xu hướng + Động lượng" — bấm **Áp dụng** để thêm toàn
  bộ quy tắc của preset vào danh sách (quy tắc trùng id được cấp id mới,
  không ghi đè).
- **Lưu preset:** nhập tên rồi bấm **Lưu cảnh báo hiện tại** để lưu toàn
  bộ quy tắc đang có thành preset riêng.
- **Xuất/Nhập:** xuất preset ra file `.json`, nhập lại từ file `.json`
  (file sai định dạng sẽ bị từ chối kèm thông báo rõ ràng).

**Template biểu đồ** (menu Template trên thanh trên cùng):

- **Ctrl+S** lưu bố cục + toàn bộ ô hiện tại thành template.
- Menu Template cho tải/xóa template đã lưu, xuất/nhập template `.json`.

## 13. Khay hệ thống (system tray)

- Đóng cửa sổ app thì app **ẩn xuống khay hệ thống** thay vì thoát hẳn —
  cảnh báo vẫn chạy ngầm.
- Bấm chuột phải (hoặc bấm) vào biểu tượng GoldPulse ở khay để mở menu:
  **Hiển thị / Ẩn**, **Cảnh báo đang chạy: N** (số cập nhật theo thời
  gian thực), **Thoát**.
- Muốn thoát hẳn: chọn **Thoát** trong menu khay.

## 14. Phím tắt

| Phím                   | Tác dụng                                                                     |
| ---------------------- | ---------------------------------------------------------------------------- |
| `/`                    | Mở thư viện chỉ báo                                                          |
| `1`–`9`                | Đổi khung của ô đang active (M1, M3, M5, M9, M15, M20, M30, M45, H1)         |
| `Ctrl+S`               | Lưu template hiện tại                                                        |
| `Alt+A`                | Mở dialog cảnh báo giá tại vị trí con trỏ                                    |
| `Delete` / `Backspace` | Xóa hình vẽ đang chọn (mọi tool, ô đang active); đang vẽ dở thì hủy điểm đầu |

Phím tắt không hoạt động khi đang gõ trong ô nhập.

## 15. Xử lý sự cố thường gặp

**Đèn nguồn đỏ (mất kết nối)**

1. Kiểm tra mạng của máy.
2. Xem lại key ở màn Cài đặt: key sai/thiếu thì provider từ chối kết nối
   (trạng thái "Chưa nhập" hoặc kiểm tra kết nối báo lỗi).
3. Nếu dùng Live cho vàng mà chưa nhập key Twelve Data: chuyển tạm sang
   Demo để dùng tiếp, nhập key rồi chuyển lại Live.
4. Mất mạng lúc khởi động không làm app lỗi — app chạy tiếp với dữ liệu
   trống và tự vá khoảng trống khi mạng trở lại.

**Đèn vàng, giá live chưa về**

- Đèn vàng = đang kết nối lại, hoặc độ trễ > 1 giây. Đợi vài giây; nếu
  kéo dài, kiểm tra mạng và thử **Kiểm tra kết nối** trong Cài đặt.
- **"WS tạm dừng N giây"** (đèn vàng + dòng này ở thanh trạng thái và
  tab Quyết định): socket vàng rớt liên tiếp 5 lần nên app chủ động
  tạm dừng 60 giây rồi tự thử lại — **không cần làm gì**, không bấm
  lại, không khởi động lại app. Nếu trạng thái này lặp lại nhiều lần
  trong ngày thì báo R6 kèm dòng "Socket đóng lần cuối" trong tab
  Quyết định (mã đóng, vd. 1006 = đóng bất thường, giúp truy nguyên
  nhân rớt).
- Nếu đèn xanh nhưng giá đứng yên: có thể thị trường đang đóng cửa (vàng
  đóng thứ Sáu 22:00 UTC → Chủ nhật 22:00 UTC) — xem dòng "Thị trường
  đóng cửa" ở thanh trạng thái. Cuối tuần Twelve Data vẫn trả nến nhưng
  đó là nến filler (giá đóng băng), app đã tự lọc phần lớn khi tải lịch
  sử.

**Telegram chưa gửi cảnh báo**

1. Kiểm tra đã nhập đủ **bot token + chatId** ở màn Cài đặt chưa.
2. Bấm **Kiểm tra kết nối** cho nhóm Telegram.
3. Kiểm tra đã chọn kênh Telegram khi tạo quy tắc chưa (mỗi quy tắc chọn
   kênh riêng).
4. Xem **Thống kê cảnh báo** (mục 9): cột "Đã thử gửi / Đã gửi" cho biết
   Telegram có được gọi không. App tự thử lại tối đa 3 lần khi lỗi mạng /
   lỗi server Telegram; lỗi sai token (401) thì không thử lại — kiểm tra
   lại token.
5. Cảnh báo chỉ gửi khi nến đã đóng và điều kiện được xác nhận; tín hiệu
   "Sớm" (PRE) không gửi Telegram.

**SmartScreen chặn file .msi**

- Do `.msi` chưa được ký mã: bấm **More info** → **Run anyway**. Chỉ chạy
  file lấy từ nguồn phát hành chính thức.

**App báo "Chưa có dữ liệu"**

- Chế độ Live + mã vàng + chưa có key Twelve Data → nhập key (mục 3), hoặc chuyển tạm sang Dùng ngay (vàng dùng dữ liệu mẫu, coin vẫn live).
- Chế độ Live + mã coin: kiểm tra mạng tới Binance.
- Chế độ Demo mà vẫn trống: thử bấm Phát lại (▶) để nạp lại dữ liệu mẫu.

**Cảnh báo không kích hoạt**

- Kiểm tra quy tắc có đang ở trạng thái "Theo dõi" không (tab Cảnh báo).
- Thị trường đóng cửa hoặc provider down thì cảnh báo tạm dừng — đây là
  hành vi đúng, không phải lỗi.
- Kiểm tra khung thời gian của quy tắc: quy tắc M15 chỉ đánh giá khi nến
  M15 đóng.

**Giờ server lệch**

- Giờ server ở thanh trạng thái lấy từ nhà cung cấp và hiển thị theo giờ
  Việt Nam. Nếu thấy lệch nhiều, kiểm tra lại key và kết nối; giờ đếm
  ngược đóng nến luôn tính theo giờ UTC của nến.

---

## 16. Decision Engine (v1.2 — thử nghiệm nội bộ)

> Tính năng này chỉ có trong **bản thử nghiệm nội bộ** (Founder + người
> kiểm thử được chỉ định). Bản phát hành rộng cần ý kiến luật sư + Founder
> phê duyệt bật tín hiệu. **Không phải khuyến nghị đầu tư.**

Tab **Quyết định** ở panel phải hiển thị quyết định của Decision Engine
cho mã đang chọn, theo thứ tự: **quyết định → chi tiết điểm → Kế hoạch
giao dịch → tài khoản rủi ro → dữ liệu**.

### Quyết định nghĩa là gì

- **MUA / BÁN**: các điều kiện đang đồng thuận theo hướng đó.
- **CHỜ**: chưa đủ điều kiện để có thiết lập — điểm chưa đạt ngưỡng,
  đang chờ thêm dữ liệu, hoặc thiết lập đã bị chặn bởi một cổng kiểm tra.
- **Thiết lập Sớm (PRE)**: ứng viên xuất hiện trước khi nến đóng (tối đa
  60 giây) — **chưa phải lệnh**. Khi nến đóng, hệ thống tính lại bằng giá
  đóng: đủ điều kiện → **Đã xác nhận**; không đủ → **Đã hủy** kèm lý do
  (điểm giảm, dữ liệu lỗi, R:R không đạt, xung đột đa khung…).
- Hủy một thiết lập **không có nghĩa là bạn đã thua một lệnh** — nghĩa là
  thiết lập đó không còn đủ điều kiện.

### Điểm số

- Điểm là **mức độ đồng thuận của tín hiệu, không phải xác suất thắng**.
  Ví dụ: **81,2 là điểm phù hợp của các điều kiện mua — không phải
  81,2% thắng.** Điểm được chuẩn hóa trên các nhóm có dữ liệu (ở ví dụ
  này không có nhóm Volume), không phải trên thang 100 đầy đủ.
- Ngưỡng: điểm ≥ 75 và chênh lệch ≥ 15 mới thành ứng viên. Hệ thống giữ
  ứng viên khi điểm dao động quanh ngưỡng (xuống dưới 70 hoặc chênh lệch
  dưới 10 mới hủy).
- Nhóm Volume: vàng không có volume thật nên nhóm này **không khả dụng
  — không tính vào điểm**. Khi khung vào lệnh đang tăng, điểm BÁN bị
  chặn ở 60 (hệ thống không giao dịch ngược xu hướng mặc định).
- Chi tiết từng nhóm điểm chỉ hiện ở **gói Pro Full**; gói Free chỉ thấy
  điểm tổng + nhóm bị loại.

### Kế hoạch giao dịch (Trade Plan)

Khi có thiết lập, panel hiện **Vào lệnh / Cắt lỗ (SL) / Chốt lời (TP1,
TP2) / R:R / Khối lượng / Số tiền rủi ro** và thời gian hết hạn.

- SL = mức làm mất hiệu lực của thiết lập ∓ 0,5×ATR; không có mức đó thì
  dùng giá vào ∓ 1,5×ATR (ghi rõ "dự phòng theo ATR"). TP1 = kháng cự /
  hỗ trợ gần nhất; TP2 = giá vào ± 2×(TP1 − giá vào). R:R kiểm tra ở lúc
  **xác nhận** (ngưỡng 1,5); lúc báo sớm vẫn hiện R:R thật kể cả khi
  dưới 1,5.
- **Chưa có thông số hợp đồng đã xác nhận** → khối lượng và số tiền rủi
  ro hiện "—" (không bịa số). Bấm **Nhập thông số**, nhập theo broker
  của bạn và tick "Tôi đã đối chiếu với broker" để thấy khối lượng.
  Thông số mẫu có nhãn **"Mẫu — phải đối chiếu với broker"** và chưa
  được xác nhận cho tới khi bạn tick.
- Chi phí: spread không có dữ liệu thì **không cộng spread** (ghi rõ
  trong kế hoạch); phí giao dịch Paper mặc định 0 — đổi ở **Cài đặt →
  Rủi ro & Lệnh Paper → Phí mỗi vòng giao dịch Paper** (áp cho lệnh
  Paper lúc đóng lệnh; backtest quyết định dùng phí 0).

#### Trade Plan Overlay — đường và dấu chạm trên biểu đồ

Khi một kế hoạch được **xác nhận (CONFIRM)**, biểu đồ vẽ thêm các
đường và dấu của kế hoạch đang chạy (overlay chỉ vẽ kế hoạch đang
hoạt động, không vẽ lại lịch sử):

- **Đường đứt đoạn**: Entry (xanh dương), SL (đỏ), TP1/TP2/TP3 (tím —
  TP1 đậm nhất, TP3 nhạt nhất). TP3 = giá vào ± 3×(TP1 − giá vào).
  Nhãn trên đường ghi rõ mức giá, ví dụ "Entry 3650.00", "TP1 3670.00".
- **Nhãn MUA / BÁN** tại nến xác nhận: MUA (xanh lá) dưới nến, BÁN (đỏ)
  trên nến.
- **Dấu chạm mức** tại nến đóng đã chạm: ★TP1 / ★TP2 / ★TP3 (tím),
  SL (đỏ, không có ★). **Râu nến cũng tính là chạm** — chỉ cần giá cao
  nhất / thấp nhất của nến đóng vượt mức, không cần giá đóng vượt mức.
- **Hết hạn**: khi quá thời gian hết hạn của kế hoạch mà các mức vẫn
  đang được theo dõi, đường Entry mờ đi (50%) và nhãn đổi thành
  "Entry (hết hạn vào lệnh)". Kế hoạch hết hạn không còn khả thi để
  vào lệnh, nhưng các mức vẫn được theo dõi tới khi chạm SL/TP3, bị
  hủy, hoặc có kế hoạch mới thay thế. Panel Quyết định vẫn ẩn kế hoạch
  sau khi hết hạn (panel nói về tính khả thi để vào lệnh; overlay nói
  về kết quả theo dõi).
- Overlay kết thúc (đường và dấu biến mất) khi: chạm SL, chạm TP3, bị
  hủy (CANCEL), hoặc có kế hoạch mới được xác nhận. Chạm TP1/TP2 thì
  overlay vẫn vẽ tiếp — chốt từng phần là quyết định của bạn, hệ thống
  không tự đóng.

#### Bảng tỷ lệ chạm mức (góc phải dưới biểu đồ)

Bảng **TỶ LỆ CHẠM MỨC** thống kê 100 kế hoạch đã xác nhận gần nhất
(trong 90 ngày) của mã và khung đang xem: TỔNG (số kế hoạch đã phân
định) + số kế hoạch đã chạm từng mức TP1/TP2/TP3/SL + % trên TỔNG, kèm
số đang chạy / đã hủy và ngày bắt đầu mẫu.

- **Tỷ lệ chạm KHÔNG phải tỷ lệ thắng.** Chạm TP1 ở 0,5R không có
  nghĩa là lệnh đó có lãi — bảng chỉ đếm số kế hoạch đã chạm từng mức,
  không hứa hẹn lợi nhuận và không hiện số tiền nào suy ra từ tỷ lệ.
- Kết quả của một kế hoạch chốt ở **lần chạm đầu tiên** (TP1 hoặc SL):
  chạm TP1 trước thì tính TP1 (sau đó chạm TP2/TP3 thì đếm thêm);
  chạm SL trước thì tính SL. Một nến chạm cả SL và TP thì tính SL.
  Kế hoạch bị hủy trước khi chạm gì thì không tính vào TỔNG, đếm vào
  "Đã hủy".
- Khi TỔNG chưa đủ 10 kế hoạch đã phân định, % hiện "—" kèm dòng
  "chưa đủ mẫu". Chưa có kế hoạch nào được xác nhận thì bảng hiện
  dòng chờ quyết định CONFIRM đầu tiên.
- Số liệu tính từ dữ liệu đã lưu trong máy, **không đổi khi bạn
  cuộn/zoom biểu đồ**. Kế hoạch từ trước khi có TP3 (không có TP3)
  vẫn được đếm vào TỔNG nhưng không bao giờ chạm TP3 — bảng ghi chú
  số kế hoạch này trong dòng mẫu.

### Đặt lệnh Paper từ Kế hoạch giao dịch

Khi thiết lập đã **Đã xác nhận**, panel hiện nút **"Đặt lệnh theo kế
hoạch (Paper)"**.

- Lệnh lấy đúng Entry/SL/TP1 của kế hoạch, chạy qua RiskGate và hộp xác
  nhận như lệnh từ cảnh báo (không bypass) — bạn vẫn phải bấm xác nhận
  trong hộp thoại. Lệnh ở chế độ Paper (giả lập).
- Nút chỉ hiện khi thiết lập đã xác nhận (kế hoạch ở trạng thái Sớm chưa
  đặt lệnh được — giá vào lúc đó là giá live, chưa phải giá đóng nến).
  Kế hoạch hết hạn (quá thời điểm đóng nến vào lệnh tiếp theo) thì nút
  bị khóa.
- Lệnh mang theo mã quyết định (decisionId) — mở **Nhật ký giao dịch**
  sẽ thấy lệnh đó có cột **Quyết định** và cột **Theo plan** (Có/Không
  — lệnh có khớp đúng Entry/SL/TP/khối lượng của kế hoạch không).

### Tài khoản rủi ro

- Chọn nguồn ở **Cài đặt → Rủi ro & Lệnh Paper → Tài khoản rủi ro**:
  **Paper Trading (giả lập)** (mặc định, vốn giả lập 10.000 USD) hoặc
  **Tự khai** (bạn nhập vốn + ghi lệnh thật vào Nhật ký) hoặc **Chưa
  chọn** (giới hạn lỗ ngày không được áp dụng). MT5 chỉ có ở v2.0.
- **Phí mỗi vòng giao dịch Paper** (USD/vòng, ≥ 0, mặc định 0) nhập ở
  khối Paper của cùng màn Cài đặt — trừ vào lãi/lỗ lúc đóng lệnh Paper;
  Nhật ký luôn ghi lãi/lỗ ròng sau phí (cột **Phí** hiện tổng chi phí
  spread + trượt giá + phí của từng lệnh).
- Giới hạn: rủi ro mỗi lệnh **0,5%** (Paper/beginner), lỗ ngày **2%**,
  tổng rủi ro mở **2%**, sụt giảm tối đa (drawdown) **10%** từ đỉnh vốn.
  Chạm giới hạn → không có thiết lập mới cho tới khi reset lúc 00:00
  giờ Việt Nam hoặc bạn đổi cấu hình.
- **Số liệu tự khai** nghĩa là GoldPulse chỉ biết những gì bạn tự ghi
  vào. Nếu bạn quên ghi một lệnh thật, giới hạn lỗ ngày và tổng rủi ro
  có thể tính thiếu — hãy ghi đủ lệnh trước khi tin vào các giới hạn này.
- Giới hạn rủi ro chỉ được **cưỡng chế ở gói Pro Full**; gói Free chỉ
  hiển thị, không chặn thiết lập. Đổi nguồn tài khoản sẽ reset bộ đếm
  trong ngày và ghi log.

### Nhật ký giao dịch (Journal)

Tab **Nhật ký** liệt kê các lệnh đã đóng, tách riêng Paper và Live
(không gộp). Mỗi dòng hiện phí (tổng chi phí spread + trượt giá + phí),
lệnh có theo đúng Kế hoạch không (**Theo plan** — Có/Không, trống với
lệnh tay/lệnh cũ), và quyết định gốc (**Quyết định** — trống với lệnh
tay/lệnh cảnh báo). File CSV xuất ra có đủ các cột này (`fees`,
`followed_plan`, `decision_id`).

### Dữ liệu cần để Decision chạy

- Khung vào lệnh cần **≥ 200 nến đóng**; các khung cao hơn (H1/H4/D1)
  cần **≥ 600 nến đóng** mỗi khung. Chưa đủ → panel hiện
  "CHƯA ĐỦ DỮ LIỆU — chưa đủ nến để tính điểm" kèm lý do (như CHỜ). Nến filler cuối tuần của vàng
  (thứ Sáu 22:00 UTC → Chủ nhật 22:00 UTC) được lọc trước khi tính.
- Tính toán chạy mỗi giây trên máy của bạn; không gửi dữ liệu đi đâu.

### Cảnh báo rủi ro (đầy đủ)

GoldPulse không tự đặt lệnh tiền thật. Điểm số là mức độ đồng thuận của tín hiệu, không phải xác suất thắng. Kế hoạch giao dịch (Entry/SL/TP, khối lượng, số tiền rủi ro) chỉ là tham khảo, đã tính chi phí ước tính — spread, phí, trượt giá — và spread có thể chưa có dữ liệu thật. Dữ liệu giá có thể lỗi, trễ hoặc thiếu; khi đó hệ thống chặn tín hiệu thay vì đoán. Số liệu bạn tự nhập (vốn, lệnh thật) chỉ chính xác khi bạn ghi đủ. Thông số hợp đồng mẫu phải đối chiếu với broker trước khi dùng để tính khối lượng. Giao dịch vàng và crypto có rủi ro cao, có thể mất toàn bộ số tiền đầu tư.

> Phạm vi dùng thử nội bộ (Founder + tester nêu tên) — chưa phát hành rộng. Disclaimer chưa được luật sư duyệt.

_GoldPulse Desktop v0.1.0 — Giai đoạn 6. Tài liệu thiết kế: xem file thiết
kế 20 trang của dự án. Mọi thắc mắc về key/tài khoản, xem lại mục 3 — không
gửi key cho bất kỳ ai._
