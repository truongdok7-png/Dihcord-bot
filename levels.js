// ==========================================
// 📈 [TÍNH NĂNG MỚI] HỆ THỐNG LEVEL THEO TIN NHẮN + VÍ VND (dùng cho casino) + /leaderboard + /vnd
// - Level tính CHUNG toàn bot (không tách theo server), lưu ở levels_data.json (file riêng, không đụng game_data.json).
// - Mỗi tin nhắn trong server: +10 XP, cooldown 30 giây / người.
// - Lên level: thưởng VND. VND là tiền tệ RIÊNG của casino, hoàn toàn tách khỏi Yên (tài xỉu, bank, shop...).
// - Kênh thông báo lên level cài riêng cho từng server bằng /setup → mục "Level".
// ==========================================
const fs = require("fs");
const path = require("path");
const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require("discord.js");
const { getGuildSettings } = require("./guildSettings");

// ====== Cấu hình (chỉnh số ở đây) ======
const XP_PER_MESSAGE = 10;          // XP mỗi tin nhắn hợp lệ
const XP_COOLDOWN_MS = 30000;       // 30 giây giữa 2 lần được cộng XP
const START_VND = 10000;            // VND khởi đầu khi mới có hồ sơ (để thử game, hết thì cày level)
const levelReward = (lvl) => 5000 + lvl * 1000; // thưởng VND khi đạt level `lvl`
const PAGE_SIZE = 10;
const COLOR = 0x5865f2;

const FILE = path.join(__dirname, "levels_data.json");

// ---------- Lưu trữ ----------
let data = null;
let timer = null;

function load() {
    if (data) return data;
    try { data = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch { data = {}; }
    if (!data.users) data.users = {};
    return data;
}
function flush() {
    if (!data) return;
    const tmp = FILE + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(data));
    fs.renameSync(tmp, FILE);
}
/** save(true) = ghi ngay (dùng khi đổi tiền); save() = gom lại ghi sau 1.5s (dùng khi cộng XP) */
function save(now = false) {
    if (now) { if (timer) { clearTimeout(timer); timer = null; } flush(); return; }
    if (timer) return;
    timer = setTimeout(() => { timer = null; try { flush(); } catch (e) { console.error("[LEVELS] Lỗi lưu:", e.message); } }, 1500);
}
process.on("exit", () => { try { flush(); } catch { /* bỏ qua */ } });

function getUser(id) {
    const d = load();
    if (!d.users[id]) d.users[id] = { xp: 0, msgs: 0, lastXp: 0, vnd: START_VND, bj: null };
    return d.users[id];
}

// ---------- Công thức level ----------
// XP cần để đi từ level n lên n+1 (kiểu MEE6): 5n² + 50n + 100
const xpToNext = (lvl) => 5 * lvl * lvl + 50 * lvl + 100;
function levelInfo(totalXp) {
    let level = 0, rest = totalXp;
    while (rest >= xpToNext(level)) { rest -= xpToNext(level); level++; }
    return { level, into: rest, need: xpToNext(level) };
}
function bar(into, need, len = 10) {
    const f = Math.max(0, Math.min(len, Math.floor((into / need) * len)));
    return "▰".repeat(f) + "▱".repeat(len - f);
}
const fmt = (n) => Math.floor(n).toLocaleString("vi-VN");

// ---------- Cộng XP khi nhắn tin ----------
async function awardMessageXp(message) {
    if (!message.guild || message.author.bot) return;
    const cfg = getGuildSettings(message.guildId).levels;
    if (!cfg.enabled) return;

    const u = getUser(message.author.id);
    const now = Date.now();
    if (now - u.lastXp < XP_COOLDOWN_MS) return;

    const before = levelInfo(u.xp).level;
    u.xp += XP_PER_MESSAGE;
    u.msgs = (u.msgs || 0) + 1;
    u.lastXp = now;
    const after = levelInfo(u.xp);

    if (after.level <= before) { save(); return; }

    let reward = 0;
    for (let l = before + 1; l <= after.level; l++) reward += levelReward(l);
    u.vnd += reward;
    save(true);

    if (!cfg.channelId) return; // chưa chọn kênh thì chỉ cộng thầm lặng
    const ch = await message.guild.channels.fetch(cfg.channelId).catch(() => null);
    if (!ch || !ch.isTextBased()) return;
    const embed = new EmbedBuilder()
        .setColor(0xf1c40f)
        .setTitle("🎉 LÊN LEVEL!")
        .setDescription(`${message.author} vừa đạt **Level ${after.level}**!`)
        .addFields(
            { name: "🎁 Thưởng", value: `+${fmt(reward)} VND`, inline: true },
            { name: "📊 Tiến trình", value: `${bar(after.into, after.need)} ${fmt(after.into)}/${fmt(after.need)} XP`, inline: true },
        )
        .setThumbnail(message.author.displayAvatarURL({ size: 128 }));
    await ch.send({ embeds: [embed], allowedMentions: { users: [message.author.id] } })
        .catch((e) => console.error(`[LEVELS] Không gửi được thông báo vào kênh ${ch.id}: ${e.message}`));
}

