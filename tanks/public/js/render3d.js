/**
 * @file 斜め上から見下ろす3D表示です。Three.js というライブラリを使います。
 *
 * 【Three.js の基本の3点セット】
 * - **シーン（Scene）**：物を並べる舞台
 * - **カメラ（Camera）**：舞台をどこから見るか
 * - **レンダラー（Renderer）**：カメラから見た絵を画面に描く係
 *
 * 舞台に置く物（メッシュ Mesh）は「形（Geometry）」と「材質（Material）」の組み合わせです。
 * 例：箱の形 + 青い材質 = 青い箱
 *
 * 【座標の対応】
 * ゲームは平面（x, y）ですが、3Dでは y が「高さ」なので、
 * ゲームの x → 3Dの x、ゲームの y → 3Dの z に置き換えます。
 * また、フィールドの中心が原点(0,0,0)になるようにずらします。
 *
 * @module public/render3d
 */

import { TILE, COLS, ROWS, WIDTH, HEIGHT, TILE_WALL, TILE_CORK, PLAYER_COLORS, SHOT_HEIGHT } from '../shared/constants.js';

/** Three.js 本体（index.html の `<script>` で読み込み済み）。 */
const THREE = window.THREE;

/** ゲームの横位置 → 3Dの x。 */
const toX = (x) => x - WIDTH / 2;
/** ゲームの縦位置 → 3Dの z。 */
const toZ = (y) => y - HEIGHT / 2;

/** ブロックの高さ（3D表示だけで使う）。 */
const BLOCK_HEIGHT = 36;

/** カメラの見下ろす角度（60度）。 */
const CAMERA_TILT = (60 * Math.PI) / 180;

/** 模様用の「でたらめな数」を毎回同じ順番で出す仕組み（毎回同じ模様にするため）。 @private */
let seed = 7;
/** @private */
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

/**
 * キャンバスに絵を描いて、3Dの模様（テクスチャ）にします。
 * 画像ファイルを使わずにプログラムで模様を作る方法です。
 * @param {number} w 幅
 * @param {number} h 高さ
 * @param {function(CanvasRenderingContext2D, number, number): void} draw 描く関数
 * @param {THREE.WebGLRenderer} renderer レンダラー（模様をくっきりさせる設定に使います）
 * @returns {THREE.CanvasTexture} テクスチャ
 */
function makeTexture(w, h, draw, renderer) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy(); // 斜めから見てもぼやけにくく
  return tex;
}

/**
 * 木目の線を描きます。
 * @param {CanvasRenderingContext2D} g 描く場所
 * @param {number} w 幅
 * @param {number} h 高さ
 * @param {string} base 地の色
 * @param {number} lines 線の本数
 */
function drawWoodGrain(g, w, h, base, lines) {
  g.fillStyle = base;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < lines; i++) {
    g.strokeStyle = `rgba(130,80,30,${(0.08 + random() * 0.14).toFixed(2)})`;
    g.lineWidth = 0.6 + random() * 1.8;
    g.beginPath();
    let y = random() * h;
    g.moveTo(0, y);
    for (let x = 0; x <= w; x += w / 8) { y += (random() - 0.5) * 3; g.lineTo(x, y); }
    g.stroke();
  }
}

/**
 * 3D表示を担当するクラスです。
 */
export class Renderer3D {
  /**
   * @param {HTMLCanvasElement} canvas 3Dを描くキャンバス
   * @param {module:public/floor-marks.FloorMarks} floorMarks 床の跡
   */
  constructor(canvas, floorMarks) {
    /** @private */
    this.canvas = canvas;
    /** @private */
    this.floorMarks = floorMarks;
    /** フィールドの左端の画面位置。 */
    this.arenaLeft = 0;
    /** 画面の揺れの強さ（爆発で大きくなり、だんだん収まる）。 @private */
    this.shake = 0;
    /** 戦車の3Dモデル（id → モデル）。 @type {Map<number, THREE.Group>} @private */
    this.tanks = new Map();
    /** 弾の3Dモデル。 @type {Map<number, THREE.Mesh>} @private */
    this.bullets = new Map();
    /** 地雷の3Dモデル。 @type {Map<number, THREE.Group>} @private */
    this.mines = new Map();
    /** 弾ごとの「最後に煙を出した場所」。 @private */
    this.lastSmoke = new Map();
    /** 使い終わって再利用を待っている煙の粒。 @private */
    this.particlePool = [];
    /** 動いている煙や炎の粒。 @private */
    this.particles = [];
    /** ブロックのモデル。 @private */
    this.blockMeshes = [];
    /** 計算用の使い回しベクトル（毎回作るより速い）。 @private */
    this.tmp = new THREE.Vector3();

    this.setupScene();
    this.setupFloor();
    this.setupModels();
  }

