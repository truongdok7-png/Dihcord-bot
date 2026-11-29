// ============================================================
// 🖥️ API ĐIỀU KHIỂN NỘI BỘ CHO NINO BOT (không còn trang web)
// App Discord Presence (tab "Bot Nino") gọi API này qua 127.0.0.1 để gửi chào sáng / ngủ ngon / thông báo.
// Log của bot hiện trong tab "Log bot" của app (đọc từ stdout), không cần mở trình duyệt.
// ============================================================

const http = require("http");
const fs = require("fs");
const path = require("path");
const { loadDB } = require("./database");
const { sendServerGreeting } = require("./cron");

// Mảng lưu log trong bộ nhớ RAM (tối đa 500 dòng)
const MAX_LOG_LINES = 500;
const logBuffer = [];

// ✅ Ghi đè console.log / console.error để bắt log vào buffer
const originalLog = console.log.bind(console);
const originalError = console.error.bind(console);

function pushLog(level, ...args) {
    const timestamp = new Date().toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    const message = args.map(a => (typeof a === "object" ? JSON.stringify(a) : String(a))).join(" ");
    const entry = { time: timestamp, level, message };
    logBuffer.push(entry);
    if (logBuffer.length > MAX_LOG_LINES) logBuffer.shift();
}

console.log = (...args) => {
    originalLog(...args);
    pushLog("INFO", ...args);
};
console.error = (...args) => {
    originalError(...args);
    pushLog("ERROR", ...args);
};
console.warn = (...args) => {
    originalError(...args);
    pushLog("WARN", ...args);
};

