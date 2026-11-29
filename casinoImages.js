// ==========================================
// 🖼️ [TÍNH NĂNG MỚI] VẼ ẢNH CHO CÁC GAME CASINO (xúc xắc, slot, bầu cua, bài blackjack)
// Tự vẽ PNG bằng JS thuần (chỉ dùng zlib có sẵn của Node) -> KHÔNG cần cài thêm thư viện, không cần font/emoji hệ thống.
// ==========================================
"use strict";
const zlib = require("zlib");

// ---------- PNG encoder ----------
const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
        t[n] = c >>> 0;
    }
    return t;
})();
function crc32(buf) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
}
function chunk(type, data) {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
}

// ---------- Canvas + hình cơ bản (khử răng cưa bằng supersampling) ----------
class Canvas {
    constructor(w, h) {
        this.w = w; this.h = h;
        this.px = Buffer.alloc(w * h * 4); // RGBA, nền trong suốt
    }
    blend(x, y, c, cov) {
        const i = (y * this.w + x) * 4, p = this.px;
        const sa = ((c[3] === undefined ? 255 : c[3]) / 255) * cov;
        const da = p[i + 3] / 255;
        const oa = sa + da * (1 - sa);
        if (oa <= 0) return;
        p[i]     = Math.round((c[0] * sa + p[i]     * da * (1 - sa)) / oa);
        p[i + 1] = Math.round((c[1] * sa + p[i + 1] * da * (1 - sa)) / oa);
        p[i + 2] = Math.round((c[2] * sa + p[i + 2] * da * (1 - sa)) / oa);
        p[i + 3] = Math.round(oa * 255);
    }
    fill(prim, color, ss = 3) {
        const x0 = Math.max(0, Math.floor(prim.box[0])), y0 = Math.max(0, Math.floor(prim.box[1]));
        const x1 = Math.min(this.w - 1, Math.ceil(prim.box[2])), y1 = Math.min(this.h - 1, Math.ceil(prim.box[3]));
        const n = ss * ss;
        for (let y = y0; y <= y1; y++) {
            for (let x = x0; x <= x1; x++) {
                let hit = 0;
                for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
                    if (prim.test(x + (sx + 0.5) / ss, y + (sy + 0.5) / ss)) hit++;
                }
                if (hit) this.blend(x, y, color, hit / n);
            }
        }
    }
    png() {
        const stride = this.w * 4 + 1;
        const raw = Buffer.alloc(stride * this.h);
        for (let y = 0; y < this.h; y++) {
            raw[y * stride] = 0;
            this.px.copy(raw, y * stride + 1, y * this.w * 4, (y + 1) * this.w * 4);
        }
        const ihdr = Buffer.alloc(13);
        ihdr.writeUInt32BE(this.w, 0); ihdr.writeUInt32BE(this.h, 4);
        ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
        return Buffer.concat([
            Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
            chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 6 })), chunk("IEND", Buffer.alloc(0)),
        ]);
    }
}

