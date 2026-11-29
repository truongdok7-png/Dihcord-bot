// ==========================================
// 🎰 [TÍNH NĂNG MỚI] CASINO VND — /slot /xocdia /baucua /blackjack
// Dùng ví VND riêng (levels.js), KHÔNG liên quan tới Yên / Tài Xỉu / bank / shop.
// Giao diện: embed + nút bấm + ảnh tự vẽ (xúc xắc đúng số chấm, hình slot, lá bài, hình bầu cua) — xem casinoImages.js
// ==========================================
const {
    SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle, AttachmentBuilder,
} = require("discord.js");
const { getUser, save, fmt } = require("./levels");
const img = require("./casinoImages");

const MIN_BET = 500;
const COLORS = { win: 0x2ecc71, lose: 0xe74c3c, push: 0x95a5a6, info: 0x5865f2, gold: 0xf1c40f };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const row = (...c) => new ActionRowBuilder().addComponents(...c);
const file = (buf, name) => new AttachmentBuilder(buf, { name });
const rand = (n) => Math.floor(Math.random() * n);
const nameOf = (i) => i.member?.displayName || i.user.username;

function btn(id, label, style = ButtonStyle.Secondary, emoji, disabled = false) {
    const b = new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style).setDisabled(disabled);
    if (emoji) b.setEmoji(emoji);
    return b;
}
function betError(u, bet) {
    if (!Number.isInteger(bet) || bet < MIN_BET) return `❌ Cược tối thiểu **${fmt(MIN_BET)} VND**.`;
    if (u.vnd < bet) return `❌ Cậu chỉ có **${fmt(u.vnd)} VND**, không đủ cược **${fmt(bet)} VND**. Nhắn tin lên level để kiếm thêm nhé!`;
    return null;
}
// Chống bấm 2 lần cùng 1 tin nhắn (bấm nhanh trước khi nút kịp biến mất)
const claimed = new Map();
function claim(id) {
    if (claimed.has(id)) return false;
    claimed.set(id, Date.now());
    if (claimed.size > 500) claimed.delete(claimed.keys().next().value);
    return true;
}
const betOption = (o) => o.setName("bet").setDescription(`Số VND muốn cược (tối thiểu ${MIN_BET})`).setRequired(true).setMinValue(MIN_BET);

// ==========================================
// 🎰 SLOT
// ==========================================
const SLOT = [
    { key: "cherry", emoji: "🍒", weight: 30, mult: 8 },
    { key: "lemon", emoji: "🍋", weight: 25, mult: 12 },
    { key: "bell", emoji: "🔔", weight: 18, mult: 20 },
    { key: "diamond", emoji: "💎", weight: 12, mult: 40 },
    { key: "star", emoji: "⭐", weight: 10, mult: 80 },
    { key: "seven", emoji: "7️⃣", weight: 5, mult: 200 },
];
const SLOT_PAIR_CHERRY = 1;   // 2 quả cherry: hoàn tiền cược
const SLOT_PAIR_OTHER = 0.25; // 2 biểu tượng giống khác: hoàn 25%  (RTP tổng ≈ 95%)
function rollSlotSymbol() {
    let r = rand(SLOT.reduce((s, x) => s + x.weight, 0));
    for (const s of SLOT) { if (r < s.weight) return s; r -= s.weight; }
    return SLOT[0];
}
/** reels: 3 symbol -> { mult, mask } (mult đã gồm tiền cược: 1 = hòa vốn) */
function slotResult(reels) {
    const keys = reels.map((r) => r.key);
    if (keys[0] === keys[1] && keys[1] === keys[2]) return { mult: reels[0].mult, mask: [true, true, true], triple: true };
    for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
        if (keys[i] === keys[j]) {
            const mask = [false, false, false]; mask[i] = mask[j] = true;
            return { mult: keys[i] === "cherry" ? SLOT_PAIR_CHERRY : SLOT_PAIR_OTHER, mask, triple: false };
        }
    }
    return { mult: 0, mask: [false, false, false], triple: false };
}