// ---------- /leaderboard ----------
function renderLeaderboard(page, callerId) {
    const rows = Object.entries(load().users).filter(([, u]) => u.xp > 0).sort((a, b) => b[1].xp - a[1].xp);
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    page = Math.max(0, Math.min(page, pages - 1));
    const medals = ["🥇", "🥈", "🥉"];

    const lines = rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map(([id, u], i) => {
        const rank = page * PAGE_SIZE + i;
        const li = levelInfo(u.xp);
        return `${medals[rank] || `**#${rank + 1}**`} <@${id}> — **Level ${li.level}** • ${fmt(u.xp)} XP\n` +
            `┗ ${bar(li.into, li.need)} ${fmt(li.into)}/${fmt(li.need)} (${Math.floor((li.into / li.need) * 100)}%)`;
    });

    const mine = rows.findIndex(([id]) => id === callerId);
    const embed = new EmbedBuilder()
        .setColor(COLOR)
        .setTitle("🏆 Bảng xếp hạng Level (toàn bot)")
        .setDescription(lines.length ? lines.join("\n\n") : "Chưa có ai có XP. Nhắn tin trong server để bắt đầu nào!")
        .setFooter({ text: `Trang ${page + 1}/${pages} • ${rows.length} người • Hạng của cậu: ${mine >= 0 ? "#" + (mine + 1) : "chưa có"}` });

    const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`cs:lb:${page - 1}`).setLabel("◀ Trước").setStyle(ButtonStyle.Secondary).setDisabled(page <= 0),
        new ButtonBuilder().setCustomId(`cs:lb:${page + 1}`).setLabel("Sau ▶").setStyle(ButtonStyle.Secondary).setDisabled(page >= pages - 1),
    );
    return { embeds: [embed], components: [row], allowedMentions: { parse: [] } };
}

// ---------- Lệnh ----------
const commands = [
    new SlashCommandBuilder().setName("leaderboard").setDescription("🏆 Bảng xếp hạng level & tiến trình của mọi người (toàn bot)"),
    new SlashCommandBuilder().setName("vnd").setDescription("💵 Xem ví VND (tiền riêng của casino) và level của cậu"),
];

async function handleLevelInteraction(interaction) {
    if (interaction.isChatInputCommand()) {
        if (interaction.commandName === "leaderboard") {
            await interaction.reply(renderLeaderboard(0, interaction.user.id));
            return true;
        }
        if (interaction.commandName === "vnd") {
            const u = getUser(interaction.user.id);
            const li = levelInfo(u.xp);
            save();
            const embed = new EmbedBuilder()
                .setColor(0x2ecc71)
                .setAuthor({ name: interaction.member?.displayName || interaction.user.username, iconURL: interaction.user.displayAvatarURL({ size: 64 }) })
                .setTitle("💵 Ví VND")
                .setDescription(`**${fmt(u.vnd)} VND**`)
                .addFields(
                    { name: "⭐ Level", value: `${li.level}`, inline: true },
                    { name: "✉️ Tin nhắn tính XP", value: `${fmt(u.msgs || 0)}`, inline: true },
                    { name: "📊 Tiến trình lên Level " + (li.level + 1), value: `${bar(li.into, li.need)} ${fmt(li.into)}/${fmt(li.need)} XP` },
                )
                .setFooter({ text: "VND chỉ dùng cho game casino (/slot /xocdia /baucua /blackjack), kiếm thêm bằng cách lên level." });
            await interaction.reply({ embeds: [embed] });
            return true;
        }
        return false;
    }
    if (interaction.isButton() && interaction.customId.startsWith("cs:lb:")) {
        const page = parseInt(interaction.customId.split(":")[2], 10) || 0;
        await interaction.update(renderLeaderboard(page, interaction.user.id));
        return true;
    }
    return false;
}

module.exports = { commands, handleLevelInteraction, awardMessageXp, getUser, save, fmt, levelInfo, bar, xpToNext, levelReward, XP_PER_MESSAGE, XP_COOLDOWN_MS };
