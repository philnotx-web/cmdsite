// A small colour picker: a field for how vivid and how bright, a strip for the hue, the hex code.
//
//   const picker = createPicker();
//   picker.open(button, '#ff5f6d', (hex) => { ... });   // under the button; every move calls back
//   picker.close();
//
// It's dragged with a mouse, a finger or a pen, and nudged with the arrow keys (Shift for bigger
// steps). A click outside or Escape closes it.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function hsvToHex(h, s, v) {
    const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
    return '#' + [f(5), f(3), f(1)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}
export function hexToHsv(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return [0, 0, 1];
    const n = parseInt(m[1], 16), r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
    let h = 0;
    if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, max ? d / max : 0, max];
}

export function createPicker() {
    const el = document.createElement('div');
    el.className = 'picker';
    el.hidden = true;
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Pick a colour');
    el.innerHTML = `
        <div class="pk-sv" tabindex="0" role="slider" aria-label="Colour: vivid and bright"><i class="pk-knob"></i></div>
        <div class="pk-hue" tabindex="0" role="slider" aria-label="Hue" aria-valuemin="0" aria-valuemax="360"><i class="pk-knob"></i></div>
        <label class="pk-row"><span class="pk-swatch"></span><span class="sr-only">Hex code</span><input class="pk-hex" maxlength="7" spellcheck="false" autocomplete="off"></label>`;
    document.body.appendChild(el);
    const sv = el.querySelector('.pk-sv'), hue = el.querySelector('.pk-hue'), hexIn = el.querySelector('.pk-hex'), sw = el.querySelector('.pk-swatch');
    const svKnob = sv.querySelector('.pk-knob'), hueKnob = hue.querySelector('.pk-knob');
    let h = 0, s = 1, v = 1, cb = null, anchor = null;

    function paint(fromInput = false) {
        const hex = hsvToHex(h, s, v);
        sv.style.setProperty('--h', h);
        svKnob.style.left = `${s * 100}%`; svKnob.style.top = `${(1 - v) * 100}%`;
        svKnob.style.background = hex;
        hueKnob.style.left = `${(h / 360) * 100}%`;
        hueKnob.style.background = `hsl(${h} 100% 50%)`;
        sw.style.background = hex;
        hue.setAttribute('aria-valuenow', String(Math.round(h)));
        sv.setAttribute('aria-valuetext', `${Math.round(s * 100)}% vivid, ${Math.round(v * 100)}% bright`);
        if (!fromInput) hexIn.value = hex;
        cb?.(hex);
    }
    function drag(area, move) {
        area.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            area.setPointerCapture(e.pointerId);
            const at = (ev) => { const r = area.getBoundingClientRect(); move(clamp((ev.clientX - r.left) / r.width, 0, 1), clamp((ev.clientY - r.top) / r.height, 0, 1)); paint(); };
            at(e);
            const up = () => { area.removeEventListener('pointermove', at); area.removeEventListener('pointerup', up); area.removeEventListener('pointercancel', up); };
            area.addEventListener('pointermove', at);
            area.addEventListener('pointerup', up);
            area.addEventListener('pointercancel', up);
            area.focus({ preventScroll: true });
        });
    }
    drag(sv, (x, y) => { s = x; v = 1 - y; });
    drag(hue, (x) => { h = x * 360; });
    sv.addEventListener('keydown', (e) => {
        const d = e.shiftKey ? 0.1 : 0.02;
        if (e.key === 'ArrowLeft') s = clamp(s - d, 0, 1); else if (e.key === 'ArrowRight') s = clamp(s + d, 0, 1);
        else if (e.key === 'ArrowUp') v = clamp(v + d, 0, 1); else if (e.key === 'ArrowDown') v = clamp(v - d, 0, 1);
        else return;
        e.preventDefault(); paint();
    });
    hue.addEventListener('keydown', (e) => {
        const d = e.shiftKey ? 20 : 4;
        if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') h = (h - d + 360) % 360; else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') h = (h + d) % 360;
        else return;
        e.preventDefault(); paint();
    });
    hexIn.addEventListener('input', () => {
        const t = hexIn.value.trim();
        if (/^#?[0-9a-f]{6}$/i.test(t)) { [h, s, v] = hexToHsv(t); paint(true); }
    });
    hexIn.addEventListener('blur', () => { hexIn.value = hsvToHex(h, s, v); });

    function place() {
        if (!anchor) return;
        const r = anchor.getBoundingClientRect(), w = el.offsetWidth, hgt = el.offsetHeight;
        let left = r.left + r.width / 2 - w / 2, top = r.bottom + 10;
        if (top + hgt > innerHeight - 12) top = r.top - hgt - 10;
        el.style.left = `${clamp(left, 12, innerWidth - w - 12)}px`;
        el.style.top = `${clamp(top, 12, innerHeight - hgt - 12)}px`;
    }
    const outside = (e) => { if (!el.hidden && !el.contains(e.target) && e.target !== anchor && !anchor?.contains(e.target)) close(); };
    const esc = (e) => { if (e.key === 'Escape' && !el.hidden) { e.stopPropagation(); close(); anchor?.focus(); } };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', esc, true);
    addEventListener('resize', place);

    function open(button, hex, onPick) {
        anchor = button; cb = null;
        [h, s, v] = hexToHsv(hex);
        paint();
        cb = onPick;
        el.hidden = false;
        place();
        sv.focus({ preventScroll: true });
    }
    function close() { el.hidden = true; cb = null; anchor?.setAttribute('aria-expanded', 'false'); }
    return { open, close, get open_() { return !el.hidden; }, el };
}