const circle = (cx, cy, r) => ({ box: [cx - r, cy - r, cx + r, cy + r], test: (x, y) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r });
const ellipse = (cx, cy, rx, ry) => ({ box: [cx - rx, cy - ry, cx + rx, cy + ry], test: (x, y) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1 });
const rect = (x, y, w, h) => ({ box: [x, y, x + w, y + h], test: (px, py) => px >= x && px <= x + w && py >= y && py <= y + h });
const rrect = (x, y, w, h, r) => ({
    box: [x, y, x + w, y + h],
    test: (px, py) => {
        if (px < x || py < y || px > x + w || py > y + h) return false;
        const cx = Math.min(Math.max(px, x + r), x + w - r), cy = Math.min(Math.max(py, y + r), y + h - r);
        return (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
    },
});
const poly = (pts) => {
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]), n = pts.length;
    return {
        box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
        test: (x, y) => {
            let c = false;
            for (let i = 0, j = n - 1; i < n; j = i++) {
                const [xi, yi] = pts[i], [xj, yj] = pts[j];
                if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
            }
            return c;
        },
    };
};
const seg = (x1, y1, x2, y2, r) => {
    const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy || 1;
    return {
        box: [Math.min(x1, x2) - r, Math.min(y1, y2) - r, Math.max(x1, x2) + r, Math.max(y1, y2) + r],
        test: (x, y) => {
            let t = ((x - x1) * dx + (y - y1) * dy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
            const px = x1 + t * dx - x, py = y1 + t * dy - y;
            return px * px + py * py <= r * r;
        },
    };
};
// Vòng cung (dùng cho thân tôm): khoảng cách tới tâm trong [r1,r2] và loại bỏ góc quanh trục +x
const arcC = (cx, cy, r1, r2, openDeg) => ({
    box: [cx - r2, cy - r2, cx + r2, cy + r2],
    test: (x, y) => {
        const d = Math.hypot(x - cx, y - cy);
        if (d < r1 || d > r2) return false;
        return Math.abs(Math.atan2(y - cy, x - cx)) * 180 / Math.PI > openDeg;
    },
});

const mk = (cx, cy, s) => {
    const k = s / 100;
    return { k, X: (u) => cx + (u - 50) * k, Y: (v) => cy + (v - 50) * k, pts: (a) => a.map(([u, v]) => [cx + (u - 50) * k, cy + (v - 50) * k]) };
};
const WHITE = [255, 255, 255], BLACK = [30, 30, 36];
const shade = (c, f) => [Math.min(255, Math.round(c[0] * f)), Math.min(255, Math.round(c[1] * f)), Math.min(255, Math.round(c[2] * f))];

// ==========================================
// 🦀 Biểu tượng BẦU CUA (vẽ tay bằng hình cơ bản)
// ==========================================
const TILE_BG = [253, 246, 227];

function iconNai(cv, cx, cy, s) {
    const { X, Y, k, pts } = mk(cx, cy, s), br = [160, 100, 60], dk = [110, 66, 36];
    for (const [a, b, c, d] of [[34, 72, 32, 94], [44, 74, 44, 94], [60, 74, 60, 94], [70, 72, 72, 94]])
        cv.fill(seg(X(a), Y(b), X(c), Y(d), 3.2 * k), dk);
    cv.fill(ellipse(X(50), Y(66), 28 * k, 17 * k), br);
    cv.fill(ellipse(X(50), Y(70), 20 * k, 9 * k), [230, 200, 160]);
    cv.fill(seg(X(62), Y(56), X(68), Y(40), 7 * k), br);
    cv.fill(circle(X(70), Y(34), 12 * k), br);
    cv.fill(ellipse(X(78), Y(38), 7 * k, 5 * k), [230, 200, 160]);
    cv.fill(circle(X(83), Y(37), 2 * k), BLACK);
    cv.fill(circle(X(70), Y(31), 2.2 * k), BLACK);
    cv.fill(ellipse(X(62), Y(26), 4 * k, 8 * k), dk);
    for (const [x1, y1, x2, y2] of [[68, 24, 64, 8], [64, 8, 54, 4], [64, 8, 68, 0], [76, 24, 82, 8], [82, 8, 92, 5], [82, 8, 80, 0]])
        cv.fill(seg(X(x1), Y(y1), X(x2), Y(y2), 2.4 * k), dk);
    cv.fill(circle(X(22), Y(62), 5 * k), [245, 235, 220]);
}
function iconBau(cv, cx, cy, s) {
    const { X, Y, k, pts } = mk(cx, cy, s), g = [46, 170, 90], dk = [30, 120, 62];
    cv.fill(seg(X(50), Y(22), X(58), Y(8), 3 * k), [110, 80, 40]);
    cv.fill(ellipse(X(64), Y(18), 11 * k, 5 * k), dk);
    cv.fill(circle(X(50), Y(68), 26 * k), g);
    cv.fill(circle(X(50), Y(38), 16 * k), g);
    cv.fill(ellipse(X(50), Y(52), 13 * k, 10 * k), g);
    cv.fill(ellipse(X(40), Y(62), 6 * k, 10 * k), [140, 220, 170, 150]);
    cv.fill(ellipse(X(44), Y(34), 3.5 * k, 5 * k), [140, 220, 170, 150]);
}
function iconGa(cv, cx, cy, s) {
    const { X, Y, k, pts } = mk(cx, cy, s), body = [230, 126, 34], dk = [190, 90, 20];
    cv.fill(poly(pts([[26, 54], [8, 32], [14, 64]])), dk);
    cv.fill(poly(pts([[28, 58], [14, 44], [26, 70]])), [210, 105, 25]);
    cv.fill(seg(X(44), Y(80), X(44), Y(94), 2.2 * k), [241, 196, 15]);
    cv.fill(seg(X(58), Y(80), X(58), Y(94), 2.2 * k), [241, 196, 15]);
    cv.fill(ellipse(X(50), Y(64), 27 * k, 22 * k), body);
    cv.fill(ellipse(X(46), Y(64), 13 * k, 9 * k), [245, 165, 70]);
    cv.fill(seg(X(62), Y(52), X(66), Y(40), 7 * k), body);
    cv.fill(circle(X(66), Y(32), 14 * k), body);
    for (const [u, v] of [[58, 18], [65, 15], [72, 19]]) cv.fill(circle(X(u), Y(v), 5.5 * k), [214, 48, 49]);
    cv.fill(poly(pts([[77, 30], [92, 36], [77, 42]])), [241, 196, 15]);
    cv.fill(poly(pts([[70, 44], [78, 44], [74, 54]])), [214, 48, 49]);
    cv.fill(circle(X(68), Y(30), 2.6 * k), BLACK);
}
function iconCa(cv, cx, cy, s) {
    const { X, Y, k, pts } = mk(cx, cy, s), b = [52, 152, 219], dk = [32, 110, 170];
    cv.fill(poly(pts([[66, 50], [94, 28], [94, 72]])), dk);
    cv.fill(poly(pts([[38, 32], [52, 14], [60, 34]])), dk);
    cv.fill(poly(pts([[40, 68], [50, 84], [58, 66]])), dk);
    cv.fill(ellipse(X(44), Y(50), 32 * k, 22 * k), b);
    cv.fill(ellipse(X(42), Y(58), 24 * k, 9 * k), [170, 215, 245]);
    cv.fill(circle(X(26), Y(45), 5 * k), WHITE);
    cv.fill(circle(X(25), Y(45), 2.6 * k), BLACK);
    cv.fill(seg(X(52), Y(34), X(52), Y(66), 1.4 * k), dk);
    cv.fill(seg(X(60), Y(36), X(60), Y(64), 1.4 * k), dk);
}
function iconCua(cv, cx, cy, s) {
    const { X, Y, k, pts } = mk(cx, cy, s), red = [214, 48, 49], dk = [160, 30, 30];
    for (const m of [1, -1]) {
        const mx = (u) => (m === 1 ? u : 100 - u);
        for (const [a, b, c, d] of [[34, 62, 14, 72], [38, 68, 22, 86], [44, 72, 34, 92]])
            cv.fill(seg(X(mx(a)), Y(b), X(mx(c)), Y(d), 2.6 * k), dk);
        cv.fill(seg(X(mx(30)), Y(52), X(mx(18)), Y(36), 3.6 * k), red);
        cv.fill(circle(X(mx(16)), Y(30), 11 * k), red);
        cv.fill(poly(pts([[mx(16), 32], [mx(9), 12], [mx(22), 15]])), TILE_BG);
        cv.fill(seg(X(mx(42)), Y(46), X(mx(40)), Y(34), 2 * k), red);
        cv.fill(circle(X(mx(40)), Y(31), 5.5 * k), WHITE);
        cv.fill(circle(X(mx(40)), Y(31), 2.6 * k), BLACK);
    }
    cv.fill(ellipse(X(50), Y(60), 28 * k, 20 * k), red);
    cv.fill(ellipse(X(50), Y(66), 20 * k, 9 * k), [240, 110, 100]);
}
function iconTom(cv, cx, cy, s) {
    const { X, Y, k, pts } = mk(cx, cy, s), o = [255, 112, 67], dk = [205, 80, 40];
    cv.fill(arcC(X(48), Y(54), 15 * k, 31 * k, 58), o);
    for (let a = -45; a <= 45; a += 22) {
        const r = (a * Math.PI) / 180;
        cv.fill(seg(X(48 + 18 * Math.cos(r + 3.14)), Y(54 + 18 * Math.sin(r + 3.14)), X(48 + 6 * Math.cos(r + 3.14)), Y(54 + 6 * Math.sin(r + 3.14)), 2 * k), dk);
    }
    cv.fill(circle(X(64), Y(32), 11 * k), dk);
    cv.fill(circle(X(68), Y(29), 3.4 * k), WHITE);
    cv.fill(circle(X(69), Y(29), 1.8 * k), BLACK);
    cv.fill(seg(X(70), Y(26), X(92), Y(10), 1.6 * k), dk);
    cv.fill(seg(X(72), Y(32), X(94), Y(24), 1.6 * k), dk);
    cv.fill(poly(pts([[60, 72], [84, 62], [86, 78], [76, 90], [62, 84]])), dk);
    cv.fill(poly(pts([[62, 74], [80, 68], [80, 78], [72, 86]])), o);
}
const BAUCUA_ICONS = [iconNai, iconBau, iconGa, iconCa, iconCua, iconTom];

// ==========================================
// 🎰 Biểu tượng SLOT
// ==========================================
function iconCherry(cv, cx, cy, s) {
    const { X, Y, k, pts } = mk(cx, cy, s), red = [214, 48, 49];
    cv.fill(seg(X(32), Y(60), X(54), Y(20), 2.4 * k), [90, 130, 50]);
    cv.fill(seg(X(68), Y(62), X(54), Y(20), 2.4 * k), [90, 130, 50]);
    cv.fill(ellipse(X(66), Y(20), 14 * k, 6 * k), [46, 170, 90]);
    cv.fill(circle(X(32), Y(72), 19 * k), red);
    cv.fill(circle(X(68), Y(74), 19 * k), red);
    cv.fill(circle(X(25), Y(65), 5 * k), [255, 255, 255, 150]);
    cv.fill(circle(X(61), Y(67), 5 * k), [255, 255, 255, 150]);
}
function iconLemon(cv, cx, cy, s) {
    const { X, Y, k, pts } = mk(cx, cy, s), y = [250, 220, 50];
    cv.fill(poly(pts([[20, 42], [2, 50], [20, 58]])), y);
    cv.fill(poly(pts([[80, 42], [98, 50], [80, 58]])), y);
    cv.fill(ellipse(X(50), Y(50), 36 * k, 26 * k), y);
    cv.fill(ellipse(X(42), Y(40), 14 * k, 7 * k), [255, 250, 190, 190]);
    cv.fill(ellipse(X(54), Y(66), 22 * k, 6 * k), [230, 190, 30]);
}
function iconBell(cv, cx, cy, s) {
    const { X, Y, k, pts } = mk(cx, cy, s), g = [245, 190, 30];
    cv.fill(circle(X(50), Y(16), 6 * k), [210, 150, 20]);
    cv.fill(circle(X(50), Y(42), 24 * k), g);
    cv.fill(poly(pts([[26, 42], [74, 42], [86, 72], [14, 72]])), g);
    cv.fill(rrect(X(10), Y(70), 80 * k, 12 * k, 6 * k), [230, 165, 25]);
    cv.fill(circle(X(50), Y(88), 8 * k), [210, 120, 20]);
    cv.fill(ellipse(X(38), Y(38), 6 * k, 14 * k), [255, 240, 170, 170]);
}
function iconDiamond(cv, cx, cy, s) {
    const { X, Y, k, pts } = mk(cx, cy, s);
    cv.fill(poly(pts([[50, 90], [8, 38], [26, 14], [74, 14], [92, 38]])), [41, 182, 246]);
    cv.fill(poly(pts([[8, 38], [92, 38], [74, 14], [26, 14]])), [129, 212, 250]);
    cv.fill(poly(pts([[26, 14], [38, 38], [50, 14]])), [225, 245, 254]);
    cv.fill(poly(pts([[74, 14], [62, 38], [50, 14]])), [179, 229, 252]);
    cv.fill(poly(pts([[8, 38], [38, 38], [50, 90]])), [2, 136, 209]);
    cv.fill(poly(pts([[92, 38], [62, 38], [50, 90]])), [3, 155, 229]);
}
function iconStar(cv, cx, cy, s) {
    const { X, Y, k } = mk(cx, cy, s), pt = [];
    for (let i = 0; i < 10; i++) {
        const r = (i % 2 === 0 ? 46 : 19) * k, a = (-90 + i * 36) * Math.PI / 180;
        pt.push([X(50) + r * Math.cos(a), Y(54) + r * Math.sin(a)]);
    }
    cv.fill(poly(pt), [250, 200, 20]);
    const inner = pt.map(([x, y]) => [X(50) + (x - X(50)) * 0.55, Y(54) + (y - Y(54)) * 0.55]);
    cv.fill(poly(inner), [255, 230, 110]);
}
function iconSeven(cv, cx, cy, s) {
    const { X, Y, k, pts } = mk(cx, cy, s);
    const shape = [[22, 18], [80, 18], [80, 32], [52, 86], [34, 86], [60, 34], [22, 34]];
    cv.fill(poly(pts(shape.map(([u, v]) => [u + 3, v + 4]))), [90, 10, 10, 140]);
    cv.fill(poly(pts(shape)), [226, 40, 40]);
    cv.fill(rect(X(22), Y(18), 58 * k, 5 * k), [255, 120, 110]);
}
const SLOT_ICONS = { cherry: iconCherry, lemon: iconLemon, bell: iconBell, diamond: iconDiamond, star: iconStar, seven: iconSeven };

// ==========================================
// 🎲 Xúc xắc đúng số chấm
// ==========================================
const DOTS = {
    1: [[.5, .5]],
    2: [[.27, .27], [.73, .73]],
    3: [[.27, .27], [.5, .5], [.73, .73]],
    4: [[.27, .27], [.73, .27], [.27, .73], [.73, .73]],
    5: [[.27, .27], [.73, .27], [.5, .5], [.27, .73], [.73, .73]],
    6: [[.27, .24], [.27, .5], [.27, .76], [.73, .24], [.73, .5], [.73, .76]],
};
function drawDie(cv, x, y, size, value, border) {
    cv.fill(rrect(x + 3, y + 5, size, size, size * 0.2), [0, 0, 0, 90]);
    if (border) cv.fill(rrect(x - 4, y - 4, size + 8, size + 8, size * 0.24), border);
    cv.fill(rrect(x, y, size, size, size * 0.2), [208, 212, 218]);
    cv.fill(rrect(x, y, size, size - size * 0.04, size * 0.2), [252, 252, 252]);
    for (const [u, v] of DOTS[value]) {
        const one = value === 1;
        cv.fill(circle(x + u * size, y + v * size, size * (one ? 0.17 : 0.082)), one ? [214, 40, 40] : [40, 40, 48]);
    }
}
function felt(w, h, color) {
    const cv = new Canvas(w, h);
    cv.fill(rrect(0, 0, w, h, 20), color, 2);
    cv.fill(rrect(5, 5, w - 10, h - 10, 16), shade(color, 1.18), 2);
    cv.fill(rrect(10, 10, w - 20, h - 20, 12), color, 2);
    return cv;
}

// ==========================================
// 🃏 Bài (blackjack) — font 5x7 + hình chất
// ==========================================
const GLYPHS = {
    A: [".###.", "#...#", "#...#", "#####", "#...#", "#...#", "#...#"],
    2: [".###.", "#...#", "....#", "...#.", "..#..", ".#...", "#####"],
    3: ["####.", "....#", "....#", ".###.", "....#", "....#", "####."],
    4: ["...#.", "..##.", ".#.#.", "#..#.", "#####", "...#.", "...#."],
    5: ["#####", "#....", "####.", "....#", "....#", "#...#", ".###."],
    6: [".###.", "#....", "#....", "####.", "#...#", "#...#", ".###."],
    7: ["#####", "....#", "...#.", "..#..", ".#...", ".#...", ".#..."],
    8: [".###.", "#...#", "#...#", ".###.", "#...#", "#...#", ".###."],
    9: [".###.", "#...#", "#...#", ".####", "....#", "....#", ".###."],
    1: ["..#..", ".##..", "..#..", "..#..", "..#..", "..#..", ".###."],
    0: [".###.", "#...#", "#..##", "#.#.#", "##..#", "#...#", ".###."],
    J: ["..###", "...#.", "...#.", "...#.", "...#.", "#..#.", ".##.."],
    Q: [".###.", "#...#", "#...#", "#...#", "#.#.#", "#..#.", ".##.#"],
    K: ["#...#", "#..#.", "#.#..", "##...", "#.#..", "#..#.", "#...#"],
};
function drawText(cv, str, x, y, cell, color) {
    let cx = x;
    for (const ch of str) {
        const g = GLYPHS[ch];
        if (!g) continue;
        for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++)
            if (g[r][c] === "#") cv.fill(rect(cx + c * cell, y + r * cell, cell, cell), color, 1);
        cx += 6 * cell;
    }
}
const textWidth = (str, cell) => str.length * 6 * cell - cell;