async function playSlot(interaction, uid, bet, viaButton) {
    const u = getUser(uid);
    const err = betError(u, bet);
    const send = (o) => (viaButton ? interaction.update({ ...o, attachments: [] }) : interaction.reply(o));
    if (err) { await interaction.reply({ content: err, ephemeral: true }); return; }

    // Tính kết quả & cập nhật ví NGAY (đồng bộ), phần quay chỉ là hiệu ứng hiển thị
    const reels = [rollSlotSymbol(), rollSlotSymbol(), rollSlotSymbol()];
    const res = slotResult(reels);
    const payout = Math.floor(bet * res.mult);
    u.vnd += payout - bet;
    save(true);

    await send({
        embeds: [new EmbedBuilder().setColor(COLORS.info).setTitle("🎰 SLOT MACHINE")
            .setDescription("🔄 │ 🔄 │ 🔄\n*Đang quay...*").setFooter({ text: `Cược ${fmt(bet)} VND` })],
        components: [],
    });
    await sleep(1300);

    const net = payout - bet;
    const color = res.mult > 1 ? COLORS.win : res.mult === 1 ? COLORS.push : COLORS.lose;
    const headline = res.triple
        ? (res.mult >= 80 ? "💥 **JACKPOT!!!**" : "🎉 **Ba biểu tượng giống nhau!**")
        : res.mult === SLOT_PAIR_CHERRY ? "🍒 Hai quả cherry — hoàn vốn." : res.mult > 0 ? "😬 Hai biểu tượng giống nhau — hoàn một phần." : "💸 Không trúng gì cả...";
    const embed = new EmbedBuilder().setColor(color).setTitle("🎰 SLOT MACHINE")
        .setDescription(`${reels.map((r) => r.emoji).join(" │ ")}\n\n${headline}\n` +
            `Cược **${fmt(bet)}** → nhận **${fmt(payout)} VND** (${net >= 0 ? "+" : "-"}${fmt(Math.abs(net))})`)
        .setImage("attachment://slot.png")
        .setFooter({ text: `Số dư: ${fmt(u.vnd)} VND • 3 giống nhau x8–x200 • 2 🍒 hoàn vốn` });
    await interaction.editReply({
        embeds: [embed],
        files: [file(img.renderSlot(reels.map((r) => r.key), res.mask), "slot.png")],
        components: [row(btn(`cs:sl:${uid}:${bet}`, `Quay lại (${fmt(bet)})`, ButtonStyle.Primary, "🔁"))],
    });
}

