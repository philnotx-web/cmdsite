// The typeface of this page. Every letter is a solid block that fills whatever box it's given, with
// thin cuts that make it a letter. Stretching a box moves the outline and the cuts but never makes
// the cuts thicker, so a word stays the same typeface whether it's a stripe or as tall as the screen.
//
// glyph() adds a letter to two paths: `ink` (the block) and `cut` (what's painted over it in the
// colour of the paper). All sizes come from the box: s, its shorter side, and u, the cut.

// two drawings that are letters too: a star, and a cat lying down. How far its eyes are open and
// where its tail is can be set from outside, for all cats at once
export const STAR = '\uE001', CAT = '\uE002', cat = { eyes: 0, tail: 0 };

const clamp = (v, a, b) => Math.min(b, Math.max(a, v)), mixed = (a, b, t) => a + (b - a) * t;

// how wide a letter wants to be next to the others
const WIDE = { [CAT]: 2.3, [STAR]: 1.05, '@': 1.45, I: 0.5, M: 1.4, W: 1.45, J: 0.86, L: 0.84, T: 0.94, F: 0.88, E: 0.92, 1: 0.62, ' ': 0.34, '.': 0.34, ',': 0.34, '!': 0.42, "'": 0.3, ':': 0.34, ';': 0.34, '-': 0.6, '/': 0.62, '(': 0.5, ')': 0.5, '"': 0.5, '…': 1, '™': 0.7, '·': 0.34 };
const DOTS = ".,:;'!·";
export const wide = (c) => WIDE[c] ?? 1;