const RED = [200, 35, 45], DARK = [40, 44, 52];
function drawSuit(cv, suit, cx, cy, s) { // 0 ♠, 1 ♥, 2 ♦, 3 ♣
    const { X, Y, k, pts } = mk(cx, cy, s), col = suit === 1 || suit === 2 ? RED : DARK;
    if (suit === 1) {
        cv.fill(circle(X(31), Y(36), 20 * k), col); cv.fill(circle(X(69), Y(36), 20 * k), col);
        cv.fill(poly(pts([[12, 43], [88, 43], [50, 90]])), col);
    } else if (suit === 2) {
        cv.fill(poly(pts([[50, 8], [84, 50], [50, 92], [16, 50]])), col);
    } else if (suit === 0) {
        cv.fill(circle(X(31), Y(58), 20 * k), col); cv.fill(circle(X(69), Y(58), 20 * k), col);
        cv.fill(poly(pts([[12, 54], [88, 54], [50, 6]])), col);
        cv.fill(poly(pts([[50, 60], [34, 94], [66, 94]])), col);
    } else {
        cv.fill(circle(X(50), Y(28), 19 * k), col); cv.fill(circle(X(29), Y(60), 19 * k), col); cv.fill(circle(X(71), Y(60), 19 * k), col);
        cv.fill(circle(X(50), Y(52), 13 * k), col);
        cv.fill(poly(pts([[50, 56], [35, 94], [65, 94]])), col);
    }
}
const RANK_LABEL = (r) => (r === 1 ? "A" : r === 11 ? "J" : r === 12 ? "Q" : r === 13 ? "K" : String(r));
const CARD_W = 110, CARD_H = 154, CARD_STEP = 74;