// ==========================================
// 🥢 XÓC ĐĨA — 4 viên xúc xắc, cược tổng điểm CHẴN hay LẺ (thắng nhận x1,9)
// ==========================================
const XD_PAYOUT = 1.9;
function xdMenu(uid, bet) {
    return {
        embeds: [new EmbedBuilder().setColor(COLORS.info).setTitle("🥢 XÓC ĐĨA")
            .setDescription(`Cược **${fmt(bet)} VND**\nNhà cái xóc **4 viên xúc xắc**, tổng điểm **chẵn** hay **lẻ**?\nThắng nhận **x${String(XD_PAYOUT).replace(".", ",")}** tiền cược.`)
            .setFooter({ text: "Chọn bên dưới để bắt đầu xóc" })],
        components: [row(
            btn(`cs:xd:${uid}:${bet}:c`, "CHẴN", ButtonStyle.Primary, "🔵"),
            btn(`cs:xd:${uid}:${bet}:l`, "LẺ", ButtonStyle.Danger, "🔴"),
        )],
        files: [],
    };
}
async function playXocDia(interaction, uid, bet, pick) {
    const u = getUser(uid);
    const err = betError(u, bet);
    if (err) { await interaction.reply({ content: err, ephemeral: true }); return; }
    if (!claim(interaction.message.id)) { await interaction.reply({ content: "⏳ Ván này đã xóc rồi nha.", ephemeral: true }); return; }

    const dice = [rand(6) + 1, rand(6) + 1, rand(6) + 1, rand(6) + 1];
    const sum = dice.reduce((a, b) => a + b, 0);
    const isEven = sum % 2 === 0;
    const won = (pick === "c") === isEven;
    const payout = won ? Math.floor(bet * XD_PAYOUT) : 0;
    u.vnd += payout - bet;
    save(true);

    await interaction.update({
        embeds: [new EmbedBuilder().setColor(COLORS.info).setTitle("🥢 XÓC ĐĨA").setDescription("🥣 *Đang xóc...*").setFooter({ text: `Cược ${fmt(bet)} VND vào ${pick === "c" ? "CHẴN" : "LẺ"}` })],
        components: [], attachments: [],
    });
    await sleep(1400);

    const net = payout - bet;
    const embed = new EmbedBuilder().setColor(won ? COLORS.win : COLORS.lose).setTitle("🥢 XÓC ĐĨA")
        .setDescription(`Tổng điểm: **${dice.join(" + ")} = ${sum}** → **${isEven ? "CHẴN" : "LẺ"}**\n` +
            `Cậu cược **${pick === "c" ? "CHẴN" : "LẺ"}** ${fmt(bet)} VND\n\n` +
            (won ? `🎉 **Thắng!** +${fmt(net)} VND` : `💸 **Thua!** -${fmt(bet)} VND`))
        .setImage("attachment://xocdia.png")
        .setFooter({ text: `Số dư: ${fmt(u.vnd)} VND` });
    await interaction.editReply({
        embeds: [embed], files: [file(img.renderDice(dice), "xocdia.png")],
        components: [row(btn(`cs:xd:${uid}:${bet}:m`, `Chơi lại (${fmt(bet)})`, ButtonStyle.Primary, "🔁"))],
    });
}

// ==========================================
// 🦀 BẦU CUA — cược 1 trong 6 linh vật, 3 viên xúc xắc; mỗi lần trúng được thêm 1x tiền cược
// ==========================================
const BC = [
    { name: "Nai", emoji: "🦌" }, { name: "Bầu", emoji: "🎃" }, { name: "Gà", emoji: "🐓" },
    { name: "Cá", emoji: "🐟" }, { name: "Cua", emoji: "🦀" }, { name: "Tôm", emoji: "🦐" },
];
function bcMenu(uid, bet) {
    return {
        embeds: [new EmbedBuilder().setColor(COLORS.info).setTitle("🦀 BẦU CUA TÔM CÁ")
            .setDescription(`Cược **${fmt(bet)} VND** — chọn 1 linh vật.\nLắc 3 viên: trúng 1 con nhận **x2**, 2 con **x3**, 3 con **x4** (đã gồm tiền cược).`)
            .setFooter({ text: "Chọn linh vật bên dưới" })],
        components: [
            row(...BC.slice(0, 3).map((s, i) => btn(`cs:bc:${uid}:${bet}:${i}`, s.name, ButtonStyle.Secondary, s.emoji))),
            row(...BC.slice(3).map((s, i) => btn(`cs:bc:${uid}:${bet}:${i + 3}`, s.name, ButtonStyle.Secondary, s.emoji))),
        ],
        files: [],
    };
}
async function playBauCua(interaction, uid, bet, pick) {
    const u = getUser(uid);
    const err = betError(u, bet);
    if (err) { await interaction.reply({ content: err, ephemeral: true }); return; }
    if (!claim(interaction.message.id)) { await interaction.reply({ content: "⏳ Ván này đã lắc rồi nha.", ephemeral: true }); return; }

    const roll = [rand(6), rand(6), rand(6)];
    const hits = roll.filter((x) => x === pick).length;
    const payout = hits > 0 ? bet * (hits + 1) : 0;
    u.vnd += payout - bet;
    save(true);

    await interaction.update({
        embeds: [new EmbedBuilder().setColor(COLORS.info).setTitle("🦀 BẦU CUA TÔM CÁ").setDescription("🎲 *Đang lắc...*").setFooter({ text: `Cược ${fmt(bet)} VND vào ${BC[pick].name}` })],
        components: [], attachments: [],
    });
    await sleep(1400);

    const net = payout - bet;
    const embed = new EmbedBuilder().setColor(hits ? COLORS.win : COLORS.lose).setTitle("🦀 BẦU CUA TÔM CÁ")
        .setDescription(`Kết quả: ${roll.map((x) => `${BC[x].emoji} **${BC[x].name}**`).join(" • ")}\n` +
            `Cậu cược ${BC[pick].emoji} **${BC[pick].name}** ${fmt(bet)} VND\n\n` +
            (hits ? `🎉 Trúng **${hits}** con! +${fmt(net)} VND` : `💸 Không trúng con nào! -${fmt(bet)} VND`))
        .setImage("attachment://baucua.png")
        .setFooter({ text: `Số dư: ${fmt(u.vnd)} VND` });
    await interaction.editReply({
        embeds: [embed], files: [file(img.renderBauCua(roll, pick), "baucua.png")],
        components: [row(btn(`cs:bc:${uid}:${bet}:m`, `Chơi lại (${fmt(bet)})`, ButtonStyle.Primary, "🔁"))],
    });
}

