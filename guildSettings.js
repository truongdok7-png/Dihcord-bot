// ==========================================
// ⚙️ [TÍNH NĂNG MỚI] CẤU HÌNH RIÊNG CHO TỪNG SERVER
// Lưu trong guild_settings.json (key = guildId). Chỉnh bằng lệnh /setup, không cần sửa code.
// ==========================================
const fs = require("fs");
const path = require("path");
const config = require("./config.json");

const SETTINGS_FILE = path.join(__dirname, "guild_settings.json");

const DEFAULTS = {
    welcome: {
        enabled: false,
        channelId: null,
        mode: "ai",            // "ai" = Nino tự viết bằng AI | "custom" = dùng mẫu tin nhắn bên dưới
        message: "",           // mẫu tùy chỉnh: {user} {username} {server} {count}
    },
    greetings: {
        enabled: false,
        channelId: null,       // kênh dùng cho chào sáng/chúc ngủ ngon, /mn, /gn, /testgreet, thông báo admin
        morning: true,
        night: true,
        morningTime: "07:00",
        nightTime: "22:00",
        timezone: "Asia/Ho_Chi_Minh",
    },
    chat: {
        enabled: true,         // Nino trả lời khi được nhắc tên / tag
        channelIds: [],        // rỗng = mọi kênh; có ID = chỉ trả lời ở các kênh này
        randomInterrupt: true, // thỉnh thoảng tự xen vào cuộc trò chuyện
    },
    titleRoles: { enabled: true }, // tự tạo role Danh Hiệu VIP
    levels: {
        enabled: true,         // [TÍNH NĂNG MỚI] tính XP theo tin nhắn trong server này (level chung toàn bot)
        channelId: null,       // kênh gửi thông báo lên level (null = không thông báo, vẫn cộng XP)
    },
};

let cache = null;

function load() {
    if (cache) return cache;
    try {
        cache = JSON.parse(fs.readFileSync(SETTINGS_FILE, "utf8"));
    } catch {
        cache = {};
    }
    return cache;
}

function persist() {
    const tmp = SETTINGS_FILE + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(cache, null, 2));
    fs.renameSync(tmp, SETTINGS_FILE);
}

function merge(base, extra) {
    const out = {};
    for (const k of Object.keys(base)) {
        const b = base[k];
        const e = extra ? extra[k] : undefined;
        if (b && typeof b === "object" && !Array.isArray(b)) out[k] = merge(b, e);
        else out[k] = e === undefined ? (Array.isArray(b) ? [...b] : b) : e;
    }
    return out;
}

/** Lấy cấu hình đầy đủ của 1 server (field thiếu sẽ lấy mặc định). */
function getGuildSettings(guildId) {
    return merge(DEFAULTS, load()[guildId]);
}

/** Sửa cấu hình: updater nhận object đầy đủ, sửa trực tiếp rồi tự lưu. */
function updateGuildSettings(guildId, updater) {
    const data = load();
    const s = getGuildSettings(guildId);
    updater(s);
    data[guildId] = s;
    persist();
    return s;
}

function resetGuildSettings(guildId) {
    const data = load();
    delete data[guildId];
    persist();
}

function listConfiguredGuildIds() {
    return Object.keys(load());
}

/** Kiểm tra múi giờ IANA hợp lệ. */
function isValidTimezone(tz) {
    try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

/** Chuẩn hóa "7:5" / "07:00" -> "07:00"; sai định dạng -> null. */
function normalizeTime(str) {
    const m = /^\s*(\d{1,2})\s*[:hH]\s*(\d{1,2})\s*$/.exec(String(str));
    if (!m) return null;
    const h = Number(m[1]), mi = Number(m[2]);
    if (h > 23 || mi > 59) return null;
    return `${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;
}

// ==========================================
// 🔁 Chuyển ID cũ (config.json + nino.js) sang cấu hình server — chạy 1 lần khi bot ready.
// Chỉ áp dụng cho server chưa có cấu hình, nên không ghi đè gì của bạn sau này.
// ==========================================
const LEGACY_WELCOME_CHANNEL_ID = config.WELCOME_CHANNEL_ID || null; // tùy chọn, có thể bỏ trống

async function migrateLegacy(client) {
    const data = load();
    const legacy = [
        { id: config.ANNOUNCEMENT_CHANNEL_ID, apply: (s, ch) => { s.greetings.enabled = true; s.greetings.channelId = ch.id; } },
        { id: LEGACY_WELCOME_CHANNEL_ID, apply: (s, ch) => { s.welcome.enabled = true; s.welcome.channelId = ch.id; } },
    ];
    for (const item of legacy) {
        if (!item.id) continue;
        const ch = await client.channels.fetch(item.id).catch(() => null);
        if (!ch || !ch.guildId) continue;
        const gid = ch.guildId;
        const existing = data[gid] || {};
        // Đã có người chỉnh phần này bằng /setup rồi thì bỏ qua
        const section = item.id === LEGACY_WELCOME_CHANNEL_ID ? "welcome" : "greetings";
        if (existing[section] && existing[section].channelId) continue;
        updateGuildSettings(gid, (s) => item.apply(s, ch));
        console.log(`🔁 [SETTINGS] Đã chuyển cấu hình cũ (${section}) sang server ${gid}.`);
    }
}

/**
 * Tìm kênh thông báo của 1 server (hoặc kênh cũ trong config.json nếu không có guildId, ví dụ lệnh trong DM).
 * Trả về channel hoặc null.
 */
async function getAnnounceChannel(client, guildId) {
    if (guildId) {
        const id = getGuildSettings(guildId).greetings.channelId;
        return id ? client.channels.fetch(id).catch(() => null) : null;
    }
    return config.ANNOUNCEMENT_CHANNEL_ID
        ? client.channels.fetch(config.ANNOUNCEMENT_CHANNEL_ID).catch(() => null)
        : null;
}

module.exports = {
    DEFAULTS, getGuildSettings, updateGuildSettings, resetGuildSettings, listConfiguredGuildIds,
    isValidTimezone, normalizeTime, migrateLegacy, getAnnounceChannel,
};