function drawCard(cv, x, y, card) {
    cv.fill(rrect(x + 3, y + 5, CARD_W, CARD_H, 11), [0, 0, 0, 100]);
    cv.fill(rrect(x, y, CARD_W, CARD_H, 11), [190, 194, 200]);
    cv.fill(rrect(x + 1.5, y + 1.5, CARD_W - 3, CARD_H - 3, 10), [255, 255, 255]);
    const col = card.s === 1 || card.s === 2 ? RED : DARK, label = RANK_LABEL(card.r);
    drawText(cv, label, x + 10, y + 10, 4, col);
    drawSuit(cv, card.s, x + 10 + textWidth(label, 4) / 2, y + 52, 20);
    drawSuit(cv, card.s, x + 42, y + 104, 46); // lệch trái để không bị lá kế bên che
}
function drawBack(cv, x, y) {
    cv.fill(rrect(x + 3, y + 5, CARD_W, CARD_H, 11), [0, 0, 0, 100]);
    cv.fill(rrect(x, y, CARD_W, CARD_H, 11), [255, 255, 255]);
    cv.fill(rrect(x + 6, y + 6, CARD_W - 12, CARD_H - 12, 7), [52, 73, 160]);
    for (let r = 0; r < 6; r++) for (let c = 0; c < 4; c++) {
        const cx = x + 22 + c * 22 + (r % 2) * 11, cy = y + 24 + r * 21;
        if (cx > x + CARD_W - 16) continue;
        cv.fill(poly([[cx, cy - 8], [cx + 8, cy], [cx, cy + 8], [cx - 8, cy]]), [96, 120, 210]);
    }
}