  /**
   * レンダラー・シーン・カメラ・光を用意します。
   * @private
   */
  setupScene() {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true });
    this.renderer.shadowMap.enabled = true; // 影を描く
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x1e1710);

    // 遠くのものほど小さく見えるカメラ（視野30度）
    this.camera = new THREE.PerspectiveCamera(30, 1, 50, 8000);
    this.cameraBase = new THREE.Vector3();
    this.cameraTarget = new THREE.Vector3(0, 0, 18);

    // 空からのやわらかい光（全体を明るく）
    this.scene.add(new THREE.HemisphereLight(0xfff4e0, 0x7a5a35, 0.58));
    // 太陽の光（影を作る）
    const sun = new THREE.DirectionalLight(0xfff8ee, 0.85);
    sun.position.set(-260, 800, 420);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -620, right: 620, top: 520, bottom: -520, near: 100, far: 2200 });
    sun.shadow.bias = -0.0006;
    this.scene.add(sun, sun.target);
  }

  /**
   * 床（木の板）とテーブル、床の跡を貼る板を用意します。
   * @private
   */
  setupFloor() {
    const floorTexture = makeTexture(1920, 1280, (g, w, h) => {
      const plank = 64; // 板1枚の幅
      for (let y = 0; y < h; y += plank) {
        let x = -((y / plank) % 4) * 170; // 板の継ぎ目をずらす
        while (x < w) {
          const len = 260 + random() * 260, t = random();
          g.fillStyle = `hsl(35,${44 + t * 10}%,${67 + t * 6}%)`;
          g.fillRect(x, y, len, plank);
          g.fillStyle = 'rgba(110,70,30,.35)';
          g.fillRect(x, y, 2, plank);
          x += len;
        }
        g.fillStyle = 'rgba(110,70,30,.3)';
        g.fillRect(0, y, w, 2);
      }
    }, this.renderer);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(WIDTH, HEIGHT), new THREE.MeshLambertMaterial({ map: floorTexture }));
    floor.rotation.x = -Math.PI / 2; // 立っている板を寝かせて床にする
    floor.receiveShadow = true;
    this.scene.add(floor);

    const table = new THREE.Mesh(new THREE.PlaneGeometry(4000, 3000), new THREE.MeshLambertMaterial({ color: 0x4a3320 }));
    table.rotation.x = -Math.PI / 2;
    table.position.y = -0.5;
    table.receiveShadow = true;
    this.scene.add(table);

    // 床の跡は、床の少し上に透明な板を置いて貼ります
    this.marksTexture = new THREE.CanvasTexture(this.floorMarks.canvas);
    const marks = new THREE.Mesh(
      new THREE.PlaneGeometry(WIDTH, HEIGHT),
      new THREE.MeshBasicMaterial({ map: this.marksTexture, transparent: true, depthWrite: false }),
    );
    marks.rotation.x = -Math.PI / 2;
    marks.position.y = 0.4;
    this.scene.add(marks);
  }

  /**
   * 何度も使う形と材質を、最初にまとめて作っておきます（毎回作ると重いため）。
   * @private
   */
  setupModels() {
    const woodTexture = makeTexture(128, 128, (g, w, h) => {
      drawWoodGrain(g, w, h, '#dcb072', 22);
      g.strokeStyle = 'rgba(105,65,25,.55)'; g.lineWidth = 5; g.strokeRect(2.5, 2.5, w - 5, h - 5);
      g.strokeStyle = 'rgba(255,240,210,.35)'; g.lineWidth = 2; g.strokeRect(7, 7, w - 14, h - 14);
    }, this.renderer);
    const corkTexture = makeTexture(128, 128, (g, w, h) => {
      g.fillStyle = '#e6c48e'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 700; i++) {
        const s = random() * 2.6 + 0.6;
        g.fillStyle = `rgba(${(120 + random() * 60) | 0},${(70 + random() * 40) | 0},${(30 + random() * 20) | 0},${0.25 + random() * 0.5})`;
        g.fillRect(random() * w, random() * h, s, s);
      }
      g.strokeStyle = 'rgba(140,95,45,.6)'; g.lineWidth = 4; g.strokeRect(2, 2, w - 4, h - 4);
    }, this.renderer);

    this.blockGeometry = new THREE.BoxGeometry(TILE, BLOCK_HEIGHT, TILE);
    this.woodMaterial = new THREE.MeshLambertMaterial({ map: woodTexture });
    this.corkMaterial = new THREE.MeshLambertMaterial({ map: corkTexture });

    // 戦車の部品の形
    this.parts = {
      hull: new THREE.BoxGeometry(30, 10, 21),
      deck: new THREE.BoxGeometry(24, 3, 17),
      front: new THREE.BoxGeometry(6, 6, 19),
      tread: new THREE.BoxGeometry(34, 9, 7),
      wheel: new THREE.CylinderGeometry(3.2, 3.2, 7.4, 10),
      turretBase: new THREE.CylinderGeometry(9.5, 10.5, 6, 20),
      dome: new THREE.SphereGeometry(9.5, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
      barrel: new THREE.CylinderGeometry(2.5, 2.7, 20, 12),
      muzzle: new THREE.CylinderGeometry(3.4, 3.4, 3.5, 12),
      hatch: new THREE.CylinderGeometry(3.5, 3.5, 1.5, 12),
    };
    this.treadMaterial = new THREE.MeshLambertMaterial({ color: 0x3b3631 });
    this.wheelMaterial = new THREE.MeshLambertMaterial({ color: 0x6b645c });

    this.bulletGeometry = new THREE.SphereGeometry(3, 12, 8);
    this.bulletMaterial = new THREE.MeshLambertMaterial({ color: 0xf2f2f2, emissive: 0x444444 });
    this.mineGeometry = new THREE.SphereGeometry(9, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2);
    this.mineMaterial = new THREE.MeshLambertMaterial({ color: 0xf2c21b });
    this.lampGeometry = new THREE.CylinderGeometry(2.6, 2.6, 3, 10);
    this.particleGeometry = new THREE.SphereGeometry(1, 10, 7);
  }

  /**
   * 画面サイズが変わったときに、カメラの位置を決め直します。
   *
   * フィールドの四隅が画面に収まるまで、カメラを少しずつ遠ざけて探します。
   * （計算で一発で求めることもできますが、この方法なら分かりやすく確実です）
   *
   * @param {number} width 画面の幅
   * @param {number} height 画面の高さ
   * @param {number} pixelRatio 画面の細かさ（Retinaなどは2）
   */
  resize(width, height, pixelRatio) {
    this.width = width;
    this.height = height;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.canvas.style.width = width + 'px';
    this.canvas.style.height = height + 'px';

    const cam = this.camera;
    cam.aspect = width / height;
    cam.updateProjectionMatrix();
    const corners = [[-480, BLOCK_HEIGHT, -320], [480, BLOCK_HEIGHT, -320], [-480, 0, 320], [480, 0, 320]]
      .map((p) => new THREE.Vector3(...p));
    let distance = 600;
    for (let i = 0; i < 300; i++) {
      cam.position.set(0, Math.sin(CAMERA_TILT) * distance, Math.cos(CAMERA_TILT) * distance + this.cameraTarget.z);
      cam.lookAt(this.cameraTarget);
      cam.updateMatrixWorld();
      // project() で画面上の位置（-1〜1）が分かる。上は少し空けてスコアの場所にする
      const fits = corners.every((p) => {
        const v = this.tmp.copy(p).project(cam);
        return Math.abs(v.x) <= 0.97 && v.y <= 0.86 && v.y >= -0.96;
      });
      if (fits) break;
      distance *= 1.02;
    }
    this.cameraBase.copy(cam.position);
    this.tmp.set(-480, 0, 320).project(cam);
    this.arenaLeft = Math.max(0, ((this.tmp.x + 1) / 2) * width);
  }

  /**
   * ゲーム座標（と高さ）を画面座標に変換します。
   * @param {number} x ゲーム内の横位置
   * @param {number} y ゲーム内の縦位置
   * @param {number} [height=0] 高さ
   * @returns {{x: number, y: number}} 画面座標
   */
  toScreen(x, y, height = 0) {
    const v = this.tmp.set(toX(x), height, toZ(y)).project(this.camera);
    return { x: ((v.x + 1) / 2) * this.width, y: ((1 - v.y) / 2) * this.height };
  }

  /**
   * 画面座標を、指定した高さの平面上のゲーム座標に変換します。
   * カメラから画面のその点に向かって光線を伸ばし、平面とぶつかる場所を求めます。
   * @param {number} sx 画面の横位置
   * @param {number} sy 画面の縦位置
   * @param {number} [height=0] 平面の高さ
   * @returns {{x: number, y: number}} ゲーム座標
   */
  toGame(sx, sy, height = 0) {
    const v = this.tmp.set((sx / this.width) * 2 - 1, -(sy / this.height) * 2 + 1, 0.5).unproject(this.camera);
    const o = this.camera.position;
    const t = (height - o.y) / (v.y - o.y);
    return { x: o.x + (v.x - o.x) * t + WIDTH / 2, y: o.z + (v.z - o.z) * t + HEIGHT / 2 };
  }

  /**
   * マップのブロックを並べ直します。
   *
   * 同じ形のブロックを何百個も別々に置くと重いので、
   * InstancedMesh（同じ物をまとめて大量に描く仕組み）を使います。
   *
   * @param {string[]} rows マップの各行
   */
  setMap(rows) {
    for (const m of this.blockMeshes) { this.scene.remove(m); m.dispose(); }
    this.blockMeshes = [];
    const matrix = new THREE.Matrix4();
    for (const [ch, material] of [[TILE_WALL, this.woodMaterial], [TILE_CORK, this.corkMaterial]]) {
      const cells = [];
      for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (rows[r][c] === ch) cells.push([c, r]);
      if (!cells.length) continue;
      const mesh = new THREE.InstancedMesh(this.blockGeometry, material, cells.length);
      cells.forEach(([c, r], i) => {
        matrix.makeTranslation(toX(c * TILE + TILE / 2), BLOCK_HEIGHT / 2, toZ(r * TILE + TILE / 2));
        mesh.setMatrixAt(i, matrix);
      });
      mesh.castShadow = mesh.receiveShadow = true;
      this.scene.add(mesh);
      this.blockMeshes.push(mesh);
    }
  }

  /**
   * 部品を1つ作ってグループに付けます。
   * @param {THREE.BufferGeometry} geometry 形
   * @param {THREE.Material} material 材質
   * @param {number} x 位置
   * @param {number} y 位置（高さ）
   * @param {number} z 位置
   * @param {THREE.Object3D} parent 付け先
   * @returns {THREE.Mesh} 作った部品
   * @private
   */
  addPart(geometry, material, x, y, z, parent) {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  /**
   * 戦車の3Dモデルを組み立てます。
   * 車体（hull）と砲塔（turret）を別のグループにして、別々に回せるようにします。
   * @param {number} slot 色番号
   * @returns {THREE.Group} 戦車のモデル
   * @private
   */
  buildTank(slot) {
    const col = PLAYER_COLORS[slot] || PLAYER_COLORS[0];
    const main = new THREE.MeshLambertMaterial({ color: col.main3d });
    const dark = new THREE.MeshLambertMaterial({ color: col.dark3d });
    const P = this.parts;
    const tank = new THREE.Group(), hull = new THREE.Group(), turret = new THREE.Group();
    tank.add(hull, turret);

    this.addPart(P.hull, main, 0, 10, 0, hull);
    this.addPart(P.deck, main, -1, 16, 0, hull);
    this.addPart(P.front, dark, 14, 9, 0, hull);
    for (const side of [-1, 1]) {
      this.addPart(P.tread, this.treadMaterial, 0, 5, side * 13, hull);
      for (let i = -12; i <= 12; i += 6) {
        this.addPart(P.wheel, this.wheelMaterial, i, 4.5, side * 13.2, hull).rotation.x = Math.PI / 2;
      }
    }
    turret.position.y = 17;
    this.addPart(P.turretBase, main, 0, 3, 0, turret);
    this.addPart(P.dome, main, 0, 6, 0, turret).scale.y = 0.55;
    this.addPart(P.hatch, dark, -3, 11.2, 0, turret);
    this.addPart(P.barrel, dark, 13, 4.5, 0, turret).rotation.z = Math.PI / 2; // 円柱を横に倒して砲身に
    this.addPart(P.muzzle, dark, 23, 4.5, 0, turret).rotation.z = Math.PI / 2;

    tank.scale.setScalar(1.2);
    tank.userData = { hull, turret, slot };
    this.scene.add(tank);
    return tank;
  }

  /**
   * 地雷の3Dモデルを作ります。
   * @param {module:shared/protocol~MineState} m 地雷
   * @returns {THREE.Group} モデル
   * @private
   */
  buildMine(m) {
    const group = new THREE.Group();
    const dome = new THREE.Mesh(this.mineGeometry, this.mineMaterial);
    dome.scale.y = 0.6;
    dome.castShadow = true;
    const lamp = new THREE.Mesh(this.lampGeometry, new THREE.MeshLambertMaterial({ color: 0x991a10 }));
    lamp.position.y = 6;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(9, 1.3, 6, 20),
      new THREE.MeshLambertMaterial({ color: PLAYER_COLORS[m.slot]?.main3d ?? 0x333333 }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.8;
    group.add(dome, lamp, ring);
    group.position.set(toX(m.x), 0, toZ(m.y));
    group.userData.lamp = lamp;
    this.scene.add(group);
    return group;
  }

  /**
   * 煙や炎の粒を1つ出します。使い終わった粒は捨てずに再利用します。
   * @param {number} x 3Dの x
   * @param {number} y 3Dの高さ
   * @param {number} z 3Dの z
   * @param {number} color 色
   * @param {number} size0 はじめの大きさ
   * @param {number} size1 おわりの大きさ
   * @param {number} life 寿命（秒）
   * @param {number} opacity はじめの濃さ
   * @param {number[]} [velocity=[0,0,0]] 速さ
   * @param {boolean} [glow=false] 自分で光るなら true（炎）
   * @private
   */
  spawnParticle(x, y, z, color, size0, size1, life, opacity, velocity = [0, 0, 0], glow = false) {
    let p = this.particlePool.pop();
    if (!p) p = { mesh: new THREE.Mesh(this.particleGeometry, new THREE.MeshLambertMaterial({ transparent: true, depthWrite: false })) };
    p.mesh.material.color.set(color);
    p.mesh.material.emissive.set(glow ? color : 0x000000);
    Object.assign(p, { x, y, z, vx: velocity[0], vy: velocity[1], vz: velocity[2], size0, size1, life, max: life, opacity });
    p.mesh.position.set(x, y, z);
    p.mesh.scale.setScalar(size0);
    p.mesh.material.opacity = opacity;
    this.scene.add(p.mesh);
    this.particles.push(p);
  }

  /**
   * 爆発（炎と煙）を出し、画面を揺らします。
   * @param {number} gx ゲームの横位置
   * @param {number} gy ゲームの縦位置
   * @param {boolean} big 大きい爆発（地雷）なら true
   * @private
   */
  explosion(gx, gy, big) {
    const X = toX(gx), Z = toZ(gy), count = big ? 26 : 16, speed = big ? 150 : 100;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random() * 0.7);
      this.spawnParticle(X, 10 + Math.random() * 10, Z, i % 3 ? 0xff8a1e : 0xffd23a, 4, big ? 20 : 13,
        0.45 + Math.random() * 0.3, 0.95, [Math.cos(a) * v, 40 + Math.random() * 80, Math.sin(a) * v], true);
    }
    for (let i = 0; i < count * 0.8; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * 0.4 * Math.random();
      this.spawnParticle(X, 12, Z, [0x555048, 0x77706a, 0x3a3632][i % 3], 6, big ? 28 : 20,
        1 + Math.random() * 0.7, 0.7, [Math.cos(a) * v, 30 + Math.random() * 40, Math.sin(a) * v]);
    }
    this.shake = Math.max(this.shake, big ? 9 : 6);
  }

  /**
   * 出来事に合わせて煙や爆発を出します。
   * @param {module:shared/protocol~GameEvent} e 出来事
   */
  onEvent(e) {
    const spread = (n) => (Math.random() - 0.5) * n;
    switch (e.k) {
      case 'shot':
        for (let i = 0; i < 4; i++) this.spawnParticle(toX(e.x), SHOT_HEIGHT, toZ(e.y), 0xffffff, 2, 7, 0.4, 0.7, [spread(30), 10, spread(30)]);
        break;
      case 'pop':
        for (let i = 0; i < 5; i++) this.spawnParticle(toX(e.x), SHOT_HEIGHT, toZ(e.y), 0xdddddd, 2, 8, 0.35, 0.8, [spread(60), 20, spread(60)]);
        break;
      case 'die': this.explosion(e.x, e.y, false); break;
      case 'boom': this.explosion(e.x, e.y, true); break;
    }
  }

  /**
   * フレームのデータに合わせて、3Dモデルを作ったり動かしたり消したりします。
   * @param {module:public/snapshots~Frame} frame 描くデータ
   * @param {number} now 今の時刻（ミリ秒）
   * @private
   */
  syncModels(frame, now) {
    // 戦車
    const seenTanks = new Set();
    for (const t of frame.tanks) {
      let model = this.tanks.get(t.id);
      if (model && model.userData.slot !== t.slot) { this.scene.remove(model); model = null; }
      if (!model) { model = this.buildTank(t.slot); this.tanks.set(t.id, model); }
      seenTanks.add(t.id);
      model.visible = t.alive;
      if (!t.alive) continue;
      model.position.set(toX(t.x), 0, toZ(t.y));
      model.userData.hull.rotation.y = -t.a;    // 3Dでは回転の向きが逆になるのでマイナス
      model.userData.turret.rotation.y = -t.ta;
    }
    for (const [id, model] of this.tanks) if (!seenTanks.has(id)) { this.scene.remove(model); this.tanks.delete(id); }

    // 弾（白い煙の尾を引く）
    const seenBullets = new Set();
    for (const b of frame.bullets) {
      seenBullets.add(b.id);
      let mesh = this.bullets.get(b.id);
      if (!mesh) {
        mesh = new THREE.Mesh(this.bulletGeometry, this.bulletMaterial);
        mesh.castShadow = true;
        mesh.scale.set(1.9, 1, 1); // 少し細長くして弾らしく
        this.scene.add(mesh);
        this.bullets.set(b.id, mesh);
      }
      if (b.angle !== null) mesh.rotation.y = -b.angle;
      mesh.position.set(toX(b.x), SHOT_HEIGHT, toZ(b.y));
      const last = this.lastSmoke.get(b.id);
      if (!last || Math.hypot(last.x - b.x, last.y - b.y) > 7) {
        this.spawnParticle(toX(b.x), SHOT_HEIGHT, toZ(b.y), 0xffffff, 2.2, 6, 0.5, 0.55, [0, 6, 0]);
        this.lastSmoke.set(b.id, { x: b.x, y: b.y });
      }
    }
    for (const [id, mesh] of this.bullets) {
      if (!seenBullets.has(id)) { this.scene.remove(mesh); this.bullets.delete(id); this.lastSmoke.delete(id); }
    }

    // 地雷（ランプが点滅。爆発が近いと速く点滅）
    const seenMines = new Set();
    for (const m of frame.mines) {
      seenMines.add(m.id);
      let model = this.mines.get(m.id);
      if (!model) { model = this.buildMine(m); this.mines.set(m.id, model); }
      const on = m.warning ? Math.floor(now / 120) % 2 : Math.floor(now / 600) % 2;
      const lamp = model.userData.lamp.material;
      lamp.color.set(on ? 0xff2a1a : 0x991a10);
      lamp.emissive.set(on ? 0xaa1100 : 0x000000);
    }
    for (const [id, model] of this.mines) if (!seenMines.has(id)) { this.scene.remove(model); this.mines.delete(id); }
  }

  /**
   * 煙や炎の粒を動かします（上にのぼりながら、大きく薄くなっていく）。
   * @param {number} dt 経過時間（秒）
   * @private
   */
  updateParticles(dt) {
    for (const p of this.particles) {
      p.life -= dt;
      const k = 1 - Math.max(0, p.life) / p.max; // 0 → 1 に進む
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      p.vx *= 0.93; p.vz *= 0.93; p.vy *= 0.96;     // だんだん減速
      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.scale.setScalar(p.size0 + (p.size1 - p.size0) * Math.sqrt(k));
      p.mesh.material.opacity = p.opacity * (1 - k);
      if (p.life <= 0) { this.scene.remove(p.mesh); this.particlePool.push(p); }
    }
    this.particles = this.particles.filter((p) => p.life > 0);
  }

  /**
   * 1フレーム分を描きます。
   * @param {module:public/snapshots~Frame|null} frame 描くデータ
   * @param {number} dt 前のフレームからの時間（秒）
   * @param {number} now 今の時刻（ミリ秒）
   */
  render(frame, dt, now) {
    if (frame) this.syncModels(frame, now);
    this.updateParticles(dt);
    if (this.floorMarks.dirty) { this.marksTexture.needsUpdate = true; this.floorMarks.dirty = false; }

    // 画面の揺れ：カメラを少しだけランダムにずらす
    const cam = this.camera, base = this.cameraBase;
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 30);
      const s = () => (Math.random() - 0.5) * this.shake;
      cam.position.set(base.x + s(), base.y + s(), base.z + s());
    } else {
      cam.position.copy(base);
    }
    this.renderer.render(this.scene, cam);
  }
}