// ==========================================
// 🃏 BLACKJACK — Rút / Dừng / Gấp đôi. Blackjack tự nhiên trả 3:2. Nhà cái dừng khi ≥ 17.
// Ván đang chơi được lưu trong levels_data.json (u.bj) nên bot khởi động lại cũng không mất ván.
// ==========================================
const BJ_STALE_MS = 5 * 60 * 1000; // ván bỏ dở quá 5 phút -> tự "Dừng" khi cậu mở ván mới
const SUIT_NAMES = ["♠", "♥", "♦", "♣"];
function newDeck() {
    const d = [];
    for (let s = 0; s < 4; s++) for (let r = 1; r <= 13; r++) d.push({ r, s });
    for (let i = d.length - 1; i > 0; i--) { const j = rand(i + 1); [d[i], d[j]] = [d[j], d[i]]; }
    return d;
}
function handValue(cards) {
    let total = 0, aces = 0;
    for (const c of cards) { if (c.r === 1) { aces++; total += 11; } else total += Math.min(c.r, 10); }
    while (total > 21 && aces) { total -= 10; aces--; }
    return total;
}
const isNatural = (cards) => cards.length === 2 && handValue(cards) === 21;
const cardText = (cards) => cards.map((c) => `${c.r === 1 ? "A" : c.r === 11 ? "J" : c.r === 12 ? "Q" : c.r === 13 ? "K" : c.r}${SUIT_NAMES[c.s]}`).join(" ");

/** Kết thúc ván: nhà cái rút bài, tính tiền, cộng vào ví. Trả về { outcome, payout, net } */
function bjFinish(u) {
    const g = u.bj;
    const pv = handValue(g.player);
    const pNat = isNatural(g.player) && !g.doubled;
    let outcome;
    if (pv > 21) outcome = "bust";
    else {
        if (!pNat) while (handValue(g.dealer) < 17) g.dealer.push(g.deck.pop());
        const dv = handValue(g.dealer);
        if (pNat) outcome = isNatural(g.dealer) ? "push" : "blackjack";
        else if (isNatural(g.dealer)) outcome = "lose";
        else if (dv > 21 || pv > dv) outcome = "win";
        else if (pv === dv) outcome = "push";
        else outcome = "lose";
    }
    const payout = outcome === "blackjack" ? Math.floor(g.bet * 2.5) : outcome === "win" ? g.bet * 2 : outcome === "push" ? g.bet : 0;
    u.vnd += payout;
    const res = { outcome, payout, net: payout - g.bet, game: g };
    u.bj = null;
    save(true);
    return res;
}

