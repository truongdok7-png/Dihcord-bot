const fs = require("fs");
const config = require("./config.json");
const { groq } = require("./ai");
const { getGuildSettings, isValidTimezone, listConfiguredGuildIds, getAnnounceChannel } = require("./guildSettings");

// ====== [TÍNH NĂNG MỚI] Chủ đề lời chào (dùng chung cho tự động, /testgreet, nút thử trong /setup) ======
const MORNING_THEME = "chào buổi sáng mới thức dậy, giục giã mọi người tỉnh táo để đi làm/đi học, giữ nét đanh đá kêu kiệu Tsundere nhưng ẩn sâu bên trong là lời chúc một ngày mới tốt lành tràn ngập năng lượng.";
const NIGHT_THEME = "chúc cả server ngủ ngon khi đêm đã muộn, cằn nhằn bắt mọi người tắt máy điện thoại đi ngủ sớm đi kẻo hại sức khỏe, tỏ vẻ không quan tâm nhưng thực chất là đang lo lắng cho họ.";

// Lấy ngày (YYYY-MM-DD) và giờ (HH:MM) hiện tại theo múi giờ của server
function nowInTimezone(timeZone) {
    const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
    }).formatToParts(new Date());
    const get = (t) => parts.find(p => p.type === t).value;
    return { date: `${get('year')}-${get('month')}-${get('day')}`, hm: `${get('hour')}:${get('minute')}` };
}

// [TÍNH NĂNG MỚI] Mỗi server tự có giờ/kênh/bật-tắt riêng (chỉnh bằng /setup), không còn giờ & kênh cố định.
function startAutomatedGreetings(client) {
    const lastSent = new Map(); // "guildId:morning" -> ngày đã gửi, tránh gửi trùng

    setInterval(() => {
        for (const guild of client.guilds.cache.values()) {
            const g = getGuildSettings(guild.id).greetings;
            if (!g.enabled || !g.channelId || !isValidTimezone(g.timezone)) continue;
            const { date, hm } = nowInTimezone(g.timezone);

            for (const [kind, on, time, theme] of [
                ['morning', g.morning, g.morningTime, MORNING_THEME],
                ['night', g.night, g.nightTime, NIGHT_THEME],
            ]) {
                const key = `${guild.id}:${kind}`;
                if (on && hm === time && lastSent.get(key) !== date) {
                    lastSent.set(key, date);
                    sendServerGreeting(client, theme, guild.id).catch(e => console.error("[GREETING]", e));
                }
            }
        }
    }, 30000);
}

// Gửi lời chào AI. guildId có giá trị → gửi vào kênh của server đó.
// Không có guildId (dashboard / lệnh DM) → gửi vào mọi server đã cài kênh; nếu chưa server nào cài thì dùng kênh cũ trong config.json.
// Trả về true nếu gửi được ít nhất 1 kênh.
async function sendServerGreeting(client, themeContext, guildId) {
    let channels = [];
    if (guildId) {
        const ch = await getAnnounceChannel(client, guildId);
        if (ch) channels.push(ch);
    } else {
        for (const gid of listConfiguredGuildIds()) {
            const ch = await getAnnounceChannel(client, gid);
            if (ch) channels.push(ch);
        }
        if (channels.length === 0) {
            const legacy = await getAnnounceChannel(client, null);
            if (legacy) channels.push(legacy);
        }
    }
    if (channels.length === 0) {
        console.log(`[HỆ THỐNG GREETING] Chưa có kênh thông báo nào được cài (dùng /setup).`);
        return false;
    }

    const lore = fs.existsSync("./lore.txt") ? fs.readFileSync("./lore.txt", "utf8") : "Bạn là Nakano Nino.";
    const systemPrompt = `${lore}\n\nNhiệm vụ: Hãy viết một lời thông báo gửi đến toàn thể thành viên trong server Discord. Ngữ cảnh: ${themeContext}\n Quy tắc: Không kèm bất kỳ ký hiệu điểm số hệ thống, không chứa code, viết tự nhiên, đậm chất Tsundere của Nino.`;

    try {
        const response = await groq.chat.completions.create({
            model: config.MODEL,
            messages: [{ role: "system", content: systemPrompt }, { role: "user", content: "Hãy phát biểu lời chào/chúc của bạn tới mọi người." }],
            temperature: 0.85
        });
        const greetingText = response.choices[0].message.content.trim();
        let sent = 0;
        for (const channel of channels) {
            try { await channel.send(greetingText); sent++; } catch (e) { console.error(`[GREETING] Không gửi được vào kênh ${channel.id}: ${e.message}`); }
        }
        return sent > 0;
    } catch (err) {
        console.error("Lỗi khi tạo lời chào tự động từ Groq AI:", err);
        return false;
    }
}

module.exports = { startAutomatedGreetings, sendServerGreeting, MORNING_THEME, NIGHT_THEME };