// ============================================================
// 🌐 HTTP SERVER
// ============================================================
function startDashboard(client) {
    // [DASHBOARD WEB] Ghi nhận nguồn (DM / server+kênh) của các tin nhắn gửi cho bot để tab Hội thoại phân loại được
    client.on("messageCreate", (message) => {
        try {
            if (message.author.bot) return;
            const isDM = message.channel.isDMBased();
            const content = message.content || "";
            if (!isDM && !message.mentions.has(client.user) && !content.toLowerCase().includes("nino")) return; // giống điều kiện bot trả lời
            const src = isDM ? { t: "dm" } : { t: "guild", g: message.guild ? message.guild.name : "?", c: message.channel.name || "?" };
            const all = loadChatSources();
            const arr = all[message.author.id] || (all[message.author.id] = []);
            arr.push({ content, src, at: Date.now() });
            while (arr.length > 50) arr.shift();
            saveChatSourcesSoon();
        } catch (e) { /* bỏ qua, không ảnh hưởng bot */ }
    });

    const server = http.createServer(async (req, res) => {
        // [DASHBOARD WEB] Chỉ nhận request từ chính máy này (chặn trang web lạ / DNS-rebinding gọi API qua trình duyệt)
        const _origin = req.headers.origin;
        if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(req.headers.host || "") ||
            (_origin && !/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(_origin))) {
            res.writeHead(403);
            res.end("Forbidden");
            return;
        }

        const url = new URL(req.url, `http://${req.headers.host}`);

        // --- API: Lấy log ---
        if (req.method === "GET" && url.pathname === "/api/logs") {
            res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
            res.end(JSON.stringify(logBuffer.slice(-200)));
            return;
        }

        // --- API: Lấy thống kê tổng quan ---
        if (req.method === "GET" && url.pathname === "/api/stats") {
            try {
                const db = loadDB();
                const users = db.users || {};
                const userCount = Object.keys(users).length;
                const totalMoney = Object.values(users).reduce((s, u) => s + (u.money || 0), 0);
                const totalBank = Object.values(users).reduce((s, u) => s + (u.bank || 0), 0);
                const topUsers = Object.entries(users)
                    .map(([id, u]) => ({ id, points: u.points || 0, money: u.money || 0 }))
                    .sort((a, b) => b.points - a.points)
                    .slice(0, 5);

                const botOnline = client && client.isReady();
                const uptime = botOnline ? Math.floor(client.uptime / 1000) : 0;

                res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify({
                    botOnline,
                    uptime,
                    userCount,
                    totalMoney,
                    totalBank,
                    topUsers,
                    botTag: botOnline ? client.user.tag : "N/A",
                    guildCount: botOnline ? client.guilds.cache.size : 0,
                    channelCount: botOnline ? client.channels.cache.size : 0,
                    ping: botOnline ? client.ws.ping : -1,
                    logCount: logBuffer.length
                }));
            } catch (e) {
                res.writeHead(500);
                res.end(JSON.stringify({ error: e.message }));
            }
            return;
        }

        // --- API: Gửi lệnh /mn (Chào buổi sáng) ---
        if (req.method === "POST" && url.pathname === "/api/mn") {
            try {
                console.log("[DASHBOARD] 🌅 Đã kích hoạt lệnh /mn từ bảng điều khiển!");
                await sendServerGreeting(client, "chào buổi sáng mới thức dậy, giục giã mọi người tỉnh táo để đi làm/đi học, giữ nét đanh đá kêu kiệu Tsundere nhưng ẩn sâu bên trong là lời chúc một ngày mới tốt lành tràn ngập năng lượng.");
                res.writeHead(200, { "Content-Type": "application/json" });
                res.end(JSON.stringify({ success: true, message: "✅ Đã gửi lời chào buổi sáng!" }));
            } catch (e) {
                console.error("[DASHBOARD] Lỗi gửi /mn:", e.message);
                res.writeHead(500);
                res.end(JSON.stringify({ success: false, error: e.message }));
            }
            return;
        }

        // --- API: Gửi lệnh /gn (Chúc ngủ ngon) ---
        if (req.method === "POST" && url.pathname === "/api/gn") {
            try {
                console.log("[DASHBOARD] 🌙 Đã kích hoạt lệnh /gn từ bảng điều khiển!");
                await sendServerGreeting(client, "chúc cả server ngủ ngon khi đêm đã muộn, cằn nhằn bắt mọi người tắt máy điện thoại đi ngủ sớm đi kẻo hại sức khỏe, tỏ vẻ không quan tâm nhưng thực chất là đang lo lắng cho họ.");
                res.writeHead(200, { "Content-Type": "application/json" });
                res.end(JSON.stringify({ success: true, message: "✅ Đã gửi lời chúc ngủ ngon!" }));
            } catch (e) {
                console.error("[DASHBOARD] Lỗi gửi /gn:", e.message);
                res.writeHead(500);
                res.end(JSON.stringify({ success: false, error: e.message }));
            }
            return;
        }

        // --- API: Xóa log ---
        if (req.method === "POST" && url.pathname === "/api/clear-logs") {
            logBuffer.length = 0;
            console.log("[DASHBOARD] 🧹 Log đã được xóa sạch từ bảng điều khiển.");
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ success: true }));
            return;
        }

        // --- API: Gửi thông báo tùy chỉnh tới kênh ---
        if (req.method === "POST" && url.pathname === "/api/announce") {
            let body = "";
            req.on("data", chunk => body += chunk);
            req.on("end", async () => {
                try {
                    const { message } = JSON.parse(body);
                    if (!message || message.trim().length === 0) {
                        res.writeHead(400);
                        return res.end(JSON.stringify({ success: false, error: "Nội dung không được để trống!" }));
                    }
                    // [TÍNH NĂNG MỚI] Gửi tới kênh thông báo của mọi server đã cài bằng /setup (nếu chưa có thì dùng kênh cũ)
                    const { listConfiguredGuildIds, getAnnounceChannel } = require("./guildSettings");
                    const targets = [];
                    for (const gid of listConfiguredGuildIds()) { const c = await getAnnounceChannel(client, gid); if (c) targets.push(c); }
                    if (targets.length === 0) { const c = await getAnnounceChannel(client, null); if (c) targets.push(c); }
                    const channel = targets[0];
                    if (channel) {
                        for (const t of targets) await t.send(`📢 **[THÔNG BÁO TỪ ADMIN]**\n${message.trim()}`).catch(() => null);
                        console.log(`[DASHBOARD] 📢 Admin đã gửi thông báo: "${message.trim()}"`);
                        res.writeHead(200, { "Content-Type": "application/json" });
                        res.end(JSON.stringify({ success: true, message: "✅ Đã gửi thông báo vào kênh!" }));
                    } else {
                        res.writeHead(404);
                        res.end(JSON.stringify({ success: false, error: "Không tìm thấy kênh thông báo!" }));
                    }
                } catch (e) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ success: false, error: e.message }));
                }
            });
            return;
        }

        // --- API: Lấy danh sách người dùng ---
        if (req.method === "GET" && url.pathname === "/api/users") {
            try {
                const db = loadDB();
                const users = Object.entries(db.users || {}).map(([id, u]) => ({
                    id,
                    money: u.money || 0,
                    bank: u.bank || 0,
                    points: u.points || 0,
                    inv: (u.inv || []).length,
                    loanActive: u.loan?.status === "active",
                    banned: !!(u.disabled_until && u.disabled_until > Date.now())
                }));
                res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify(users));
            } catch (e) {
                res.writeHead(500);
                res.end(JSON.stringify({ error: e.message }));
            }
            return;
        }

        // --- API: [TÍNH NĂNG MỚI] Thống kê cân bằng kinh tế (Câu cá / Danh hiệu VIP) ---
        if (req.method === "GET" && url.pathname === "/api/economy") {
            try {
                const db = loadDB();
                const users = db.users || {};
                const economy = db.economy || { total_sink: 0, total_fishing_income: 0, total_fish_caught: 0 };

                const totalCirculating = Object.values(users).reduce((s, u) => s + (u.money || 0) + (u.bank || 0), 0);
                const titleOwnersCount = {};
                Object.values(users).forEach(u => {
                    (u.titles || []).forEach(t => { titleOwnersCount[t] = (titleOwnersCount[t] || 0) + 1; });
                });

                res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify({
                    totalCirculating,
                    totalSink: economy.total_sink || 0,
                    totalFishingIncome: economy.total_fishing_income || 0,
                    totalFishCaught: economy.total_fish_caught || 0,
                    titleOwnersCount,
                    netFlow: (economy.total_fishing_income || 0) - (economy.total_sink || 0)
                }));
            } catch (e) {
                res.writeHead(500);
                res.end(JSON.stringify({ error: e.message }));
            }
            return;
        }

        // --- API: [TÍNH NĂNG MỚI] Nhật ký giao dịch + Cảnh báo bất thường (Quản trị & An toàn) ---
        if (req.method === "GET" && url.pathname === "/api/transactions") {
            try {
                const db = loadDB();
                const log = (db.transactionLog || []).slice(-50).reverse();
                const flaggedCount = (db.transactionLog || []).filter(t => t.flagged).length;

                res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify({ log, flaggedCount }));
            } catch (e) {
                res.writeHead(500);
                res.end(JSON.stringify({ error: e.message }));
            }
            return;
        }

        // --- API: [TÍNH NĂNG MỚI] Lấy danh sách kênh text để Admin chọn gửi tin nhắn trên Dashboard ---
        if (req.method === "GET" && url.pathname === "/api/channels") {
            try {
                if (!client || !client.isReady()) {
                    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
                    return res.end(JSON.stringify([]));
                }
                const channels = [];
                client.guilds.cache.forEach(guild => {
                    guild.channels.cache.forEach(ch => {
                        // Chỉ lấy kênh dạng text (0 = GuildText, 5 = GuildAnnouncement) mà bot xem được
                        if ((ch.type === 0 || ch.type === 5) && ch.viewable) {
                            channels.push({ id: ch.id, name: ch.name, guildName: guild.name });
                        }
                    });
                });
                res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify(channels));
            } catch (e) {
                res.writeHead(500);
                res.end(JSON.stringify({ error: e.message }));
            }
            return;
        }

        // --- API: [TÍNH NĂNG MỚI] Gửi tin nhắn tới kênh do Admin tự chọn trên Dashboard ---
        if (req.method === "POST" && url.pathname === "/api/send-channel-message") {
            let body = "";
            req.on("data", chunk => body += chunk);
            req.on("end", async () => {
                try {
                    const { channelId, message } = JSON.parse(body);
                    if (!channelId) {
                        res.writeHead(400);
                        return res.end(JSON.stringify({ success: false, error: "Vui lòng chọn kênh muốn gửi!" }));
                    }
                    if (!message || message.trim().length === 0) {
                        res.writeHead(400);
                        return res.end(JSON.stringify({ success: false, error: "Nội dung không được để trống!" }));
                    }
                    const channel = await client.channels.fetch(channelId).catch(() => null);
                    if (!channel) {
                        res.writeHead(404);
                        return res.end(JSON.stringify({ success: false, error: "Không tìm thấy kênh đã chọn!" }));
                    }
                    await channel.send(message.trim());
                    console.log(`[DASHBOARD] 💬 Admin đã gửi tin nhắn tới kênh #${channel.name}: "${message.trim()}"`);
                    res.writeHead(200, { "Content-Type": "application/json" });
                    res.end(JSON.stringify({ success: true, message: `✅ Đã gửi tin nhắn vào #${channel.name}!` }));
                } catch (e) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ success: false, error: e.message }));
                }
            });
            return;
        }

        // --- [DASHBOARD WEB] Trang giao diện dashboard (dashboard.html cạnh file này) ---
        if (req.method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
            try {
                const html = fs.readFileSync(path.join(__dirname, "dashboard.html"), "utf8");
                res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
                res.end(html);
            } catch (e) {
                res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
                res.end("Không đọc được dashboard.html: " + e.message);
            }
            return;
        }

        // --- [DASHBOARD WEB] Danh sách TẤT CẢ server + kênh text (kèm quyền gửi tin của bot) + cài đặt chào sáng/tối ---
        if (req.method === "GET" && url.pathname === "/api/guilds") {
            try {
                if (!client || !client.isReady()) {
                    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
                    return res.end(JSON.stringify([]));
                }
                const { getGuildSettings } = require("./guildSettings");
                const out = [];
                for (const guild of client.guilds.cache.values()) {
                    const me = guild.members.me;
                    const channels = [];
                    guild.channels.cache.forEach(ch => {
                        if (ch.type !== 0 && ch.type !== 5) return; // text + announcement
                        const p = me ? ch.permissionsFor(me) : null;
                        channels.push({
                            id: ch.id,
                            name: ch.name,
                            category: ch.parent ? ch.parent.name : "",
                            pos: ch.rawPosition || 0,
                            canSend: !!(p && p.has("ViewChannel") && p.has("SendMessages"))
                        });
                    });
                    channels.sort((x, y) => x.category.localeCompare(y.category) || x.pos - y.pos);
                    const g = getGuildSettings(guild.id).greetings;
                    out.push({
                        id: guild.id,
                        name: guild.name,
                        memberCount: guild.memberCount,
                        icon: guild.iconURL({ size: 64 }),
                        greetings: { enabled: g.enabled, channelId: g.channelId, morning: g.morning, night: g.night, morningTime: g.morningTime, nightTime: g.nightTime, timezone: g.timezone },
                        channels
                    });
                }
                res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify(out));
            } catch (e) {
                res.writeHead(500);
                res.end(JSON.stringify({ error: e.message }));
            }
            return;
        }

        // --- [DASHBOARD WEB] Gửi tin nhắn qua bot tới 1 kênh của 1 server bất kỳ ---
        if (req.method === "POST" && url.pathname === "/api/send") {
            readJsonBody(req).then(async (body) => {
                try {
                    const { guildId, channelId, message, mentionEveryone } = body;
                    const text = String(message || "").trim();
                    if (!guildId || !channelId) {
                        res.writeHead(400);
                        return res.end(JSON.stringify({ success: false, error: "Hãy chọn server và kênh!" }));
                    }
                    if (!text) {
                        res.writeHead(400);
                        return res.end(JSON.stringify({ success: false, error: "Nội dung không được để trống!" }));
                    }
                    if (text.length > 2000) {
                        res.writeHead(400);
                        return res.end(JSON.stringify({ success: false, error: "Tin nhắn dài quá 2000 ký tự (giới hạn của Discord)!" }));
                    }
                    const guild = client.guilds.cache.get(String(guildId));
                    const channel = guild ? await guild.channels.fetch(String(channelId)).catch(() => null) : null;
                    if (!guild || !channel || !channel.isTextBased() || channel.guildId !== guild.id) {
                        res.writeHead(404);
                        return res.end(JSON.stringify({ success: false, error: "Không tìm thấy kênh trong server đã chọn!" }));
                    }
                    await channel.send({
                        content: text,
                        allowedMentions: { parse: mentionEveryone ? ["users", "roles", "everyone"] : ["users", "roles"] }
                    });
                    console.log(`[DASHBOARD] 💬 Đã gửi tin nhắn tới ${guild.name} · #${channel.name}: "${text.slice(0, 200)}"`);
                    res.writeHead(200, { "Content-Type": "application/json" });
                    res.end(JSON.stringify({ success: true, message: `✅ Đã gửi vào ${guild.name} · #${channel.name}!` }));
                } catch (e) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ success: false, error: e.message }));
                }
            }).catch(() => {
                res.writeHead(400);
                res.end(JSON.stringify({ success: false, error: "Dữ liệu gửi lên không hợp lệ!" }));
            });
            return;
        }

        // --- [DASHBOARD WEB] Gửi chào sáng / chúc ngủ ngon cho ĐÚNG 1 server (khác /api/mn, /api/gn là gửi tất cả) ---
        if (req.method === "POST" && url.pathname === "/api/greet") {
            readJsonBody(req).then(async (body) => {
                try {
                    const { kind, guildId } = body;
                    const { MORNING_THEME, NIGHT_THEME } = require("./cron");
                    if (!guildId || !client.guilds.cache.has(String(guildId))) {
                        res.writeHead(404);
                        return res.end(JSON.stringify({ success: false, error: "Không tìm thấy server!" }));
                    }
                    const theme = kind === "night" ? NIGHT_THEME : MORNING_THEME;
                    console.log(`[DASHBOARD] ${kind === "night" ? "🌙" : "🌅"} Gửi ${kind === "night" ? "chúc ngủ ngon" : "chào buổi sáng"} cho server ${guildId}`);
                    const ok = await sendServerGreeting(client, theme, String(guildId));
                    if (ok) {
                        res.writeHead(200, { "Content-Type": "application/json" });
                        res.end(JSON.stringify({ success: true, message: "✅ Đã gửi lời chào vào server!" }));
                    } else {
                        res.writeHead(400);
                        res.end(JSON.stringify({ success: false, error: "Server này chưa cài kênh chào (dùng /setup) hoặc bot không gửi được." }));
                    }
                } catch (e) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ success: false, error: e.message }));
                }
            }).catch(() => {
                res.writeHead(400);
                res.end(JSON.stringify({ success: false, error: "Dữ liệu gửi lên không hợp lệ!" }));
            });
            return;
        }

        // --- [DASHBOARD WEB] Đổi ID người dùng -> tên hiển thị (để bảng người chơi dễ đọc) ---
        if (req.method === "POST" && url.pathname === "/api/user-names") {
            readJsonBody(req).then(async (body) => {
                const ids = (Array.isArray(body.ids) ? body.ids : []).map(String).slice(0, 100);
                const names = {};
                await Promise.all(ids.map(async (id) => {
                    const u = client && client.isReady() ? await client.users.fetch(id).catch(() => null) : null;
                    if (u) names[id] = u.globalName || u.username;
                }));
                res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify(names));
            }).catch(() => {
                res.writeHead(400);
                res.end(JSON.stringify({}));
            });
            return;
        }

        // --- [DASHBOARD WEB] Nhắn tin riêng (DM) cho 1 người dùng qua bot ---
        if (req.method === "POST" && url.pathname === "/api/dm") {
            readJsonBody(req).then(async (body) => {
                try {
                    const id = String(body.userId || "").trim();
                    const text = String(body.message || "").trim();
                    if (!/^\d{15,25}$/.test(id)) {
                        res.writeHead(400);
                        return res.end(JSON.stringify({ success: false, error: "ID người dùng không hợp lệ (chỉ gồm chữ số)!" }));
                    }
                    if (!text) {
                        res.writeHead(400);
                        return res.end(JSON.stringify({ success: false, error: "Nội dung không được để trống!" }));
                    }
                    if (text.length > 2000) {
                        res.writeHead(400);
                        return res.end(JSON.stringify({ success: false, error: "Tin nhắn dài quá 2000 ký tự (giới hạn của Discord)!" }));
                    }
                    const user = await client.users.fetch(id).catch(() => null);
                    if (!user) {
                        res.writeHead(404);
                        return res.end(JSON.stringify({ success: false, error: "Không tìm thấy người dùng này trên Discord!" }));
                    }
                    if (user.bot) {
                        res.writeHead(400);
                        return res.end(JSON.stringify({ success: false, error: "Không thể DM cho bot khác!" }));
                    }
                    try {
                        await user.send({ content: text, allowedMentions: { parse: ["users"] } });
                    } catch (e) {
                        res.writeHead(400);
                        const msg = e.code === 50007
                            ? "Người này đã tắt DM từ thành viên server / đã chặn bot, hoặc không chung server nào với bot."
                            : e.message;
                        return res.end(JSON.stringify({ success: false, error: msg }));
                    }
                    console.log(`[DASHBOARD] ✉️ Đã DM cho ${user.username} (${id}): "${text.slice(0, 200)}"`);
                    res.writeHead(200, { "Content-Type": "application/json" });
                    res.end(JSON.stringify({ success: true, message: `✅ Đã gửi DM cho ${user.globalName || user.username}!` }));
                } catch (e) {
                    res.writeHead(500);
                    res.end(JSON.stringify({ success: false, error: e.message }));
                }
            }).catch(() => {
                res.writeHead(400);
                res.end(JSON.stringify({ success: false, error: "Dữ liệu gửi lên không hợp lệ!" }));
            });
            return;
        }

        // --- [DASHBOARD WEB] Danh sách người đã trò chuyện với bot (đọc từ chat_memory, không cần bot online) ---
        if (req.method === "GET" && url.pathname === "/api/chats") {
            try {
                const { MEMORY_DIR } = require("./database");
                const list = [];
                if (fs.existsSync(MEMORY_DIR)) {
                    for (const f of fs.readdirSync(MEMORY_DIR)) {
                        const m = /^(\d{5,25})\.json$/.exec(f);
                        if (!m) continue;
                        const full = path.join(MEMORY_DIR, f);
                        let msgs = [];
                        try { msgs = JSON.parse(fs.readFileSync(full, "utf8")); } catch { continue; }
                        if (!Array.isArray(msgs) || msgs.length === 0) continue;
                        const last = msgs[msgs.length - 1];
                        const ann = annotateSources(m[1], msgs);
                        list.push({
                            id: m[1], count: msgs.length, updatedAt: fs.statSync(full).mtimeMs, preview: String(last.content || "").slice(0, 80), lastRole: last.role,
                            hasDm: ann.some(x => x.src && x.src.t === "dm"), hasGuild: ann.some(x => x.src && x.src.t === "guild"),
                            lastSrc: ann[ann.length - 1].src
                        });
                    }
                }
                list.sort((a, b) => b.updatedAt - a.updatedAt);
                res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify(list));
            } catch (e) {
                res.writeHead(500);
                res.end(JSON.stringify({ error: e.message }));
            }
            return;
        }

        // --- [DASHBOARD WEB] Xem cuộc trò chuyện của 1 người với bot: /api/chat?id=<userId> ---
        if (req.method === "GET" && url.pathname === "/api/chat") {
            try {
                const id = url.searchParams.get("id") || "";
                if (!/^\d{5,25}$/.test(id)) { // chặn ký tự lạ -> không thể đọc file ngoài thư mục chat_memory
                    res.writeHead(400);
                    return res.end(JSON.stringify({ error: "ID không hợp lệ" }));
                }
                const { loadUserMemory } = require("./database");
                const messages = annotateSources(id, loadUserMemory(id));
                res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
                res.end(JSON.stringify({ id, messages }));
            } catch (e) {
                res.writeHead(500);
                res.end(JSON.stringify({ error: e.message }));
            }
            return;
        }

        res.writeHead(404);
        res.end("Not Found");
    });

    const PORT = Number(process.env.NINO_API_PORT) || 3000;
    // Cổng bận (vd: bot cũ còn chạy) thì chỉ báo lỗi, không làm sập bot
    server.on("error", (err) => {
        console.error(`[DASHBOARD] Không mở được API nội bộ ở cổng ${PORT}: ${err.message} (tab Bot Nino sẽ không gửi lệnh được; bot vẫn chạy bình thường)`);
    });
    server.listen(PORT, "127.0.0.1", () => {
        console.log(`🖥️  [DASHBOARD] API điều khiển nội bộ đang chạy ở cổng ${PORT}`);
    });

    return server;
}