// ==========================================
// API xuất ra: mỗi hàm trả về Buffer PNG
// ==========================================
/** 4 viên xúc xắc (xóc đĩa). values: mảng số 1-6 */
function renderDice(values) {
    const size = 104, gap = 22, pad = 30, w = pad * 2 + values.length * size + (values.length - 1) * gap, h = size + pad * 2;
    const cv = felt(w, h, [23, 92, 62]);
    values.forEach((v, i) => drawDie(cv, pad + i * (size + gap), pad, size, v));
    return cv.png();
}
/** Slot: keys = ['cherry','seven',...], mask = [bool,bool,bool] ô thắng sẽ được viền vàng */
function renderSlot(keys, mask = []) {
    const size = 140, gap = 18, pad = 28, w = pad * 2 + 3 * size + 2 * gap, h = size + pad * 2;
    const cv = felt(w, h, [58, 34, 104]);
    keys.forEach((key, i) => {
        const x = pad + i * (size + gap), y = pad;
        cv.fill(rrect(x + 3, y + 5, size, size, 18), [0, 0, 0, 90]);
        if (mask[i]) cv.fill(rrect(x - 5, y - 5, size + 10, size + 10, 22), [255, 205, 40]);
        cv.fill(rrect(x, y, size, size, 18), [226, 226, 236]);
        cv.fill(rrect(x, y, size, size - 4, 18), [252, 252, 255]);
        SLOT_ICONS[key](cv, x + size / 2, y + size / 2, 104);
    });
    return cv.png();
}
/** Bầu cua: results = 3 chỉ số (0..5), pick = chỉ số người chơi đặt (ô trúng viền vàng) */
function renderBauCua(results, pick = -1) {
    const size = 130, gap = 18, pad = 26, w = pad * 2 + 3 * size + 2 * gap, h = size + pad * 2;
    const cv = felt(w, h, [128, 30, 36]);
    results.forEach((idx, i) => {
        const x = pad + i * (size + gap), y = pad;
        cv.fill(rrect(x + 3, y + 5, size, size, 16), [0, 0, 0, 90]);
        if (idx === pick) cv.fill(rrect(x - 5, y - 5, size + 10, size + 10, 20), [255, 205, 40]);
        cv.fill(rrect(x, y, size, size, 16), TILE_BG);
        BAUCUA_ICONS[idx](cv, x + size / 2, y + size / 2, 104);
    });
    return cv.png();
}
/** Một tay bài. cards: [{r:1..13, s:0..3}], hideSecond: úp lá thứ 2 (bài nhà cái) */
function renderHand(cards, hideSecond = false) {
    const pad = 16, w = pad * 2 + CARD_W + (cards.length - 1) * CARD_STEP + 4, h = CARD_H + pad * 2;
    const cv = felt(w, h, [24, 98, 70]);
    cards.forEach((c, i) => {
        const x = pad + i * CARD_STEP, y = pad;
        if (hideSecond && i === 1) drawBack(cv, x, y); else drawCard(cv, x, y, c);
    });
    return cv.png();
}

module.exports = { renderDice, renderSlot, renderBauCua, renderHand, Canvas };
