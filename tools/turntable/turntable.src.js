// The 3D record player on stole.cc.
//
// Source for ../../turntable.js. Rebuild after editing:
//     cd tools/turntable && npm install && npm run build
//
// Units are centimetres, y up, the plinth's top at y = 0 and the viewer towards +z.
// The page drives it through the object createTurntable() returns; it calls back when the
// record or the start key is tapped. Every movement is a keyframed tween (fixed duration,
// easing curve), and it only renders while something moves.
//
// The deck is built the way a real one is, in layers: the base with its feet, the board with the
// direct-drive motor on it, the body, the platter, the mat, the record, and the arm on its own
// foot. setExplode() lifts them apart to show what's inside; the insides are built the first time
// that's asked for.

import {
    WebGLRenderer, Scene, PerspectiveCamera, Group, Mesh, Color, Vector2, Vector3, Plane, Raycaster,
    MeshPhysicalMaterial, MeshStandardMaterial, MeshBasicMaterial,
    CylinderGeometry, CircleGeometry, PlaneGeometry, SphereGeometry, ExtrudeGeometry, LatheGeometry, TubeGeometry, Shape,
    CatmullRomCurve3, TorusGeometry, ShapePath, BoxGeometry, InstancedMesh, Matrix4, BufferGeometry, LineBasicMaterial, LineSegments, Path,
    DirectionalLight, PMREMGenerator, CanvasTexture, DataTexture, Euler,
    SRGBColorSpace, NeutralToneMapping, PCFShadowMap, RGBAFormat, LinearFilter, LinearMipmapLinearFilter,
    RepeatWrapping, BackSide, DoubleSide, Quaternion,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { reader } from '../../term/audio.js';
import { pacer } from '../../term/pace.js';
import { GLYPHS } from './glyphs.js';

const SPIN = 200;              // deg/s: 33⅓ rpm
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

// layout
const PLINTH = { w: 46, d: 35, h: 4.2, r: 2.4, bevel: .3 };
const WELL = 16.2;                      // the opening in the body the platter sits in (any wider and it cuts the edge)
const C = new Vector3(-6, 0, .3);       // platter centre
const PLATTER = { r: 15.9, y0: -.7, h: 1.7 };  // it sits half sunk into its well
const MAT_TOP = PLATTER.y0 + PLATTER.h + .2;
const RECORD = { r: 15, h: .2 };
const RECORD_TOP = MAT_TOP + RECORD.h;
const GROOVES = { lead: 14.6, start: 14.45, end: 6.5, runout: 6.1 };
const PIVOT = new Vector3(15.6, 0, -10.2); // tone arm
const ARM = { len: 22.8, y: RECORD_TOP + 1.5, lift: -.055, down: 0 };

// easing curves for the keyframes
const EASE = {
    inOut: (x) => (x < .5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2),
    out: (x) => 1 - (1 - x) ** 3,
    outQuint: (x) => 1 - (1 - x) ** 5,
    in: (x) => x ** 3,
    inOutSine: (x) => -(Math.cos(Math.PI * x) - 1) / 2,
};
const smooth = (cur, target, dt, tau) => cur + (target - cur) * (1 - Math.exp(-dt / tau));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// how far each layer travels when the deck comes apart (cm), and over which part of the way
const APART = { base: -14.5, board: -8.6, platter: 6.4, mat: 9.8, disc: 13.6, arm: 4.6 };
// (from the outside in: whatever lies on top is off before what's under it moves, or they'd go through each other)
const APART_WHEN = { base: [0, .8], board: [.1, .92], platter: [.2, 1], mat: [.12, .94], disc: [.04, .86], arm: [0, .8] };

// how far the deck turns when dragged (radians)
const TURN = { yaw: .42, tiltUp: .16, tiltDown: -.1 };

// the room the metal mirrors: a photographer's, dim, with a big soft light overhead, long strips
// either side and a low one at the back. The strips are what draws the bright lines along edges
function studio() {
    const room = new Scene();
    const add = (w, h, d, x, y, z, v) => {
        const m = new Mesh(new BoxGeometry(w, h, d), new MeshBasicMaterial({ color: new Color(v, v, v), side: DoubleSide }));
        m.position.set(x, y, z);
        room.add(m);
    };
    add(40, 24, 40, 0, 6, 0, .34);             // walls
    add(40, .1, 40, 0, -5.9, 0, .20);          // floor
    add(13, .2, 9, -3, 17.4, 2, 9);            // overhead
    add(.3, 1.6, 26, -19, 9, 0, 11);           // strips
    add(.3, .8, 26, 19, 12, 0, 8);
    add(26, 1.1, .3, 2, 7, -19, 12);
    add(7, 3, .3, -9, 5, 19, 2.4);
    return room;
}

export function createTurntable(host, opts) {
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-label', 'Record player. Tap the record or the start key to play or pause, drag to turn it.');
    canvas.setAttribute('role', 'img');
    host.appendChild(canvas);

    let renderer;
    try {
        renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch (err) {
        canvas.remove();
        throw err;
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = NeutralToneMapping;
    renderer.toneMappingExposure = 1;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;  // drawn again only when something that throws one has moved
    renderer.setClearColor(0x000000, 0);

    const scene = new Scene();
    const pmrem = new PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(studio(), .03).texture;
    pmrem.dispose();

    const camera = new PerspectiveCamera(24, 1, 5, 400);
    const deckRoot = new Group();       // everything; tilts a little with the pointer
    scene.add(deckRoot);

    // ---- materials ----------------------------------------------------------------

    const M = {
        body: new MeshPhysicalMaterial({ color: 0xe7e7e3, roughness: .9, metalness: .5, clearcoat: .2, clearcoatRoughness: .3, anisotropy: .8 }),
        trim: new MeshStandardMaterial({ color: 0xc9cacd, roughness: .4, metalness: .2 }),
        metal: new MeshStandardMaterial({ color: 0xc8cbcf, roughness: .22, metalness: 1 }),
        darkMetal: new MeshStandardMaterial({ color: 0x2b2d31, roughness: .35, metalness: .85 }),
        black: new MeshStandardMaterial({ color: 0x141416, roughness: .5 }),
        felt: new MeshPhysicalMaterial({ color: 0x1c1c1e, roughness: 1, sheen: 1, sheenRoughness: .8, sheenColor: new Color(0x555555) }),
        accent: new MeshStandardMaterial({ color: 0xe8551d, roughness: .4 }),
        arm: new MeshPhysicalMaterial({ color: 0x26282c, roughness: .32, metalness: .55, clearcoat: .4, clearcoatRoughness: .25 }),
        slot: new MeshStandardMaterial({ color: 0xb9babd, roughness: .6 }),
        led: new MeshStandardMaterial({ color: 0x222222, emissive: 0xe8551d, emissiveIntensity: 0 }),
        // the body's sides, without the brushing; the light in the gap under it; what's inside
        side: new MeshPhysicalMaterial({ color: 0xe7e7e3, roughness: .5, metalness: .6, clearcoat: .25, clearcoatRoughness: .3 }),
        base: new MeshStandardMaterial({ color: 0x17181b, roughness: .62, metalness: .35 }),
        glow: new MeshStandardMaterial({ color: 0x0a0a0b, emissive: 0xe8551d, emissiveIntensity: .25, roughness: .5 }),
        turned: new MeshPhysicalMaterial({ color: 0x9da3ab, roughness: .42, metalness: 1, anisotropy: .85 }),
        rubber: new MeshStandardMaterial({ color: 0x0e0f11, roughness: .85 }),
        copper: new MeshStandardMaterial({ color: 0xd08a4c, roughness: .34, metalness: 1 }),
        steel: new MeshStandardMaterial({ color: 0x8d949c, roughness: .42, metalness: 1 }),
        chip: new MeshStandardMaterial({ color: 0x101215, roughness: .55, metalness: .1 }),
        vinylEdge: new MeshPhysicalMaterial({ color: 0x0b0b0c, roughness: .3, clearcoat: .6, clearcoatRoughness: .2 }),
    };

    const decals = []; // printed text, repainted when the theme changes

    // ---- plinth --------------------------------------------------------------------

    function roundedRect(w, d, r) {
        const s = new Shape();
        const x = -w / 2, y = -d / 2;
        s.moveTo(x + r, y);
        s.lineTo(x + w - r, y);
        s.quadraticCurveTo(x + w, y, x + w, y + r);
        s.lineTo(x + w, y + d - r);
        s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
        s.lineTo(x + r, y + d);
        s.quadraticCurveTo(x, y + d, x, y + d - r);
        s.lineTo(x, y + r);
        s.quadraticCurveTo(x, y, x + r, y);
        return s;
    }
    // a rounded slab: footprint w × d, height h, its top at y = 0
    function slab(w, d, h, r, bevel, mat) {
        const geo = new ExtrudeGeometry(roundedRect(w - bevel * 2, d - bevel * 2, Math.max(.01, r - bevel)), {
            depth: h - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 10,
        });
        geo.rotateX(-Math.PI / 2);
        geo.translate(0, -h + bevel, 0);
        const m = new Mesh(geo, mat);
        m.castShadow = m.receiveShadow = true;
        return m;
    }

    // the layers, from the feet up; setExplode() moves them apart
    const layers = { base: new Group(), board: new Group(), body: new Group(), platter: new Group(), mat: new Group(), disc: new Group(), arm: new Group() };
    deckRoot.add(layers.base, layers.board, layers.body, layers.arm);

    // brushed finish: fine streaks along the deck, in the roughness and a touch of relief
    const brushed = (() => {
        const N = 512;
        const cv = document.createElement('canvas');
        cv.width = cv.height = N;
        const g = cv.getContext('2d');
        g.fillStyle = 'rgb(128,128,128)';
        g.fillRect(0, 0, N, N);
        for (let i = 0; i < 4500; i++) {
            const x = Math.random() * N;
            const y = Math.random() * N;
            const len = 60 + Math.random() * 320;
            const v = (128 + (Math.random() - .5) * 200) | 0;
            g.strokeStyle = `rgba(${v},${v},${v},${.3 + Math.random() * .5})`;
            g.lineWidth = .5 + Math.random();
            for (const dx of [0, -N]) { // drawn twice so streaks wrap round the tile's edge
                g.beginPath();
                g.moveTo(x + dx, y);
                g.lineTo(x + dx + len, y + (Math.random() - .5));
                g.stroke();
            }
        }
        const t = new CanvasTexture(cv);
        t.wrapS = t.wrapT = RepeatWrapping;
        t.repeat.set(1 / 13, 1 / 13); // the plinth's UVs are in centimetres: one tile per 13 cm
        t.anisotropy = 8;
        return t;
    })();
    M.body.roughnessMap = brushed;
    M.body.bumpMap = brushed;
    M.body.bumpScale = .7;

    // the body: a thick plate with a round well for the platter, milled out all the way through
    const plinth = (() => {
        const b = PLINTH.bevel, h = 2.9;
        const shape = roundedRect(PLINTH.w - b * 2, PLINTH.d - b * 2, PLINTH.r - b);
        const well = new Path();
        well.absarc(C.x, -C.z, WELL + b, 0, TAU, false);
        shape.holes.push(well);
        const geo = new ExtrudeGeometry(shape, { depth: h - b * 2, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 4, curveSegments: 64 });
        geo.rotateX(-Math.PI / 2);
        geo.translate(0, -h + b, 0);
        const m = new Mesh(geo, [M.body, M.side]);
        m.castShadow = m.receiveShadow = true;
        return m;
    })();
    layers.body.add(plinth);
    // a polished ring round the well
    const wellRing = new Mesh(new TorusGeometry(WELL + .16, .1, 8, 128), M.metal);
    wellRing.rotation.x = Math.PI / 2;
    wellRing.position.set(C.x, 0, C.z);
    layers.body.add(wellRing);

    // under it a narrow gap with a light in it, and the base
    const glowBand = slab(PLINTH.w - 1.1, PLINTH.d - 1.1, .42, PLINTH.r - .5, .02, M.glow);
    glowBand.position.y = -2.85;
    glowBand.castShadow = false;
    layers.base.add(glowBand);
    const tray = slab(PLINTH.w - .2, PLINTH.d - .2, 1, PLINTH.r - .1, .22, M.base);
    tray.position.y = -3.2;
    layers.base.add(tray);
    const cover = slab(PLINTH.w - 2.1, PLINTH.d - 2.1, .3, PLINTH.r - .9, .1, M.base);
    cover.position.y = -2.7;
    layers.base.add(cover);
    const ribs = new InstancedMesh(new BoxGeometry(1, .34, .5), M.base, 9);
    {
        const m = new Matrix4();
        for (let i = 0; i < 9; i++) {
            const long = i < 5;
            m.makeScale(long ? 39 : .5, 1, long ? 1 : 56).setPosition(long ? 0 : -16.5 + (i - 5) * 11, -2.6, long ? -12 + i * 6 : 0);
            ribs.setMatrixAt(i, m);
        }
    }
    ribs.receiveShadow = true;
    layers.base.add(ribs);
    for (const [x, z] of [[-19, 13.2], [19, 13.2], [-19, -13.2], [19, -13.2]]) {
        const damper = turned(1.1, .5, .12, M.accent, 32);
        damper.position.set(x, -2.72, z);
        layers.base.add(damper);
    }
    // turned feet: rubber, with a metal ring
    for (const [x, z] of [[-19, 13.6], [19, 13.6], [-19, -13.6], [19, -13.6]]) {
        const foot = turned(2.3, .62, .16, M.rubber, 40);
        foot.position.set(x, -PLINTH.h - 1.06, z);
        const ring = turned(2.05, .5, .1, M.metal, 40);
        ring.position.set(x, -PLINTH.h - .46, z);
        layers.base.add(foot, ring);
    }

    // soft shadow on the page under the player
    const shadowTex = (() => {
        // the blur has to fade out well inside the canvas, or the plane's edge shows
        const cv = document.createElement('canvas');
        cv.width = 512;
        cv.height = 420;
        const g = cv.getContext('2d');
        g.filter = 'blur(26px)';
        g.fillStyle = '#000';
        g.beginPath();
        g.roundRect(110, 100, 292, 220, 30);
        g.fill();
        const img = g.getImageData(0, 0, cv.width, cv.height);
        for (let i = 3; i < img.data.length; i += 4) if (img.data[i] < 6) img.data[i] = 0;
        g.putImageData(img, 0, 0);
        return new CanvasTexture(cv);
    })();
    const floorShadow = new Mesh(new PlaneGeometry(PLINTH.w * 1.75, PLINTH.d * 1.9),
        new MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: .32, depthWrite: false, color: 0x000000 }));
    floorShadow.rotation.x = -Math.PI / 2;
    floorShadow.position.set(0, -PLINTH.h - 1.07, 1.2);
    layers.base.add(floorShadow);
    // and the light from the gap, spilling onto the floor all round
    const spillTex = (() => {
        const cv = document.createElement('canvas');
        cv.width = 256;
        cv.height = 210;
        const g = cv.getContext('2d');
        g.filter = 'blur(17px)';
        g.fillStyle = '#fff';
        g.beginPath();
        g.roundRect(58, 52, 140, 106, 14);
        g.fill();
        g.fill();
        return new CanvasTexture(cv);
    })();
    const spill = new Mesh(new PlaneGeometry(PLINTH.w * 1.75, PLINTH.d * 1.9),
        new MeshBasicMaterial({ map: spillTex, transparent: true, opacity: 0, depthWrite: false }));
    spill.rotation.x = -Math.PI / 2;
    spill.position.set(0, -PLINTH.h - 1.05, 0);
    layers.base.add(spill);

    // ---- platter, mat and record ------------------------------------------------------

    const spinner = new Group();   // turns: platter, mat, record
    spinner.position.copy(C);
    deckRoot.add(spinner);

    spinner.add(layers.platter, layers.mat, layers.disc);

    // strobe dots round the platter's rim, like on the classic decks: four rows of dimples
    const strobeTex = (() => {
        const cv = document.createElement('canvas');
        cv.width = 2048;
        cv.height = 64;
        const g = cv.getContext('2d');
        g.fillStyle = '#7d828a';
        g.fillRect(0, 0, 2048, 64);
        for (const [y, n, r] of [[9, 90, 4.4], [25, 91, 4.4], [41, 92, 4.4], [56, 93, 4.4]]) {
            for (let i = 0; i < n; i++) {
                const x = ((i + .5) / n) * 2048;
                g.fillStyle = '#e9edf2';
                g.beginPath(); g.ellipse(x, y, r * 1.05, r, 0, 0, TAU); g.fill();
                g.fillStyle = 'rgba(20,22,26,.55)';
                g.beginPath(); g.arc(x, y - 1.2, r * .55, 0, TAU); g.fill();
            }
        }
        const t = new CanvasTexture(cv);
        t.colorSpace = SRGBColorSpace;
        t.wrapS = RepeatWrapping;
        t.repeat.set(2, 1);
        t.anisotropy = 8;
        return t;
    })();
    const platterSide = new MeshStandardMaterial({ map: strobeTex, roughness: .34, metalness: .9 });
    // turned from one piece: a rounded lip, the dotted band, a chamfer towards the mat
    const lathe = (pts, mat, seg = 128) => {
        const m = new Mesh(new LatheGeometry(pts.map(([x, y]) => new Vector2(x, y)), seg), mat);
        m.castShadow = m.receiveShadow = true;
        return m;
    };
    const platter = lathe([[0, 0], [14.6, 0], [15.5, .1], [15.78, .22], [15.78, 1.36], [15.9, 1.42], [15.9, 1.6], [15.78, 1.7], [15.36, 1.7], [15.3, 1.62], [0, 1.62]], M.metal);
    platter.position.y = PLATTER.y0;
    layers.platter.add(platter);
    platter.material = M.turned;
    const strobeBand = new Mesh(new CylinderGeometry(15.8, 15.8, 1.08, 128, 1, true), platterSide);
    strobeBand.position.y = PLATTER.y0 + .81;
    layers.platter.add(strobeBand);
    // seen when it's lifted: the hub and the magnet ring underneath
    const hub_ = lathe([[0, 0], [2.6, 0], [2.6, -.7], [2.1, -.9], [0, -.9]], M.steel, 48);
    hub_.position.y = PLATTER.y0;
    const magnet = lathe([[10.1, 0], [10.1, -.85], [9.3, -.85], [9.3, 0]], M.darkMetal, 96);
    magnet.position.y = PLATTER.y0;
    layers.platter.add(hub_, magnet);

    const mat = new Mesh(new CylinderGeometry(15.2, 15.2, .2, 128), M.felt);
    mat.position.y = MAT_TOP - .1;
    mat.receiveShadow = mat.castShadow = true;
    layers.mat.add(mat);
    const matPrint = decal(29, 29, (g, w, h, ink) => {
        const c = w / 2, u = w / 29;
        g.strokeStyle = g.fillStyle = ink.mat;
        g.lineWidth = u * .16;
        for (const r of [13.6, 13.1]) { g.beginPath(); g.arc(c, c, r * u, 0, TAU); g.stroke(); }
        g.lineWidth = u * .9;
        for (let i = 0; i < 60; i++) { g.beginPath(); g.arc(c, c, 11.9 * u, (i / 60) * TAU, ((i + .5) / 60) * TAU); g.stroke(); }
        g.font = `700 ${u * 5.1}px Inter, system-ui, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText('stole.cc', c, c + u * 5.6);
        g.lineWidth = u * .5;
        for (const r of [2.2, 3.4]) { g.beginPath(); g.arc(c, c - u * 3.4, r * u, 0, TAU); g.stroke(); }
        g.beginPath(); g.arc(c, c - u * 3.4, .9 * u, 0, TAU); g.fill();
    }, 34);
    matPrint.position.y = MAT_TOP + .012;
    layers.mat.add(matPrint);

    const spindle = lathe([[0, 0], [.36, 0], [.36, 1.15], [.3, 1.3], [.14, 1.4], [0, 1.42]], M.metal, 24);
    spindle.position.y = MAT_TOP - .2;
    layers.platter.add(spindle);

    // the grooves: roughness rings (glossy gaps between songs, smooth lead-in and run-out)
    // and a circular anisotropy map, which gives vinyl its light streak across the grooves
    const MAP = 1024;
    const rOf = (px) => (px / (MAP / 2)) * RECORD.r;
    const roughTex = (() => {
        const cv = document.createElement('canvas');
        cv.width = cv.height = MAP;
        const g = cv.getContext('2d');
        g.fillStyle = 'rgb(70,70,70)';
        g.fillRect(0, 0, MAP, MAP);
        const gaps = [12.1, 9.4];
        for (let px = MAP / 2; px > 0; px--) {
            const r = rOf(px);
            let v;
            if (r > GROOVES.lead) v = 50;                                // the edge and lead-in
            else if (r < GROOVES.runout) v = 40;                         // run-out
            else if (gaps.some((x) => Math.abs(r - x) < .09)) v = 34;     // between songs
            else v = 92 + (Math.random() - .5) * 26;                    // grooves
            g.strokeStyle = `rgb(${v | 0},${v | 0},${v | 0})`;
            g.lineWidth = 1.2;
            g.beginPath();
            g.arc(MAP / 2, MAP / 2, px, 0, TAU);
            g.stroke();
        }
        const t = new CanvasTexture(cv);
        t.anisotropy = 8;
        return t;
    })();
    const anisoTex = (() => {
        const N = 512;
        const data = new Uint8Array(N * N * 4);
        for (let y = 0; y < N; y++) {
            for (let x = 0; x < N; x++) {
                const dx = (x + .5) / N - .5;
                const dy = (y + .5) / N - .5;
                const len = Math.hypot(dx, dy) || 1;
                const r = len * 2 * RECORD.r;
                const i = (y * N + x) * 4;
                data[i] = ((-dy / len) * .5 + .5) * 255;   // along the groove
                data[i + 1] = ((dx / len) * .5 + .5) * 255;
                data[i + 2] = r > GROOVES.lead || r < GROOVES.runout ? 90 : 255;
                data[i + 3] = 255;
            }
        }
        const t = new DataTexture(data, N, N, RGBAFormat);
        t.minFilter = LinearMipmapLinearFilter;
        t.magFilter = LinearFilter;
        t.generateMipmaps = true;
        t.needsUpdate = true;
        return t;
    })();
    // a picture disc: the cover printed across the whole record, under clear, grooved vinyl
    const DISC_PX = 2048;
    const discCanvas = document.createElement('canvas');
    discCanvas.width = discCanvas.height = DISC_PX;
    const discTex = new CanvasTexture(discCanvas);
    discTex.colorSpace = SRGBColorSpace;
    discTex.anisotropy = 8;
    const vinylTop = new MeshPhysicalMaterial({
        color: 0xffffff, map: discTex, roughness: .62, roughnessMap: roughTex, metalness: 0,
        anisotropy: .7, anisotropyMap: anisoTex,
        clearcoat: .55, clearcoatRoughness: .18, specularIntensity: .8,
    });

    const record = new Group();
    record.position.y = MAT_TOP;
    layers.disc.add(record);
    const recordFace = new Mesh(new CircleGeometry(RECORD.r, 256), vinylTop);
    recordFace.rotation.x = -Math.PI / 2;
    recordFace.position.y = RECORD.h;
    recordFace.receiveShadow = true;
    record.add(recordFace);
    const recordEdge = new Mesh(new CylinderGeometry(RECORD.r, RECORD.r, RECORD.h, 160, 1, true), M.vinylEdge);
    recordEdge.position.y = RECORD.h / 2;
    recordEdge.castShadow = true;
    record.add(recordEdge);
    const recordMats = [vinylTop, M.vinylEdge];

    // ---- tone arm: an S-shaped tube in a gimbal, the weight at its back, a finger lift at its head ------

    // a cylinder with rounded edges, so the parts look turned rather than cut
    function turned(r, h, edge, mat, seg = 48) {
        const pts = [new Vector2(0, 0)];
        for (let i = 0; i <= 5; i++) {
            const a = (Math.PI / 2) * (i / 5);
            pts.push(new Vector2(r - edge + Math.sin(a) * edge, edge - Math.cos(a) * edge));
        }
        for (let i = 0; i <= 5; i++) {
            const a = (Math.PI / 2) * (i / 5);
            pts.push(new Vector2(r - edge + Math.cos(a) * edge, h - edge + Math.sin(a) * edge));
        }
        pts.push(new Vector2(0, h));
        const m = new Mesh(new LatheGeometry(pts, seg), mat);
        m.castShadow = true;
        return m;
    }
    const part = (geo, mat, x = 0, y = 0, z = 0) => {
        const m = new Mesh(geo, mat);
        m.position.set(x, y, z);
        m.castShadow = true;
        return m;
    };

    const armBase = layers.arm;
    armBase.position.copy(PIVOT);
    // its foot: a stepped dial with a knurled edge
    const plate = turned(4, .3, .12, M.side, 96);
    plate.receiveShadow = true;
    const dial = turned(3.1, .62, .1, M.base, 96);
    dial.position.y = .28;
    dial.receiveShadow = true;
    armBase.add(plate, dial);
    const knurl = new InstancedMesh(new BoxGeometry(.13, .42, .16), M.base, 72);
    {
        const m = new Matrix4();
        for (let i = 0; i < 72; i++) {
            const a = (i / 72) * TAU;
            m.makeRotationY(-a).setPosition(Math.cos(a) * 3.11, .56, Math.sin(a) * 3.11);
            knurl.setMatrixAt(i, m);
        }
    }
    armBase.add(knurl);
    const column = turned(1.05, ARM.y - .9, .2, M.metal);
    column.position.y = .85;
    armBase.add(column);
    // the anti-skating knob and the cue lever beside it
    const skate = turned(.78, .62, .12, M.metal, 36);
    skate.position.set(3.3, .3, 3.4);
    armBase.add(skate, part(new BoxGeometry(.07, .06, .6), M.black, 3.3, .93, 3.65));
    const cuePost = turned(.3, 1.5, .1, M.metal, 24);
    cuePost.position.set(4.2, .1, .9);
    const cue = part(new CylinderGeometry(.09, .11, 3, 12), M.arm, 4.2, 1.72, 2.1);
    cue.rotation.x = Math.PI / 2 - .22;
    armBase.add(cuePost, cue, part(new SphereGeometry(.2, 16, 12), M.accent, 4.2, 1.4, 3.55));

    const armYaw = new Group();      // swings across the record
    armYaw.position.y = ARM.y;
    armBase.add(armYaw);
    const armPitch = new Group();    // lifts and lowers
    armYaw.add(armPitch);

    // the gimbal: an upright yoke that swings with the arm, a ring in it, and the bearing across
    const yoke = part(new TorusGeometry(1.42, .17, 12, 48, Math.PI), M.metal, 0, -.1, 0);
    yoke.rotation.z = Math.PI;
    armYaw.add(yoke);
    for (const x of [-1.42, 1.42]) {
        const cap = turned(.36, .5, .1, M.metal, 24);
        cap.rotation.z = x < 0 ? Math.PI / 2 : -Math.PI / 2;
        cap.position.x = x * .92;
        armYaw.add(cap);
    }
    const ring = part(new TorusGeometry(1.02, .15, 12, 48), M.steel);
    ring.rotation.x = 0;
    armPitch.add(ring);
    const hub = turned(.52, 1.5, .14, M.arm, 32);
    hub.rotation.x = Math.PI / 2;
    hub.position.z = -.75;
    armPitch.add(hub);

    // the tube: straight from the bearing, out, and back in to meet the headshell at its angle
    const HEAD_TILT = -22 * DEG;
    const neck = new Vector3(-Math.sin(HEAD_TILT) * 2.5, 0, ARM.len - Math.cos(HEAD_TILT) * 2.5);
    const tubePath = new CatmullRomCurve3([
        new Vector3(0, 0, .5), new Vector3(0, 0, 4), new Vector3(0, 0, 8.4), new Vector3(.5, 0, 11.6),
        new Vector3(1.55, 0, 14.6), new Vector3(1.86, 0, 17.2), new Vector3(neck.x + .42, 0, neck.z - 1.05), neck,
    ], false, 'centripetal');
    const tube = new Mesh(new TubeGeometry(tubePath, 72, .21, 14), M.metal);
    tube.castShadow = true;
    armPitch.add(tube);
    // behind the bearing: the stub, the weight with its ribbed grip and its ring of numbers
    const stub = part(new CylinderGeometry(.24, .24, 4.2, 16), M.metal, 0, 0, -2.6);
    stub.rotation.x = Math.PI / 2;
    armPitch.add(stub);
    const weight = lathe([[0, 0], [1.05, 0], [1.2, .12], ...Array.from({ length: 15 }, (_, i) => [i % 2 ? 1.2 : 1.27, .16 + i * .075]), [1.2, 1.28], [1.2, 1.7], [1.08, 1.86], [0, 1.86]], M.arm, 64);
    weight.rotation.x = -Math.PI / 2;
    weight.position.z = -2.35;
    armPitch.add(weight);
    const scaleTex = (() => {
        const cv = document.createElement('canvas');
        cv.width = 1024;
        cv.height = 48;
        const g = cv.getContext('2d');
        g.fillStyle = '#0c0d0f';
        g.fillRect(0, 0, 1024, 48);
        g.fillStyle = '#e8ebef';
        g.font = '600 24px Inter, system-ui, sans-serif';
        g.textAlign = 'center';
        for (let i = 0; i < 40; i++) g.fillRect(i * 25.6, 0, 3, i % 4 ? 10 : 18);
        for (let i = 0; i < 10; i++) g.fillText(String((i * .5) % 4), i * 102.4 + 51, 42);
        const t = new CanvasTexture(cv);
        t.colorSpace = SRGBColorSpace;
        return t;
    })();
    const scale = part(new CylinderGeometry(1.06, 1.06, .42, 48, 1, true), new MeshStandardMaterial({ map: scaleTex, roughness: .5 }), 0, 0, -2.12);
    scale.rotation.x = Math.PI / 2;
    armPitch.add(scale);

    // headshell: a collar, a tapered plate with three slots, turned in by the offset angle so the
    // stylus sits along the groove
    const head = new Group();
    head.position.z = ARM.len;
    head.rotation.y = HEAD_TILT;
    armPitch.add(head);
    const collar = turned(.36, .9, .1, M.metal, 28);
    collar.rotation.x = Math.PI / 2;
    collar.position.z = -3.1;
    head.add(collar);
    const shellShape = new Shape();
    shellShape.moveTo(-.72, -1.25);
    shellShape.lineTo(.72, -1.25);
    shellShape.quadraticCurveTo(.94, -1.25, .92, -1);
    shellShape.lineTo(.8, 1.1);
    shellShape.quadraticCurveTo(.74, 1.75, .3, 2.3);
    shellShape.lineTo(-.3, 2.3);
    shellShape.quadraticCurveTo(-.74, 1.75, -.8, 1.1);
    shellShape.lineTo(-.92, -1);
    shellShape.quadraticCurveTo(-.94, -1.25, -.72, -1.25);
    for (const x of [-.42, 0, .42]) {
        const h = new Path();
        h.absarc(x, .75, .1, 0, Math.PI, false);
        h.absarc(x, -.35, .1, Math.PI, TAU, false);
        shellShape.holes.push(h);
    }
    const shellGeo = new ExtrudeGeometry(shellShape, { depth: .14, bevelEnabled: true, bevelThickness: .05, bevelSize: .05, bevelSegments: 3, curveSegments: 10 });
    shellGeo.rotateX(-Math.PI / 2);
    const shell = new Mesh(shellGeo, M.arm);
    shell.position.y = -.1;
    shell.castShadow = true;
    head.add(shell);
    // the cartridge: a body, a coloured nose, four pins at its back, the stylus on its cantilever
    const cart = slab(1.12, 1.5, .72, .16, .07, M.chip);
    cart.position.set(0, -.18, -.05);
    const nose = slab(.86, .78, .58, .14, .07, M.accent);
    nose.position.set(0, -.5, .72);
    head.add(cart, nose);
    for (const [x, y] of [[-.26, -.36], [.26, -.36], [-.26, -.68], [.26, -.68]]) {
        const pin = part(new CylinderGeometry(.045, .045, .34, 8), M.copper, x, y, -.94);
        pin.rotation.x = Math.PI / 2;
        head.add(pin);
    }
    const stylus = new Mesh(new CylinderGeometry(.045, .012, .4, 8), M.metal);
    stylus.position.set(0, -1.27, .62);
    head.add(stylus);
    // a thin finger lift, curving up and out from the side of the headshell
    const lift = new Mesh(new TubeGeometry(new CatmullRomCurve3([
        new Vector3(.8, 0, -.2), new Vector3(1.3, .05, -.05), new Vector3(1.7, .4, .05),
    ]), 16, .06, 8), M.metal);
    lift.castShadow = true;
    head.add(lift);

    // arm rest: a slim post with an open clip the tube settles into
    const restZ = 7.2;
    const restPost = turned(.24, ARM.y - .5, .08, M.metal, 24);
    restPost.position.set(0, .2, restZ);
    const clip = part(new TorusGeometry(.42, .12, 10, 28, Math.PI * 1.25), M.black, 0, ARM.y + .02, restZ);
    clip.rotation.z = Math.PI * .875;
    armBase.add(part(new BoxGeometry(.9, .3, restZ), M.side, 0, .15, restZ / 2), restPost, clip);

    // ---- controls on the plinth ------------------------------------------------------

    const startBtn = slab(4.2, 2.7, .6, .42, .14, M.trim);
    startBtn.position.set(-18.6, .45, 14.6);
    layers.body.add(slab(4.7, 3.2, .1, .6, .04, M.base).translateX(-18.6).translateY(.05).translateZ(14.6), startBtn);
    // the two signs you'd look for, printed large enough to read
    const startText = decal(4, 2.4, (g, w, h, ink) => {
        g.fillStyle = ink.strong;
        const u = h * .19, y = h / 2;
        g.beginPath();
        g.moveTo(w * .36 - u, y - u); g.lineTo(w * .36 + u * .8, y); g.lineTo(w * .36 - u, y + u);
        g.closePath();
        g.fill();
        g.fillRect(w * .57, y - u, u * .62, u * 2);
        g.fillRect(w * .57 + u * 1.15, y - u, u * .62, u * 2);
    });
    startText.position.set(0, .012, 0); // rides on the key, so it goes down with it
    startBtn.add(startText);

    // the strobe lamp by the platter's rim: a turned tower with a window, lit while it plays
    const lamp = new Group();
    lamp.position.set(-19.9, 0, 10.35);
    const lampBody = turned(1.1, 1.5, .2, M.metal, 40);
    const lampEye = part(new BoxGeometry(.2, .7, .9), M.led, .98, .85, 0);
    lamp.add(lampBody, lampEye);
    lamp.rotation.y = Math.atan2(lamp.position.z - C.z, C.x - lamp.position.x);
    layers.body.add(lamp);

    // a small screen set into the plinth: what's on, how far in, and the sound as bars
    const SCREEN = { w: 11, d: 3.1, x: 14.2, z: 14.75, px: 704, py: 192 };
    const screenCanvas = document.createElement('canvas');
    screenCanvas.width = SCREEN.px;
    screenCanvas.height = SCREEN.py;
    const screenTex = new CanvasTexture(screenCanvas);
    screenTex.colorSpace = SRGBColorSpace;
    screenTex.anisotropy = 8;
    const screenFrame = slab(SCREEN.w + .7, SCREEN.d + .7, .3, .5, .08, M.base);
    screenFrame.position.set(SCREEN.x, .12, SCREEN.z);
    const screenGlass = new Mesh(new PlaneGeometry(SCREEN.w, SCREEN.d), new MeshPhysicalMaterial({
        color: 0x020304, emissive: 0xffffff, emissiveMap: screenTex, emissiveIntensity: 1, roughness: .12, clearcoat: 1, clearcoatRoughness: .05, envMapIntensity: .5,
    }));
    screenGlass.rotation.x = -Math.PI / 2;
    screenGlass.position.set(SCREEN.x, .135, SCREEN.z);
    layers.body.add(screenFrame, screenGlass);

    // the fader on the right is the volume: a slot, its scale, and a knob you can drag
    const FADER = { x: 20.4, z: 5.2, len: 11 };
    const slot = slab(.42, FADER.len + 1, .04, .2, .01, M.black);
    slot.position.set(FADER.x, .03, FADER.z);
    const knob = slab(1.7, 1, .62, .2, .1, M.arm);
    const knobLine = part(new BoxGeometry(1.5, .02, .09), M.accent, 0, .01, 0);
    knobLine.castShadow = false;
    knob.add(knobLine);
    knob.position.set(FADER.x, .62, FADER.z);
    const ticks = decal(2.4, FADER.len + .4, (g, w, h, ink) => {
        for (let i = 0; i <= 20; i++) {
            const y = h * (.018 + .964 * (i / 20)), long = i % 5 === 0;
            g.fillStyle = long ? ink.strong : ink.soft;
            for (const side of [-1, 1]) g.fillRect(w / 2 + side * w * (long ? .37 : .3) - (long ? w * .11 : w * .05), y - 2, long ? w * .22 : w * .1, long ? 5 : 3);
        }
    });
    ticks.position.set(FADER.x, .012, FADER.z);
    layers.body.add(slot, knob, ticks);
    const faderHit = new Mesh(new BoxGeometry(2.6, 1.4, FADER.len + 1.6), new MeshBasicMaterial({ visible: false }));
    faderHit.position.copy(slot.position).setY(.4);
    layers.body.add(faderHit);
    let volume = .7;
    const placeKnob = () => { knob.position.z = FADER.z + FADER.len * (.5 - volume); };
    placeKnob();

    // the name, on the front of the plinth and small in the corner of the top
    const brand = textDecal('stole.cc', 7, 1.4, { size: 58, weight: 650, align: 'left' });
    brand.position.set(-10.6, .005, -15.6);
    brand.position.x = -18.9;
    layers.body.add(brand);
    const badge = textDecal('stole.cc', 9, 1.9, { size: 84, weight: 650, align: 'center' });
    badge.rotation.x = 0;
    badge.position.set(0, -1.45, PLINTH.d / 2 + .012);
    layers.body.add(badge);

    // ---- what's inside: the board, the motor, the power supply. Built when it's first shown -------------

    let insides = false;
    function buildInsides() {
        if (insides) return;
        insides = true;
        const top = -2.2;   // the board's upper side
        const N = 1024;
        const cv = document.createElement('canvas');
        cv.width = N;
        cv.height = Math.round((N * 31) / 42);
        const g = cv.getContext('2d');
        const px = N / 42, at = (x, z) => [(x + 21) * px, (z + 15.5) * px];
        let seed = 5;
        const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        g.fillStyle = '#07231f';
        g.fillRect(0, 0, N, cv.height);
        // conductors: out from the motor, bending at 45 degrees like any board's
        g.lineJoin = 'round';
        const [mx, my] = at(C.x, C.z);
        for (let i = 0; i < 150; i++) {
            const a = rnd() * TAU, r0 = (10 + rnd() * 1.5) * px;
            let x = mx + Math.cos(a) * r0, y = my + Math.sin(a) * r0, d = Math.round(a / (Math.PI / 4));
            g.strokeStyle = rnd() > .3 ? '#1f6b52' : '#c79a4a';
            g.lineWidth = rnd() > .8 ? 5 : 2;
            g.beginPath();
            g.moveTo(x, y);
            for (let k = 0; k < 4; k++) {
                const l = (1 + rnd() * 5) * px;
                x += Math.cos(d * Math.PI / 4) * l; y += Math.sin(d * Math.PI / 4) * l;
                g.lineTo(x, y);
                d += rnd() > .5 ? 1 : -1;
            }
            g.stroke();
            g.fillStyle = '#e2b865';
            g.beginPath(); g.arc(x, y, 5, 0, TAU); g.fill();
            g.fillStyle = '#07231f';
            g.beginPath(); g.arc(x, y, 2, 0, TAU); g.fill();
        }
        g.fillStyle = 'rgba(235,245,240,.85)';
        g.font = '600 20px ui-monospace, Menlo, monospace';
        g.fillText('STOLE.CC  MAIN  REV 9', ...at(5.6, -13.6));
        g.strokeStyle = 'rgba(235,245,240,.5)';
        g.lineWidth = 2;
        for (const [x, z, w, h] of [[8, -4, 5.2, 5.2], [15, -5, 3.4, 5], [9, 5, 7, 2.6], [-19.5, -13, 6, 5]]) { const [a, b] = at(x, z); g.strokeRect(a, b, w * px, h * px); }
        const tex = new CanvasTexture(cv);
        tex.colorSpace = SRGBColorSpace;
        tex.anisotropy = 8;
        const face = new MeshStandardMaterial({ map: tex, roughness: .45, metalness: .25 });
        const edge = new MeshStandardMaterial({ color: 0x0a2a24, roughness: .6 });
        const board = part(new BoxGeometry(42, .22, 31), [edge, edge, face, edge, edge, edge], 0, top - .11, 0);
        board.receiveShadow = true;
        layers.board.add(board);

        const m = new Matrix4();
        const many = (geo, mat, list) => {
            const inst = new InstancedMesh(geo, mat, list.length);
            list.forEach(([x, y, z, sx = 1, sy = 1, sz = 1, ry = 0], i) => {
                m.makeRotationY(ry).scale(new Vector3(sx, sy, sz)).setPosition(x, y, z);
                inst.setMatrixAt(i, m);
            });
            inst.castShadow = inst.receiveShadow = true;
            layers.board.add(inst);
            return inst;
        };
        // the motor: twelve wound coils round the bearing, on a steel plate
        const stator = lathe([[0, 0], [9.1, 0], [9.1, .18], [8.7, .28], [0, .28]], M.steel, 96);
        stator.position.set(C.x, top, C.z);
        layers.board.add(stator);
        const coils = Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * TAU; return [C.x + Math.cos(a) * 6.3, top + .3, C.z + Math.sin(a) * 6.3, 1, 1, 1, -a]; });
        const wound = [];
        for (let i = 0; i <= 10; i++) wound.push(new Vector2(1.3 + (i % 2 ? .07 : 0), .08 + i * .1));
        const coilGeo = new LatheGeometry([new Vector2(.62, .08), ...wound, new Vector2(.62, 1.08)], 28);
        coilGeo.scale(1.25, 1, .92);
        many(coilGeo, M.copper, coils);
        const core = new CylinderGeometry(.62, .62, 1.32, 20);
        core.scale(1.25, 1, .92);
        core.translate(0, .66, 0);
        many(core, M.steel, coils);
        const bearing = lathe([[0, 0], [2.3, 0], [2.3, .5], [1.4, .7], [1.2, 1.9], [.5, 2], [0, 2]], M.metal, 48);
        bearing.position.set(C.x, top + .28, C.z);
        layers.board.add(bearing);
        // chips and their legs
        const chips = [[10.6, -1.4, 4.4, 4.4], [16.7, -2.5, 2.6, 4.2], [12.5, 6.3, 6, 1.8], [17.6, 3.6, 2.2, 2.2], [-17.2, 11, 2.6, 1.6], [6.6, -11.6, 2.2, 1.6], [18.4, 9.4, 2, 3]];
        many(new RoundedBoxGeometry(1, .5, 1, 2, .06).translate(0, .25, 0), M.chip, chips.map(([x, z, w, d]) => [x, top + .06, z, w, 1, d]));
        const legs = [];
        for (const [x, z, w, d] of chips) {
            for (let k = -d / 2 + .3; k < d / 2 - .1; k += .42) for (const s_ of [-1, 1]) legs.push([x + s_ * (w / 2 + .14), top + .07, z + k]);
            for (let k = -w / 2 + .3; k < w / 2 - .1; k += .42) for (const s_ of [-1, 1]) legs.push([x + k, top + .07, z + s_ * (d / 2 + .14), .6, 1, 1.6]);
        }
        many(new BoxGeometry(.3, .1, .18), M.metal, legs);
        // the power supply: a ring transformer, capacitors, a heat sink
        const toroid = part(new TorusGeometry(2, .95, 18, 48), M.copper, -16.6, top + .95, -10.6);
        toroid.rotation.x = Math.PI / 2;
        layers.board.add(toroid);
        const caps = [[-11.6, -13.4, 1], [-9.4, -13.6, 1], [-7.2, -13.7, .8], [8.8, -8.4, .7], [10.4, -8.4, .7], [12, -8.4, .7], [19.4, -8, .8], [19.4, -10.2, .8], [-19.6, 5.6, .6], [-19.6, 7.4, .6]];
        many(new CylinderGeometry(.9, .9, 2, 24).translate(0, 1, 0), M.chip, caps.map(([x, z, k]) => [x, top, z, k, k * .95, k]));
        many(new CylinderGeometry(.84, .84, .06, 24).translate(0, 2.01, 0), M.steel, caps.map(([x, z, k]) => [x, top, z, k, k * .95, k]));
        many(new BoxGeometry(.2, 1.7, 4.6).translate(0, .85, 0), M.darkMetal, Array.from({ length: 9 }, (_, i) => [13 + i * .62, top, -12.4]));
        // small parts, scattered like they are on any board
        const bits = [];
        for (let i = 0; i < 150; i++) {
            const x = -20 + rnd() * 40, z = -14.5 + rnd() * 29;
            if (Math.hypot(x - C.x, z - C.z) < 10 || chips.some(([a, b, w, d]) => Math.abs(x - a) < w / 2 + .7 && Math.abs(z - b) < d / 2 + .6)) continue;
            bits.push([x, top, z, .7 + rnd(), 1, .7 + rnd() * .6, rnd() > .5 ? Math.PI / 2 : 0]);
        }
        many(new BoxGeometry(.34, .22, .2).translate(0, .11, 0), M.steel, bits);
        // a flat cable up to the screen
        for (const [k, mat] of [[0, M.accent], [1, M.steel]]) {
            const wires = new InstancedMesh(new BoxGeometry(.2, .07, 5.4), mat, 6);
            for (let i = 0; i < 6; i++) wires.setMatrixAt(i, m.makeRotationX(-.16).setPosition(SCREEN.x - 2.2 + (i * 2 + k) * .22, top + .55, 11.6));
            wires.castShadow = true;
            layers.board.add(wires);
        }
        // the axis everything sits on, as on a drawing
        const pts = [];
        for (let y = -20; y < 24; y += 1) pts.push(new Vector3(C.x, y, C.z), new Vector3(C.x, y + .55, C.z));
        axis = new LineSegments(new BufferGeometry().setFromPoints(pts), new LineBasicMaterial({ color: M.accent.color, transparent: true, opacity: 0 }));
        deckRoot.add(axis);
    }
    let axis = null;

    // something printed onto the plinth, repainted in the theme's inks
    function decal(w, h, paint, dpc = 96) {
        const cv = document.createElement('canvas');
        cv.width = Math.round(w * dpc);
        cv.height = Math.round(h * dpc);
        const tex = new CanvasTexture(cv);
        tex.colorSpace = SRGBColorSpace;
        tex.anisotropy = 8;
        const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
        m.rotation.x = -Math.PI / 2;
        m.userData.paint = (ink) => {
            const g = cv.getContext('2d');
            g.clearRect(0, 0, cv.width, cv.height);
            paint(g, cv.width, cv.height, ink);
            tex.needsUpdate = true;
        };
        decals.push(m);
        return m;
    }
    function textDecal(text, w, h, { size, weight, align = 'center' }) {
        return decal(w, h, (g, cw, ch, ink) => {
            g.fillStyle = ink.soft;
            g.font = `${weight} ${size * 1.5}px Inter, system-ui, sans-serif`;
            g.textAlign = align;
            g.textBaseline = 'middle';
            if ('letterSpacing' in g) g.letterSpacing = '3px';
            g.fillText(text, align === 'right' ? cw - 6 : cw / 2, ch / 2 + 3);
        });
    }

    // ---- light --------------------------------------------------------------------

    const key = new DirectionalLight(0xffffff, 2.1);
    key.position.set(-26, 52, 26);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -34;
    key.shadow.camera.right = 34;
    key.shadow.camera.top = 30;
    key.shadow.camera.bottom = -30;
    key.shadow.camera.near = 20;
    key.shadow.camera.far = 120;
    key.shadow.radius = 5;
    key.shadow.bias = -.0004;
    key.shadow.normalBias = .03;
    scene.add(key);
    // a low light from behind, grazing the grooves
    const rim = new DirectionalLight(0xffffff, .9);
    rim.position.set(34, 18, -30);
    scene.add(rim);


    // ---- the picture disc: printed for each song from its cover ---------------------------

    const covers = new Map();
    function loadCover(url) {
        if (!url) return Promise.resolve(null);
        if (!covers.has(url)) {
            covers.set(url, new Promise((ok) => {
                const img = new Image();
                img.crossOrigin = 'anonymous';
                img.decoding = 'async';
                img.onload = () => ok(img);
                img.onerror = () => ok(null);
                img.src = url;
            }));
        }
        return covers.get(url);
    }

    // small print running along the rim, centred at the top
    function rimText(g, text, radius, px, color) {
        g.save();
        g.fillStyle = color;
        g.font = `600 ${px}px Inter, system-ui, sans-serif`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        const spacing = px * .18;
        const chars = [...text];
        const widths = chars.map((ch) => g.measureText(ch).width);
        const total = widths.reduce((a, w) => a + w + spacing, -spacing);
        let a = -total / radius / 2;
        g.translate(DISC_PX / 2, DISC_PX / 2);
        chars.forEach((ch, i) => {
            g.save();
            g.rotate(a + widths[i] / 2 / radius);
            g.translate(0, -radius);
            g.fillText(ch, 0, 0);
            g.restore();
            a += (widths[i] + spacing) / radius;
        });
        g.restore();
    }

    const cmPx = DISC_PX / 2 / RECORD.r; // canvas pixels per centimetre of record

    function paintDisc(g, t, img) {
        const N = DISC_PX;
        const R = N / 2;
        g.clearRect(0, 0, N, N);
        g.save();
        g.beginPath();
        g.arc(R, R, R, 0, TAU);
        g.clip();
        g.fillStyle = t?.bg || '#1b1b1d';
        g.fillRect(0, 0, N, N);
        if (img) g.drawImage(img, 0, 0, N, N);
        else if (t) {
            g.fillStyle = t.accent || t.fg || '#888';
            g.globalAlpha = .5;
            g.beginPath();
            g.arc(R, R, R * .62, 0, TAU);
            g.fill();
            g.globalAlpha = 1;
        }
        // grooves pressed over the print: fine rings, with the gaps between songs a little deeper
        for (let r = GROOVES.runout * cmPx; r < GROOVES.lead * cmPx; r += 3) {
            g.strokeStyle = (r / 3) % 2 < 1 ? 'rgba(0,0,0,.07)' : 'rgba(255,255,255,.035)';
            g.lineWidth = 1.4;
            g.beginPath();
            g.arc(R, R, r, 0, TAU);
            g.stroke();
        }
        for (const cm of [12.1, 9.4]) {
            g.strokeStyle = 'rgba(0,0,0,.22)';
            g.lineWidth = 3;
            g.beginPath();
            g.arc(R, R, cm * cmPx, 0, TAU);
            g.stroke();
        }
        // the clear rim, darker where the print stops
        const rim = g.createRadialGradient(R, R, GROOVES.lead * cmPx, R, R, R);
        rim.addColorStop(0, 'rgba(8,8,10,0)');
        rim.addColorStop(.35, 'rgba(8,8,10,.55)');
        rim.addColorStop(1, 'rgba(8,8,10,.85)');
        g.fillStyle = rim;
        g.fillRect(0, 0, N, N);
        g.restore();
        if (t) rimText(g, `${t.title}  ·  ${t.artist}  ·  33⅓`.toUpperCase(), (GROOVES.lead + .2) * cmPx, 22, 'rgba(255,255,255,.62)');
        // the centre: a thin pressing ring and the spindle hole
        g.strokeStyle = 'rgba(255,255,255,.22)';
        g.lineWidth = 2;
        g.beginPath();
        g.arc(R, R, 1.1 * cmPx, 0, TAU);
        g.stroke();
        g.fillStyle = '#0c0c0d';
        g.beginPath();
        g.arc(R, R, .4 * cmPx, 0, TAU);
        g.fill();
    }

    // printed off to the side first, so the record on the deck doesn't change while it's still showing
    const nextCanvas = document.createElement('canvas');
    nextCanvas.width = nextCanvas.height = DISC_PX;
    let printTurn = 0;
    async function printDisc(t) {
        const turn = ++printTurn;
        const url = t?.art ? t.art.replace(/\/\d+x\d+bb\.\w+$/, '/1200x1200bb.webp') : '';
        try { await document.fonts?.load('600 22px Inter'); } catch { /* system font then */ }
        const img = await loadCover(url);
        if (turn !== printTurn) return false;
        paintDisc(nextCanvas.getContext('2d'), t, img);
        return true;
    }
    let markShown;
    const firstShown = new Promise((ok) => { markShown = ok; });
    function showPrinted() {
        markShown();
        const g = discCanvas.getContext('2d');
        g.clearRect(0, 0, DISC_PX, DISC_PX);
        g.drawImage(nextCanvas, 0, 0);
        discTex.needsUpdate = true;
    }

    // ---- camera: the whole deck in view, also when it's turned as far as it goes -----------

    // At rest it looks down from the front; as the deck comes apart it goes lower and round, so the
    // layers stand clear of each other. The canvas may be taller than its host (the page makes room
    // under it for the layers): at rest the deck stays framed in the host's part of it.

    const target = new Vector3(0, -1.6, 1.2);
    const targetApart = new Vector3(-1.2, -.6, 0);
    const EL = { rest: .98, apart: .5 };
    const viewFrom = (az, el) => new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
    const corners = [];
    for (const x of [-PLINTH.w / 2, PLINTH.w / 2]) for (const y of [-PLINTH.h - 1, ARM.y + 1]) for (const z of [-PLINTH.d / 2, PLINTH.d / 2]) corners.push(new Vector3(x, y, z));
    const poses = [];
    for (const yawP of [-TURN.yaw, 0, TURN.yaw]) for (const tiltP of [TURN.tiltDown, 0, TURN.tiltUp]) poses.push(new Euler(tiltP, yawP, 0));
    const framingPoints = poses.flatMap((e) => corners.map((c) => c.clone().applyEuler(e)));
    // the layers at their furthest apart, seen from any side it turns to
    const apartPoints = [];
    for (const az of [-.6, -.3, 0, .3, .6]) {
        const e = new Euler(0, az, 0);
        for (const [y, w, d] of [[-PLINTH.h - 1 + APART.base, PLINTH.w / 2, PLINTH.d / 2], [ARM.y + 1 + APART.arm, 20, 13]]) {
            for (const x of [-w, w]) for (const z of [-d, d]) apartPoints.push(new Vector3(x, y, z).applyEuler(e));
        }
        for (const a of [0, 1.57, 3.14, 4.71]) apartPoints.push(new Vector3(C.x + Math.cos(a) * 15, RECORD_TOP + APART.disc, C.z + Math.sin(a) * 15).applyEuler(e));
    }
    const cam = { rest: 100, apart: 140, w: 1, h: 1, extra: 0 };
    function fit(points, tgt, el, limitX, limitY) {
        const from = viewFrom(.16, el), p = new Vector3();
        let lo = 40, hi = 600;
        for (let i = 0; i < 22; i++) {
            const dist = (lo + hi) / 2;
            camera.position.copy(tgt).addScaledVector(from, dist);
            camera.lookAt(tgt);
            camera.updateMatrixWorld();
            const fits = points.every((c) => { p.copy(c).project(camera); return Math.abs(p.x) < limitX && Math.abs(p.y) < limitY; });
            if (fits) hi = dist; else lo = dist;
        }
        return hi;
    }
    function frame() {
        const w = host.clientWidth || 1;
        const h = host.clientHeight || 1;
        const full = Math.max(h, canvas.clientHeight || h);
        renderer.setSize(w, full, false);
        cam.w = w; cam.h = h; cam.extra = full - h;
        camera.clearViewOffset();
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        cam.rest = fit(framingPoints, target, EL.rest, .98, .97);
        cam.apart = fit(apartPoints, targetApart, EL.apart, .97, (full / h) * .95);
        wake();
    }
    const tgt = new Vector3();
    function aim(e, orbit) {
        tgt.lerpVectors(target, targetApart, e);
        camera.position.copy(tgt).addScaledVector(viewFrom(.16 + orbit, lerp(EL.rest, EL.apart, e)), lerp(cam.rest, cam.apart, e));
        camera.lookAt(tgt);
        camera.setViewOffset(cam.w, cam.h, 0, (-cam.extra / 2) * e, cam.w, cam.h + cam.extra);
    }

    // ---- keyframes ---------------------------------------------------------------------
    // Every move is a tween: a fixed duration on an easing curve, chained into sequences, so it
    // lands exactly where it should, the same way every time.

    const motion = () => !opts.reduceMotion?.matches;
    const tweens = new Set();
    function tween(ms, ease, apply) {
        return new Promise((done) => {
            tweens.add({ t0: performance.now(), ms: motion() ? ms : 1, ease, apply, done });
            wake();
        });
    }
    function stepTweens(now) {
        for (const tw of tweens) {
            const k = Math.min(1, (now - tw.t0) / tw.ms);
            tw.apply(tw.ease(k), k);
            if (k >= 1) { tweens.delete(tw); tw.done(); }
        }
        return tweens.size > 0;
    }
    const lerp = (a, b, k) => a + (b - a) * k;

    // ---- state ------------------------------------------------------------------------

    let playing = false;
    let prog = { p: 0, at: performance.now(), dur: 30 };   // where the song is, and since when
    let angle = 0;          // record, degrees clockwise from above
    let vel = 0;            // deg/s
    let spin = { from: 0, to: 0, t0: 0, ms: 1 };
    let yaw = 0;
    let pitch = ARM.down;
    let armMode = 'rest';   // rest | moving | tracking
    let armIntent = 'rest'; // where the current sequence is taking it
    let armJob = 0;
    let swapping = false;
    let pendingTrack;       // a song picked while the record was still being changed
    let shownTrack = null;
    let turn = { yaw: 0, tilt: 0, yawT: 0, tiltT: 0 }; // how the deck is turned, and where it's headed
    let drag = null;
    let homeTimer = 0;
    let scrollTurn = false; // on phones the page turns the deck as it scrolls, so it stays put after a swipe
    let apart = { k: 0, to: 0, orbit: 0, orbitTo: 0 }; // how far the layers are apart, and round which side it's seen
    let shadowOf = '';
    let visible = true;
    let rafId = 0;
    let needsFrame = false;
    let last = performance.now();

    const progressNow = () => Math.min(1, prog.p + (playing && prog.dur ? (performance.now() - prog.at) / 1000 / prog.dur : 0));

    // yaw that puts the stylus at radius r from the spindle
    function yawFor(r) {
        let lo = Math.atan2(C.x - PIVOT.x, C.z - PIVOT.z); // pointing at the spindle: closest
        let hi = 0;
        const dist = (y) => Math.hypot(PIVOT.x + ARM.len * Math.sin(y) - C.x, PIVOT.z + ARM.len * Math.cos(y) - C.z);
        for (let i = 0; i < 30; i++) {
            const mid = (lo + hi) / 2;
            if (dist(mid) > r) hi = mid; else lo = mid;
        }
        return (lo + hi) / 2;
    }
    const grooveYaw = () => yawFor(GROOVES.start - (GROOVES.start - GROOVES.end) * progressNow());

    // ---- tone arm: lift, swing, lower --------------------------------------------------------

    // intent: 'groove' (lower onto the record), 'rest' (lie on the rest), 'park' (hover just off
    // the record's edge while the record is changed)
    const parkYaw = () => yawFor(RECORD.r + 1.2);
    async function armSequence(intent) {
        const job = ++armJob;
        armIntent = intent;
        armMode = 'moving';
        const live = () => job === armJob;
        const goal = intent === 'groove' ? grooveYaw : intent === 'park' ? parkYaw : () => 0;
        const p0 = pitch;
        if (Math.abs(pitch - ARM.lift) > .001) await tween(110, EASE.out, (k) => { pitch = lerp(p0, ARM.lift, k); });
        if (!live()) return;
        const from = yaw;
        await tween(160 + Math.abs(goal() - from) * 420, EASE.inOut, (k) => { yaw = lerp(from, goal(), k); });
        if (!live()) return;
        if (intent === 'park') { armMode = 'parked'; trace('arm parked'); return; }
        await tween(150, EASE.inOutSine, (k) => { pitch = lerp(ARM.lift, ARM.down, k); });
        if (!live()) return;
        armMode = intent === 'groove' ? 'tracking' : 'rest';
        trace(`arm ${armMode}`);
    }

    // decides where the arm belongs: on the groove while a song is on, otherwise on its rest
    function placeArm() {
        const want = swapping ? 'park' : playing || prog.p > .002 ? 'groove' : 'rest';
        if (want === armIntent && armMode !== 'tracking') return; // already on its way
        if (want === 'groove' && armMode === 'tracking') {
            if (Math.abs(grooveYaw() - yaw) > .04) armSequence('groove'); // a seek: lift it and move
            return;
        }
        if (want !== armIntent || armMode === 'tracking') armSequence(want);
    }

    // ---- the motor --------------------------------------------------------------------------

    function setMotor(on) {
        spin = { from: vel, to: on && motion() ? SPIN : 0, t0: performance.now(), ms: on ? 500 : 900 };
    }

    // ---- changing the record ------------------------------------------------------------------

    const setRecordOpacity = (o) => recordMats.forEach((m) => { m.opacity = o; });
    const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
    const trace = (what) => window.__ttTrace?.(what, performance.now());
    // starts the moment the song changes: the arm lifts and parks beside the record while the old
    // record lifts off and the new one drops on, then the arm goes back down
    async function changeRecord(t) {
        trace('change start');
        swapping = true;
        placeArm();
        let ready = false;
        const printed = printDisc(t).then((ok) => {
            ready = ok;
            if (ok && shownTrack === t && !swapping) showPrinted(); // the cover arrived after the record landed
            return ok;
        });
        recordMats.forEach((m) => { m.transparent = true; });
        await sleep(motion() ? 70 : 0); // the stylus clears the groove first
        await tween(240, EASE.in, (k) => {
            record.position.set(-6 * k, MAT_TOP + 2.5 * k, 0);
            setRecordOpacity(1 - k);
        });
        await Promise.race([printed, sleep(220)]);
        if (ready) showPrinted();
        else { paintDisc(discCanvas.getContext('2d'), t, null); discTex.needsUpdate = true; }
        shownTrack = t;
        roll = 0;
        paintScreen();
        // the arm heads back while the record settles: by then it's almost down
        let armSent = false;
        await tween(340, EASE.outQuint, (k, raw) => {
            record.position.set(5 * (1 - k), MAT_TOP + 2.5 * (1 - k), 0);
            setRecordOpacity(Math.min(1, k * 1.8));
            if (raw >= .45 && !armSent && !pendingTrack) { armSent = true; swapping = false; placeArm(); }
        });
        record.position.set(0, MAT_TOP, 0);
        trace(`record landed${ready ? '' : ' (cover still loading)'}`);
        recordMats.forEach((m) => { m.transparent = false; m.opacity = 1; });
        swapping = false;
        if (ready) showPrinted();
        if (pendingTrack && pendingTrack !== shownTrack) {
            const next = pendingTrack;
            pendingTrack = undefined;
            changeRecord(next);
            return;
        }
        pendingTrack = undefined;
        placeArm();
    }

    // ---- frame loop ----------------------------------------------------------------------------

    const pace = pacer(.5);
    function tick(now) {
        rafId = 0;
        // (takes the size along with it, and what follows draws it anew)
        if (visible && compiled && pace.frame(now - last)) renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2) * pace.q);
        const dt = Math.min(.064, Math.max(0, (now - last) / 1000));
        last = now;
        let busy = stepTweens(now);

        const k = Math.min(1, (now - spin.t0) / spin.ms);
        vel = lerp(spin.from, spin.to, EASE.out(k));
        angle = (angle + vel * dt) % 360;
        spinner.rotation.y = -angle * DEG;
        busy ||= vel !== 0;

        if (armMode === 'tracking') yaw = grooveYaw();
        armYaw.rotation.y = yaw;
        armPitch.rotation.x = pitch;

        // the deck follows the hand closely, and settles without overshooting
        turn.yaw = smooth(turn.yaw, turn.yawT, dt, .045);
        turn.tilt = smooth(turn.tilt, turn.tiltT, dt, .045);
        if (Math.abs(turn.yaw - turn.yawT) < 1e-4) turn.yaw = turn.yawT;
        if (Math.abs(turn.tilt - turn.tiltT) < 1e-4) turn.tilt = turn.tiltT;
        busy ||= turn.yaw !== turn.yawT || turn.tilt !== turn.tiltT;
        deckRoot.rotation.set(turn.tilt, turn.yaw, 0);

        apart.k = smooth(apart.k, apart.to, dt, .09);
        apart.orbit = smooth(apart.orbit, apart.orbitTo, dt, .09);
        if (Math.abs(apart.k - apart.to) < 4e-4) apart.k = apart.to;
        if (Math.abs(apart.orbit - apart.orbitTo) < 4e-4) apart.orbit = apart.orbitTo;
        busy ||= apart.k !== apart.to || apart.orbit !== apart.orbitTo;
        takeApart(apart.k);
        aim(apart.k, apart.orbit);

        const ledOn = playing ? 2.2 : 0;
        M.led.emissiveIntensity = smooth(M.led.emissiveIntensity, ledOn, dt, .15);
        busy ||= Math.abs(M.led.emissiveIntensity - ledOn) > .01;
        // the light under the body: faint at rest, up while it plays, higher with the bass
        if (playing) sound.update({ audio: opts.audio, now: now / 1000, dt, reduce: !motion() });
        glowNow = smooth(glowNow, playing ? .55 + sound.bass * .9 : .16, dt, playing ? .05 : .3);
        M.glow.emissiveIntensity = glowNow * glowMax;
        spill.material.opacity = Math.max(0, glowNow - .12) * spillMax;
        busy ||= !playing && Math.abs(glowNow - .16) > .01;
        if (playing && now - screenAt > 80 && visible) { screenAt = now; paintScreen(now, dt); }

        if (visible && compiled) {
            // the record is round: turning it doesn't move its shadow
            const casts = [yaw, pitch, turn.yaw, turn.tilt, apart.k, record.position.x, record.position.y, startBtn.position.y, knob.position.z].map((v) => Math.round(v * 400)).join();
            if (casts !== shadowOf) { shadowOf = casts; renderer.shadowMap.needsUpdate = true; }
            renderer.render(scene, camera);
            if (apart.k > .001 || partsShown) showParts();
        }
        if (busy || needsFrame) { needsFrame = false; rafId = requestAnimationFrame(tick); }
    }
    function wake() {
        needsFrame = true;
        if (rafId) return;
        last = performance.now();
        rafId = requestAnimationFrame(tick);
    }

    // ---- coming apart: every layer on its own stretch of the way ------------------------------------

    function takeApart(k) {
        if (k > 0 && !insides) buildInsides();
        const go = (name) => {
            const [a, b] = APART_WHEN[name], x = clamp((k - a) / (b - a), 0, 1);
            return APART[name] * EASE.inOut(x);
        };
        layers.base.position.y = go('base');
        layers.board.position.y = go('board');
        layers.board.visible = k > 0;
        layers.platter.position.y = go('platter');
        layers.mat.position.y = go('mat');
        layers.disc.position.y = go('disc');
        // on its rest the arm rises a little; over the record it goes up with it, still in the groove
        const over = clamp((yaw / yawFor(RECORD.r)) * 2 - 1, 0, 1);
        const a = lerp(go('arm'), go('disc'), over);
        layers.arm.position.set(PIVOT.x + a * .5, a, PIVOT.z);
        if (axis) { axis.material.opacity = .5 * clamp(k * 2, 0, 1); axis.visible = k > 0; }
    }

    // where the parts are on the canvas, for the page's labels: the left edge of each as it's seen
    let partsShown = false;
    const right = new Vector3(), at = new Vector3();
    const toCanvas = (v) => {
        v.project(camera);
        return { x: (v.x * .5 + .5) * cam.w, y: (-v.y * .5 + .5) * (cam.h + cam.extra) };
    };
    function showParts() {
        partsShown = apart.k > .001;
        if (!opts.onParts) return;
        right.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
        const disc = (layer, y, r) => toCanvas(layer.localToWorld(at.set(0, y, 0)).addScaledVector(right, -r));
        const slab_ = (layer, y, w, d) => {
            let best = null;
            for (const x of [-w, w]) for (const z of [-d, d]) { const p = toCanvas(layer.localToWorld(at.set(x, y, z))); if (!best || p.x < best.x) best = p; }
            return best;
        };
        opts.onParts(apart.k, {
            record: disc(layers.disc, RECORD_TOP, RECORD.r - .4),
            mat: disc(layers.mat, MAT_TOP, 14.8),
            platter: disc(layers.platter, PLATTER.y0 + .8, PLATTER.r - .2),
            body: slab_(layers.body, -1.4, PLINTH.w / 2 - .6, PLINTH.d / 2 - .6),
            board: slab_(layers.board, -2.3, 20.8, 15.3),
            base: slab_(layers.base, -3.7, PLINTH.w / 2 - .6, PLINTH.d / 2 - .6),
            arm: toCanvas(armPitch.localToWorld(at.set(0, 0, -4.2))),
        });
    }

    // ---- the screen ------------------------------------------------------------------------------

    const sound = reader();
    const bars = new Float32Array(14);
    let glowNow = .16, glowMax = 1, spillMax = .5, screenAt = 0, roll = 0;
    let screenInk = '#e8551d';
    const clockOf = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    function paintScreen(now = 0, dt = 0) {
        const g = screenCanvas.getContext('2d'), W = SCREEN.px, H = SCREEN.py, t = shownTrack || pendingTrack;
        g.fillStyle = '#030405';
        g.fillRect(0, 0, W, H);
        const pad = 26, barW = 168, room = W - pad * 2 - barW - 24;
        g.textBaseline = 'alphabetic';
        g.textAlign = 'left';
        g.save();
        g.beginPath();
        g.rect(pad, 0, room, H);
        g.clip();
        g.fillStyle = '#f2f5f8';
        g.font = '650 62px Inter, system-ui, sans-serif';
        const title = t?.title || 'stole.cc', tw = g.measureText(title).width;
        if (tw <= room) { g.fillText(title, pad, 82); roll = 0; }
        else {  // too long: it runs through, with a rest at the start
            const lap = tw + 90;
            if (playing && motion()) roll = (roll + dt * 1000 * .05) % (lap + 160); else roll = 0;
            const x = pad - Math.max(0, roll - 160);
            g.fillText(title, x, 82);
            g.fillText(title, x + lap, 82);
        }
        g.fillStyle = 'rgba(242,245,248,.66)';
        g.font = '500 34px Inter, system-ui, sans-serif';
        const sub = playing ? t?.artist || '' : [info.no && `No. ${info.no}`, info.last && `played ${info.last}`].filter(Boolean).join('  ·  ') || t?.artist || '';
        g.fillText(sub, pad, 130);
        g.restore();
        // the time, and the sound as bars
        const p = progressNow();
        g.textAlign = 'right';
        g.fillStyle = screenInk;
        g.font = '600 38px Inter, system-ui, sans-serif';
        if ('fontVariantNumeric' in g) g.fontVariantNumeric = 'tabular-nums';
        g.fillText(clockOf(p * prog.dur), W - pad, 130);
        if (playing) sound.bands(bars, 24, 8); else bars.fill(.04);
        const bw = barW / bars.length;
        for (let i = 0; i < bars.length; i++) {
            const h = Math.max(4, bars[i] * 62);
            g.fillRect(W - pad - barW + i * bw, 84 - h, bw - 5, h);
        }
        g.fillStyle = 'rgba(242,245,248,.2)';
        g.fillRect(pad, H - 30, W - pad * 2, 5);
        g.fillStyle = screenInk;
        g.fillRect(pad, H - 30, (W - pad * 2) * p, 5);
        screenTex.needsUpdate = true;
    }
    const info = { no: '', last: '' };

    // ---- pointer: drag to turn the deck, tap the record or the key to play or pause ------------

    const ray = new Raycaster();
    const ndc = new Vector2();
    function hitAt(e) {
        const r = canvas.getBoundingClientRect();
        ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
        ray.setFromCamera(ndc, camera);
        const hit = ray.intersectObjects([recordFace, startBtn, faderHit, plinth, platter], false)[0];
        if (!hit) return null;
        if (hit.object === faderHit) return 'fader';
        if (hit.object === startBtn) return 'key';
        if (hit.object === recordFace || hit.object === platter) return 'record';
        return 'deck';
    }

    // the fader's knob, wherever the pointer is over the deck's top
    const top = new Plane(), up = new Vector3();
    function slide(e) {
        hitAt(e);
        layers.body.updateWorldMatrix(true, false);
        layers.body.localToWorld(at.set(FADER.x, .6, FADER.z));
        up.set(0, 1, 0).transformDirection(layers.body.matrixWorld);
        top.setFromNormalAndCoplanarPoint(up, at);
        if (!ray.ray.intersectPlane(top, at)) return;
        layers.body.worldToLocal(at);
        volume = clamp(.5 - (at.z - FADER.z) / FADER.len, 0, 1);
        placeKnob();
        opts.onVolume?.(volume);
        wake();
    }

    function pressKey() {
        const y0 = .45;
        tween(70, EASE.out, (k) => { startBtn.position.y = y0 - .14 * k; })
            .then(() => tween(200, EASE.outQuint, (k) => { startBtn.position.y = y0 - .14 * (1 - k); }));
    }

    function goHomeLater() {
        clearTimeout(homeTimer);
        if (scrollTurn) return;
        homeTimer = setTimeout(() => {
            if (drag) return;
            const from = { y: turn.yawT, t: turn.tiltT };
            tween(700, EASE.inOut, (k) => {
                turn.yawT = lerp(from.y, 0, k);
                turn.tiltT = lerp(from.t, 0, k);
            });
        }, 1800);
    }

    canvas.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        let what = hitAt(e) || 'none'; // the empty space round the deck turns it too
        if (what === 'fader' && e.pointerType === 'touch') what = 'deck'; // a finger there scrolls the page
        clearTimeout(homeTimer);
        drag = { id: e.pointerId, x: e.clientX, y: e.clientY, yaw: turn.yawT, tilt: turn.tiltT, moved: 0, what };
        canvas.setPointerCapture(e.pointerId);
        canvas.style.cursor = 'grabbing';
        if (what === 'fader') slide(e);
    });
    canvas.addEventListener('pointermove', (e) => {
        if (!drag) {
            if (e.pointerType === 'mouse') {
                const what = hitAt(e);
                canvas.style.cursor = what === 'key' || what === 'record' ? 'pointer' : what === 'fader' ? 'ns-resize' : what ? 'grab' : '';
            }
            return;
        }
        if (e.pointerId !== drag.id) return;
        if (drag.what === 'fader') { slide(e); return; }
        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        drag.moved = Math.max(drag.moved, Math.hypot(dx, dy));
        if (drag.moved < 4) return;
        const w = canvas.clientWidth || 1;
        turn.yawT = clamp(drag.yaw + (dx / w) * 1.6, -TURN.yaw, TURN.yaw);
        turn.tiltT = clamp(drag.tilt + (dy / w) * 1.1, TURN.tiltDown, TURN.tiltUp);
        wake();
    });
    function endDrag(e) {
        if (!drag || (e && e.pointerId !== drag.id)) return;
        const d = drag;
        drag = null;
        canvas.style.cursor = '';
        if (d.moved < 4 && e?.type === 'pointerup') {
            if (d.what === 'key') { pressKey(); opts.onToggle?.(); }
            else if (d.what === 'record') opts.onToggle?.();
        }
        goHomeLater();
    }
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);

    new ResizeObserver(frame).observe(host);
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) wake(); }).observe(host);
    document.fonts?.ready.then(() => { paintDecals(); paintScreen(); wake(); });

    // ---- theme: colours glide to the new ones --------------------------------------------------

    const decalInk = { soft: '#8f939a', strong: '#5c5f66', mat: '#6a6d74' };
    function paintDecals() { decals.forEach((d) => d.userData.paint(decalInk)); }
    let themeJob = 0;
    function setTheme(c, animate = true) {
        if (!c) return;
        const job = ++themeJob;
        const slotColor = c.trim ? new Color(c.trim).offsetHSL(0, 0, c.dark ? -.06 : -.12).getStyle() : null;
        const pairs = [[M.body, c.body], [M.side, c.body], [M.base, new Color(c.body || '#888').multiplyScalar(c.dark ? .42 : .34).getStyle()], [M.felt, c.mat], [M.trim, c.trim], [M.accent, c.accent], [M.arm, c.arm], [M.slot, slotColor]]
            .filter(([, v]) => v)
            .map(([m, v]) => [m, m.color.clone(), new Color(v)]);
        const metal = [M.body.metalness, Number.isFinite(c.metal) ? c.metal : M.body.metalness];
        const rough = [M.body.roughness, Number.isFinite(c.rough) ? c.rough : M.body.roughness];
        const env = [scene.environmentIntensity, c.dark ? .8 : 1];
        const keyI = [key.intensity, c.dark ? 1.6 : 2.1];
        const shadow = [floorShadow.material.opacity, c.dark ? .6 : .3];
        if (c.accent) { M.led.emissive.set(c.accent); M.glow.emissive.set(c.accent); screenInk = c.dark ? c.accent : new Color(c.accent).offsetHSL(0, 0, .16).getStyle(); }
        glowMax = c.dark ? 2.4 : 1.1;
        spillMax = c.dark ? .55 : .3;
        if (c.accent) spill.material.color.set(c.accent);
        if (c.ink) decalInk.soft = c.ink;
        if (c.inkStrong) decalInk.strong = c.inkStrong;
        if (c.mat) { const m = new Color(c.mat), hsl = m.getHSL({}); decalInk.mat = m.offsetHSL(0, 0, hsl.l > .5 ? -.22 : .24).getStyle(); }
        paintDecals();
        paintScreen();
        tween(animate ? 300 : 1, EASE.inOut, (k) => {
            if (job !== themeJob) return;
            pairs.forEach(([m, from, to]) => m.color.lerpColors(from, to, k));
            M.felt.sheenColor.copy(M.felt.color).offsetHSL(0, 0, .15);
            M.body.metalness = lerp(metal[0], metal[1], k);
            M.body.roughness = lerp(rough[0], rough[1], k);
            M.side.metalness = M.body.metalness * .9;
            M.side.roughness = Math.min(.6, M.body.roughness * .8);
            if (axis) axis.material.color.copy(M.accent.color);
            scene.environmentIntensity = lerp(env[0], env[1], k);
            key.intensity = lerp(keyI[0], keyI[1], k);
            floorShadow.material.opacity = lerp(shadow[0], shadow[1], k);
        });
    }

    const at0 = opts.volume;
    if (Number.isFinite(at0)) { volume = clamp(at0, 0, 1); placeKnob(); }
    setTheme(opts.colors, false);
    paintDisc(discCanvas.getContext('2d'), null, null);
    discTex.needsUpdate = true;
    // the shaders are compiled off to the side where the browser can: nothing is drawn until they're
    // ready, so the page isn't held up. The insides follow in a quiet moment
    let compiled = false;
    const compiledOnce = renderer.compileAsync(scene, camera).catch(() => {}).then(() => {
        compiled = true;
        wake();
        const quiet = window.requestIdleCallback || ((fn) => setTimeout(fn, 400));
        quiet(() => { if (!insides) { buildInsides(); layers.board.visible = false; renderer.compileAsync(scene, camera).catch(() => {}); } });
    });
    frame();

    // the deck turns in once, the first time it's shown
    if (motion()) {
        turn.yaw = turn.yawT = -.32;
        turn.tilt = turn.tiltT = .08;
        tween(900, EASE.outQuint, (k) => { turn.yawT = lerp(-.32, 0, k); turn.tiltT = lerp(.08, 0, k); });
    }

    // ---- what the page uses ---------------------------------------------------------------

    return {
        setTrack(t, animate) {
            if (swapping) { pendingTrack = t; return; }
            if (!animate || !motion() || !shownTrack) {
                printDisc(t).then((ok) => { if (ok) { showPrinted(); shownTrack = t; paintScreen(); wake(); } });
                return;
            }
            changeRecord(t);
        },
        setPlaying(p) {
            p = !!p;
            if (p === playing) return;
            prog = { ...prog, p: progressNow(), at: performance.now() };
            playing = p;
            setMotor(p);
            placeArm();
            paintScreen();
            wake();
        },
        setProgress(p, durationSec) {
            if (!Number.isFinite(p)) return;
            prog = { p, at: performance.now(), dur: durationSec > 0 ? durationSec : prog.dur };
            placeArm();
            wake();
        },
        setInfo({ no, last } = {}) {
            if (no !== undefined) info.no = String(no);
            if (last !== undefined) info.last = String(last);
            paintScreen();
            wake();
        },
        setTheme,
        // the layers apart (0 to 1), seen from a little further round (radians)
        setExplode(k, orbit = 0) {
            k = motion() ? clamp(k, 0, 1) : 0;
            if (k === apart.to && orbit === apart.orbitTo) return;
            apart.to = k;
            apart.orbitTo = motion() ? orbit : 0;
            wake();
        },
        setVolume(v) {
            if (!Number.isFinite(v) || drag?.what === 'fader') return;
            volume = clamp(v, 0, 1);
            placeKnob();
            wake();
        },
        refit: frame,
        get stats() { return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }; },
        ready: Promise.all([firstShown, compiledOnce]), // the first record is on the platter, cover and all
        // turn the deck from outside (yaw, tilt in radians); null hands it back to the pointer
        setTurn(yaw, tilt) {
            if (yaw === null) {
                scrollTurn = false;
                goHomeLater();
                return;
            }
            scrollTurn = true;
            if (drag) return;
            turn.yawT = clamp(yaw, -TURN.yaw, TURN.yaw);
            turn.tiltT = clamp(tilt, TURN.tiltDown, TURN.tiltUp);
            wake();
        },
        preload(t) {
            if (t?.art) loadCover(t.art.replace(/\/\d+x\d+bb\.\w+$/, '/1200x1200bb.webp'));
        },
    };
}

// ---- the wordmark: stole.cc as solid letters ------------------------------------------------------
// Lies exactly over the words in the page (the outlines come from the same fonts, the places from
// the page's own layout), then the letters push out of the page into depth. Each stands on its own
// axis: they turn to where the pointer is, tip over backwards one after another as the page scrolls
// away, and thicken with a kick. Drawn only while something moves and it's on screen. The words
// themselves stay in the page underneath, for reading and for searching.

export function createWordmark(h1, opts) {
    const PAD = 70;                 // room round the words for what sticks out
    const canvas = document.createElement('canvas');
    canvas.className = 'wm-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    h1.parentElement.insertBefore(canvas, h1);
    let renderer;
    try {
        renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    } catch (err) {
        canvas.remove();
        throw err;
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = NeutralToneMapping;
    renderer.setClearColor(0x000000, 0);
    const scene = new Scene();
    const pmrem = new PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(studio(), .03).texture;
    pmrem.dispose();
    const key = new DirectionalLight(0xffffff, 1.6);
    key.position.set(-.5, .9, 1);
    const side = new DirectionalLight(0xffffff, 1.1);
    side.position.set(1, .1, .25);
    scene.add(key, side);
    const camera = new PerspectiveCamera(20, 1, 10, 6000);
    const word = new Group();
    scene.add(word);

    // a front and sides for each of the three colours: the words, the dot, the ending
    const make = () => [new MeshPhysicalMaterial({ roughness: .4 }), new MeshPhysicalMaterial({ roughness: .4 })];
    const skins = { word: make(), dot: make(), tld: make() };

    // ---- shapes: one em is 1, extruded backwards, centred on its own middle
    const DEPTH = .2;
    const shapes = new Map();
    function letter(font, ch) {
        const id = font + ch;
        if (shapes.has(id)) return shapes.get(id);
        const path = new ShapePath();
        for (const c of GLYPHS[font][ch]) {
            path.moveTo(c[0], c[1]);
            for (let i = 2; i < c.length; i += 4) path.quadraticCurveTo(c[i], c[i + 1], c[i + 2], c[i + 3]);
        }
        const xs = GLYPHS[font][ch].flatMap((c) => c.filter((_, i) => i % 2 === 0)), ys = GLYPHS[font][ch].flatMap((c) => c.filter((_, i) => i % 2));
        const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
        let geo;
        if (ch === '.') {  // the dot is a ball, or a cube where the type is square
            const r = (x1 - x0) / 2;
            geo = font === 'inter' ? new SphereGeometry(r, 40, 28) : new RoundedBoxGeometry(r * 2, y1 - y0, r * 2, 3, r * .12);
            geo.translate(0, 0, -r);
        } else {
            const b = .008;
            geo = new ExtrudeGeometry(path.toShapes(false), { depth: DEPTH - b * 2, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 7 });
            geo.translate(-(x0 + x1) / 2, -(y0 + y1) / 2, -DEPTH + b);
        }
        const out = { geo, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
        shapes.set(id, out);
        return out;
    }

    // ---- where each letter is in the page
    let letters = [], font = '', width = 0, height = 0, em = 1;
    function lay() {
        const box = h1.getBoundingClientRect(), cs = getComputedStyle(h1);
        if (!box.width) return;
        em = parseFloat(cs.fontSize);
        font = /tektur/i.test(cs.fontFamily.split(',')[0]) ? 'tektur' : 'inter';
        // the baseline: the foot of an empty inline box
        const mark = document.createElement('span');
        mark.style.cssText = 'display:inline-block;width:0;height:0';
        const first = h1.querySelector('.wm-part');
        first.appendChild(mark);
        const base = mark.getBoundingClientRect().bottom - box.top;
        mark.remove();
        width = box.width + PAD * 2;
        height = box.height + PAD * 2;
        canvas.style.left = `${h1.offsetLeft - PAD}px`;
        canvas.style.top = `${h1.offsetTop - PAD}px`;
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        const dist = height / 2 / Math.tan((camera.fov * DEG) / 2);
        camera.position.set(0, 0, dist);
        camera.near = dist * .5;
        camera.far = dist * 2;
        camera.updateProjectionMatrix();
        const was = letters;
        letters = [];
        word.clear();
        const range = document.createRange();
        for (const span of h1.querySelectorAll('.wm-part')) {
            const skin = span.classList.contains('wm-dot') ? 'dot' : span.classList.contains('wm-tld') ? 'tld' : 'word';
            const node = span.firstChild;
            [...node.data].forEach((ch, i) => {
                range.setStart(node, i);
                range.setEnd(node, i + 1);
                const r = range.getBoundingClientRect(), g = letter(font, ch);
                const m = new Mesh(g.geo, skin === 'dot' ? skins.dot[0] : skins[skin]);
                const pivot = new Group();
                pivot.add(m);
                pivot.position.set(r.left - box.left + PAD + g.cx * em - width / 2, height / 2 - (base + PAD) + g.cy * em, 0);
                word.add(pivot);
                const old = was[letters.length];
                letters.push({ pivot, m, ch, yaw: old?.yaw || 0, pitch: old?.pitch || 0, spin: old?.spin || 0 });
            });
        }
        wake();
    }

    // ---- motion
    const sound = reader();
    const motion = () => !opts.reduceMotion?.matches;
    let out = 0, outAt = 0, playing = false, away = 0, visible = true, raf = 0, last = 0, kick = 0, shown = false;
    const look = { x: null, y: null };
    function pose(now, dt) {
        const n = letters.length;
        if (outAt) out = clamp((now - outAt) / 1100, 0, 1);
        if (playing) { sound.update({ audio: opts.audio, now: now / 1000, dt, reduce: false }); kick = Math.max(sound.beat, sound.bass * .35); }
        else kick = smooth(kick, 0, dt, .2);
        let moving = (outAt && out < 1) || playing || kick > .005;
        letters.forEach((l, i) => {
            const o = EASE.outQuint(clamp(out * 1.5 - (i / n) * .5, 0, 1));
            // at rest they face a point a little right of the middle; with a pointer about, they watch it
            const px = l.pivot.position.x, py = l.pivot.position.y;
            const tx = look.x === null ? width * .12 : look.x, ty = look.y === null ? -height * .2 : look.y;
            const yawT = clamp(Math.atan2(tx - px, em * 3.6), -.62, .62) * o, pitchT = clamp(Math.atan2(-(ty - py), em * 5), -.3, .34) * o;
            l.yaw = smooth(l.yaw, yawT, dt, .13 + i * .006);
            l.pitch = smooth(l.pitch, pitchT, dt, .13 + i * .006);
            if (Math.abs(l.yaw - yawT) > 5e-4 || Math.abs(l.pitch - pitchT) > 5e-4) moving = true;
            // scrolled away: over backwards, one after another
            const a = EASE.inOut(clamp(away * 1.7 - (i / n) * .7, 0, 1));
            l.pivot.rotation.set(l.pitch - a * 1.45, l.yaw + a * .5, 0, 'YXZ');
            l.pivot.position.z = -a * em * .5;
            const s = em * (1 + (l.ch === '.' ? kick * .22 : 0));
            l.m.scale.set(s, s, em * Math.max(.002, l.ch === '.' ? 1 : o * (1 + kick * .55)));
        });
        return moving;
    }
    function loop(now) {
        raf = 0;
        const dt = Math.min(.05, Math.max(.001, (now - last) / 1000));
        last = now;
        if (!visible) return;
        const moving = pose(now, dt);
        if (shown) renderer.render(scene, camera);
        if (moving) raf = requestAnimationFrame(loop);
    }
    function wake() { if (raf || !visible) return; last = performance.now(); raf = requestAnimationFrame(loop); }

    addEventListener('pointermove', (e) => {
        if (e.pointerType !== 'mouse' || !motion() || !visible) return;
        const r = canvas.getBoundingClientRect();
        look.x = e.clientX - r.left - width / 2;
        look.y = height / 2 - (e.clientY - r.top);
        wake();
    }, { passive: true });
    document.documentElement.addEventListener('pointerleave', () => { look.x = look.y = null; wake(); });
    new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible) wake(); }).observe(canvas);
    let queued = 0;
    new ResizeObserver(() => { cancelAnimationFrame(queued); queued = requestAnimationFrame(lay); }).observe(h1);

    // each theme says what the letters are made of
    function setTheme(c) {
        const paint = ([front, sides], colour, own) => {
            const base = new Color(colour);
            front.color.copy(base);
            sides.color.copy(c.side && !own ? new Color(c.side) : base.clone().multiplyScalar(c.dark ? .42 : .8));
            for (const m of [front, sides]) {
                m.metalness = c.metal || 0;
                m.roughness = c.rough ?? .45;
                m.iridescence = c.film || 0;
                m.iridescenceIOR = 1.6;
                m.iridescenceThicknessMaximum = c.thick || 400;
                m.clearcoat = c.coat || 0;
                m.clearcoatRoughness = .12;
                m.needsUpdate = true;
            }
            // so the face reads as the colour it's meant to be, whatever the light
            front.emissive.copy(base);
            front.emissiveIntensity = c.lit ?? .25;
            sides.emissive.copy(base);
            sides.emissiveIntensity = c.sideLit || 0;
        };
        paint(skins.word, c.ink);
        paint(skins.dot, c.dot, true);
        paint(skins.tld, c.tld, true);
        scene.environmentIntensity = c.env ?? (c.dark ? .7 : .9);
        key.intensity = c.dark ? 1.5 : 1.9;
        // another typeface: the letters are other ones
        const f = /tektur/i.test(getComputedStyle(h1).fontFamily.split(',')[0]) ? 'tektur' : 'inter';
        if (f !== font) lay();
        if (shown && visible) { pose(performance.now(), .001); renderer.render(scene, camera); }
    }
    setTheme(opts.colors);
    lay();

    return {
        setTheme,
        setPlaying(p) { playing = !!p && motion(); wake(); },
        // 0: the top of the page, 1: scrolled away
        setAway(k) { k = motion() ? clamp(k, 0, 1) : 0; if (k !== away) { away = k; wake(); } },
        // swaps the flat words for the solid ones, then pushes them out
        async show() {
            await renderer.compileAsync(scene, camera).catch(() => {});
            lay();
            shown = true;
            pose(performance.now(), .001);
            renderer.render(scene, camera);
            h1.classList.add('is-solid');
            canvas.classList.add('on');
            outAt = performance.now();
            if (!motion()) { out = 1; outAt = 0; }
            wake();
        },
    };
}