// [DASHBOARD WEB] Đọc body JSON (giới hạn 100KB)
function readJsonBody(req) {
    return new Promise((resolve, reject) => {
        let data = "";
        req.on("data", chunk => {
            data += chunk;
            if (data.length > 100000) { reject(new Error("too large")); req.destroy(); }
        });
        req.on("end", () => { try { resolve(JSON.parse(data || "{}")); } catch (e) { reject(e); } });
        req.on("error", reject);
    });
}

// [DASHBOARD WEB] Nhật ký nguồn tin nhắn (chat_sources.json) + gắn nguồn cho từng tin trong chat_memory
let _chatSources = null, _chatSourcesTimer = null;
const CHAT_SOURCES_FILE = path.join(__dirname, "chat_sources.json");
function loadChatSources() {
    if (_chatSources) return _chatSources;
    try { _chatSources = JSON.parse(fs.readFileSync(CHAT_SOURCES_FILE, "utf8")) || {}; } catch { _chatSources = {}; }
    return _chatSources;
}
function saveChatSourcesSoon() {
    if (_chatSourcesTimer) return;
    _chatSourcesTimer = setTimeout(() => {
        _chatSourcesTimer = null;
        try { fs.writeFileSync(CHAT_SOURCES_FILE, JSON.stringify(_chatSources)); } catch (e) { console.error("[DASHBOARD] Không lưu được chat_sources.json:", e.message); }
    }, 2000);
}
// Ghép từng tin "user" trong chat_memory với nguồn đã ghi theo nội dung (theo thứ tự thời gian); tin của Nino thừa hưởng nguồn tin trước nó.
// Tin cũ từ trước khi bật tính năng này sẽ có src = null (không rõ nguồn).
function annotateSources(uid, msgs) {
    const srcs = loadChatSources()[uid] || [];
    let j = 0, cur = null;
    return msgs.map(m => {
        const content = String(m.content || "");
        if (m.role === "user") {
            cur = null;
            for (let k = j; k < srcs.length; k++) {
                if (srcs[k].content === content) { cur = srcs[k].src; j = k + 1; break; }
            }
        }
        return { role: m.role, content, src: cur };
    });
}

module.exports = { startDashboard };