function bjView(u, name, g, res) {
    const done = !!res;
    const dealerShown = done ? handValue(g.dealer) : handValue([g.dealer[0]]);
    const pv = handValue(g.player);
    const color = !done ? COLORS.info : (res.outcome === "win" || res.outcome === "blackjack") ? COLORS.win : res.outcome === "push" ? COLORS.push : COLORS.lose;
    const text = !done ? "" : {
        blackjack: `🃏 **BLACKJACK!** Trả 3:2 → +${fmt(res?.net || 0)} VND`,
        win: `🎉 **Thắng!** +${fmt(res?.net || 0)} VND`,
        push: "🤝 **Hòa** — hoàn tiền cược.",
        lose: `💸 **Thua!** -${fmt(g.bet)} VND`,
        bust: `💥 **Quắc rồi (${pv})!** -${fmt(g.bet)} VND`,
    }[res.outcome];

    const dealerEmbed = new EmbedBuilder().setColor(color)
        .setTitle(`🏦 Nhà cái — ${done ? dealerShown : dealerShown + " + ?"}`)
        .setImage("attachment://dealer.png");
    const playerEmbed = new EmbedBuilder().setColor(color)
        .setTitle(`🧑 ${name} — ${pv}${pv === 21 && g.player.length === 2 ? " (Blackjack)" : ""}`)
        .setDescription(`Cược: **${fmt(g.bet)} VND**${done ? `\n${text}` : ""}`)
        .setImage("attachment://player.png")
        .setFooter({ text: `Số dư: ${fmt(u.vnd)} VND${done ? "" : " • Gấp đôi: cược x2, rút đúng 1 lá rồi dừng"}` });

    const uid = g.uid;
    const canDouble = g.player.length === 2 && u.vnd >= g.bet;
    return {
        embeds: [dealerEmbed, playerEmbed],
        files: [file(img.renderHand(g.dealer, !done), "dealer.png"), file(img.renderHand(g.player), "player.png")],
        components: done ? [] : [row(
            btn(`cs:bj:${uid}:hit`, "Rút bài", ButtonStyle.Primary, "🃏"),
            btn(`cs:bj:${uid}:stand`, "Dừng", ButtonStyle.Success, "✋"),
            btn(`cs:bj:${uid}:double`, "Gấp đôi", ButtonStyle.Danger, "💰", !canDouble),
        )],
    };
}

async function startBlackjack(interaction, uid, bet) {
    const u = getUser(uid);
    let notice = "";
    if (u.bj) {
        if (Date.now() - u.bj.startedAt < BJ_STALE_MS) {
            await interaction.reply({ content: "❌ Cậu đang có một ván Blackjack chưa xong, hãy bấm nút ở ván đó (hoặc đợi 5 phút để nó tự dừng).", ephemeral: true });
            return;
        }
        const old = bjFinish(u); // ván bỏ dở -> tự Dừng
        notice = `⏰ Ván cũ bị bỏ dở nên đã tự **Dừng** (${old.net >= 0 ? "+" : "-"}${fmt(Math.abs(old.net))} VND).\n`;
    }
    const err = betError(u, bet);
    if (err) { await interaction.reply({ content: notice + err, ephemeral: true }); return; }

    u.vnd -= bet;
    const deck = newDeck();
    u.bj = { uid, bet, deck, player: [deck.pop(), deck.pop()], dealer: [deck.pop(), deck.pop()], startedAt: Date.now(), doubled: false };
    const g = u.bj;
    const name = nameOf(interaction);

    if (isNatural(g.player) || isNatural(g.dealer)) {
        const res = bjFinish(u);
        await interaction.reply({ content: notice || undefined, ...bjView(u, name, res.game, res) });
        return;
    }
    save(true);
    await interaction.reply({ content: notice || undefined, ...bjView(u, name, g, null) });
}

