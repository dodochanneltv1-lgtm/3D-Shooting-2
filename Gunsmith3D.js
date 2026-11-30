// ============================================================================
// Gunsmith3D.js — หน้าแต่งปืน 3D + หน้าเลือกอาวุธ 3D
//  • แสดงโมเดลปืนจริง (GLB) หมุน/ซูม/แพนได้ ติดตั้งชิ้นส่วนแล้วเห็นบนโมเดลทันที
//  • จุด hotspot บนตัวปืนแต่ละชิ้น (ศูนย์เล็ง/ปากกระบอก/ลำกล้อง/แม็ก/ด้ามจับ/พานท้าย/ไก/ไฟฉาย/เลเซอร์/กระสุน)
//  • โฟกัสชิ้นส่วน → กล้องซูมเข้าไป และชิ้นส่วนอื่นโปร่งใส
//  • จำลองการลั่นไก (แอนิเมชันในโมเดล + แสงปากกระบอก + ปลอกกระสุน + แรงดีด) และถอดแม็ก/รีโหลด
//  • ใช้ callback ของเกมเพิ่มชิ้นส่วนลง draft และชำระ/บันทึกผ่านธุรกรรมเดิม
// ============================================================================
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/* ============================== helpers ============================== */
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const mk = (tag, cls, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
};
const svg = (inner, cls = '') =>
  `<svg class="gs-ico ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const visibleInTree = (o, root) => {
  for (let n = o; n; n = n.parent) {
    if (!n.visible) return false;
    if (n === root) break;
  }
  return true;
};

/* ============================== หมวดชิ้นส่วน ============================== */
// field = คีย์ใน attachment mods / ตัวเลือก <select id="attachment-{field}"> เดิมของเกม
// key   = คีย์ใน ATTACHMENT_SUPPORT[wid] / bias = ทิศที่ป้ายควรลอยออกไป (หน้าจอ)
const CATS = [
  { id: 'sight', field: 'sight', key: 'sights', label: 'ศูนย์เล็ง', bias: [-0.2, -1], ico: '<circle cx="12" cy="12" r="5.5"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/>' },
  { id: 'muzzle', field: 'muzzle', key: 'muzzles', label: 'ปากกระบอก', bias: [1, -0.35], ico: '<path d="M3 9h9v6H3z"/><path d="M12 10l7-3v10l-7-3"/>' },
  { id: 'barrel', field: 'barrel', key: 'barrels', label: 'ลำกล้อง', bias: [0.55, -1], ico: '<path d="M2 10h20v4H2z"/><path d="M7 10v4M11 10v4"/>' },
  { id: 'flashlight', field: 'flashlight', key: 'flashlights', label: 'ไฟฉาย', bias: [1, 0.15], ico: '<path d="M8 3h8v5l-2 3v10h-4V11L8 8z"/>' },
  { id: 'laser', field: 'laser', key: 'lasers', label: 'เลเซอร์', bias: [0.8, 0.9], ico: '<path d="M3 8v8"/><path d="M3 12h13"/><circle cx="19.5" cy="12" r="2"/>' },
  { id: 'grip', field: 'grip', key: 'grips', label: 'ด้ามจับ', bias: [0.5, 1], ico: '<path d="M9 3h6l1 9-2 9H9l-1-9z"/>' },
  { id: 'mag', field: 'mag', key: 'mags', label: 'แมกกาซีน', bias: [0.1, 1], ico: '<path d="M8 3h8l1 4v14H7V7z"/><path d="M9.5 10h5M9.5 14h5"/>' },
  { id: 'trigger', field: 'trigger', key: 'triggers', label: 'ชุดลั่นไก', bias: [-0.4, 1], ico: '<path d="M6 6a8 8 0 0 1 11 0"/><path d="M12 8v8l4 4"/>' },
  { id: 'stock', field: 'stock', key: 'stocks', label: 'พานท้าย', bias: [-1, 0.25], ico: '<path d="M3 8h13l5 3v6H8l-2-3H3z"/>' },
  { id: 'ammunition', field: 'ammunition', key: 'ammunition', label: 'ประเภทกระสุน', bias: [-0.7, -0.9], ico: '<path d="M9 21V9l3-6 3 6v12z"/><path d="M9 14h6"/>' }
];
const CAT_BY_ID = Object.fromEntries(CATS.map((c) => [c.id, c]));
const FOCUS_SETS = { ammunition: ['ammunition', 'mag'], mag: ['mag', 'ammunition'] };

// แท็กชิ้นส่วนจาก "ชื่อ node" ในโมเดล GLB (เช่น M4A1_Muzzle_01_Suppressor, AUG_Scope_x04) — โหนดที่ใกล้ mesh ที่สุดชนะ
const TAG_RULES = [
  ['muzzle', /_Muzzle_|Suppressor|Compensator|Flash\s?Hider/i],
  ['barrel', /_Barrel_|_Barrel$/i],
  ['stock', /_Stock_/i],
  ['mag', /_Mag_|_Magazine|Magazine_/i],
  ['sight', /_Scope_|RedDot|_Optic|Reticle/i],
  ['grip', /_Grip_\d/i],
  ['laser', /_Laser_/i],
  ['flashlight', /_Light_|Flashlight/i],
  ['trigger', /Trigger/i],
  ['ammunition', /_Ammo_|_Shell_|VisRound|_Round_/i]
];
const SOCKETS = {
  sight: ['Socket_Rail_Top', 'Socket_ADS_IronSight'],
  barrel: ['Socket_Barrel'],
  mag: ['Socket_Magazine'],
  grip: ['Socket_Rail_Bottom'],
  stock: ['Socket_Stock'],
  trigger: ['Anim_Trigger'],
  flashlight: ['Socket_Rail_Right'],
  laser: ['Socket_Rail_Left'],
  ammunition: ['Socket_Chamber']
};
// สัดส่วนใน bounding box [x,y,z] (หน้าปืน = z ต่ำสุด) ใช้เมื่อหาจุดยึดไม่เจอ
const FRAC = {
  sight: [0.5, 1, 0.55], muzzle: [0.5, 0.62, 0], barrel: [0.5, 0.66, 0.2], mag: [0.5, 0.15, 0.5],
  grip: [0.5, 0.2, 0.28], stock: [0.5, 0.55, 1], trigger: [0.5, 0.3, 0.62], flashlight: [0.9, 0.5, 0.15],
  laser: [0.1, 0.5, 0.12], ammunition: [0.5, 0.5, 0.58]
};

const HAND_COLORS = [0x1b1f27, 0x3b4a33];
const isHandMaterial = (m) => {
  if (!m || !m.color) return false;
  const hx = m.color.getHex();
  return HAND_COLORS.some((c) => Math.abs(((hx >> 16) & 255) - ((c >> 16) & 255)) + Math.abs(((hx >> 8) & 255) - ((c >> 8) & 255)) + Math.abs((hx & 255) - (c & 255)) <= 6);
};
// มือ/แขนที่ระบบ GA ใส่ให้ปืน (มุมมองบุคคลที่ 1) — ในหน้าแต่งปืนไม่ต้องการ
function hideHands(group) {
  for (const c of group.children) {
    const mats = [];
    c.traverse((o) => { if (o.isMesh && o.material) mats.push(...[].concat(o.material)); });
    if (mats.length && mats.every(isHandMaterial)) c.visible = false;
  }
}
function findSuffix(root, names) {
  let found = null;
  root.traverse((n) => {
    if (found || !n.name) return;
    for (const s of names) if (n.name === s || n.name.endsWith(s)) { found = n; return; }
  });
  return found;
}
function buildWeapon(cfg, wid) {
  const w = cfg.WEAPONS[wid];
  const one = () => cfg.createWeaponModel(wid, false);
  if (w && w.dual) {
    const a = one(), b = one(), g = new THREE.Group();
    a.position.x = 0.23; b.position.x = -0.23;
    g.add(a, b);
    g.userData.gsParts = [a, b]; g.userData.gsDual = true;
    return g;
  }
  return one();
}

/* ============================== CSS ============================== */
const CSS = `
#attachment-overlay{display:none!important}
#lobby-card .weapon-select-card select,#lobby-card .loadout-icon-grid,
#nextlife-overlay .weapon-select-card select,#nextlife-overlay .loadout-icon-grid{display:none!important}
.gp-cur{display:flex;align-items:center;gap:10px;width:100%;text-align:left;padding:9px 11px;margin:2px 0 6px;border-radius:10px;border:1px solid rgba(245,158,11,.3);background:linear-gradient(135deg,rgba(245,158,11,.12),rgba(255,255,255,.03));color:#f8fafc;cursor:pointer;font:inherit;transition:.15s}
.gp-cur:hover{border-color:#f59e0b;transform:translateY(-1px);background:linear-gradient(135deg,rgba(245,158,11,.2),rgba(255,255,255,.05))}
.gp-cur .nm{font-weight:700;font-size:.92rem;color:#fde68a;display:block}
.gp-cur .ct{font-size:.7rem;color:#94a3b8;display:block}
.gp-cur .go{margin-left:auto;font-size:.7rem;color:#f59e0b;white-space:nowrap;display:flex;align-items:center;gap:4px}

.gs-root{position:fixed;inset:0;z-index:120;display:none;overflow:hidden;color:#e9eef6;font-family:var(--font-sans,'Chakra Petch','Noto Sans Thai',sans-serif);
  background:radial-gradient(120% 90% at 50% 40%,#2b333e 0%,#171c24 52%,#0a0d12 100%);-webkit-tap-highlight-color:transparent}
.gs-root.open{display:block}
.gs-root::before{content:"";position:absolute;inset:0;pointer-events:none;
  background:repeating-linear-gradient(90deg,rgba(255,255,255,.016) 0 1px,transparent 1px 96px),repeating-linear-gradient(0deg,rgba(255,255,255,.016) 0 1px,transparent 1px 96px)}
.gs-stage{position:absolute;inset:0}
.gs-stage canvas{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:none;outline:none;cursor:grab}
.gs-stage canvas:active{cursor:grabbing}
.gs-vig{position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at center,transparent 55%,rgba(0,0,0,.55) 100%)}
.gs-ui{position:absolute;inset:0;pointer-events:none}
.gs-ui button,.gs-ui .gs-panel,.gs-ui .gs-tag,.gs-ui .gs-wlist,.gs-ui .gs-loading{pointer-events:auto}
.gs-ico{width:18px;height:18px;flex:none}
.gs-root button{font-family:inherit;color:inherit}

.gs-top{position:absolute;left:0;right:0;top:0;display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:calc(14px + env(safe-area-inset-top,0px)) calc(22px + env(safe-area-inset-right,0px)) 0 calc(24px + env(safe-area-inset-left,0px));pointer-events:none}
.gs-title{position:relative;min-width:0;pointer-events:none}
.gs-title small{display:block;font-size:.66rem;letter-spacing:.34em;color:#8b97a8;text-transform:uppercase}
.gs-title h1{font-size:1.9rem;font-weight:700;color:#f1f5f9;line-height:1.1;margin:2px 0 0;padding-bottom:6px;border-bottom:1px solid rgba(255,255,255,.3);min-width:260px}
.gs-wsel{pointer-events:auto;display:inline-flex;align-items:center;gap:8px;margin-top:8px;padding:7px 12px;border-radius:8px;border:1px solid rgba(255,255,255,.18);background:rgba(10,14,22,.72);cursor:pointer;font-weight:600;font-size:.95rem;backdrop-filter:blur(6px)}
.gs-wsel:hover{border-color:#f59e0b}
.gs-wsel .car{opacity:.7;transition:transform .15s}
.gs-wsel.open .car{transform:rotate(180deg)}
.gs-wsel em{font-style:normal;font-size:.7rem;color:#f59e0b;border:1px solid rgba(245,158,11,.5);padding:1px 6px;border-radius:99px}
.gs-wlist{position:absolute;left:24px;top:100%;margin-top:6px;z-index:6;width:min(320px,88vw);max-height:56vh;overflow:auto;padding:6px;border-radius:12px;border:1px solid rgba(255,255,255,.14);background:rgba(8,12,20,.94);backdrop-filter:blur(10px);display:none;box-shadow:0 18px 50px rgba(0,0,0,.55)}
.gs-wlist.open{display:block}
.gs-wlist h4{font-size:.66rem;letter-spacing:.2em;color:#7f8b9c;margin:8px 8px 4px;text-transform:uppercase}
.gs-wlist button{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;text-align:left;padding:8px 10px;border-radius:8px;border:1px solid transparent;background:transparent;cursor:pointer;font-size:.9rem}
.gs-wlist button small{color:#8b97a8;font-size:.7rem}
.gs-wlist button:hover{background:rgba(255,255,255,.07)}
.gs-wlist button.on{border-color:#f59e0b;background:rgba(245,158,11,.12)}
.gs-top-r{display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:flex-end;pointer-events:none}
.gs-top-r>*{pointer-events:auto}
.gs-coins{display:flex;align-items:center;gap:6px;padding:8px 12px;border-radius:8px;background:rgba(10,14,22,.72);border:1px solid rgba(245,158,11,.35);font-weight:700;color:#fde68a;font-variant-numeric:tabular-nums;backdrop-filter:blur(6px)}
.gs-total{padding:8px 10px;border-radius:8px;background:rgba(10,14,22,.72);border:1px solid rgba(255,255,255,.14);font-size:.78rem;color:#cbd5e1;white-space:nowrap}
.gs-total b{color:#fde68a;font-variant-numeric:tabular-nums}
.gs-save-status{position:absolute;right:24px;top:66px;color:#fca5a5;font-size:.76rem;text-align:right;pointer-events:none}
.gs-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;padding:9px 14px;border-radius:8px;border:1px solid rgba(255,255,255,.2);background:rgba(10,14,22,.78);cursor:pointer;font-size:.86rem;font-weight:600;transition:.14s;backdrop-filter:blur(6px);white-space:nowrap}
.gs-btn:hover{border-color:#f59e0b;background:rgba(30,38,52,.9)}
.gs-btn:disabled{opacity:.45;cursor:not-allowed}
.gs-btn.on{border-color:#f59e0b;color:#fde68a;background:rgba(245,158,11,.16)}
.gs-btn.primary{background:linear-gradient(180deg,#e8683a,#c4491f);border-color:#f08a5d;color:#fff;box-shadow:0 6px 20px rgba(232,104,58,.28)}
.gs-btn.primary:hover{filter:brightness(1.1)}
.gs-btn.primary:disabled{filter:grayscale(.6)}

.gs-panel{background:rgba(8,12,20,.7);border:1px solid rgba(255,255,255,.1);border-radius:12px;backdrop-filter:blur(8px)}
.gs-stats{position:absolute;left:calc(22px + env(safe-area-inset-left,0px));top:150px;width:276px;padding:14px 14px 12px}
.gs-stats h3{font-size:1.05rem;color:#f1f5f9;margin:0}
.gs-stats .sub{font-size:.72rem;color:#8b97a8;margin:2px 0 10px}
.gs-row{display:grid;grid-template-columns:92px 1fr 56px;gap:8px;align-items:center;margin:7px 0;font-size:.78rem;color:#cbd5e1}
.gs-row .bt{position:relative;height:5px;background:rgba(255,255,255,.12);border-radius:3px;overflow:hidden}
.gs-row .bt i{position:absolute;top:0;bottom:0;display:block}
.gs-row .bt .b{left:0;background:#e5e7eb}
.gs-row .bt .d.up{background:#34d399}
.gs-row .bt .d.dn{background:#f87171}
.gs-row .v{text-align:right;font-variant-numeric:tabular-nums;color:#f1f5f9;font-weight:600}
.gs-row .v.up{color:#34d399}.gs-row .v.dn{color:#f87171}
.gs-info{margin-top:10px;padding-top:9px;border-top:1px solid rgba(255,255,255,.1);display:grid;grid-template-columns:auto 1fr;gap:3px 12px;font-size:.76rem;color:#8b97a8}
.gs-info b{color:#e2e8f0;font-weight:600;text-align:right}
.gs-hint{position:absolute;left:50%;transform:translateX(-50%);bottom:74px;font-size:.72rem;color:#6f7c8e;text-align:center;pointer-events:none;white-space:nowrap}

.gs-lines{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;overflow:visible}
.gs-lines line{stroke:rgba(255,255,255,.55);stroke-width:1}
.gs-lines line.dim{stroke:rgba(255,255,255,.18)}
.gs-lines line.on{stroke:#f59e0b;stroke-width:1.5}
.gs-dots{position:absolute;inset:0;pointer-events:none}
.gs-dot{position:absolute;left:0;top:0;width:11px;height:11px;margin:-5.5px 0 0 -5.5px;border-radius:50%;background:#fff;box-shadow:0 0 0 3px rgba(255,255,255,.2),0 0 10px rgba(0,0,0,.6);will-change:transform;transition:background .15s,opacity .2s}
.gs-dot.mod{background:#f59e0b;box-shadow:0 0 0 3px rgba(245,158,11,.3),0 0 10px rgba(245,158,11,.6)}
.gs-dot.on{background:#f59e0b;box-shadow:0 0 0 4px rgba(245,158,11,.4),0 0 14px #f59e0b}
.gs-dot.dim{opacity:.35}
.gs-tag{position:absolute;left:0;top:0;display:flex;align-items:center;gap:7px;padding:5px 10px 5px 8px;border-radius:6px;border:1px solid rgba(255,255,255,.32);background:rgba(10,14,22,.82);cursor:pointer;font-size:.74rem;white-space:nowrap;backdrop-filter:blur(6px);will-change:transform;transition:border-color .15s,background .15s,opacity .2s;text-align:left}
.gs-tag:hover{border-color:#f59e0b;background:rgba(30,38,52,.94)}
.gs-tag .t{display:flex;flex-direction:column;line-height:1.2}
.gs-tag b{font-weight:600;color:#f1f5f9}
.gs-tag em{font-style:normal;font-size:.66rem;color:#8b97a8;max-width:118px;overflow:hidden;text-overflow:ellipsis}
.gs-tag.mod em{color:#fbbf24}
.gs-tag.on{border-color:#f59e0b;background:rgba(245,158,11,.2)}
.gs-tag.dim{opacity:.4}
.gs-tag .gs-ico{width:16px;height:16px;color:#cbd5e1}
.gs-tag.on .gs-ico,.gs-tag.mod .gs-ico{color:#fbbf24}

.gs-choices{position:absolute;right:calc(18px + env(safe-area-inset-right,0px));top:92px;bottom:88px;width:318px;display:flex;flex-direction:column;transform:translateX(120%);transition:transform .28s cubic-bezier(.2,.8,.2,1);padding:0}
.gs-choices.open{transform:none}
.gs-ch-h{display:flex;align-items:center;gap:10px;padding:12px 12px 10px;border-bottom:1px solid rgba(255,255,255,.1)}
.gs-ch-h .gs-ico{width:22px;height:22px;color:#fbbf24}
.gs-ch-h h3{margin:0;font-size:1rem;color:#f1f5f9}
.gs-ch-h small{display:block;font-size:.68rem;color:#8b97a8}
.gs-ch-h button{margin-left:auto;background:none;border:0;cursor:pointer;font-size:1.3rem;line-height:1;opacity:.7;padding:2px 6px}
.gs-ch-h button:hover{opacity:1}
.gs-ch-l{flex:1;overflow:auto;padding:8px;display:flex;flex-direction:column;gap:6px}
.gs-opt{display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;text-align:left;padding:10px 11px;border-radius:9px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);cursor:pointer;font-size:.86rem;transition:.12s}
.gs-opt:hover{border-color:rgba(245,158,11,.6);background:rgba(255,255,255,.08)}
.gs-opt.pv{border-color:#f59e0b;background:rgba(245,158,11,.16)}
.gs-opt.cur{border-color:rgba(52,211,153,.5)}
.gs-opt .m{display:flex;gap:5px;align-items:center;flex:none}
.gs-opt i{font-style:normal;font-size:.66rem;padding:2px 7px;border-radius:99px;background:rgba(255,255,255,.1);color:#cbd5e1;display:inline-flex;align-items:center;gap:3px}
.gs-opt i.c{background:rgba(52,211,153,.18);color:#6ee7b7}
.gs-opt i.p{background:rgba(245,158,11,.16);color:#fcd34d}
.gs-ch-f{padding:10px;border-top:1px solid rgba(255,255,255,.1);display:flex;flex-direction:column;gap:8px}
.gs-ch-sum{font-size:.74rem;color:#8b97a8;min-height:1.2em}
.gs-ch-f .gs-btn{width:100%}

.gs-bar{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom,0px));display:flex;gap:6px;align-items:stretch;max-width:calc(100vw - 16px);overflow-x:auto;padding:2px}
.gs-bar .gs-btn{flex-direction:column;gap:3px;min-width:76px;padding:8px 12px;font-size:.72rem}
.gs-bar .gs-btn .gs-ico{width:20px;height:20px}
.gs-bar .sep{width:1px;background:rgba(255,255,255,.14);margin:4px 2px}
.gs-loading{position:absolute;left:50%;top:46%;transform:translate(-50%,-50%);padding:10px 16px;border-radius:99px;background:rgba(10,14,22,.82);border:1px solid rgba(255,255,255,.18);font-size:.82rem;color:#cbd5e1;pointer-events:none!important}
.gs-loading.err{color:#fca5a5;border-color:rgba(248,113,113,.5)}
.gs-showui{position:absolute;right:16px;top:calc(14px + env(safe-area-inset-top,0px));display:none;pointer-events:auto}
.gs-root.nohud .gs-showui{display:inline-flex}
.gs-root.nohud .gs-top,.gs-root.nohud .gs-stats,.gs-root.nohud .gs-choices,.gs-root.nohud .gs-bar,.gs-root.nohud .gs-hint,.gs-root.nohud .gs-lines,.gs-root.nohud .gs-dots,.gs-root.nohud .gs-tags,.gs-root.nohud .gp-list{display:none}

/* ---------- หน้าเลือกอาวุธ ---------- */
.gp-tabs{display:flex;gap:6px;margin-top:8px;pointer-events:auto;flex-wrap:wrap}
.gp-tab{padding:7px 12px;border-radius:8px;border:1px solid rgba(255,255,255,.16);background:rgba(10,14,22,.72);cursor:pointer;text-align:left;font-size:.78rem;line-height:1.25;backdrop-filter:blur(6px)}
.gp-tab small{display:block;color:#8b97a8;font-size:.64rem;letter-spacing:.1em}
.gp-tab b{display:block;color:#f1f5f9;font-weight:600;max-width:150px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gp-tab.on{border-color:#f59e0b;background:rgba(245,158,11,.16)}
.gp-list{position:absolute;left:calc(18px + env(safe-area-inset-left,0px));top:158px;bottom:88px;width:268px;overflow:auto;display:flex;flex-direction:column;gap:6px;padding:8px}
.gp-item{display:block;width:100%;text-align:left;padding:10px 11px;border-radius:9px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);cursor:pointer;transition:.12s}
.gp-item:hover{border-color:rgba(245,158,11,.6)}
.gp-item.sel{border-color:#f59e0b;background:rgba(245,158,11,.16)}
.gp-item b{display:flex;justify-content:space-between;gap:6px;font-size:.9rem;color:#f1f5f9}
.gp-item small{display:block;color:#8b97a8;font-size:.7rem;margin-top:2px}
.gp-item .use{font-size:.62rem;font-weight:600;color:#6ee7b7;background:rgba(52,211,153,.16);padding:1px 7px;border-radius:99px;white-space:nowrap}
.gp-stats{left:auto;right:calc(18px + env(safe-area-inset-right,0px));top:158px;width:296px}
.gp-stats .desc{font-size:.76rem;color:#aab5c4;margin:0 0 10px;line-height:1.45}
.gp-stats .acts{display:flex;flex-direction:column;gap:8px;margin-top:12px}

@media (max-width:820px){
  .gs-title h1{font-size:1.35rem;min-width:0}
  .gs-title small{letter-spacing:.2em}
  .gs-stats{top:auto;bottom:84px;left:8px;width:calc(100vw - 16px);max-height:34vh;overflow:auto;display:none}
  .gs-root.showstats .gs-stats{display:block}
  .gs-choices{top:auto;bottom:80px;left:8px;right:8px;width:auto;height:min(42vh,340px);transform:translateY(130%)}
  .gs-choices.open{transform:none}
  .gs-bar .gs-btn{min-width:62px;padding:7px 8px}
  .gs-hint{display:none}
  .gs-wsel{font-size:.82rem;padding:6px 10px}
  .gp-list{top:auto;bottom:84px;left:8px;right:8px;width:auto;height:112px;flex-direction:row;overflow-x:auto;overflow-y:hidden}
  .gp-item{min-width:150px;width:150px}
  .gp-stats{top:auto;bottom:206px;right:8px;left:8px;width:auto;max-height:26vh}
}
`;
let cssDone = false;
function injectStyle() {
  if (cssDone) return;
  cssDone = true;
  const st = document.createElement('style');
  st.id = 'gs-style';
  st.textContent = CSS;
  document.head.appendChild(st);
}

/* ============================== ค่าสถานะ → แถบ ============================== */
const row = (label, norm, text) => ({ label, norm: clamp(norm, 0, 100), text });
function statRows(st, w) {
  const n = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
  const slot = (w && w.slot) || 1;
  const ms = n(st.moveSpeed, 1);
  if (slot === 3) {
    return [
      row('ดาเมจฟัน', Math.sqrt(n(st.dmg) / 130) * 100, `${Math.round(n(st.dmg))}`),
      row('ฟันหนัก', Math.sqrt(n(st.heavyDmg) / 130) * 100, `${Math.round(n(st.heavyDmg))}`),
      row('ระยะ', (n(st.range) / 4) * 100, `${n(st.range).toFixed(1)}m`),
      row('ความเร็ว', (n(st.rpm) / 200) * 100, `${Math.round(n(st.rpm))}`),
      row('คล่องตัว', ((ms - 0.7) / 0.5) * 100, `${Math.round(ms * 100)}%`)
    ];
  }
  if (slot === 4) {
    return [
      row('ดาเมจสูงสุด', (n(st.maxDmg) / 150) * 100, st.maxDmg ? `${Math.round(n(st.maxDmg))}` : '—'),
      row('รัศมี', (n(st.radius) / 25) * 100, `${n(st.radius)}m`),
      row('จำนวน', (n(st.count) / 4) * 100, `${n(st.count)}`),
      row('หน่วงชนวน', 100 - (n(st.fuse) / 3) * 60, `${n(st.fuse).toFixed(1)}s`),
      row('คล่องตัว', ((ms - 0.7) / 0.5) * 100, `${Math.round(ms * 100)}%`)
    ];
  }
  const pel = n(st.pellets, 1);
  const total = n(st.dmg) * (pel > 1 ? pel : 1);
  const reload = n(st.reloadTime, st.reloadPerShell ? n(st.reloadPerShell) * 4 : 2);
  const rows = [
    row('ดาเมจ', Math.sqrt(total / 160) * 100, `${Math.round(n(st.dmg))}${pel > 1 ? '×' + pel : ''}`),
    row('อัตรายิง', Math.sqrt(n(st.rpm) / 1000) * 100, `${Math.round(n(st.rpm))}`),
    row('คุมแรงดีด', (1 - clamp(n(st.recoil) / 0.1)) * 100, `${Math.round((1 - clamp(n(st.recoil) / 0.1)) * 100)}`),
    row('ความแม่นยำ', (1 - clamp(Math.sqrt(n(st.spread) / 0.08))) * 100, `${Math.round((1 - clamp(Math.sqrt(n(st.spread) / 0.08))) * 100)}`),
    row('คล่องตัว', ((ms - 0.7) / 0.5) * 100, `${Math.round(ms * 100)}%`),
    row('รีโหลด', (1 - clamp((reload - 0.8) / 8)) * 100, `${reload.toFixed(1)}s`),
    row('ความจุ', Math.sqrt(n(st.mag) / 250) * 100, `${Math.round(n(st.mag))}`)
  ];
  if (Number.isFinite(+st.speed) && +st.speed > 0) rows.push(row('ความเร็วกระสุน', (+st.speed / 1000) * 100, `${Math.round(+st.speed)}m/s`));
  return rows;
}
function statsHTML(rows, prev) {
  return rows.map((r, i) => {
    const p = prev && prev[i];
    let bar = `<i class="b" style="width:${r.norm}%"></i>`;
    let vcls = '', txt = r.text, arrow = '';
    if (p && Math.abs(p.norm - r.norm) > 0.4) {
      const up = p.norm > r.norm, lo = Math.min(p.norm, r.norm), hi = Math.max(p.norm, r.norm);
      bar = `<i class="b" style="width:${lo}%"></i><i class="d ${up ? 'up' : 'dn'}" style="left:${lo}%;width:${hi - lo}%"></i>`;
      vcls = up ? 'up' : 'dn'; txt = p.text; arrow = up ? '▲' : '▼';
    } else if (p && p.text !== r.text) {
      txt = p.text;
    }
    return `<div class="gs-row"><span>${esc(r.label)}</span><div class="bt">${bar}</div><span class="v ${vcls}">${arrow ? arrow + ' ' : ''}${esc(txt)}</span></div>`;
  }).join('');
}

/* ============================== WeaponStage (เวที 3D ใช้ร่วมกัน) ============================== */
class WeaponStage {
  constructor() {
    this.failed = null;
    this.host = null; this.model = null; this.parts = []; this.anchors = {}; this.ghost = new Map();
    this.focusSet = null; this.focusCat = null; this.ghostT = 0; this.tween = null; this.userMoved = false;
    this.auto = true; this.inset = { l: 0, r: 0, t: 0, b: 0 }; this.insetT = { l: 0, r: 0, t: 0, b: 0 };
    this.w = 0; this.h = 0; this.running = false; this.nextScan = 0; this.settleUntil = 0; this.last = 0;
    this.center = new THREE.Vector3(); this.size = new THREE.Vector3(0.9, 0.3, 0.1); this.floorY = -0.2;
    this.isDual = false; this.status = 'loading'; this.info = {}; this.owner = null; this.insetsDirty = true;
    this.hold = false; this.fireT = 0; this.gi = 0; this.sim = { rpm: 600, auto: true, bolt: 0 };
    this.mag = { target: 0, p: 0 }; this.magRest = new Map(); this.reloadState = null; this.reloadWait = 0;
    this.kz = 0; this.kvz = 0; this.kr = 0; this.kvr = 0; this.flashUntil = 0; this.casings = [];
    this.onShot = null; this.onFrame = null; this.canFire = true;
    this._v = new THREE.Vector3(); this._box = new THREE.Box3();
    try {
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch (err) { this.failed = err; return; }
    const r = this.renderer;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.08;
    r.setClearColor(0x000000, 0);
    this.canvas = r.domElement;
    this.scene = new THREE.Scene();
    try {
      const pm = new THREE.PMREMGenerator(r);
      this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
      pm.dispose();
      this.scene.environmentIntensity = 0.85;
    } catch (e) { console.warn('[Gunsmith] environment map failed', e); }
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.01, 60);
    this.camera.position.set(1.6, 0.5, 0.6);
    this.controls = new OrbitControls(this.camera, this.canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.09, minDistance: 0.1, maxDistance: 3.6, rotateSpeed: 0.85, zoomSpeed: 0.9, panSpeed: 0.7, screenSpacePanning: true, autoRotateSpeed: 1.6 });
    this.controls.addEventListener('start', () => { this.tween = null; this.userMoved = true; });
    this.scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x1a1f27, 0.45));
    const key = new THREE.DirectionalLight(0xfff1dc, 2.4); key.position.set(2.2, 3, 2.4); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x6f9bff, 1.5); rim.position.set(-3, 1.6, -2.4); this.scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffffff, 0.6); fill.position.set(-2, -1, 2); this.scene.add(fill);
    this.flashLight = new THREE.PointLight(0xffb45a, 0, 2.2, 2); this.scene.add(this.flashLight);
    // พื้นเงา + วงแหวน
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d'), gr = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    gr.addColorStop(0, 'rgba(0,0,0,.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }));
    this.shadow.rotation.x = -Math.PI / 2; this.scene.add(this.shadow);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.485, 0.5, 96), new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.26, side: THREE.DoubleSide, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2; this.scene.add(this.ring);
    this.kickG = new THREE.Group(); this.holder = new THREE.Group();
    this.scene.add(this.kickG); this.kickG.add(this.holder);
    this.casingGeo = new THREE.CylinderGeometry(0.0045, 0.0045, 0.03, 8);
    this.casingMat = new THREE.MeshStandardMaterial({ color: 0xd4a437, metalness: 0.9, roughness: 0.3 });
    this.tick = this.tick.bind(this);
    this.ro = new ResizeObserver(() => { this.sizeDirty = true; });
  }

  mount(host, owner) {
    if (this.failed) return;
    if (this.host && this.host !== host) { this.ro.disconnect(); }
    this.host = host; this.owner = owner;
    host.appendChild(this.canvas);
    this.ro.observe(host);
    this.sizeDirty = true; this.w = 0; this.h = 0;
    this._resize();
  }
  start() { if (this.failed || this.running) return; this.running = true; this.last = performance.now(); requestAnimationFrame(this.tick); }
  stop() { this.running = false; this.hold = false; }
  setInsets(l, r, t, b, instant) {
    this.insetT = { l, r, t, b };
    if (instant) this.inset = { l, r, t, b };
    this.insetsDirty = true;
  }

  /* ---------- โมเดล ---------- */
  _disposeModel() {
    this._restoreGhost(true);
    for (const p of this.parts) {
      if (p.userData) { p.userData.disposed = true; try { p.userData.weaponMixer?.stopAllAction(); p.userData.weaponMagazineMixer?.stopAllAction(); } catch (e) { /* ignore */ } }
    }
    if (this.model) this.holder.remove(this.model);
    for (const c of this.casings) this.scene.remove(c.obj);
    this.casings.length = 0;
    this.model = null; this.parts = [];
  }
  setModel(buildFn, info = {}) {
    this._disposeModel();
    let g = null;
    try { g = buildFn(); } catch (e) { console.error('[Gunsmith] สร้างโมเดลไม่สำเร็จ', e); this.status = 'failed'; return false; }
    if (!g) { this.status = 'failed'; return false; }
    const parts = g.userData?.gsParts || [g];
    parts.forEach(hideHands);
    this.model = g; this.parts = parts; this.isDual = !!g.userData?.gsDual;
    this.holder.add(g);
    this.info = info; this.canFire = info.canFire !== false;
    this.sim = { rpm: info.rpm || 600, auto: info.auto !== false, bolt: info.bolt || 0 };
    this.mag.p = 0; this.mag.target = 0; this.magRest = new Map(); this.reloadState = null;
    this.ghost.clear(); this.gi = 0; this.kz = this.kvz = this.kr = this.kvr = 0;
    this.loadStart = performance.now();
    if (!info.keepView) {
      this.userMoved = false; this.anchors = {}; this.focusSet = null; this.focusCat = null; this.ghostT = 0;
      this.settleUntil = performance.now() + 9000; this.status = 'loading';
    }
    this.nextScan = 0;
    this.model.updateWorldMatrix(true, true);
    this._scan(performance.now(), true);
    if (!info.keepView) this.fitView(true);
    return true;
  }

  _tag(mesh) {
    if (mesh.userData._gsTag !== undefined) return mesh.userData._gsTag;
    let tag = '';
    outer: for (let n = mesh; n && n !== this.model.parent; n = n.parent) {
      const nm = n.name || '';
      if (nm) for (const [cat, re] of TAG_RULES) if (re.test(nm)) { tag = cat; break outer; }
      if (n === this.model) break;
    }
    mesh.userData._gsTag = tag;
    return tag;
  }

  /* ---------- สแกน bounds / anchors (ทุก ~250ms เพราะโมเดล GLB โหลดแบบ async) ---------- */
  _computeAnchors() {
    const m = this.model;
    m.updateWorldMatrix(true, true);
    const flashes = new Set(this.parts.map((p) => p.userData?.flashMesh).filter(Boolean));
    const all = new THREE.Box3(), tmp = this._box, boxes = {};
    let meshes = 0;
    m.traverse((o) => {
      if (!o.isMesh || !o.geometry || flashes.has(o) || !visibleInTree(o, m)) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      if (!o.geometry.boundingBox || o.geometry.boundingBox.isEmpty()) return;
      tmp.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
      all.union(tmp); meshes++;
      const cat = this._tag(o);
      if (cat) (boxes[cat] || (boxes[cat] = new THREE.Box3())).union(tmp);
    });
    if (all.isEmpty() || !meshes) return false;
    this.allBox = all;
    const size = all.getSize(new THREE.Vector3()), center = all.getCenter(new THREE.Vector3());
    const changed = center.distanceTo(this.center) > size.length() * 0.02
      || Math.abs(size.x - this.size.x) > size.x * 0.03
      || Math.abs(size.z - this.size.z) > size.z * 0.03
      || Math.abs(size.y - this.size.y) > size.y * 0.06;
    this.center.copy(center); this.size.copy(size); this.floorY = all.min.y - 0.05;
    const frac = (f) => new THREE.Vector3(lerp(all.min.x, all.max.x, f[0]), lerp(all.min.y, all.max.y, f[1]), lerp(all.min.z, all.max.z, f[2]));
    const p0 = this.parts[0];
    for (const cat of CATS) {
      let w = null, sz = 0.1, tagged = false;
      if (boxes[cat.id]) { const b = boxes[cat.id]; w = b.getCenter(new THREE.Vector3()); sz = Math.max(...b.getSize(new THREE.Vector3()).toArray()); tagged = true; }
      else if (cat.id === 'muzzle') {
        const so = p0.userData?.shotOrigin;
        if (so && so.getWorldPosition) w = so.getWorldPosition(new THREE.Vector3());
        else if (p0.userData?.muzzle) w = p0.localToWorld(p0.userData.muzzle.clone());
      } else if (SOCKETS[cat.id]) {
        const nd = findSuffix(m, SOCKETS[cat.id]);
        if (nd) {
          w = nd.getWorldPosition(new THREE.Vector3());
          if (cat.id === 'sight') w.y += 0.025;
          if (cat.id === 'mag') w.y -= Math.min(0.08, size.y * 0.25);
          if (cat.id === 'barrel') { const so = p0.userData?.shotOrigin; if (so && so.getWorldPosition) w.lerp(so.getWorldPosition(new THREE.Vector3()), 0.35); }
        }
      }
      if (!w) w = frac(FRAC[cat.id] || [0.5, 0.5, 0.5]);
      this.anchors[cat.id] = { p: m.worldToLocal(w.clone()), size: clamp(sz, 0.06, 0.6), tagged };
    }
    this.holder.position.copy(center).negate();
    this.kickG.position.set(center.x, center.y, center.z + this.kz);
    // เงา + วงแหวน
    this.shadow.position.set(center.x, this.floorY, center.z);
    this.shadow.scale.set(Math.max(size.x * 3, 0.3), size.z * 1.3 + 0.12, 1);
    const rk = (size.z * 0.62) / 0.5;
    this.ring.position.set(center.x, this.floorY + 0.001, center.z); this.ring.scale.set(rk, rk, 1);
    this.status = 'ready';
    return changed;
  }
  _scan(now, force) {
    if (!this.model || (!force && now < this.nextScan)) return;
    this.nextScan = now + 250;
    const changed = this._computeAnchors();
    if (!this.model) return;
    const err = this.parts.find((p) => p.userData?.loadError);
    if (err || (this.status === 'loading' && now - (this.loadStart || now) > 12000)) this.status = 'failed';
    if (changed && !this.userMoved && !this.focusCat && now < this.settleUntil && this.status === 'ready') this.fitView(false);
    if (this.focusSet || this.ghostT > 0.001) this._ghostScan();
  }

  /* ---------- กล้อง ---------- */
  _viewDir() { return this.isDual ? new THREE.Vector3(0.55, 0.32, 1).normalize() : new THREE.Vector3(0.95, 0.28, 0.3).normalize(); }
  _goto(pos, target, dur) {
    if (dur <= 0) { this.camera.position.copy(pos); this.controls.target.copy(target); this.controls.update(); this.tween = null; return; }
    this.tween = { k: 0, dur, p0: this.camera.position.clone(), p1: pos, c0: this.controls.target.clone(), c1: target };
  }
  fitView(instant) {
    const W = this.w || 800, H = this.h || 600, i = this.insetT;
    const fw = Math.max(160, W - i.l - i.r), fh = Math.max(120, H - i.t - i.b);
    const tanv = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const s = this.size;
    const len = this.isDual ? Math.max(s.x, s.z) : s.z * 0.95 + s.x * 0.35, hgt = s.y * 1.15;
    let d = (Math.max((len * H) / fw, (hgt * H) / fh) / (2 * tanv)) * 1.1;
    d = clamp(d, 0.25, 3.4) + s.x * 0.25;
    this._goto(this.center.clone().addScaledVector(this._viewDir(), d), this.center.clone(), instant ? 0 : 0.7);
  }
  focusCategory(id) {
    const a = this.anchors[id];
    this.focusCat = id;
    this.focusSet = new Set(FOCUS_SETS[id] || [id]);
    if (!a || !this.model) return;
    const world = this.model.localToWorld(a.p.clone());
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    const dx = world.x - this.center.x;
    if (Math.abs(dx) > 0.02) dir.x = Math.sign(dx) * Math.max(0.55, Math.abs(dir.x));
    dir.y = clamp(dir.y, 0.1, 0.45); dir.normalize();
    const dist = clamp(a.size * 2.8 + 0.12, 0.28, 1.1);
    this._goto(world.clone().addScaledVector(dir, dist), world, 0.7);
    this.userMoved = true;
  }
  clearFocus(refit = true) {
    this.focusCat = null; this.focusSet = null;
    if (refit && this.model) this.fitView(false);
  }

  /* ---------- ทำให้ชิ้นส่วนอื่นโปร่งใส ---------- */
  _ghostScan() {
    const m = this.model;
    if (!m) return;
    const focusing = !!this.focusSet;
    let tagHit = false;
    m.traverse((o) => {
      if (!o.isMesh || !o.material) return;
      let e = this.ghost.get(o);
      if (!e) {
        const arr = Array.isArray(o.material), orig = arr ? o.material.slice() : [o.material];
        const clones = orig.map((mt) => mt.clone());
        e = { orig, clones, arr, cat: this._tag(o), inFocus: false, base: clones.map((c) => ({ t: c.transparent, o: c.opacity, d: c.depthWrite })), flag: false };
        o.material = arr ? clones : clones[0];
        this.ghost.set(o, e);
      }
      if (focusing && e.cat && this.focusSet.has(e.cat) && visibleInTree(o, m)) tagHit = true;
    });
    const a = this.focusCat && this.anchors[this.focusCat];
    const R = a ? Math.max(0.07, a.size * 0.7) : 0.1;
    const aw = a ? m.localToWorld(a.p.clone()) : null;
    for (const [mesh, e] of this.ghost) {
      if (!focusing) { e.inFocus = false; continue; }
      if (tagHit) e.inFocus = !!(e.cat && this.focusSet.has(e.cat));
      else if (aw) {
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        this._box.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
        e.inFocus = this._box.getCenter(this._v).distanceTo(aw) < R;
      }
    }
  }
  _ghostApply(dt) {
    const target = this.focusSet ? 1 : 0;
    this.ghostT = clamp(this.ghostT + Math.sign(target - this.ghostT) * dt * 3.5, 0, 1);
    if (Math.abs(target - this.ghostT) < 0.001) this.ghostT = target;
    if (!this.ghost.size) return;
    if (!this.focusSet && this.ghostT <= 0) { this._restoreGhost(false); return; }
    for (const e of this.ghost.values()) {
      const f = e.inFocus ? 0 : this.ghostT;
      for (let i = 0; i < e.clones.length; i++) {
        const c = e.clones[i], b = e.base[i];
        c.opacity = b.o * (1 - 0.9 * f);
        const tr = b.t || f > 0.001, dw = f > 0.35 ? false : b.d;
        if (c.transparent !== tr || c.depthWrite !== dw) { c.transparent = tr; c.depthWrite = dw; c.needsUpdate = true; }
      }
    }
  }
  _restoreGhost(modelGone) {
    for (const [mesh, e] of this.ghost) {
      if (!modelGone) mesh.material = e.arr ? e.orig : e.orig[0];
      for (const c of e.clones) c.dispose();
    }
    this.ghost.clear();
  }

  /* ---------- จำลองยิง / ถอดแม็ก ---------- */
  fire() {
    if (!this.model || !this.canFire) return false;
    if (this.mag.target > 0 || this.mag.p > 0.02) { return false; }
    const parts = this.parts;
    this.gi = (this.gi + 1) % parts.length;
    const p = parts[this.gi];
    try { this.info.trigger?.(this.model, parts.length > 1 ? this.gi : 0); } catch (e) { /* ignore */ }
    const f = p.userData?.flashMesh;
    if (f) { f.visible = true; f.rotation.z = Math.random() * 3; }
    this.flashUntil = performance.now() + 45;
    const fp = f ? f.getWorldPosition(this._v.clone()) : p.localToWorld((p.userData?.muzzle || new THREE.Vector3(0, 0.03, -0.6)).clone());
    this.flashLight.position.copy(fp); this.flashLight.intensity = 7;
    this.kvz += 0.55; this.kvr -= 1.3;
    this._eject(p);
    try { this.onShot?.(this.info.wid); } catch (e) { /* ignore */ }
    return true;
  }
  toggleMag() {
    this.reloadState = null;
    this.mag.target = this.mag.target > 0 ? 0 : 1;
  }
  reload() {
    if (!this.model) return;
    this.reloadState = 'out'; this.mag.target = 1;
  }
  _port(p) {
    if (p.userData._gsPort) return p.userData._gsPort;
    const n = findSuffix(p, ['Socket_EjectPort']);
    if (n) p.userData._gsPort = n;
    return n;
  }
  _eject(p) {
    if (this.casings.length > 40) { const old = this.casings.shift(); this.scene.remove(old.obj); }
    let tpl = null;
    for (const k in p.userData) if (/Casing/i.test(k) && p.userData[k] && p.userData[k].isObject3D) { tpl = p.userData[k]; break; }
    const obj = tpl ? tpl.clone(true) : new THREE.Mesh(this.casingGeo, this.casingMat);
    p.updateWorldMatrix(true, false);
    const port = this._port(p);
    const pos = port ? port.getWorldPosition(new THREE.Vector3()) : p.localToWorld(new THREE.Vector3(0.045, 0.03, 0.02));
    const m = p.matrixWorld;
    const right = new THREE.Vector3().setFromMatrixColumn(m, 0).normalize();
    const up = new THREE.Vector3().setFromMatrixColumn(m, 1).normalize();
    const back = new THREE.Vector3().setFromMatrixColumn(m, 2).normalize();
    const v = right.multiplyScalar(1.5 + Math.random() * 0.9).addScaledVector(up, 1.1 + Math.random() * 0.8).addScaledVector(back, 0.3 + Math.random() * 0.6);
    obj.position.copy(pos);
    obj.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    this.scene.add(obj);
    this.casings.push({ obj, v, w: new THREE.Vector3((Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 30), t: 0 });
  }
  _simStep(dt, now) {
    // ยิงรัว/ยิงทีละนัด
    this.fireT -= dt;
    if (this.hold && this.canFire && this.fireT <= 0) {
      const ok = this.fire();
      const base = 60 / clamp(this.sim.rpm, 40, 1100);
      this.fireT = ok ? Math.max(base, this.sim.bolt * 0.9) : 0.2;
      if (!this.sim.auto || this.sim.bolt > 0) this.hold = false;
    }
    if (now > this.flashUntil) for (const p of this.parts) { const f = p.userData?.flashMesh; if (f) f.visible = false; }
    this.flashLight.intensity *= Math.exp(-32 * dt);
    // แรงดีด (สปริง)
    this.kvz += (-520 * this.kz - 30 * this.kvz) * dt; this.kz += this.kvz * dt;
    this.kvr += (-520 * this.kr - 30 * this.kvr) * dt; this.kr += this.kvr * dt;
    this.kickG.position.z = this.center.z + this.kz; this.kickG.rotation.x = this.kr;
    // แม็ก
    const mg = this.mag, spd = mg.target > mg.p ? 3.1 : 2.5;
    mg.p = clamp(mg.p + clamp(mg.target - mg.p, -spd * dt, spd * dt), 0, 1);
    if (this.reloadState === 'out' && mg.p >= 0.999) { this.reloadState = 'wait'; this.reloadWait = 0.35; }
    else if (this.reloadState === 'wait') { this.reloadWait -= dt; if (this.reloadWait <= 0) { this.reloadState = 'in'; mg.target = 0; } }
    else if (this.reloadState === 'in' && mg.p <= 0.001) this.reloadState = null;
    const drop = clamp(this.size.y * 1.1, 0.22, 0.55);
    for (const p of this.parts) {
      const mag = p.userData?.magGroup;
      if (!mag || !mag.parent) continue;
      let rest = this.magRest.get(mag);
      if (!rest) { rest = mag.position.clone(); this.magRest.set(mag, rest); }
      if (mg.p <= 0.0001) { rest.copy(mag.position); continue; }
      const par = mag.parent; par.updateWorldMatrix(true, false);
      const base = par.localToWorld(rest.clone());
      const off = par.worldToLocal(base.clone().add(new THREE.Vector3(0, -drop, 0))).sub(rest);
      mag.position.copy(rest).addScaledVector(off, easeIO(mg.p));
    }
    // ปลอกกระสุน
    for (let i = this.casings.length - 1; i >= 0; i--) {
      const c = this.casings[i]; c.t += dt;
      c.v.y -= 9.8 * dt; c.obj.position.addScaledVector(c.v, dt);
      c.obj.rotation.x += c.w.x * dt; c.obj.rotation.y += c.w.y * dt; c.obj.rotation.z += c.w.z * dt;
      if (c.obj.position.y < this.floorY) { c.obj.position.y = this.floorY; c.v.y *= -0.35; c.v.x *= 0.6; c.v.z *= 0.6; c.w.multiplyScalar(0.6); }
      if (c.t > 2.2) { this.scene.remove(c.obj); this.casings.splice(i, 1); }
    }
  }

  /* ---------- loop ---------- */
  _resize() {
    if (!this.host) return;
    const w = this.host.clientWidth | 0, h = this.host.clientHeight | 0;
    if (!w || !h || (w === this.w && h === this.h)) return;
    this.w = w; this.h = h;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.insetsDirty = true;
    this.owner?.onResize?.();
  }
  tick(now) {
    if (!this.running) return;
    requestAnimationFrame(this.tick);
    if (document.hidden) { this.last = now; return; }
    const dt = Math.min(0.05, (now - this.last) / 1000 || 0.016); this.last = now;
    if (this.sizeDirty) { this.sizeDirty = false; this._resize(); }
    // insets (เลื่อนศูนย์กลางภาพให้พ้น panel)
    const I = this.inset, T = this.insetT, k = 1 - Math.exp(-dt * 8);
    for (const key of ['l', 'r', 't', 'b']) { if (Math.abs(T[key] - I[key]) > 0.3) { I[key] = lerp(I[key], T[key], k); this.insetsDirty = true; } else if (I[key] !== T[key]) { I[key] = T[key]; this.insetsDirty = true; } }
    if (this.insetsDirty && this.w) {
      this.insetsDirty = false;
      this.camera.setViewOffset(this.w, this.h, -(I.l - I.r) / 2, -(I.t - I.b) / 2, this.w, this.h);
    }
    if (this.tween) {
      const t = this.tween; t.k += dt / t.dur;
      const e = easeIO(Math.min(1, t.k));
      this.camera.position.lerpVectors(t.p0, t.p1, e); this.controls.target.lerpVectors(t.c0, t.c1, e);
      if (t.k >= 1) this.tween = null;
    }
    this.controls.autoRotate = this.auto && !this.focusCat && !this.userMoved;
    this.controls.update(dt);
    if (this.model) {
      try { this.info.animate?.(this.model, dt); } catch (e) { /* ignore */ }
      this._simStep(dt, now);
      this._scan(now, false);
      this._ghostApply(dt);
    }
    this.renderer.render(this.scene, this.camera);
    this.onFrame?.(dt);
  }
}

let SHARED = null;
const getStage = () => SHARED || (SHARED = new WeaponStage());

/* ============================== แถบปุ่มจำลอง (ใช้ร่วมกัน) ============================== */
const IC = {
  fire: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v4M12 17.5v4M2.5 12h4M17.5 12h4"/>',
  mag: '<path d="M8 3h8l1 4v14H7V7z"/><path d="M9.5 10h5M9.5 14h5"/><path d="M12 22v-4"/>',
  reload: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
  view: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  rot: '<path d="M21 12a9 9 0 1 1-3-6.7"/><path d="M21 3v6h-6"/>',
  hide: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  stat: '<path d="M5 20V10M12 20V4M19 20v-7"/>',
  reset: '<path d="M3 12a9 9 0 1 0 3-6.7"/><path d="M3 3v6h6"/>'
};
function buildSimBar(stage, extra = '') {
  const bar = mk('footer', 'gs-bar');
  bar.innerHTML = `
    <button class="gs-btn" data-a="fire" title="ลั่นไก (กดค้าง / F / Space)">${svg(IC.fire)}ลั่นไก</button>
    <button class="gs-btn" data-a="mag" title="ถอด/ใส่แม็ก (M)">${svg(IC.mag)}<span>ถอดแม็ก</span></button>
    <button class="gs-btn" data-a="reload" title="รีโหลด (R)">${svg(IC.reload)}รีโหลด</button>
    <span class="sep"></span>
    <button class="gs-btn" data-a="view" title="กลับภาพรวม">${svg(IC.view)}ภาพรวม</button>
    <button class="gs-btn on" data-a="rot" title="หมุนอัตโนมัติ">${svg(IC.rot)}หมุน</button>
    <button class="gs-btn" data-a="hud" title="ซ่อน UI (H)">${svg(IC.hide)}ซ่อน UI</button>${extra}`;
  const q = (a) => bar.querySelector(`[data-a="${a}"]`);
  const fireBtn = q('fire');
  const down = (e) => { e.preventDefault(); fireBtn.setPointerCapture?.(e.pointerId); stage.hold = true; };
  const up = () => { stage.hold = false; };
  fireBtn.addEventListener('pointerdown', down);
  fireBtn.addEventListener('pointerup', up); fireBtn.addEventListener('pointercancel', up); fireBtn.addEventListener('lostpointercapture', up);
  q('mag').onclick = () => stage.toggleMag();
  q('reload').onclick = () => stage.reload();
  const rot = q('rot');
  rot.onclick = () => { stage.auto = !stage.auto; if (stage.auto) stage.userMoved = false; rot.classList.toggle('on', stage.auto); };
  return {
    el: bar, q,
    sync() {
      const out = stage.mag.target > 0;
      const magSpan = q('mag').querySelector('span');
      if (magSpan && magSpan.textContent !== (out ? 'ใส่แม็ก' : 'ถอดแม็ก')) magSpan.textContent = out ? 'ใส่แม็ก' : 'ถอดแม็ก';
      q('mag').classList.toggle('on', out);
      fireBtn.disabled = !stage.canFire; q('mag').disabled = !stage.canFire; q('reload').disabled = !stage.canFire;
      fireBtn.classList.toggle('on', stage.hold);
    }
  };
}
function bindKeys(root, stage, actions) {
  const down = (e) => {
    if (!root.classList.contains('open')) return;
    if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    let used = true;
    if (e.code === 'KeyF' || e.code === 'Space') { if (!e.repeat) stage.hold = true; }
    else if (e.code === 'KeyM') { if (!e.repeat) stage.toggleMag(); }
    else if (e.code === 'KeyR') { if (!e.repeat) stage.reload(); }
    else if (e.code === 'KeyH') { if (!e.repeat) actions.toggleHud(); }
    else used = false;
    if (used) { e.preventDefault(); e.stopImmediatePropagation(); }
  };
  const up = (e) => {
    if (!root.classList.contains('open')) return;
    if (e.code === 'KeyF' || e.code === 'Space') { stage.hold = false; e.stopImmediatePropagation(); }
  };
  window.addEventListener('keydown', down, true);
  window.addEventListener('keyup', up, true);
}
function relax(items, b) {
  for (let it = 0; it < 28; it++) {
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const a = items[i], c = items[j];
        const dx = c.cx - a.cx, dy = c.cy - a.cy;
        const ox = (a.w + c.w) / 2 + 10 - Math.abs(dx), oy = (a.h + c.h) / 2 + 8 - Math.abs(dy);
        if (ox > 0 && oy > 0) {
          if (oy < ox) { const s = (dy >= 0 ? 1 : -1) * oy / 2; a.cy -= s; c.cy += s; }
          else { const s = (dx >= 0 ? 1 : -1) * ox / 2; a.cx -= s; c.cx += s; }
        }
      }
      const a = items[i];
      a.cx = clamp(a.cx, b.l + a.w / 2, Math.max(b.l + a.w / 2, b.r - a.w / 2));
      a.cy = clamp(a.cy, b.t + a.h / 2, Math.max(b.t + a.h / 2, b.b - a.h / 2));
    }
  }
}

/* ============================== หน้าแต่งปืน ============================== */
class Gunsmith {
  constructor(cfg) {
    this.cfg = cfg;
    this.stage = getStage();
    this.isOpen = false; this.dirty = true;
    this.wid = null; this.cat = null; this.pv = null; this.statsBase = null; this.statsPrev = null;
    this.modelKey = ''; this.busy = false; this.hot = new Map(); this.cats = [];
    injectStyle();
    this._build();
    // ซิงก์กับ overlay เดิมของเกม (เปิด/ปิดด้วย class "hidden" — ESC/B ก็ทำงานเหมือนเดิม)
    const old = document.getElementById('attachment-overlay');
    if (old) {
      const sync = () => (old.classList.contains('hidden') ? this.hide() : this.show());
      new MutationObserver(sync).observe(old, { attributes: true, attributeFilter: ['class'] });
      sync();
    }
  }
  _build() {
    const root = this.root = mk('div', 'gs-root');
    root.innerHTML = `
      <div class="gs-stage"></div><div class="gs-vig"></div>
      <div class="gs-ui">
        <header class="gs-top">
          <div class="gs-title"><small>Weapon Assembly</small><h1>ประกอบอาวุธ</h1>
            <button class="gs-wsel" type="button"><span class="gs-wname">—</span><em class="gs-wmod">ดัดแปลง</em>${svg('<path d="M6 9l6 6 6-6"/>', 'car')}</button>
            <div class="gs-wlist"></div></div>
          <div class="gs-top-r">
            <div class="gs-coins"><i class="ri-copper-coin-fill"></i><span class="gs-bal">0</span></div>
            <div class="gs-total">ยอดรวม <b class="gs-total-value">0</b> Coins</div>
            <button class="gs-btn gs-stbtn" type="button" style="display:none">${svg(IC.stat)}สถานะ</button>
            <button class="gs-btn" type="button" data-a="reset">${svg(IC.reset)}รีเซ็ต</button>
            <button class="gs-btn primary" type="button" data-a="save">ชำระและบันทึก</button>
            <button class="gs-btn primary" type="button" data-a="close">เสร็จสิ้น &amp; ปิด</button>
          </div>
        </header>
        <div class="gs-save-status" aria-live="polite"></div>
        <aside class="gs-panel gs-stats"><h3 class="gs-sn"></h3><div class="sub gs-sc"></div><div class="gs-rows"></div><div class="gs-info"></div></aside>
        <svg class="gs-lines"></svg><div class="gs-dots"></div><div class="gs-tags"></div>
        <aside class="gs-panel gs-choices">
          <div class="gs-ch-h"><span class="gs-ch-i"></span><div><h3 class="gs-ch-t"></h3><small>เลือกเพื่อพรีวิวบนโมเดล</small></div><button type="button" data-a="unfocus" aria-label="ปิด">×</button></div>
          <div class="gs-ch-l"></div>
          <div class="gs-ch-f"><div class="gs-ch-sum"></div><button class="gs-btn primary gs-confirm" type="button" disabled>เลือกชิ้นส่วนเพื่อพรีวิว</button></div>
        </aside>
        <div class="gs-hint">ลากเพื่อหมุน • ล้อเมาส์/บีบนิ้วซูม • คลิกจุดบนปืนเพื่อโฟกัสชิ้นส่วน</div>
        <div class="gs-loading">กำลังโหลดโมเดล…</div>
      </div>
      <button class="gs-btn gs-showui" type="button">${svg(IC.hide)}แสดง UI</button>`;
    document.body.appendChild(root);
    this.q = (s) => root.querySelector(s);
    this.sim = buildSimBar(this.stage);
    this.q('.gs-ui').appendChild(this.sim.el);
    this.sim.q('hud').onclick = () => this.toggleHud();
    this.q('.gs-showui').onclick = () => this.toggleHud();
    this.q('[data-a="close"]').onclick = () => this.cfg.close();
    this.q('[data-a="reset"]').onclick = () => this._reset();
    this.q('[data-a="save"]').onclick = () => this._save();
    this.q('[data-a="unfocus"]').onclick = () => this._unfocus();
    this.q('.gs-confirm').onclick = () => this._confirm();
    this.sim.q('view').onclick = () => this._unfocus();
    const wsel = this.q('.gs-wsel'), wlist = this.q('.gs-wlist');
    wsel.onclick = (e) => { e.stopPropagation(); const o = !wlist.classList.contains('open'); wlist.classList.toggle('open', o); wsel.classList.toggle('open', o); if (o) this._renderWeaponList(); };
    root.addEventListener('pointerdown', (e) => { if (!wlist.contains(e.target) && !wsel.contains(e.target)) { wlist.classList.remove('open'); wsel.classList.remove('open'); } });
    const stbtn = this.q('.gs-stbtn');
    stbtn.onclick = () => { root.classList.toggle('showstats'); this._insets(); };
    bindKeys(root, this.stage, { toggleHud: () => this.toggleHud() });
  }
  onResize() { this._insets(); }
  toggleHud() {
    this.root.classList.toggle('nohud');
    this._insets();
  }
  _insets(instant) {
    const W = this.stage.w || window.innerWidth, mobile = window.innerWidth <= 820;
    this.q('.gs-stbtn').style.display = mobile ? '' : 'none';
    if (this.root.classList.contains('nohud')) { this.stage.setInsets(0, 0, 0, 0, instant); return; }
    const choices = this.q('.gs-choices'), open = choices.classList.contains('open');
    if (mobile) {
      const h = open ? choices.offsetHeight + 90 : 96;
      this.stage.setInsets(8, 8, 90, h, instant);
    } else {
      const st = this.q('.gs-stats').getBoundingClientRect();
      this.stage.setInsets(Math.max(0, st.right + 14), open ? choices.offsetWidth + 40 : 24, 96, 96, instant);
    }
    if (this.stage.model && !this.stage.focusCat && !this.stage.userMoved) this.stage.fitView(false);
  }

  show() {
    if (this.isOpen) return;
    if (this.stage.failed) { console.error('[Gunsmith] WebGL ใช้ไม่ได้', this.stage.failed); }
    this.isOpen = true; this.root.classList.add('open');
    this.stage.mount(this.q('.gs-stage'), this);
    this.stage.onShot = (wid) => this.cfg.playShot?.(wid);
    this.stage.onFrame = () => this._frame();
    this.cat = null; this.pv = null; this.wid = null; this.modelKey = '';
    this.q('.gs-choices').classList.remove('open');
    this._insets(true);
    this.refresh();
    this.stage.start();
  }
  hide() {
    if (!this.isOpen) { this.root.classList.remove('open'); return; }
    this.isOpen = false; this.root.classList.remove('open');
    this.stage.stop(); this.cfg.setPreview(null);
    this.q('.gs-wlist').classList.remove('open');
  }
  open() { this.cfg.openOverlay?.(); }

  /* ---------- ข้อมูล ---------- */
  _selOptions(field) {
    const s = document.getElementById('attachment-' + field);
    if (!s) return { value: '', opts: [] };
    const opts = [...s.options].map((o) => {
      const t = o.textContent || '', m = t.match(/^(.*?)\s•\s(\d+)\s*Coins$/);
      return { value: o.value, name: m ? m[1] : t, price: m ? +m[2] : 0 };
    });
    return { value: s.value, opts };
  }
  _availableCats(wid) {
    const sup = this.cfg.SUPPORT[wid];
    if (!sup) return [];
    return CATS.filter((c) => {
      const list = sup[c.key];
      if (!list || !list.length) return false;
      return this._selOptions(c.field).opts.length > 1;
    });
  }
  refresh() {
    if (!this.isOpen) { this.dirty = true; return; }
    const wid = this.cfg.getTarget();
    if (!wid) return;
    const weaponChanged = wid !== this.wid;
    const saved = this.cfg.getSavedMods(wid);
    const key = wid + '|' + JSON.stringify(saved);
    if (weaponChanged) {
      this.wid = wid; this.cat = null; this.pv = null; this.statsBase = this.statsPrev = null;
      this.cats = this._availableCats(wid);
      this._buildHot();
      this.stage.clearFocus(false);
      this.q('.gs-choices').classList.remove('open');
      this._insets();
    }
    if (!this.busy && (weaponChanged || key !== this.modelKey)) { this.modelKey = key; this._loadModel(false); }
    this._renderHeader(); this._renderStats(); this._renderTags();
    if (this.cat) this._renderChoices();
  }
  _loadModel(keep) {
    const cfg = this.cfg, wid = this.wid, w = cfg.WEAPONS[wid] || {}, st = cfg.getStats(wid) || {};
    this.stage.setModel(() => buildWeapon(cfg, wid), {
      wid, keepView: keep, canFire: (w.slot || 1) <= 2, rpm: st.rpm || w.rpm, auto: !!st.auto, bolt: Number(st.boltCycle) > 0 ? Number(st.boltCycle) : 0,
      trigger: cfg.trigger, animate: cfg.animate
    });
  }
  _renderHeader() {
    const w = this.cfg.WEAPONS[this.wid] || {};
    this.q('.gs-wname').textContent = w.name || this.wid || '—';
    const saved = this.cfg.getSavedMods(this.wid);
    const modded = this.cats.some((c) => String(saved[c.field]) !== String(this.cfg.DEFAULTS[c.field]));
    this.q('.gs-wmod').style.display = modded ? '' : 'none';
    this.q('.gs-bal').textContent = Number(this.cfg.getBalance()) || 0;
    const total = Number(this.cfg.getPendingTotal?.()) || 0;
    this.q('.gs-total-value').textContent = total;
    const save = this.q('[data-a="save"]');
    save.style.display = this.cfg.deferPurchase ? '' : 'none';
    save.disabled = !this.cfg.hasPending?.() || this.busy;
  }
  _renderWeaponList() {
    const cfg = this.cfg, ids = Object.keys(cfg.SUPPORT).filter((id) => cfg.WEAPONS[id]);
    ids.sort((a, b) => (cfg.WEAPONS[a].slot - cfg.WEAPONS[b].slot) || String(cfg.WEAPONS[a].name).localeCompare(String(cfg.WEAPONS[b].name)));
    const groups = { 1: 'ปืนหลัก', 2: 'ปืนพก' };
    let html = '', lastSlot = 0;
    for (const id of ids) {
      const w = cfg.WEAPONS[id];
      if (w.slot !== lastSlot) { lastSlot = w.slot; html += `<h4>${esc(groups[w.slot] || 'อาวุธ')}</h4>`; }
      html += `<button type="button" data-w="${esc(id)}" class="${id === this.wid ? 'on' : ''}"><span>${esc(w.name)}</span><small>${esc(w.category || '')}</small></button>`;
    }
    const list = this.q('.gs-wlist');
    list.innerHTML = html;
    list.querySelectorAll('button').forEach((b) => (b.onclick = () => {
      list.classList.remove('open'); this.q('.gs-wsel').classList.remove('open');
      if (b.dataset.w !== this.wid) cfg.selectWeapon(b.dataset.w);
    }));
  }
  _renderStats() {
    const cfg = this.cfg, w = cfg.WEAPONS[this.wid] || {};
    this.q('.gs-sn').textContent = w.name || '';
    this.q('.gs-sc').textContent = w.category || '';
    const base = this.statsBase || cfg.getStats(this.wid) || {};
    const rows = statRows(base, w), prev = this.statsPrev ? statRows(this.statsPrev, w) : null;
    this.q('.gs-rows').innerHTML = statsHTML(rows, prev);
    const sh = this.statsPrev || base;
    const mag = sh.shellByShell ? `${sh.mag}+${sh.reserveShells}` : `${sh.mag}`;
    this.q('.gs-info').innerHTML = `<span>โหมดยิง</span><b>${sh.auto ? 'ออโต้' : 'ทีละนัด'}</b><span>อัตรายิง</span><b>${Math.round(+sh.rpm || 0)} rpm</b><span>แมกกาซีน</span><b>${esc(mag)} นัด</b>`;
  }
  _renderTags() {
    const saved = this.cfg.getSavedMods(this.wid);
    for (const c of this.cats) {
      const hs = this.hot.get(c.id); if (!hs) continue;
      const { opts } = this._selOptions(c.field);
      const cur = opts.find((o) => String(o.value) === String(saved[c.field]));
      const modded = String(saved[c.field]) !== String(this.cfg.DEFAULTS[c.field]);
      const name = cur ? cur.name : '—';
      const html = `${svg(c.ico)}<span class="t"><b>${esc(c.label)}</b><em>${esc(modded ? name : 'มาตรฐาน')}</em></span>`;
      if (hs.html !== html) { hs.html = html; hs.tag.innerHTML = html; hs.w = 0; }
      hs.tag.classList.toggle('mod', modded); hs.dot.classList.toggle('mod', modded);
    }
  }
  _buildHot() {
    const tags = this.q('.gs-tags'), dots = this.q('.gs-dots'), lines = this.q('.gs-lines');
    tags.innerHTML = ''; dots.innerHTML = ''; lines.innerHTML = ''; this.hot.clear();
    for (const c of this.cats) {
      const tag = mk('button', 'gs-tag'); tag.type = 'button';
      const dot = mk('div', 'gs-dot');
      const ln = document.createElementNS('http://www.w3.org/2000/svg', 'line');
      tag.onclick = () => this._focus(c.id);
      tags.appendChild(tag); dots.appendChild(dot); lines.appendChild(ln);
      this.hot.set(c.id, { c, tag, dot, ln, w: 0, h: 0, x: null, y: null, html: '' });
    }
  }

  /* ---------- โฟกัส / พรีวิว ---------- */
  _focus(id) {
    if (this.busy) return;
    if (this.cat !== id) { this._clearPreview(); }
    this.cat = id;
    this.stage.focusCategory(id);
    this.q('.gs-choices').classList.add('open');
    this._renderChoices();
    this._insets();
    this._applyHotClasses();
  }
  _unfocus() {
    if (this.busy) return;
    this._clearPreview();
    this.cat = null;
    this.stage.clearFocus(true);
    this.q('.gs-choices').classList.remove('open');
    this._insets();
    this._applyHotClasses();
  }
  _applyHotClasses() {
    for (const [id, hs] of this.hot) {
      const on = this.cat === id, dim = !!this.cat && !on;
      hs.tag.classList.toggle('on', on); hs.tag.classList.toggle('dim', dim);
      hs.dot.classList.toggle('on', on); hs.dot.classList.toggle('dim', dim);
      hs.ln.setAttribute('class', on ? 'on' : dim ? 'dim' : '');
    }
  }
  _clearPreview() {
    if (this.pv == null) return;
    this.pv = null; this.statsBase = this.statsPrev = null;
    this.cfg.setPreview(null);
    this._loadModel(true);
    this._renderStats();
  }
  _preview(value) {
    if (this.busy || !this.cat) return;
    const c = CAT_BY_ID[this.cat], cfg = this.cfg, wid = this.wid;
    const saved = cfg.getSavedMods(wid);
    if (String(saved[c.field]) === String(value)) { this._clearPreview(); this._renderChoices(); return; }
    cfg.setPreview(null); const base = cfg.getStats(wid);
    cfg.setPreview(wid, c.field, value); const prev = cfg.getStats(wid);
    this._loadModel(true);
    cfg.setPreview(null);
    this.pv = String(value); this.statsBase = base; this.statsPrev = prev;
    this._renderStats(); this._renderChoices();
  }
  _renderChoices() {
    const c = CAT_BY_ID[this.cat]; if (!c) return;
    const { value, opts } = this._selOptions(c.field);
    this.q('.gs-ch-i').innerHTML = svg(c.ico);
    this.q('.gs-ch-t').textContent = c.label;
    const list = this.q('.gs-ch-l');
    list.innerHTML = opts.map((o) => {
      const cur = String(o.value) === String(value), pv = this.pv != null && String(o.value) === this.pv;
      const meta = (cur ? '<i class="c">ติดตั้งอยู่</i>' : '') + (o.price ? `<i class="p"><i class="ri-copper-coin-fill" style="background:none;padding:0"></i>${o.price}</i>` : cur ? '' : '<i>ฟรี</i>');
      return `<button type="button" class="gs-opt ${cur ? 'cur' : ''} ${pv ? 'pv' : ''}" data-v="${esc(o.value)}"><span>${esc(o.name)}</span><span class="m">${meta}</span></button>`;
    }).join('');
    list.querySelectorAll('.gs-opt').forEach((b) => (b.onclick = () => this._preview(b.dataset.v)));
    const btn = this.q('.gs-confirm'), sum = this.q('.gs-ch-sum');
    const pvOpt = this.pv != null ? opts.find((o) => String(o.value) === this.pv) : null;
    const bal = Number(this.cfg.getBalance()) || 0;
    if (this.busy) { btn.disabled = true; btn.textContent = 'กำลังดำเนินการ…'; sum.textContent = ''; }
    else if (!pvOpt) { btn.disabled = true; btn.textContent = 'เลือกชิ้นส่วนเพื่อพรีวิว'; sum.textContent = `Coins ของคุณ: ${bal}`; }
    else if (this.cfg.deferPurchase) {
      const total = Number(this.cfg.getPendingTotal?.(this.wid, c.field, pvOpt.value)) || 0;
      btn.disabled = false;
      btn.textContent = 'เพิ่มลงในชุดปรับแต่ง';
      sum.textContent = `ยอดรวมหลังเพิ่ม: ${total} Coins • Coins ของคุณ: ${bal}`;
    }
    else if (pvOpt.price > bal) { btn.disabled = true; btn.textContent = `Coins ไม่พอ (ต้องใช้ ${pvOpt.price})`; sum.textContent = `Coins ของคุณ: ${bal}`; }
    else { btn.disabled = false; btn.textContent = pvOpt.price ? `ซื้อและติดตั้ง • −${pvOpt.price} Coins` : 'ติดตั้ง'; sum.textContent = `${pvOpt.name}${pvOpt.price ? ` • คงเหลือ ${bal - pvOpt.price} Coins` : ''}`; }
  }
  async _confirm() {
    if (this.busy || !this.cat || this.pv == null) return;
    const c = CAT_BY_ID[this.cat], value = this.pv;
    this.busy = true; this._renderChoices();
    try { await this.cfg.apply(this.wid, c.field, value); this.q('.gs-save-status').textContent = ''; }
    catch (e) { console.error(e); this.q('.gs-save-status').textContent = `เพิ่มชิ้นส่วนไม่สำเร็จ: ${e.message}`; }
    this.busy = false; this.pv = null; this.statsBase = this.statsPrev = null;
    this.cfg.setPreview(null);
    this.modelKey = this.wid + '|' + JSON.stringify(this.cfg.getSavedMods(this.wid));
    this._loadModel(true);
    this._renderHeader(); this._renderStats(); this._renderTags(); this._renderChoices();
  }
  async _save() {
    if (this.busy || !this.cfg.deferPurchase || !this.cfg.hasPending?.()) return;
    this.busy = true; this.q('.gs-save-status').textContent = '';
    this._renderHeader();
    try { await this.cfg.savePending(); this.cfg.close(); }
    catch (e) { this.q('.gs-save-status').textContent = `บันทึกไม่สำเร็จ: ${e.message}`; }
    this.busy = false;
    if (this.isOpen) this._renderHeader();
  }
  async _reset() {
    if (this.busy || !this.wid) return;
    this._clearPreview();
    this.busy = true;
    const wid = this.wid;
    try {
      for (const c of this.cats) {
        const def = this.cfg.DEFAULTS[c.field];
        if (String(this.cfg.getSavedMods(wid)[c.field]) !== String(def)) await this.cfg.apply(wid, c.field, def);
      }
    } catch (e) { console.error(e); }
    this.busy = false;
    this.modelKey = wid + '|' + JSON.stringify(this.cfg.getSavedMods(wid));
    this._loadModel(true);
    this._renderHeader(); this._renderStats(); this._renderTags(); if (this.cat) this._renderChoices();
  }

  /* ---------- วางป้าย hotspot ทุกเฟรม ---------- */
  _frame() {
    const st = this.stage;
    this.sim.sync();
    const ld = this.q('.gs-loading');
    const showLoad = st.status !== 'ready';
    if (ld.style.display !== (showLoad ? '' : 'none')) ld.style.display = showLoad ? '' : 'none';
    if (showLoad) {
      const txt = st.status === 'failed' ? 'โหลดโมเดลไม่สำเร็จ — ตรวจโฟลเดอร์ GLB และ Console' : 'กำลังโหลดโมเดล…';
      if (ld.textContent !== txt) { ld.textContent = txt; ld.classList.toggle('err', st.status === 'failed'); }
    }
    if (!st.model || !st.w || this.root.classList.contains('nohud')) return;
    const W = st.w, H = st.h, v = st._v;
    st.model.updateWorldMatrix(true, false);
    v.copy(st.center).project(st.camera);
    const ccx = (v.x * 0.5 + 0.5) * W, ccy = (-v.y * 0.5 + 0.5) * H;
    const items = [];
    for (const hs of this.hot.values()) {
      const a = st.anchors[hs.c.id];
      if (!a) { hs.tag.style.opacity = 0; hs.dot.style.opacity = 0; hs.ln.setAttribute('x2', 0); continue; }
      v.copy(a.p); st.model.localToWorld(v); v.project(st.camera);
      if (v.z > 1 || v.z < -1) { hs.tag.style.visibility = 'hidden'; hs.dot.style.visibility = 'hidden'; hs.ln.style.visibility = 'hidden'; continue; }
      hs.tag.style.visibility = ''; hs.dot.style.visibility = ''; hs.ln.style.visibility = ''; hs.tag.style.opacity = ''; hs.dot.style.opacity = '';
      hs.px = (v.x * 0.5 + 0.5) * W; hs.py = (-v.y * 0.5 + 0.5) * H;
      if (!hs.w) { hs.w = hs.tag.offsetWidth || 110; hs.h = hs.tag.offsetHeight || 32; }
      let dx = hs.px - ccx, dy = hs.py - ccy; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
      const b = hs.c.bias; let bx = dx * 0.4 + b[0] * 0.6, by = dy * 0.4 + b[1] * 0.6; const bl = Math.hypot(bx, by) || 1; bx /= bl; by /= bl;
      hs.cx = hs.px + bx * (hs.w / 2 + 34); hs.cy = hs.py + by * (hs.h / 2 + 34);
      items.push(hs);
    }
    const I = st.inset;
    relax(items, { l: I.l + 6, r: W - I.r - 6, t: I.t + 4, b: H - I.b - 4 });
    for (const hs of items) {
      const tx = hs.cx - hs.w / 2, ty = hs.cy - hs.h / 2;
      hs.x = hs.x == null ? tx : lerp(hs.x, tx, 0.35); hs.y = hs.y == null ? ty : lerp(hs.y, ty, 0.35);
      hs.tag.style.transform = `translate(${hs.x.toFixed(1)}px,${hs.y.toFixed(1)}px)`;
      hs.dot.style.transform = `translate(${hs.px.toFixed(1)}px,${hs.py.toFixed(1)}px)`;
      const qx = clamp(hs.px, hs.x, hs.x + hs.w), qy = clamp(hs.py, hs.y, hs.y + hs.h);
      hs.ln.setAttribute('x1', hs.px.toFixed(1)); hs.ln.setAttribute('y1', hs.py.toFixed(1));
      hs.ln.setAttribute('x2', qx.toFixed(1)); hs.ln.setAttribute('y2', qy.toFixed(1));
    }
  }
}

/**
 * สร้างหน้าแต่งปืน 3D
 * cfg: { WEAPONS, SUPPORT, DEFAULTS, createWeaponModel, animate, trigger, getStats, getSavedMods, setPreview,
 *        apply(wid,field,value):Promise, getTarget(), selectWeapon(wid), getBalance(), close(), playShot(wid),
 *        deferPurchase, hasPending(), getPendingTotal(), savePending():Promise }
 */
export function createGunsmith(cfg) {
  const g = new Gunsmith(cfg);
  return { refresh: () => g.refresh(), show: () => g.show(), hide: () => g.hide(), get isOpen() { return g.isOpen; } };
}

/* ============================== หน้าเลือกอาวุธ 3D ============================== */
const SLOT_META = { 1: ['ปืนหลัก', 'PRIMARY'], 2: ['ปืนพก', 'SIDEARM'], 3: ['อาวุธประชิด', 'MELEE'], 4: ['ระเบิด', 'TACTICAL'] };
class WeaponPicker {
  constructor(cfg) {
    this.cfg = cfg; this.stage = getStage(); this.isOpen = false;
    this.prefix = 'sel-'; this.slot = 1; this.sel = null;
    injectStyle(); this._build();
  }
  _build() {
    const root = this.root = mk('div', 'gs-root gp-root');
    root.innerHTML = `
      <div class="gs-stage"></div><div class="gs-vig"></div>
      <div class="gs-ui">
        <header class="gs-top">
          <div class="gs-title"><small>Armory</small><h1>คลังอาวุธ</h1><div class="gp-tabs"></div></div>
          <div class="gs-top-r"><button class="gs-btn primary" type="button" data-a="close">เสร็จสิ้น</button></div>
        </header>
        <aside class="gs-panel gp-list"></aside>
        <aside class="gs-panel gs-stats gp-stats"><h3 class="gs-sn"></h3><div class="sub gs-sc"></div><p class="desc"></p><div class="gs-rows"></div><div class="acts"></div></aside>
        <div class="gs-hint">ลากเพื่อหมุน • ล้อเมาส์/บีบนิ้วซูม • ลองยิง/ถอดแม็กได้ก่อนเลือก</div>
        <div class="gs-loading">กำลังโหลดโมเดล…</div>
      </div>
      <button class="gs-btn gs-showui" type="button">${svg(IC.hide)}แสดง UI</button>`;
    document.body.appendChild(root);
    this.q = (s) => root.querySelector(s);
    this.sim = buildSimBar(this.stage);
    this.q('.gs-ui').appendChild(this.sim.el);
    this.sim.q('hud').onclick = () => this.toggleHud();
    this.sim.q('view').onclick = () => this.stage.fitView(false);
    this.q('.gs-showui').onclick = () => this.toggleHud();
    this.q('[data-a="close"]').onclick = () => this.hide();
    bindKeys(root, this.stage, { toggleHud: () => this.toggleHud() });
    window.addEventListener('keydown', (e) => { if (this.isOpen && e.code === 'Escape') { e.stopImmediatePropagation(); this.hide(); } }, true);
    const tabs = this.q('.gp-tabs');
    for (const s of [1, 2, 3, 4]) {
      const b = mk('button', 'gp-tab'); b.type = 'button'; b.dataset.s = s;
      b.innerHTML = `<small>${SLOT_META[s][1]}</small><b></b>`;
      b.onclick = () => this._setSlot(s);
      tabs.appendChild(b);
    }
  }
  onResize() { this._insets(); }
  toggleHud() { this.root.classList.toggle('nohud'); this._insets(); }
  _insets(instant) {
    const mobile = window.innerWidth <= 820;
    if (this.root.classList.contains('nohud')) { this.stage.setInsets(0, 0, 0, 0, instant); return; }
    if (mobile) this.stage.setInsets(8, 8, 130, 330, instant);
    else this.stage.setInsets(300, 330, 140, 96, instant);
    if (this.stage.model && !this.stage.focusCat && !this.stage.userMoved) this.stage.fitView(false);
  }
  open({ prefix = 'sel-', slot = 1 } = {}) {
    this.prefix = prefix; this.isOpen = true;
    this.root.classList.add('open');
    this.stage.mount(this.q('.gs-stage'), this);
    this.stage.onShot = (wid) => this.cfg.playShot?.(wid);
    this.stage.onFrame = () => this._frame();
    this._insets(true);
    this.slot = 0; this._setSlot(slot);
    this.stage.start();
  }
  hide() {
    this.isOpen = false; this.root.classList.remove('open'); this.stage.stop();
  }
  _current() { return this.cfg.getCurrent(this.prefix); }
  _setSlot(s) {
    if (this.slot === s) return;
    this.slot = s;
    const cur = this._current();
    this.q('.gp-tabs').querySelectorAll('.gp-tab').forEach((b) => b.classList.toggle('on', +b.dataset.s === s));
    this._renderTabs();
    this._renderList();
    this._select(cur[s] && this.cfg.WEAPONS[cur[s]] ? cur[s] : Object.values(this.cfg.WEAPONS).find((w) => w.slot === s)?.id);
  }
  _renderTabs() {
    const cur = this._current();
    this.q('.gp-tabs').querySelectorAll('.gp-tab').forEach((b) => {
      const s = +b.dataset.s;
      b.querySelector('b').textContent = this.cfg.WEAPONS[cur[s]]?.name || '—';
      b.querySelector('small').textContent = `${s}. ${SLOT_META[s][0]}`;
    });
  }
  _renderList() {
    const cur = this._current(), cfg = this.cfg;
    const list = this.q('.gp-list');
    list.innerHTML = Object.values(cfg.WEAPONS).filter((w) => w.slot === this.slot).map((w) => {
      const tune = cfg.SUPPORT[w.id] && this.slot <= 2;
      return `<button type="button" class="gp-item ${w.id === this.sel ? 'sel' : ''}" data-w="${esc(w.id)}"><b><span>${esc(w.name)}</span>${cur[this.slot] === w.id ? '<span class="use">ใช้อยู่</span>' : ''}</b><small>${esc(w.category || '')}${tune ? ' • แต่งได้' : ''}</small></button>`;
    }).join('');
    list.querySelectorAll('.gp-item').forEach((b) => { b.onclick = () => this._select(b.dataset.w); b.ondblclick = () => this._pick(); });
  }
  _select(wid) {
    if (!wid) return;
    this.sel = wid;
    const cfg = this.cfg, w = cfg.WEAPONS[wid] || {}, st = cfg.getStats(wid) || w;
    this.q('.gp-list').querySelectorAll('.gp-item').forEach((b) => b.classList.toggle('sel', b.dataset.w === wid));
    this.stage.setModel(() => buildWeapon(cfg, wid), {
      wid, canFire: (w.slot || 1) <= 2, rpm: st.rpm || w.rpm, auto: !!st.auto, bolt: Number(st.boltCycle) > 0 ? Number(st.boltCycle) : 0,
      trigger: cfg.trigger, animate: cfg.animate
    });
    this._renderInfo();
  }
  _renderInfo() {
    const cfg = this.cfg, wid = this.sel, w = cfg.WEAPONS[wid] || {}, st = cfg.getStats(wid) || w;
    this.q('.gs-sn').textContent = w.name || '';
    this.q('.gs-sc').textContent = w.category || '';
    this.q('.desc').textContent = w.desc || '';
    this.q('.desc').style.display = w.desc ? '' : 'none';
    this.q('.gs-rows').innerHTML = statsHTML(statRows(st, w), null);
    const cur = this._current(), using = cur[this.slot] === wid, acts = this.q('.acts');
    const canTune = this.cfg.openGunsmith && this.prefix === 'sel-' && cfg.SUPPORT[wid] && this.slot <= 2;
    acts.innerHTML = `<button class="gs-btn primary" type="button" data-a="pick" ${using ? 'disabled' : ''}>${using ? 'ใช้อาวุธนี้อยู่' : 'เลือกอาวุธนี้'}</button>${canTune ? `<button class="gs-btn" type="button" data-a="tune">ปรับแต่งชิ้นส่วน (3D)</button>` : ''}`;
    acts.querySelector('[data-a="pick"]').onclick = () => this._pick();
    const tune = acts.querySelector('[data-a="tune"]');
    if (tune) tune.onclick = () => { const id = this.sel; this._pickIfNeeded(); this.hide(); this.cfg.openGunsmith(id); };
  }
  _pickIfNeeded() { if (this._current()[this.slot] !== this.sel) this._pick(true); }
  _pick(silent) {
    if (!this.sel) return;
    this.cfg.pick(this.prefix, this.slot, this.sel);
    if (!silent) this.cfg.toast?.(`เลือก ${this.cfg.WEAPONS[this.sel].name} แล้ว`);
    this._renderTabs(); this._renderList(); this._renderInfo();
  }
  _frame() {
    this.sim.sync();
    const st = this.stage, ld = this.q('.gs-loading'), show = st.status !== 'ready';
    if (ld.style.display !== (show ? '' : 'none')) ld.style.display = show ? '' : 'none';
    if (show) {
      const txt = st.status === 'failed' ? 'โหลดโมเดลไม่สำเร็จ — ตรวจโฟลเดอร์ GLB และ Console' : 'กำลังโหลดโมเดล…';
      if (ld.textContent !== txt) { ld.textContent = txt; ld.classList.toggle('err', st.status === 'failed'); }
    }
  }
}

/**
 * สร้างหน้าเลือกอาวุธ 3D
 * cfg: { WEAPONS, SUPPORT, createWeaponModel, animate, trigger, getStats, getCurrent(prefix), pick(prefix,slot,wid),
 *        openGunsmith(wid)?, playShot(wid), toast(text) }
 */
export function createWeaponPicker(cfg) {
  const p = new WeaponPicker(cfg);
  return { open: (o) => p.open(o), hide: () => p.hide(), get isOpen() { return p.isOpen; } };
}

/* ============================== การ์ด loadout ในล็อบบี้ / หน้าเลือกอาวุธรอบเกิดใหม่ ============================== */
// แทนที่ <select> + ไอคอนตัวอักษรเดิม ด้วยปุ่มเปิดคลังอาวุธ 3D (select เดิมยังอยู่เป็นที่เก็บค่า)
export function installLoadoutCards(picker) {
  injectStyle();
  const targets = [['#lobby-card', 'sel-'], ['#nextlife-overlay', 't-sel-']];
  for (const [rootSel, prefix] of targets) {
    document.querySelectorAll(rootSel + ' .weapon-select-card').forEach((card, i) => {
      const slot = i + 1, sel = card.querySelector('select');
      if (!sel || card.querySelector('.gp-cur')) return;
      const btn = mk('button', 'gp-cur');
      btn.type = 'button';
      card.insertBefore(btn, sel);
      const sync = () => {
        const o = sel.selectedOptions && sel.selectedOptions[0];
        const parts = (o ? o.textContent : '—').split(' — ');
        btn.innerHTML = `<span><span class="nm">${esc(parts[0])}</span><span class="ct">${esc(parts[1] || '')}</span></span><span class="go">เลือก 3D ${svg('<path d="M9 6l6 6-6 6"/>')}</span>`;
      };
      new MutationObserver(sync).observe(sel, { childList: true });
      sel.addEventListener('change', sync);
      sync();
      btn.onclick = () => picker.open({ prefix, slot });
    });
  }
}