// a word the typeface can set: capitals, plain accents, plain quotes
export function plain(s) {
    return (s || '').replace(/[‘’`´]/g, "'").replace(/[“”„]/g, '"').replace(/[–—]/g, '-').replace(/ß/g, 'ss').replace(/ø/gi, 'o').replace(/æ/gi, 'ae').toUpperCase().replace(/\s+/g, ' ').trim();
}

export const cutFor = (s, max) => clamp(s * 0.12, 0.8, max);

export function glyph(ink, cut, c, x, y, w, h, max = 14) {
    if (w < 0.4 || h < 0.4 || c === ' ') return;
    const s = Math.min(w, h), u = cutFor(s, max), r = s / 2, cx = x + w / 2, cy = y + h / 2, X = x + w, Y = y + h;
    if (s < 5 && !".,·:;-'".includes(c)) { ink.rect(x, y, w, h); return; }
    // the block: a radius for each corner (top left, top right, bottom right, bottom left)
    const block = (bx, by, bw, bh, tl = 0, tr = 0, br = 0, bl = 0) => { if (tl || tr || br || bl) ink.roundRect(bx, by, bw, bh, [tl, tr, br, bl]); else ink.rect(bx, by, bw, bh); };
    const slit = (x0, y0, x1, y1) => { if (x1 > x0 && y1 > y0) cut.rect(x0, y0, x1 - x0, y1 - y0); };
    const down = (at, y0, y1) => slit(at - u / 2, y0, at + u / 2, y1);
    const across = (at, x0, x1) => slit(x0, at - u / 2, x1, at + u / 2);
    const poly = (...p) => { cut.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) cut.lineTo(p[i], p[i + 1]); cut.closePath(); };
    // a closed counter in a part of the letter: a cut along its longer side
    const hole = (hx, hy, hw, hh) => {
        if (hh * 1.15 >= hw) { const l = Math.max(hh - hw + u, hh * 0.36); down(hx + hw / 2, hy + (hh - l) / 2, hy + (hh + l) / 2); } else { const l = Math.max(hw - hh + u, hw * 0.36); across(hy + hh / 2, hx + (hw - l) / 2, hx + (hw + l) / 2); }
    };
    const far = 1;  // cuts that open to the side run a little over the edge
    switch (c) {
        case 'A': block(x, y, w, h, r, r); down(cx, y + h * 0.7, Y + far); hole(x, y + h * 0.1, w, h * 0.52); break;
        case 'B': { const m = h * 0.49, a = Math.min(w * 0.8, m / 2), b = Math.min(w * 0.8, (h - m) / 2); block(x, y, w * 0.97, m, 0, a, a); block(x, y + m, w, h - m, 0, b, b); hole(x + w * 0.04, y, w * 0.92, m); hole(x + w * 0.04, y + m, w * 0.92, h - m); break; }
        case 'C': block(x, y, w, h, r, r, r, r); if (h > w * 1.15) down(cx, y + r, Y - r); across(cy, cx - u / 2, X + far); break;
        case 'D': { const a = Math.min(w * 0.92, h / 2); block(x, y, w, h, 0, a, a); hole(x, y, w, h); break; }
        case 'E': block(x, y, w, h); across(y + h * 0.335, x + w * 0.42, X + far); across(y + h * 0.665, x + w * 0.42, X + far); break;
        case 'F': block(x, y, w, h); across(y + h * 0.335, x + w * 0.42, X + far); slit(x + w * 0.6, y + h * 0.66, X + far, Y + far); break;
        case 'G': block(x, y, w, h, r, r, r, r); across(y + h * 0.4, cx - u / 2, X + far); down(cx, y + h * 0.4, Y - Math.min(h * 0.24, r)); break;
        case 'H': block(x, y, w, h); down(cx, y - far, y + h * 0.36); down(cx, y + h * 0.64, Y + far); break;
        case 'I': block(x, y, w, h); break;
        case 'J': { const a = Math.min(w / 2, h * 0.45); block(x, y, w, h, 0, 0, a, a); slit(x - far, y - far, x + w * 0.4, y + h * 0.5); break; }
        case 'K': block(x, y, w, h); down(x + w * 0.54, y - far, y + h * 0.36); down(x + w * 0.54, y + h * 0.64, Y + far); poly(X + far, cy - Math.min(h * 0.2, w * 0.36), X + far, cy + Math.min(h * 0.2, w * 0.36), x + w * 0.66, cy); break;
        case 'L': block(x, y, w, h); slit(x + w * 0.56, y - far, X + far, y + h * 0.64); break;
        case 'M': { const a = Math.min(w * 0.24, h / 2); block(x, y, w, h, a, a); down(x + w * 0.335, y + h * 0.3, Y + far); down(x + w * 0.665, y + h * 0.3, Y + far); break; }
        case 'N': block(x, y, w, h); down(x + w * 0.35, y + h * 0.3, Y + far); down(x + w * 0.65, y - far, y + h * 0.7); break;
        case 'O': case 'Q': block(x, y, w, h, r, r, r, r); hole(x, y, w, h); if (c === 'Q') { poly(X - Math.min(w, h) * 0.5, Y - h * 0.24, X - Math.min(w, h) * 0.5 + u, Y - h * 0.24, X + far, Y - u * 1.2, X + far, Y + far, X - u * 1.3, Y + far); } break;
        case '0': { const a = Math.min(r, s * 0.38); block(x, y, w, h, a, a, a, a); hole(x, y, w, h); break; }
        case 'P': { const m = h * 0.66, a = Math.min(w * 0.85, m / 2); block(x, y, w, m, 0, a, a); block(x, y + m / 2, w * 0.48, h - m / 2); hole(x + w * 0.04, y, w * 0.92, m); break; }
        case 'R': { const m = h * 0.58, a = Math.min(w * 0.85, m / 2), b = Math.min(w * 0.4, h * 0.3); block(x, y, w, m, 0, a, a); block(x, y + m * 0.6, w * 0.5, h - m * 0.6); block(cx - 1, y + m - 0.5, w / 2 + 1, h - m + 0.5, 0, b); hole(x + w * 0.04, y, w * 0.92, m); down(cx, y + h * 0.76, Y + far); break; }
        case 'S': {
            // two bowls that reach past each other, and the two ends
            const a = Math.min(w * 0.5, h * 0.3), b = Math.min(w * 0.36, h * 0.2), p = h * 0.335;
            block(x, y, w / 2, p + 1, a); block(cx - 0.5, y, w / 2 + 0.5, p, 0, a);
            block(x, y + p, w, h - 2 * p, 0, b, 0, b);
            block(x, Y - p, w / 2 + 0.5, p, 0, 0, 0, a); block(cx, Y - p - 1, w / 2, p + 1, 0, 0, a);
            across(y + h * 0.335, x + w * 0.42, X + far); across(y + h * 0.665, x - far, x + w * 0.58); break;
        }
        case 'T': block(x, y, w, h); slit(x - far, y + h * 0.35, x + w * 0.27, Y + far); slit(x + w * 0.73, y + h * 0.35, X + far, Y + far); break;
        case 'U': block(x, y, w, h, 0, 0, r, r); down(cx, y - far, Y - Math.max(h * 0.3, Math.min(r, h * 0.42))); break;
        case 'V': { const k = Math.min(h * 0.62, w * 1.3); block(x, y, w, h); poly(x - far, Y - k, x + w * 0.3, Y + far, x - far, Y + far); poly(X + far, Y - k, X - w * 0.3, Y + far, X + far, Y + far); down(cx, y - far, y + h * 0.6); break; }
        case 'W': { const a = Math.min(w * 0.24, h / 2); block(x, y, w, h, 0, 0, a, a); down(x + w * 0.335, y - far, y + h * 0.7); down(x + w * 0.665, y - far, y + h * 0.7); break; }
        case 'X': { const k = Math.min(h * 0.2, w * 0.34); block(x, y, w, h); down(cx, y - far, y + h * 0.34); down(cx, y + h * 0.66, Y + far); poly(x - far, cy - k, x + w * 0.27, cy, x - far, cy + k); poly(X + far, cy - k, X - w * 0.27, cy, X + far, cy + k); break; }
        case 'Y': { const a = Math.min(w * 0.3, h * 0.3); block(x, y, w, h * 0.66, 0, 0, a, a); block(x + w * 0.26, y + h * 0.5, w * 0.48, h * 0.5); down(cx, y - far, y + h * 0.4); break; }
        case 'Z': block(x, y, w, h); across(y + h * 0.335, x - far, x + w * 0.6); across(y + h * 0.665, x + w * 0.4, X + far); break;
        case '1': block(x, y, w, h); slit(x - far, y + h * 0.3, x + w * 0.38, Y + far); poly(x - far, y - far, x + w * 0.38, y - far, x - far, y + Math.min(h * 0.16, w * 0.3)); break;
        case '2': { const a = Math.min(w * 0.6, h * 0.3); block(x, y, w, h, 0, a); across(y + h * 0.335, x - far, x + w * 0.58); across(y + h * 0.665, x + w * 0.42, X + far); break; }
        case '3': { const a = Math.min(w * 0.6, h / 4); block(x, y, w, h / 2, 0, a, a); block(x, y + h / 2, w, h / 2, 0, a, a); across(y + h * 0.335, x - far, x + w * 0.56); across(y + h * 0.665, x - far, x + w * 0.56); break; }
        case '4': block(x, y, w, h); down(x + w * 0.5, y - far, y + h * 0.46); slit(x - far, y + h * 0.72, x + w * 0.42, Y + far); break;
        case '5': { const a = Math.min(w * 0.6, h * 0.3); block(x, y, w, h, 0, 0, a); across(y + h * 0.335, x + w * 0.42, X + far); across(y + h * 0.665, x - far, x + w * 0.58); break; }
        case '6': { const a = Math.min(r, h * 0.33); block(x, y, w, h, a, a, a, a); across(y + h * 0.32, x + w * 0.44, X + far); hole(x, y + h * 0.4, w, h * 0.56); break; }
        case '7': { const k = w * 0.2; block(x, y, w, h); poly(x - far, y + h * 0.35, x + w * 0.44, y + h * 0.35, x + w * 0.44 - k, Y + far, x - far, Y + far); poly(X + far, y + h * 0.42, X + far, Y + far, X - k, Y + far); break; }
        case '8': { const a = Math.min(w / 2, h / 4); block(x, y, w, h / 2, a, a, a, a); block(x, y + h / 2, w, h / 2, a, a, a, a); block(x + a * 0.6, y + h / 2 - a * 0.7, Math.max(0, w - a * 1.2), a * 1.4); hole(x, y, w, h / 2); hole(x, y + h / 2, w, h / 2); break; }
        case '9': { const a = Math.min(r, h * 0.33); block(x, y, w, h, a, a, a, a); across(y + h * 0.68, x - far, x + w * 0.56); hole(x, y + h * 0.04, w, h * 0.56); break; }
        case '.': case '·': { const d = Math.min(w, h * 0.34); if (c === '.') block(x, Y - d, w, d); else block(x, cy - d / 2, w, d); break; }
        case ',': { const d = Math.min(w, h * 0.34); block(x, Y - d, w, d); poly(x - far, Y - d * 0.5, x + w * 0.6, Y + far, x - far, Y + far); break; }
        case ':': case ';': { const d = Math.min(w, h * 0.3); block(x, y + h * 0.14, w, d); block(x, Y - h * 0.14 - d, w, d); break; }
        case "'": block(x, y, w, h * 0.34); break;
        case '"': block(x, y, w, h * 0.34); down(cx, y - far, y + h * 0.35); break;
        case '!': { const d = Math.min(w, h * 0.24); block(x, y, w, h); across(Y - d - u / 2, x - far, X + far); break; }
        case '?': { const a = Math.min(w * 0.6, h * 0.3), d = Math.min(w * 0.42, h * 0.22); block(x, y, w, h * 0.62, 0, a, a); block(x + w * 0.24, y + h * 0.5, w * 0.42, h - d - u - h * 0.5); block(x + w * 0.24, Y - d, w * 0.42, d); across(y + h * 0.32, x - far, x + w * 0.56); break; }
        case '-': block(x, cy - Math.min(h * 0.14, w * 0.3), w, Math.min(h * 0.28, w * 0.6)); break;
        case '/': ink.moveTo(X - w * 0.5, y); ink.lineTo(X, y); ink.lineTo(x + w * 0.5, Y); ink.lineTo(x, Y); ink.closePath(); break;
        case '(': block(x, y, w, h, Math.min(w, h / 2), 0, 0, Math.min(w, h / 2)); slit(X - w * 0.36, y + h * 0.26, X + far, Y - h * 0.26); break;
        case ')': block(x, y, w, h, 0, Math.min(w, h / 2), Math.min(w, h / 2)); slit(x - far, y + h * 0.26, x + w * 0.36, Y - h * 0.26); break;
        case '&': { const a = Math.min(w / 2, h / 4); block(x, y, w * 0.86, h / 2, a, a, a, a); block(x, y + h / 2 - a * 0.7, w, h / 2 + a * 0.7, 0, 0, 0, a); hole(x, y, w * 0.86, h / 2); hole(x, y + h * 0.48, w * 0.86, h * 0.5); poly(X + far, y + h * 0.42, X + far, y + h * 0.62, X - w * 0.16, y + h * 0.62); poly(X - w * 0.2, Y + far, X + far, Y + far, X + far, y + h * 0.84); break; }
        case '+': { const b = Math.min(w, h) * 0.36; block(x, cy - b / 2, w, b); block(cx - b / 2, cy - Math.min(h, w) / 2, b, Math.min(h, w)); break; }
        case '$': glyph(ink, cut, 'S', x, y + h * 0.07, w, h * 0.86, max); block(cx - w * 0.14, y, w * 0.28, h * 0.12); block(cx - w * 0.14, Y - h * 0.12, w * 0.28, h * 0.12); break;
        case '€': glyph(ink, cut, 'C', x + w * 0.08, y, w * 0.92, h, max); block(x, y + h * 0.36, w * 0.3, h * 0.1); block(x, y + h * 0.54, w * 0.3, h * 0.1); break;
        case '@': {
            // an a with a ring around it, which is open at the lower right
            const ax = Math.max(w * 0.2, u), ay = Math.max(Math.min(h * 0.2, w * 0.34), u), l = x + ax, q = X - ax, t = y + ay, b = Y - ay;
            block(x, y, w, h, r, r, r, r);
            across(t, l - u / 2, q + u / 2); down(l, t, b); across(b, l - u / 2, X + far); down(q, t, b - Math.min(h * 0.2, w * 0.3));
            hole(l + u / 2, t + u / 2, Math.max(1, q - l - u), Math.max(1, b - t - u));
            break;
        }
        case '…': for (let i = 0; i < 3; i++) block(x + i * w * 0.37, Y - Math.min(w * 0.26, h * 0.3), w * 0.26, Math.min(w * 0.26, h * 0.3)); break;
        case '™': glyph(ink, cut, 'T', x, y, w * 0.42, h * 0.4, max); glyph(ink, cut, 'M', x + w * 0.5, y, w * 0.5, h * 0.4, max); break;
        case STAR: {
            const k = 0.13;
            ink.moveTo(cx, y); ink.quadraticCurveTo(cx + w * k, cy - h * k, X, cy); ink.quadraticCurveTo(cx + w * k, cy + h * k, cx, Y); ink.quadraticCurveTo(cx - w * k, cy + h * k, x, cy); ink.quadraticCurveTo(cx - w * k, cy - h * k, cx, y); ink.closePath();
            break;
        }
        case CAT: {
            // the head at the right with two ears, the back, and the tail
            const l = x + w * 0.56, k = X - l, ear = Math.min(h * 0.3, k * 0.62), top = y + ear, a = Math.min(k * 0.4, h * 0.3), back = top + h * 0.1, q = x + w * 0.13, to = l - u, b = Math.min(to - q, h * 0.5), t = y + h * (0.06 + 0.16 * cat.tail), foot = Y - h * 0.2;
            block(l, top, k, Y - top, 0, 0, a, a);
            ink.moveTo(l, y); ink.lineTo(l + k * 0.4, top); ink.lineTo(l + k * 0.4, top + 1); ink.lineTo(l, top + 1); ink.closePath();
            ink.moveTo(X, y); ink.lineTo(X, top + 1); ink.lineTo(X - k * 0.4, top + 1); ink.lineTo(X - k * 0.4, top); ink.closePath();
            block(q, back, to - q, Y - back, b, 0, 0, 0); block(q - 1, foot, (to - q) * 0.4, Y - foot);
            block(x, t, w * 0.13, Y - t, Math.min(w * 0.065, h * 0.2), Math.min(w * 0.065, h * 0.2), 0, Math.min(w * 0.12, h * 0.2));
            slit(q, y, q + u, foot);
            down(q + (to - q) * 0.62, foot, Y + far);
            const eye = Math.max(u * 0.9, h * 0.17 * cat.eyes), ew = Math.min(k * 0.2, mixed(k * 0.2, u * 1.5, cat.eyes));
            for (const at of [0.29, 0.71]) slit(l + k * at - ew / 2, y + h * 0.58 - eye / 2, l + k * at + ew / 2, y + h * 0.58 + eye / 2);
            down(l + k / 2, y + h * 0.74, y + h * 0.74 + Math.max(u, h * 0.07));
            break;
        }
        default: {
            // Ä, É, Å …: the letter a little shorter, its accent as a bar or two dots over it
            const parts = c.normalize('NFD'), base = parts[0];
            if (parts.length > 1 && /[A-Z]/.test(base)) {
                const a = Math.min(h * 0.16, w * 0.4), gap = Math.max(u, 1);
                glyph(ink, cut, base, x, y + a + gap, w, h - a - gap, max);
                if (parts[1] === '\u0308') { block(x + w * 0.1, y, w * 0.32, a); block(x + w * 0.58, y, w * 0.32, a); } else block(x + w * 0.24, y, w * 0.52, a);
            } else block(x, y, w, h);   // not one of ours: a block
        }
    }
}

// sets a word in a box: returns where each letter goes. swell(i, n) makes single letters wider.
export function setWord(text, x, y, w, h, { max = 14, swell = null, gap = null } = {}) {
    const n = text.length, out = new Array(n);
    let sum = 0;
    const share = new Array(n);
    for (let i = 0; i < n; i++) { share[i] = wide(text[i]) * (swell ? swell(i, n) : 1); sum += share[i]; }
    const g = gap ?? cutFor(Math.min(h, (w / Math.max(1, sum))), max), room = Math.max(1, w - g * (n - 1));
    // a dot stays a dot: when a word is pressed flat, only its letters get wider
    let free = room, rest = sum;
    const cap = h * 0.42, held = [...text].map((c, i) => { const over = DOTS.includes(c) && (share[i] / sum) * room > cap; if (over) { free -= cap; rest -= share[i]; } return over; });
    let at = x;
    for (let i = 0; i < n; i++) { const lw = held[i] ? cap : (share[i] / Math.max(0.01, rest)) * Math.max(0, free); out[i] = { c: text[i], x: at, y, w: lw, h }; at += lw + g; }
    return out;
}
