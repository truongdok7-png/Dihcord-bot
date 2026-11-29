# 🌸 Nino Bot

Bot Discord nhập vai **Nakano Nino** (tsundere, xưng "tớ" – gọi "cậu"), viết bằng Node.js + [discord.js v14](https://discord.js.org/), dùng AI của [Groq](https://groq.com/) để trò chuyện. Ngoài chat, bot còn có hệ thống kinh tế/RPG, level, casino mini-game, nhạc Lofi 24/7 trong voice và một dashboard điều khiển chạy cục bộ.

## ✨ Tính năng

- **Chat nhập vai bằng AI**: Nino nhớ lịch sử trò chuyện riêng từng người (lưu trong `chat_memory/`). Tính cách được định nghĩa trong `lore.txt`, bạn có thể sửa để đổi nhân vật.
- **Kinh tế & thiện cảm (đơn vị Yên)**: `/work`, `/daily`, `/cauca` (câu cá), `/khampha` (thám hiểm, AI tự sáng tạo đồ hiếm), `/shop`, `/inv`, `/gift`, `/date`, `/affection`, `/profile`, `/top`.
- **Ngân hàng & giao dịch**: `/bank`, `/transfer`, `/give`, chợ đồ hiếm `/market` (sell / list / cancel), vay nóng & `/baohiem` trong `/taixiu`.
- **Danh hiệu & màu tên**: `/danhhieu` (mỗi danh hiệu tự tạo thành role trong server), `/doimau`.
- **Level theo tin nhắn + Casino VND**: `/leaderboard`, `/vnd`, `/slot`, `/xocdia`, `/baucua`, `/blackjack` (cược tối thiểu 500 VND, có thể cày VND bằng cách chat).
- **Treo voice 24/7**: `/treovoice bat|tat` – bot vào kênh voice bạn đang đứng và phát Lofi (SomaFM, laut.fm, StreamAfrica), tự vào lại sau khi khởi động lại.
- **Chào sáng / chúc ngủ ngon tự động** theo múi giờ từng server (`/mn`, `/gn`, `/testgreet` để gọi tay).
- **Tin nhắn chào mừng thành viên mới** (tùy chỉnh nội dung bằng `{user}`).
- **`/setup`**: bảng cài đặt theo từng server (cần quyền *Manage Server*) cho welcome, chào sáng/tối, kênh chat AI, level, danh hiệu.
- **Dashboard cục bộ** (`http://127.0.0.1:3000`): xem log, thống kê, người dùng, kinh tế, giao dịch; gửi tin/DM/thông báo; xem lịch sử chat. Chỉ nhận request từ `localhost`.

## 📋 Yêu cầu

- Node.js **18 trở lên** (khuyến nghị 20+)
- Một ứng dụng bot trên [Discord Developer Portal](https://discord.com/developers/applications)
- API key của [Groq](https://console.groq.com/keys)

## 🚀 Cài đặt

### 1. Tạo bot Discord

1. Vào Developer Portal → **New Application** → tab **Bot** → **Reset Token** để lấy `TOKEN`.
2. Ở tab **Bot**, bật các **Privileged Gateway Intents**:
   - `MESSAGE CONTENT INTENT`
   - `SERVER MEMBERS INTENT`
3. Copy **Application ID** (tab *General Information*) làm `CLIENT_ID`.
4. Mời bot vào server qua *OAuth2 → URL Generator*: scope `bot` + `applications.commands`. Nên cấp quyền: *Send Messages, Embed Links, Attach Files, Manage Roles, Connect, Speak*.

### 2. Cài thư viện

```bash
git clone <url-repo-của-bạn>
cd <thư-mục-repo>
npm install
```

### 3. Tạo file cấu hình

```bash
cp config.example.json config.json
```

Mở `config.json` và điền:

| Khóa | Bắt buộc | Mô tả |
|------|:--------:|-------|
| `TOKEN` | ✅ | Token của bot Discord |
| `CLIENT_ID` | ✅ | Application ID, dùng để đăng ký slash command |
| `GROQ_API_KEY` | ✅ | API key Groq |
| `MODEL` | ✅ | Tên model trên Groq (xem danh sách model tại console Groq) |
| `ANNOUNCEMENT_CHANNEL_ID` | ❌ | Kênh dùng làm mặc định cho thông báo/chào sáng (có thể cấu hình sau bằng `/setup`) |
| `WELCOME_CHANNEL_ID` | ❌ | Kênh chào mừng mặc định (có thể cấu hình sau bằng `/setup`) |

> ⚠️ `config.json` đã nằm trong `.gitignore`. **Đừng bao giờ commit token/API key lên GitHub.**

### 4. Chạy bot

```bash
npm start
```

Lần đầu chạy, bot tự đăng ký slash command và tự tạo các file dữ liệu (`game_data.json`, `levels_data.json`, `guild_settings.json`, thư mục `chat_memory/`...). Sau đó vào server gõ `/help` để xem danh sách lệnh, và `/setup` để cấu hình kênh.

Có thể đổi cổng dashboard bằng biến môi trường `NINO_API_PORT` (mặc định `3000`):

```bash
NINO_API_PORT=4000 npm start
```

## 🗂️ Cấu trúc dự án

| File | Vai trò |
|------|---------|
| `nino.js` | Điểm khởi chạy: tạo client, đăng ký lệnh, xử lý sự kiện |
| `commands.js` | Khai báo slash command |
| `interaction.js` | Xử lý các lệnh kinh tế/RPG, `/help`, tương tác nút bấm |
| `ai.js` | Gọi Groq để chat, đọc `lore.txt` |
| `lore.txt` | Prompt tính cách nhân vật |
| `database.js` | Lưu dữ liệu game và bộ nhớ chat từng người |
| `levels.js` | Hệ thống XP/level, `/leaderboard`, `/vnd` |
| `casino.js`, `casinoImages.js` | Mini-game casino và hình ảnh |
| `voice247.js` | Treo voice Lofi 24/7 |
| `setup.js`, `guildSettings.js` | `/setup` và cấu hình theo server |
| `cron.js` | Chào sáng/tối tự động |
| `dashboard.js`, `dashboard.html` | API và giao diện dashboard cục bộ |

## 🔒 Bảo mật & dữ liệu

- Các file `game_data.json`, `levels_data.json`, `guild_settings.json`, `voice_247.json`, `chat_sources.json` và `chat_memory/` chứa ID người dùng, số dư và nội dung chat, đã được `.gitignore`, hãy giữ như vậy nếu bạn public repo.
- Dashboard chỉ lắng nghe ở `127.0.0.1` và từ chối request có `Host`/`Origin` không phải localhost. Đừng mở cổng này ra internet.
- Nếu lỡ lộ token: vào Developer Portal bấm **Reset Token**; với Groq, xóa key cũ và tạo key mới.

## 📝 Ghi chú

- Dự án gốc được thiết kế để chạy cùng app *Discord Presence* (tab "Bot Nino" gọi API dashboard), nhưng bot vẫn chạy độc lập bình thường bằng `npm start`.
- Dùng đơn vị tiền tệ giả lập (Yên / VND trong game), không liên quan đến tiền thật.
- Nhân vật Nakano Nino thuộc bản quyền của chủ sở hữu gốc (*Gotoubun no Hanayome*); dự án này là fan project phi thương mại.
