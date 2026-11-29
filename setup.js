// ==========================================
// 🛠️ [TÍNH NĂNG MỚI] /setup — BẢNG CÀI ĐẶT BOT CHO TỪNG SERVER
// Admin (quyền "Manage Server") gõ /setup → hiện bảng: chọn kênh, bật/tắt, nhập lời chào... không cần sửa code.
// ==========================================
const {
    SlashCommandBuilder, PermissionFlagsBits, ChannelType, EmbedBuilder,
    ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelSelectMenuBuilder,
    ModalBuilder, TextInputBuilder, TextInputStyle,
} = require("discord.js");
const config = require("./config.json");
const { groq } = require("./ai");
const { sendServerGreeting, MORNING_THEME, NIGHT_THEME } = require("./cron");
const {
    getGuildSettings, updateGuildSettings, resetGuildSettings, isValidTimezone, normalizeTime,
} = require("./guildSettings");

const PREFIX = "cfg:";
const TEXT_CHANNEL_TYPES = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
const COLOR = 0xff8fab;

const command = new SlashCommandBuilder()
    .setName("setup")
    .setDescription("⚙️ Mở bảng cài đặt Nino cho server này (kênh welcome, chào sáng/tối, chat AI...)")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false);

// ---------- Tiện ích hiển thị ----------
const onOff = (v) => (v ? "✅ Bật" : "❌ Tắt");
const chMention = (id) => (id ? `<#${id}>` : "*chưa chọn*");

function btn(id, label, style = ButtonStyle.Secondary, extra = {}) {
    const b = new ButtonBuilder().setCustomId(PREFIX + id).setLabel(label).setStyle(style);
    if (extra.disabled) b.setDisabled(true);
    return b;
}
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const backRow = () => row(btn("page:home", "⬅ Quay lại", ButtonStyle.Secondary));

function channelSelect(id, placeholder, current, { min = 1, max = 1 } = {}) {
    const m = new ChannelSelectMenuBuilder()
        .setCustomId(PREFIX + id)
        .setPlaceholder(placeholder)
        .setChannelTypes(TEXT_CHANNEL_TYPES)
        .setMinValues(min)
        .setMaxValues(max);
    const ids = (Array.isArray(current) ? current : current ? [current] : []).slice(0, max);
    if (ids.length) m.setDefaultChannels(ids);
    return row(m);
}