async function bjAction(interaction, uid, action) {
    const u = getUser(uid);
    if (!u.bj) {
        await interaction.reply({ content: "❌ Ván này đã kết thúc rồi. Dùng `/blackjack` để chơi ván mới.", ephemeral: true });
        return;
    }
    const g = u.bj, name = nameOf(interaction);
    let finish = false;

    if (action === "hit") {
        g.player.push(g.deck.pop());
        if (handValue(g.player) >= 21) finish = true;
    } else if (action === "stand") {
        finish = true;
    } else if (action === "double") {
        if (g.player.length !== 2 || u.vnd < g.bet) {
            await interaction.reply({ content: "❌ Không thể gấp đôi (chỉ khi mới có 2 lá và đủ VND).", ephemeral: true });
            return;
        }
        u.vnd -= g.bet;
        g.bet *= 2;
        g.doubled = true;
        g.player.push(g.deck.pop());
        finish = true;
    }

    if (finish) {
        const res = bjFinish(u);
        await interaction.update({ ...bjView(u, name, res.game, res), attachments: [] });
    } else {
        save(true);
        await interaction.update({ ...bjView(u, name, g, null), attachments: [] });
    }
}

// ==========================================
// 📋 Lệnh + điều phối interaction
// ==========================================
const commands = [
    new SlashCommandBuilder().setName("slot").setDescription("🎰 Quay slot bằng VND (3 giống nhau x8–x200)").addIntegerOption(betOption),
    new SlashCommandBuilder().setName("xocdia").setDescription("🥢 Xóc đĩa: 4 xúc xắc, đoán tổng CHẴN hay LẺ (thắng x1,9)").addIntegerOption(betOption),
    new SlashCommandBuilder().setName("baucua").setDescription("🦀 Bầu cua tôm cá: chọn linh vật, lắc 3 xúc xắc").addIntegerOption(betOption),
    new SlashCommandBuilder().setName("blackjack").setDescription("🃏 Blackjack (xì dách kiểu Mỹ) với nhà cái, cược bằng VND").addIntegerOption(betOption),
];

async function handleCasinoInteraction(interaction) {
    try {
        if (interaction.isChatInputCommand()) {
            const cmd = interaction.commandName;
            if (!["slot", "xocdia", "baucua", "blackjack"].includes(cmd)) return false;
            const bet = interaction.options.getInteger("bet");
            const uid = interaction.user.id;
            if (cmd === "slot") return await playSlot(interaction, uid, bet, false), true;
            if (cmd === "blackjack") return await startBlackjack(interaction, uid, bet), true;
            const u = getUser(uid);
            const err = betError(u, bet);
            if (err) return await interaction.reply({ content: err, ephemeral: true }), true;
            await interaction.reply(cmd === "xocdia" ? xdMenu(uid, bet) : bcMenu(uid, bet));
            return true;
        }

        if (interaction.isButton() && interaction.customId.startsWith("cs:")) {
            const [, game, ownerId, a1, a2] = interaction.customId.split(":");
            if (!["sl", "xd", "bc", "bj"].includes(game)) return false; // cs:lb xử lý ở levels.js
            if (interaction.user.id !== ownerId) {
                await interaction.reply({ content: "❌ Đây không phải ván của cậu! Dùng lệnh `/` để tự chơi nhé.", ephemeral: true });
                return true;
            }
            if (game === "bj") return await bjAction(interaction, ownerId, a1), true;
            const bet = parseInt(a1, 10);
            if (game === "sl") return await playSlot(interaction, ownerId, bet, true), true;
            if (game === "xd") {
                if (a2 === "m") return await interaction.update({ ...xdMenu(ownerId, bet), attachments: [] }), true;
                return await playXocDia(interaction, ownerId, bet, a2), true;
            }
            if (game === "bc") {
                if (a2 === "m") return await interaction.update({ ...bcMenu(ownerId, bet), attachments: [] }), true;
                return await playBauCua(interaction, ownerId, bet, parseInt(a2, 10)), true;
            }
        }
    } catch (err) {
        console.error("Lỗi casino:", err);
        const msg = "❌ **[CASINO]** Có lỗi xảy ra, thử lại sau nhé!";
        try {
            if (interaction.deferred || interaction.replied) await interaction.followUp({ content: msg, ephemeral: true });
            else await interaction.reply({ content: msg, ephemeral: true });
        } catch { /* bỏ qua */ }
        return true;
    }
    return false;
}

module.exports = { commands, handleCasinoInteraction, handValue, slotResult, SLOT, newDeck, bjFinish };