// ---------- Các trang của bảng ----------
function renderPage(page, guild, notice) {
    const s = getGuildSettings(guild.id);
    const embed = new EmbedBuilder().setColor(COLOR).setFooter({ text: `Server: ${guild.name}` });
    let components = [];

    if (page === "welcome") {
        const w = s.welcome;
        embed.setTitle("👋 Chào mừng thành viên mới").setDescription(
            `**Trạng thái:** ${onOff(w.enabled)}\n` +
            `**Kênh gửi:** ${chMention(w.channelId)}\n` +
            `**Kiểu lời chào:** ${w.mode === "ai" ? "🤖 Nino (AI) tự viết" : "✍️ Mẫu tin nhắn tự soạn"}\n` +
            `**Mẫu tự soạn:** ${w.message ? "```\n" + w.message.slice(0, 500) + "\n```" : "*chưa có*"}\n\n` +
            `Biến dùng được trong mẫu: \`{user}\` (tag người mới), \`{username}\`, \`{server}\`, \`{count}\` (số thành viên)`
        );
        components = [
            channelSelect("welcome:channel", "Chọn kênh gửi lời chào", w.channelId),
            row(
                btn("welcome:toggle", w.enabled ? "Tắt welcome" : "Bật welcome", w.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
                btn("welcome:mode", w.mode === "ai" ? "Chuyển sang mẫu tự soạn" : "Chuyển sang AI viết"),
                btn("welcome:edit", "✏️ Soạn mẫu tin nhắn"),
                btn("welcome:test", "🧪 Gửi thử")
            ),
            backRow(),
        ];
    } else if (page === "greet") {
        const g = s.greetings;
        embed.setTitle("🌅 Chào buổi sáng / Chúc ngủ ngon").setDescription(
            `**Trạng thái chung:** ${onOff(g.enabled)}\n` +
            `**Kênh gửi** (cũng dùng cho \`/mn\`, \`/gn\`, thông báo admin): ${chMention(g.channelId)}\n` +
            `**🌅 Chào sáng:** ${onOff(g.morning)} lúc \`${g.morningTime}\`\n` +
            `**🌙 Chúc ngủ ngon:** ${onOff(g.night)} lúc \`${g.nightTime}\`\n` +
            `**Múi giờ:** \`${g.timezone}\``
        );
        components = [
            channelSelect("greet:channel", "Chọn kênh gửi thông báo", g.channelId),
            row(
                btn("greet:toggle", g.enabled ? "Tắt tự động" : "Bật tự động", g.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
                btn("greet:morning", g.morning ? "Tắt chào sáng" : "Bật chào sáng"),
                btn("greet:night", g.night ? "Tắt chúc ngủ" : "Bật chúc ngủ"),
                btn("greet:edit", "⏰ Đổi giờ & múi giờ")
            ),
            row(btn("greet:testm", "🧪 Thử chào sáng"), btn("greet:testn", "🧪 Thử chúc ngủ"), btn("page:home", "⬅ Quay lại")),
        ];
    } else if (page === "chat") {
        const c = s.chat;
        embed.setTitle("💬 Trò chuyện với Nino (AI)").setDescription(
            `**Nino trả lời khi được nhắc tên/tag:** ${onOff(c.enabled)}\n` +
            `**Giới hạn kênh:** ${c.channelIds.length ? c.channelIds.map(chMention).join(", ") : "*mọi kênh*"}\n` +
            `**Thỉnh thoảng tự xen vào cuộc trò chuyện:** ${onOff(c.randomInterrupt)}\n\n` +
            `Chọn kênh ở menu bên dưới để chỉ cho Nino trả lời ở đó. Bỏ chọn hết = trả lời mọi kênh. (Nhắn DM riêng thì luôn trả lời.)`
        );
        components = [
            channelSelect("chat:channels", "Giới hạn kênh (để trống = mọi kênh)", c.channelIds, { min: 0, max: 10 }),
            row(
                btn("chat:toggle", c.enabled ? "Tắt chat AI" : "Bật chat AI", c.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
                btn("chat:random", c.randomInterrupt ? "Tắt tự xen vào" : "Bật tự xen vào"),
                btn("page:home", "⬅ Quay lại")
            ),
        ];
    } else if (page === "levels") {
        const lv = s.levels;
        embed.setTitle("📈 Level theo tin nhắn").setDescription(
            `**Tính XP ở server này:** ${onOff(lv.enabled)}\n` +
            `**Kênh thông báo lên level:** ${chMention(lv.channelId)}\n\n` +
            `Level tính **chung toàn bot** (không tách theo server). Mỗi tin nhắn +10 XP, cách nhau tối thiểu 30 giây. ` +
            `Chưa chọn kênh = vẫn cộng XP nhưng không thông báo. Xem bảng xếp hạng bằng \`/leaderboard\`.`
        );
        components = [
            channelSelect("levels:channel", "Chọn kênh thông báo lên level", lv.channelId),
            row(
                btn("levels:toggle", lv.enabled ? "Tắt tính XP" : "Bật tính XP", lv.enabled ? ButtonStyle.Danger : ButtonStyle.Success),
                btn("levels:clear", "Bỏ kênh thông báo"),
                btn("page:home", "⬅ Quay lại")
            ),
        ];
    } else if (page === "misc") {
        embed.setTitle("🏷️ Tùy chọn khác").setDescription(
            `**Tự tạo role Danh Hiệu VIP khi bot khởi động:** ${onOff(s.titleRoles.enabled)}\n` +
            `*(Cần quyền Manage Roles. Tắt nếu bạn không muốn bot tạo role trong server.)*`
        );
        components = [
            row(
                btn("misc:roles", s.titleRoles.enabled ? "Tắt tự tạo role" : "Bật tự tạo role"),
                btn("misc:reset", "🗑️ Reset toàn bộ cài đặt", ButtonStyle.Danger),
                btn("page:home", "⬅ Quay lại")
            ),
        ];
    } else if (page === "confirm_reset") {
        embed.setTitle("⚠️ Xác nhận reset").setDescription("Xóa **toàn bộ** cài đặt của Nino cho server này và quay về mặc định? Không hoàn tác được.");
        components = [row(btn("misc:reset_yes", "Có, reset hết", ButtonStyle.Danger), btn("page:misc", "Hủy"))];
    } else {
        embed.setTitle("⚙️ Bảng cài đặt Nino").setDescription("Bấm vào mục bên dưới để chỉnh. Mọi thay đổi có hiệu lực ngay, không cần khởi động lại bot.")
            .addFields(
                { name: "👋 Welcome", value: `${onOff(s.welcome.enabled)} • ${chMention(s.welcome.channelId)}`, inline: true },
                { name: "🌅 Chào sáng/tối", value: `${onOff(s.greetings.enabled)} • ${chMention(s.greetings.channelId)}\n\`${s.greetings.morningTime}\` / \`${s.greetings.nightTime}\``, inline: true },
                { name: "💬 Chat AI", value: `${onOff(s.chat.enabled)} • ${s.chat.channelIds.length ? s.chat.channelIds.length + " kênh" : "mọi kênh"}`, inline: true },
                { name: "🏷️ Role danh hiệu", value: onOff(s.titleRoles.enabled), inline: true },
                { name: "📈 Level", value: `${onOff(s.levels.enabled)} • ${chMention(s.levels.channelId)}`, inline: true },
            );
        components = [row(
            btn("page:welcome", "👋 Welcome", ButtonStyle.Primary),
            btn("page:greet", "🌅 Chào sáng/tối", ButtonStyle.Primary),
            btn("page:chat", "💬 Chat AI", ButtonStyle.Primary),
            btn("page:levels", "📈 Level", ButtonStyle.Primary),
            btn("page:misc", "🏷️ Khác", ButtonStyle.Secondary)
        )];
    }

    return { content: notice || "", embeds: [embed], components };
}

// ==========================================
// 👋 Gửi lời chào mừng (dùng cho event guildMemberAdd và nút "Gửi thử")
// ==========================================
async function sendWelcome(member, { force = false } = {}) {
    const w = getGuildSettings(member.guild.id).welcome;
    if (!force && !w.enabled) return { ok: false, reason: "Welcome đang tắt." };
    if (!w.channelId) return { ok: false, reason: "Chưa chọn kênh welcome." };
    const channel = await member.guild.channels.fetch(w.channelId).catch(() => null);
    if (!channel || !channel.isTextBased()) return { ok: false, reason: "Không tìm thấy kênh welcome (đã bị xóa hoặc bot không thấy)." };

    const name = member.displayName || member.user.username;
    const fill = (t) => t
        .replaceAll("{user}", `${member}`)
        .replaceAll("{username}", name)
        .replaceAll("{server}", member.guild.name)
        .replaceAll("{count}", String(member.guild.memberCount));

    let text;
    if (w.mode === "custom" && w.message) {
        text = fill(w.message);
    } else {
        text = `Hừ, lại có người mới tới rồi đấy. Chào đón... tạm vậy đi, ${name}.`;
        if (w.mode === "ai") {
            const prompt = `Bạn là Nakano Nino (Tsundere), hãy viết 1 lời chào mừng ngắn (dưới 40 từ) cho thành viên mới tên "${name}" vừa vào server. Giữ đúng phong cách ngại ngùng, hơi cộc nhưng vẫn quan tâm của Nino. Không dùng dấu **, không nhắc tới điểm số hay hệ thống. Chỉ trả lời đúng nội dung lời chào, không thêm gì khác.`;
            try {
                const r = await groq.chat.completions.create({ model: config.MODEL, messages: [{ role: "user", content: prompt }], temperature: 0.9 });
                text = r.choices[0].message.content.trim();
            } catch (err) {
                console.error("Lỗi tạo lời chào mừng từ AI:", err.message);
                if (w.message) text = fill(w.message);
            }
        }
        text = `👋 ${member} ${text}`;
    }

    try {
        await channel.send({ content: text.slice(0, 2000), allowedMentions: { users: [member.id] } });
        return { ok: true };
    } catch (err) {
        return { ok: false, reason: `Bot không gửi được tin vào ${channel} (${err.message}). Kiểm tra quyền Xem kênh + Gửi tin nhắn.` };
    }
}

// ---------- Kiểm tra quyền bot ở kênh vừa chọn ----------
async function permWarning(guild, channelId) {
    const ch = await guild.channels.fetch(channelId).catch(() => null);
    const me = guild.members.me || await guild.members.fetchMe().catch(() => null);
    if (!ch || !me) return "";
    const p = ch.permissionsFor(me);
    if (p && p.has(PermissionFlagsBits.ViewChannel) && p.has(PermissionFlagsBits.SendMessages)) return "";
    return `⚠️ Bot **chưa có quyền Xem kênh / Gửi tin nhắn** ở <#${channelId}>. Hãy cấp quyền, nếu không bot sẽ không gửi được.`;
}

// ---------- Modal ----------
function welcomeModal(guildId) {
    const w = getGuildSettings(guildId).welcome;
    const input = new TextInputBuilder()
        .setCustomId("message").setLabel("Mẫu lời chào mừng")
        .setStyle(TextInputStyle.Paragraph).setRequired(true).setMaxLength(1000)
        .setPlaceholder("Chào {user} đến với {server}! Bạn là thành viên thứ {count}.");
    if (w.message) input.setValue(w.message);
    return new ModalBuilder().setCustomId(PREFIX + "welcome:modal").setTitle("Soạn lời chào mừng").addComponents(row(input));
}

function greetModal(guildId) {
    const g = getGuildSettings(guildId).greetings;
    const mk = (id, label, value, ph) => row(
        new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(TextInputStyle.Short)
            .setRequired(true).setMaxLength(40).setValue(value).setPlaceholder(ph)
    );
    return new ModalBuilder().setCustomId(PREFIX + "greet:modal").setTitle("Giờ chào sáng / chúc ngủ")
        .addComponents(
            mk("morningTime", "Giờ chào sáng (HH:MM, 24h)", g.morningTime, "07:00"),
            mk("nightTime", "Giờ chúc ngủ ngon (HH:MM, 24h)", g.nightTime, "22:00"),
            mk("timezone", "Múi giờ (IANA)", g.timezone, "Asia/Ho_Chi_Minh")
        );
}

// ==========================================
// ⚙️ Xử lý interaction — trả về true nếu đã xử lý
// ==========================================
async function handleSetupInteraction(interaction, client) {
    const isSetupCmd = interaction.isChatInputCommand() && interaction.commandName === "setup";
    const isCfg = !isSetupCmd && typeof interaction.customId === "string" && interaction.customId.startsWith(PREFIX);
    if (!isSetupCmd && !isCfg) return false;

    try {
        if (!interaction.inGuild() || !interaction.guild) {
            await interaction.reply({ content: "❌ Lệnh này chỉ dùng trong server thôi.", ephemeral: true });
            return true;
        }
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            await interaction.reply({ content: "❌ Cậu cần quyền **Manage Server** mới chỉnh được cài đặt của Nino!", ephemeral: true });
            return true;
        }
        const guild = interaction.guild;
        const gid = guild.id;

        if (isSetupCmd) {
            await interaction.reply({ ...renderPage("home", guild), ephemeral: true });
            return true;
        }

        const [, section, action] = interaction.customId.split(":");
        const show = (page, notice) => interaction.update(renderPage(page, guild, notice));

        // ----- Modal submit -----
        if (interaction.isModalSubmit()) {
            if (section === "welcome") {
                const msg = interaction.fields.getTextInputValue("message").trim();
                updateGuildSettings(gid, (s) => { s.welcome.message = msg; s.welcome.mode = "custom"; });
                return (await show("welcome", "✅ Đã lưu mẫu lời chào và chuyển sang kiểu **mẫu tự soạn**.")), true;
            }
            if (section === "greet") {
                const m = normalizeTime(interaction.fields.getTextInputValue("morningTime"));
                const n = normalizeTime(interaction.fields.getTextInputValue("nightTime"));
                const tz = interaction.fields.getTextInputValue("timezone").trim();
                const errs = [];
                if (!m) errs.push("Giờ chào sáng sai định dạng (ví dụ `07:00`).");
                if (!n) errs.push("Giờ chúc ngủ sai định dạng (ví dụ `22:00`).");
                if (!isValidTimezone(tz)) errs.push("Múi giờ không hợp lệ (ví dụ `Asia/Ho_Chi_Minh`).");
                if (errs.length) {
                    await interaction.reply({ content: "❌ " + errs.join("\n❌ "), ephemeral: true });
                    return true;
                }
                updateGuildSettings(gid, (s) => { s.greetings.morningTime = m; s.greetings.nightTime = n; s.greetings.timezone = tz; });
                return (await show("greet", "✅ Đã lưu giờ & múi giờ.")), true;
            }
            return true;
        }

        // ----- Nút bấm -----
        if (interaction.isButton()) {
            if (section === "page") return (await show(action)), true;

            if (section === "welcome") {
                if (action === "toggle") {
                    const cur = getGuildSettings(gid).welcome;
                    if (!cur.enabled && !cur.channelId) return (await show("welcome", "⚠️ Hãy chọn kênh trước rồi mới bật.")), true;
                    updateGuildSettings(gid, (s) => { s.welcome.enabled = !s.welcome.enabled; });
                } else if (action === "mode") {
                    updateGuildSettings(gid, (s) => { s.welcome.mode = s.welcome.mode === "ai" ? "custom" : "ai"; });
                } else if (action === "edit") {
                    return await interaction.showModal(welcomeModal(gid)), true;
                } else if (action === "test") {
                    const r = await sendWelcome(interaction.member, { force: true });
                    return (await show("welcome", r.ok ? "✅ Đã gửi thử vào kênh welcome." : `❌ ${r.reason}`)), true;
                }
                return (await show("welcome")), true;
            }

            if (section === "greet") {
                if (action === "toggle") {
                    const cur = getGuildSettings(gid).greetings;
                    if (!cur.enabled && !cur.channelId) return (await show("greet", "⚠️ Hãy chọn kênh trước rồi mới bật.")), true;
                    updateGuildSettings(gid, (s) => { s.greetings.enabled = !s.greetings.enabled; });
                } else if (action === "morning") {
                    updateGuildSettings(gid, (s) => { s.greetings.morning = !s.greetings.morning; });
                } else if (action === "night") {
                    updateGuildSettings(gid, (s) => { s.greetings.night = !s.greetings.night; });
                } else if (action === "edit") {
                    return await interaction.showModal(greetModal(gid)), true;
                } else if (action === "testm" || action === "testn") {
                    if (!getGuildSettings(gid).greetings.channelId) return (await show("greet", "⚠️ Hãy chọn kênh trước.")), true;
                    await interaction.deferUpdate();
                    const ok = await sendServerGreeting(client, action === "testm" ? MORNING_THEME : NIGHT_THEME, gid);
                    return (await interaction.editReply(renderPage("greet", guild, ok ? "✅ Đã gửi thử." : "❌ Không gửi được (kiểm tra kênh/quyền bot)."))), true;
                }
                return (await show("greet")), true;
            }

            if (section === "chat") {
                updateGuildSettings(gid, (s) => {
                    if (action === "toggle") s.chat.enabled = !s.chat.enabled;
                    else if (action === "random") s.chat.randomInterrupt = !s.chat.randomInterrupt;
                });
                return (await show("chat")), true;
            }

            if (section === "levels") {
                updateGuildSettings(gid, (s) => {
                    if (action === "toggle") s.levels.enabled = !s.levels.enabled;
                    else if (action === "clear") s.levels.channelId = null;
                });
                return (await show("levels")), true;
            }

            if (section === "misc") {
                if (action === "roles") updateGuildSettings(gid, (s) => { s.titleRoles.enabled = !s.titleRoles.enabled; });
                else if (action === "reset") return (await show("confirm_reset")), true;
                else if (action === "reset_yes") { resetGuildSettings(gid); return (await show("home", "🗑️ Đã reset toàn bộ cài đặt.")), true; }
                return (await show("misc")), true;
            }
            return true;
        }

        // ----- Menu chọn kênh -----
        if (interaction.isChannelSelectMenu()) {
            const ids = [...interaction.values];
            if (section === "welcome") {
                updateGuildSettings(gid, (s) => { s.welcome.channelId = ids[0]; });
                return (await show("welcome", await permWarning(guild, ids[0]))), true;
            }
            if (section === "greet") {
                updateGuildSettings(gid, (s) => { s.greetings.channelId = ids[0]; });
                return (await show("greet", await permWarning(guild, ids[0]))), true;
            }
            if (section === "chat") {
                updateGuildSettings(gid, (s) => { s.chat.channelIds = ids; });
                return (await show("chat")), true;
            }
            if (section === "levels") {
                updateGuildSettings(gid, (s) => { s.levels.channelId = ids[0]; });
                return (await show("levels", await permWarning(guild, ids[0]))), true;
            }
        }
    } catch (err) {
        console.error("Lỗi /setup:", err);
        const msg = "❌ **[SETUP]** Có lỗi xảy ra, thử lại sau nhé!";
        try {
            if (interaction.deferred || interaction.replied) await interaction.followUp({ content: msg, ephemeral: true });
            else await interaction.reply({ content: msg, ephemeral: true });
        } catch { /* bỏ qua */ }
    }
    return true;
}

module.exports = { command, handleSetupInteraction, sendWelcome };
