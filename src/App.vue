<script setup>
import { onMounted, onUnmounted, ref, shallowRef, nextTick } from 'vue';
import { Application, Texture, Assets, TilingSprite, Graphics, Container, ALPHA_MODES, Sprite } from 'pixi.js';
import { Spine, TextureAtlas, AtlasAttachmentLoader, SkeletonJson } from '@esotericsoftware/spine-pixi-v7';
import nipplejs from 'nipplejs';
import { Emitter } from '@pixi/particle-emitter'; 

const canvasContainer = ref(null);
const joystickContainer = ref(null);
let joystickManager = null;

// ==========================================
// 📊 真实计分与状态机数据
// ==========================================
const gameState = ref('start'); // 💥 [修改] 初始状态设为 'start'，挂起底层引擎

const totalCoins = ref(0);         
const runDistance = ref(0);        
let internalDistance = 0;          

const MAX_ENERGY = 20;             
const currentEnergy = ref(MAX_ENERGY); 

const isInvincible = ref(false);   
const invincibleTimer = ref(0);    

// 🌟 [新增] 视觉摇杆的独立 Y 轴位移数据
const knobOffsetY = ref(0); 

// ==========================================
// 🥇 物理参数管理
// ==========================================
const baseSpeed = 6.0; 
const maxSpeed = 25.0; 
const currentSpeed = ref(baseSpeed); 
const targetSpeed = ref(baseSpeed); 
const isAccelerating = ref(false);

const spineCarInstance = shallowRef(null);
const spineVfxInstance = shallowRef(null); 
const spineBiandaInstance = shallowRef(null);
const spineBianxiaoInstance = shallowRef(null); 

const currentSkin = ref('xiaoche'); 
const isDebugHitboxVisible = ref(false); 

const MIN_Y = 526; 
const MAX_Y = 700; 
const MOVE_MULTIPLIER = 8.0; 

// ==========================================
// 🌟【视觉打磨专区】：特效偏移与视差数字
// ==========================================
const BG_SPEED_RATIO = 1.0; 
const FG_SPEED_RATIO = 1.3; 

const VFX_SCALE = 1.5;     
const VFX_OFFSET_X = 70;   
const VFX_OFFSET_Y = 5;    

const BIANDA_SCALE = 1.0;      
const BIANDA_OFFSET_X = 0;     
const BIANDA_OFFSET_Y = 0;     

const BIANXIAO_SCALE = 1.0;      
const BIANXIAO_OFFSET_X = 0;     
const BIANXIAO_OFFSET_Y = 0;     

let joystickVelocityY = 0; 
let frameCount = 0;

// ==========================================
// ⏸️ 核心机制：暂停与恢复逻辑
// ==========================================
const startGame = () => {
  if (gameState.value !== 'start') return;
  gameState.value = 'playing';
  if (spineCarInstance.value) spineCarInstance.value.state.timeScale = 1; 
};

const pauseGame = () => {
  if (gameState.value !== 'playing') return;
  gameState.value = 'paused';
  joystickVelocityY = 0; 
  knobOffsetY.value = 0; 
  
  if (spineCarInstance.value) spineCarInstance.value.state.timeScale = 0; 
  if (spineVfxInstance.value) spineVfxInstance.value.state.timeScale = 0; 
  if (spineBiandaInstance.value) spineBiandaInstance.value.state.timeScale = 0; 
  if (spineBianxiaoInstance.value) spineBianxiaoInstance.value.state.timeScale = 0; 
};

const resumeGame = () => {
  if (gameState.value !== 'paused') return;
  gameState.value = 'playing';
  
  if (spineCarInstance.value) spineCarInstance.value.state.timeScale = 1; 
  if (spineVfxInstance.value) spineVfxInstance.value.state.timeScale = 1; 
  if (spineBiandaInstance.value) spineBiandaInstance.value.state.timeScale = 1; 
  if (spineBianxiaoInstance.value) spineBianxiaoInstance.value.state.timeScale = 1; 
};

const triggerAccelerate = () => {
  if (!spineCarInstance.value || isAccelerating.value || gameState.value !== 'playing') return;
  if (currentEnergy.value < MAX_ENERGY) return; 

  currentEnergy.value = 0;
  isAccelerating.value = true;
  spineCarInstance.value.state.setAnimation(0, 'xingshi-jiasu', false);
  spineCarInstance.value.state.addAnimation(0, 'jiasu', true, 0);

  if (spineVfxInstance.value) {
    spineVfxInstance.value.visible = true;
    spineVfxInstance.value.state.setAnimation(0, 'yanjiasu', true);
  }

  setTimeout(() => {
    if(gameState.value !== 'playing') return; 
    spineCarInstance.value.state.setAnimation(0, 'jiasu-xingshi', false);
    spineCarInstance.value.state.addAnimation(0, 'xingshi', true, 0);
    
    if (spineVfxInstance.value) {
      spineVfxInstance.value.visible = false;
      spineVfxInstance.value.state.setEmptyAnimation(0, 0); 
    }

    setTimeout(() => {
      isAccelerating.value = false;
    }, 3000); 
  }, 4000);
};

const checkAABB = (rect1, rect2) => {
  return (
    rect1.x < rect2.x + rect2.width &&
    rect1.x + rect1.width > rect2.x &&
    rect1.y < rect2.y + rect2.height &&
    rect1.y + rect1.height > rect2.y
  );
};

const restartGame = () => {
  window.location.reload(); 
};

onMounted(async () => {
  const app = new Application({
    width: 1624,
    height: 750,
    backgroundColor: 0x222222,
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
  });
  
  app.view.style.width = '100%';
  app.view.style.height = '100%';
  app.view.style.position = 'absolute';
  app.view.style.zIndex = '0'; 
  canvasContainer.value.appendChild(app.view);

  app.stage.sortableChildren = true; 

  let starEmitter = null;

  try {
    const bgTexture = await Assets.load('/bg.jpg');
    const fgTexture = await Assets.load('/qianjing.png');
    
    const texCoin = await Assets.load('/item_coin.png');
    const texObstacle = await Assets.load('/item_obstacle.png');
    const texProp = await Assets.load('/item_prop.png');
    
    const background = new TilingSprite(bgTexture, 1624, 750);
    background.zIndex = 0;
    app.stage.addChild(background); 
    
    const entityLayer = new Container();
    entityLayer.zIndex = 10;
    app.stage.addChild(entityLayer);

    const vfxLayer = new Container();
    vfxLayer.zIndex = 15; 
    app.stage.addChild(vfxLayer);

    const foreground = new TilingSprite(fgTexture, 1624, 750);
    foreground.zIndex = 30;
    app.stage.addChild(foreground);

    const starTexture = await Assets.load('/star.png');
    starEmitter = new Emitter(vfxLayer, {
      lifetime: { min: 0.3, max: 3 },
      frequency: 0.005,
      spawnChance: 1,
      particlesPerWave: 1,
      emitterLifetime: 0.1, 
      maxParticles: 20,
      addAtBack: false,
      pos: { x: 0, y: 0 },
      behaviors: [
        { type: 'alpha', config: { alpha: { list: [{ value: 0, time: 0 }, { value: 1, time: 0.2 }, { value: 0, time: 1 }] } } },
        { type: 'scale', config: { scale: { list: [{ value: 0, time: 0 }, { value: 0.2, time: 0.3 }, { value: 0, time: 1 }] }, minMult: 0.1 } },
        { type: 'moveAcceleration', config: { accel: { x: -500, y: 0 }, minStart: 50, maxStart: 150 } },
        { type: 'rotationStatic', config: { min: 0, max: 360 } },
        { type: 'spawnShape', config: { type: 'rect', data: { x: 40, y: -80, w: 120, h: 80 } } },
        { type: 'textureSingle', config: { texture: starTexture } }
      ]
    });
    starEmitter.emit = false; 

    const debugGraphics = new Graphics();
    debugGraphics.zIndex = 999;
    app.stage.addChild(debugGraphics);

    const objectPool = { coin: [], obstacle: [], prop: [] };
    const activeEntities = []; 

    const PATTERNS = [
      { width: 600, items: [{ type: 'coin', dx: 0, dy: 0 }, { type: 'coin', dx: 100, dy: -80 }, { type: 'obstacle', dx: 200, dy: 100 }, { type: 'prop', dx: 200, dy: -120 }, { type: 'coin', dx: 300, dy: -80 }, { type: 'coin', dx: 400, dy: 0 }] },
      { width: 500, items: [{ type: 'obstacle', dx: 0, dy: -120 }, { type: 'coin', dx: 150, dy: 0 }, { type: 'coin', dx: 250, dy: 0 }, { type: 'obstacle', dx: 400, dy: 120 }] },
      { width: 300, items: [{ type: 'coin', dx: 0, dy: 0 }, { type: 'coin', dx: 100, dy: 0 }, { type: 'coin', dx: 200, dy: 0 }, { type: 'coin', dx: 300, dy: 0 }] }
    ];

    let patternTimer = 0;
    let dynamicSpawnInterval = 60; 

    const spawnEntity = (type, x, y) => {
      let obj = objectPool[type].pop();
      if (!obj) {
        if (type === 'coin') {
          obj = new Sprite(texCoin);
          obj.width = 60; obj.height = 60;
        } else if (type === 'obstacle') {
          obj = new Sprite(texObstacle);
          obj.width = 80; obj.height = 80;
        } else if (type === 'prop') {
          obj = new Sprite(texProp);
          obj.width = 70; obj.height = 70;
        }
        obj.anchor.set(0.5); 
      }
      obj.x = x; obj.y = y; obj.visible = true;
      entityLayer.addChild(obj); 
      activeEntities.push({ view: obj, type: type });
    };

    app.ticker.add((delta) => {
      // 💥 [状态拦截器] 启动页和暂停时不执行物理计算
      if (gameState.value === 'paused' || gameState.value === 'start') return; 

      frameCount++; 
      
      if (starEmitter) starEmitter.update(delta * (1 / 60));
      debugGraphics.clear();

      if (gameState.value === 'playing') {
        const lerpFactor = targetSpeed.value > currentSpeed.value ? 0.08 : 0.04;
        if (Math.abs(targetSpeed.value - currentSpeed.value) > 0.01) {
          currentSpeed.value += (targetSpeed.value - currentSpeed.value) * lerpFactor * delta;
        } else {
          currentSpeed.value = targetSpeed.value;
        }

        internalDistance += currentSpeed.value * delta * 0.02; 

        if (currentEnergy.value < MAX_ENERGY && !isAccelerating.value) {
          currentEnergy.value = Math.min(MAX_ENERGY, currentEnergy.value + (delta / 60));
        }

        if (isInvincible.value) {
          invincibleTimer.value -= (delta / 60);
          if (invincibleTimer.value <= 0) {
            isInvincible.value = false;
          }
        }

        if (frameCount % 10 === 0) {
          runDistance.value = Math.floor(internalDistance);
        }
      } else {
        currentSpeed.value = 0; 
      }
      
      background.tilePosition.x -= currentSpeed.value * delta * BG_SPEED_RATIO;
      foreground.tilePosition.x -= currentSpeed.value * delta * FG_SPEED_RATIO;

      if (spineCarInstance.value && joystickVelocityY !== 0 && gameState.value === 'playing') {
        let nextY = spineCarInstance.value.y - (joystickVelocityY * MOVE_MULTIPLIER * delta);
        spineCarInstance.value.y = Math.max(MIN_Y, Math.min(MAX_Y, nextY));
      }

      if (spineVfxInstance.value && spineCarInstance.value) {
        spineVfxInstance.value.x = spineCarInstance.value.x - VFX_OFFSET_X;
        spineVfxInstance.value.y = spineCarInstance.value.y + VFX_OFFSET_Y;
      }

      if (spineBiandaInstance.value && spineCarInstance.value) {
        spineBiandaInstance.value.x = spineCarInstance.value.x + BIANDA_OFFSET_X; 
        spineBiandaInstance.value.y = spineCarInstance.value.y + BIANDA_OFFSET_Y;
      }

      if (spineBianxiaoInstance.value && spineCarInstance.value) {
        spineBianxiaoInstance.value.x = spineCarInstance.value.x + BIANXIAO_OFFSET_X; 
        spineBianxiaoInstance.value.y = spineCarInstance.value.y + BIANXIAO_OFFSET_Y;
      }

      let carHurtBox = { x: 0, y: 0, width: 0, height: 0 };
      let carPickupBox = { x: 0, y: 0, width: 0, height: 0 };

      if (spineCarInstance.value) {
        const car = spineCarInstance.value;
        const b = car.getBounds(); 

        carHurtBox = { x: b.x + b.width * 0.2, y: b.y + b.height * 0.2, width: b.width * 0.6, height: b.height * 0.6 };
        carPickupBox = { x: b.x, y: b.y + b.height * 0.1, width: b.width * 1.05, height: b.height * 0.8 };

        car.alpha = isInvincible.value ? (Math.sin(frameCount * 0.5) > 0 ? 0.3 : 0.8) : 1;

        if (isDebugHitboxVisible.value) {
          debugGraphics.lineStyle(2, 0xFF0000, 1).drawRect(carHurtBox.x, carHurtBox.y, carHurtBox.width, carHurtBox.height);
          debugGraphics.lineStyle(2, 0x00FF00, 1).drawRect(carPickupBox.x, carPickupBox.y, carPickupBox.width, carPickupBox.height);
        }
      }

      if (gameState.value === 'playing') {
        patternTimer += delta;
        if (patternTimer >= dynamicSpawnInterval) {
          patternTimer = 0; 
          const randomPattern = PATTERNS[Math.floor(Math.random() * PATTERNS.length)];
          const startX = 1700; 
          const baseY = Math.random() * 40 + 600; 
          randomPattern.items.forEach(item => spawnEntity(item.type, startX + item.dx, baseY + item.dy));
          dynamicSpawnInterval = (randomPattern.width + 250) / Math.max(0.1, currentSpeed.value);
        }
      }

      for (let i = activeEntities.length - 1; i >= 0; i--) {
        const entity = activeEntities[i];
        entity.view.x -= currentSpeed.value * delta;

        let eAABB = { x: 0, y: 0, width: 0, height: 0 };
        if (entity.type === 'coin') eAABB = { x: entity.view.x - 40, y: entity.view.y - 40, width: 80, height: 80 }; 
        else if (entity.type === 'prop') eAABB = { x: entity.view.x - 45, y: entity.view.y - 45, width: 90, height: 90 };
        else if (entity.type === 'obstacle') eAABB = { x: entity.view.x - 30, y: entity.view.y - 30, width: 60, height: 60 }; 

        if (gameState.value === 'playing') {
          let isHit = false;
          if (entity.type === 'obstacle') {
            if (!isInvincible.value) isHit = checkAABB(carHurtBox, eAABB);
          } else if (entity.type === 'coin' || entity.type === 'prop') {
            isHit = checkAABB(carPickupBox, eAABB);
          }

          if (isHit) {
            entity.view.visible = false;
            entityLayer.removeChild(entity.view); 
            objectPool[entity.type].push(entity.view); 
            activeEntities.splice(i, 1); 

            if ((entity.type === 'coin' || entity.type === 'prop') && starEmitter && spineCarInstance.value) {
              starEmitter.updateOwnerPos(spineCarInstance.value.x, spineCarInstance.value.y);
              starEmitter.emit = false; 
              starEmitter.emit = true;
            }

            if (entity.type === 'coin') {
              totalCoins.value++;
            }

            if (entity.type === 'prop') {
              if (currentSkin.value !== 'dache') {
                currentSkin.value = 'dache';
                const skeleton = spineCarInstance.value.skeleton;
                const state = spineCarInstance.value.state;
                
                skeleton.setSkinByName('dache');
                skeleton.setSlotsToSetupPose();
                spineCarInstance.value.updateTransform(); 

                if (spineBiandaInstance.value) {
                  spineBiandaInstance.value.visible = true;
                  spineBiandaInstance.value.state.setAnimation(0, 'bianda2', false);
                }

                if (!isAccelerating.value) {
                  state.setAnimation(0, 'fangda', false); 
                  state.addAnimation(0, 'xingshi', true, 0); 
                }
              }
            } 
            else if (entity.type === 'obstacle') {
              if (currentSkin.value === 'dache') {
                currentSkin.value = 'xiaoche';
                spineCarInstance.value.skeleton.setSkinByName('xiaoche');
                spineCarInstance.value.skeleton.setSlotsToSetupPose();
                spineCarInstance.value.updateTransform(); 
                
                if (spineBianxiaoInstance.value) {
                  spineBianxiaoInstance.value.visible = true;
                  spineBianxiaoInstance.value.state.setAnimation(0, 'bianxiao1', false);
                }

                isInvincible.value = true;
                invincibleTimer.value = 1.5;

              } else {
                gameState.value = 'gameover';
                targetSpeed.value = 0; currentSpeed.value = 0; joystickVelocityY = 0;  
                spineCarInstance.value.state.setAnimation(0, 'paomao', false);
              }
            }
            continue; 
          }
        }

        if (entity.view.x < -100) {
          entity.view.visible = false;
          entityLayer.removeChild(entity.view); 
          objectPool[entity.type].push(entity.view); 
          activeEntities.splice(i, 1); 
        }
      }
    });

    // =========================================================================
    // 🔒【绝对保护区 1：花车加载与骨骼逻辑模块】-- 严格禁改 (全量恢复)
    // =========================================================================
    const t = Date.now(); 
    const fetchFile = async (url, type) => {
      const res = await fetch(`${url}?t=${t}`);
      if (!res.ok) throw new Error(`致命错误：文件丢失【${url}】`);
      return type === 'json' ? res.json() : res.text();
    };

    const [
      atlasText, skeletonJsonData, 
      vfxAtlasText, vfxJsonData, 
      biandaAtlasText, biandaJsonData,
      bianxiaoAtlasText, bianxiaoJsonData
    ] = await Promise.all([
      fetchFile('/hc.atlas', 'text'),
      fetchFile('/hc.json', 'json'),
      fetchFile('/yanjiasu.atlas', 'text'),
      fetchFile('/yanjiasu.json', 'json'),
      fetchFile('/bianda2.atlas', 'text'),
      fetchFile('/bianda2.json', 'json'),
      fetchFile('/bianxiao1.atlas', 'text'),
      fetchFile('/bianxiao1.json', 'json')
    ]);

    const img = new Image(); img.src = `/hc.png?t=${t}`; 
    await new Promise((resolve, reject) => { img.onload = resolve; img.onerror = reject; });
    const pixiTexture = Texture.from(img);
    pixiTexture.baseTexture.alphaMode = ALPHA_MODES.PMA;

    const fakeSpineTexture = { texture: pixiTexture, setFilters: () => {}, setWraps: () => {}, dispose: () => {} };
    const textureAtlas = new TextureAtlas(atlasText);
    for (const page of textureAtlas.pages) { page.setTexture(fakeSpineTexture); }
    const atlasLoader = new AtlasAttachmentLoader(textureAtlas);
    const skeletonParser = new SkeletonJson(atlasLoader);
    const skeletonData = skeletonParser.readSkeletonData(skeletonJsonData);
    const car = new Spine(skeletonData);
    car.x = 425; car.y = 622; car.scale.set(0.3); 
    
    // 💥 恢复: 必须在实例化时设置初始皮肤，否则动画渲染失败
    car.skeleton.setSkinByName(currentSkin.value);
    car.skeleton.setSlotsToSetupPose();
    car.zIndex = 20;
    spineCarInstance.value = car;

    car.state.data.setMix('xingshi', 'fangda', 0);

    const vfxImg = new Image(); vfxImg.src = `/yanjiasu.png?t=${t}`;
    await new Promise((resolve, reject) => { vfxImg.onload = resolve; vfxImg.onerror = reject; });
    const vfxPixiTexture = Texture.from(vfxImg);
    vfxPixiTexture.baseTexture.alphaMode = ALPHA_MODES.PMA;

    const vfxFakeTexture = { texture: vfxPixiTexture, setFilters: () => {}, setWraps: () => {}, dispose: () => {} };
    const vfxTextureAtlas = new TextureAtlas(vfxAtlasText);
    for (const page of vfxTextureAtlas.pages) { page.setTexture(vfxFakeTexture); }
    const vfxAtlasLoader = new AtlasAttachmentLoader(vfxTextureAtlas);
    const vfxSkeletonParser = new SkeletonJson(vfxAtlasLoader);
    const vfxSkeletonData = vfxSkeletonParser.readSkeletonData(vfxJsonData);
    const vfx = new Spine(vfxSkeletonData);
    vfx.x = 425 - VFX_OFFSET_X; vfx.y = 622 + VFX_OFFSET_Y; vfx.scale.set(VFX_SCALE); vfx.visible = false; 
    vfx.zIndex = 21;
    spineVfxInstance.value = vfx;

    const biandaImg = new Image(); biandaImg.src = `/bianda2.png?t=${t}`;
    await new Promise((resolve, reject) => { biandaImg.onload = resolve; biandaImg.onerror = reject; });
    const biandaPixiTexture = Texture.from(biandaImg);
    biandaPixiTexture.baseTexture.alphaMode = ALPHA_MODES.PMA; 

    const biandaFakeTexture = { texture: biandaPixiTexture, setFilters: () => {}, setWraps: () => {}, dispose: () => {} };
    const biandaTextureAtlas = new TextureAtlas(biandaAtlasText);
    for (const page of biandaTextureAtlas.pages) { page.setTexture(biandaFakeTexture); }
    const biandaAtlasLoader = new AtlasAttachmentLoader(biandaTextureAtlas);
    const biandaSkeletonParser = new SkeletonJson(biandaAtlasLoader);
    const biandaSkeletonData = biandaSkeletonParser.readSkeletonData(biandaJsonData);
    const biandaVfx = new Spine(biandaSkeletonData);
    biandaVfx.scale.set(BIANDA_SCALE); biandaVfx.visible = false; 
    biandaVfx.zIndex = 22;
    
    biandaVfx.state.addListener({
      event: (entry, event) => {
        if (event.data.name === 'bianda2end') {
          biandaVfx.visible = false; 
          biandaVfx.state.setEmptyAnimation(0, 0); 
        }
      }
    });
    spineBiandaInstance.value = biandaVfx;

    const bianxiaoImg = new Image(); bianxiaoImg.src = `/bianxiao1.png?t=${t}`;
    await new Promise((resolve, reject) => { bianxiaoImg.onload = resolve; bianxiaoImg.onerror = reject; });
    const bianxiaoPixiTexture = Texture.from(bianxiaoImg);
    bianxiaoPixiTexture.baseTexture.alphaMode = ALPHA_MODES.PMA; 

    const bianxiaoFakeTexture = { texture: bianxiaoPixiTexture, setFilters: () => {}, setWraps: () => {}, dispose: () => {} };
    const bianxiaoTextureAtlas = new TextureAtlas(bianxiaoAtlasText);
    for (const page of bianxiaoTextureAtlas.pages) { page.setTexture(bianxiaoFakeTexture); }
    const bianxiaoAtlasLoader = new AtlasAttachmentLoader(bianxiaoTextureAtlas);
    const bianxiaoSkeletonParser = new SkeletonJson(bianxiaoAtlasLoader);
    const bianxiaoSkeletonData = bianxiaoSkeletonParser.readSkeletonData(bianxiaoJsonData);
    const bianxiaoVfx = new Spine(bianxiaoSkeletonData);
    bianxiaoVfx.scale.set(BIANXIAO_SCALE); 
    bianxiaoVfx.visible = false; 
    bianxiaoVfx.zIndex = 23;
    
    bianxiaoVfx.state.addListener({
      event: (entry, event) => {
        if (event.data.name === 'HitEnd') {
          bianxiaoVfx.visible = false; 
          bianxiaoVfx.state.setEmptyAnimation(0, 0); 
        }
      }
    });
    spineBianxiaoInstance.value = bianxiaoVfx;

    // 💥 恢复: 最关键的 burst 事件监听！负责背景加速！
    car.state.addListener({
      event: (entry, event) => {
        if (event.data.name === 'burst') { currentSpeed.value = 10.0; targetSpeed.value = maxSpeed; } 
        else if (event.data.name === 'burst2') { targetSpeed.value = baseSpeed; }
      }
    });

    const anim = car.skeleton.data.findAnimation('xingshi');
    if (anim) { car.state.setAnimation(0, 'xingshi', true); }

    app.stage.addChild(car); 
    app.stage.addChild(vfx); 
    app.stage.addChild(biandaVfx); 
    app.stage.addChild(bianxiaoVfx); 
    // =========================================================================

  } catch (error) {
    console.error(error);
  }

  // =========================================================================
  // 🔒【绝对保护区 2：摇杆交互控制模块】-- 严格禁改，仅追加 UI 偏移
  // =========================================================================
  await nextTick();
  await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 100)));

  if (joystickManager) { joystickManager.destroy(); joystickManager = null; }
  if (!joystickContainer.value) return;
  const rect = joystickContainer.value.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;

  try {
    joystickManager = nipplejs.create({
      zone: joystickContainer.value, mode: 'static', position: { left: '50%', top: '50%' },
      color: 'black', size: 80, lockY: true, catchDistance: 100
    });
    const joystickInstance = joystickManager[0] || joystickManager;
    joystickInstance.on('move', (evt, data) => {
      const payload = data || evt.data || evt;
      if (payload?.angle?.radian !== undefined && payload?.force !== undefined) {
        
        // 1. 物理计算
        const yVal = Math.sin(payload.angle.radian) * payload.force;
        if (typeof yVal === 'number' && !isNaN(yVal)) joystickVelocityY = Math.max(-1.0, Math.min(1.0, yVal));
        
        // 2. 🌟 视觉映射计算：根据 309px 的超长木板行程重新校准系数为 1.9
        if (payload.distance !== undefined) {
          knobOffsetY.value = -Math.sin(payload.angle.radian) * payload.distance * 1.9;
        }
      }
    });
    joystickInstance.on('end', () => { 
      joystickVelocityY = 0; 
      knobOffsetY.value = 0; 
    });
  } catch (error) {
    console.error('🕹️ nipplejs 崩溃:', error);
  }
  // =========================================================================
});

onUnmounted(() => { if (joystickManager) { joystickManager.destroy(); joystickManager = null; } });
</script>

<template>
  <div class="w-screen h-screen flex justify-center items-center bg-black p-0 md:p-4 relative overflow-hidden">
    <div class="w-full max-w-[1624px] aspect-[1624/750] relative overflow-hidden md:rounded-lg shadow-2xl border border-gray-800 bg-gray-900">
      
      <div ref="canvasContainer" class="absolute inset-0 w-full h-full" style="z-index: 0;"></div>
      
      <div class="absolute top-6 left-6 md:top-8 md:left-8 flex gap-4 z-50 pointer-events-none">
        <div class="relative w-[150px] md:w-[240px] aspect-[240/60]">
          <img src="/ui_panel_score.png" class="absolute inset-0 w-full h-full object-contain" />
          <div class="absolute right-[12%] top-0 h-full flex items-center justify-end">
            <span class="game-text-cyan text-xl md:text-3xl font-black italic tracking-wider">{{ totalCoins }}</span>
          </div>
        </div>
        <div class="relative w-[150px] md:w-[240px] aspect-[240/60]">
          <img src="/ui_panel_distance.png" class="absolute inset-0 w-full h-full object-contain" />
          <div class="absolute right-[12%] top-0 h-full flex items-center justify-end">
            <span class="game-text-yellow text-xl md:text-3xl font-black italic tracking-wider">{{ runDistance }}</span>
          </div>
        </div>
      </div>

      <div class="absolute top-6 right-6 md:top-8 md:right-8 z-50 flex items-center gap-4">
        <button @click="isDebugHitboxVisible = !isDebugHitboxVisible" 
                class="px-4 py-2 bg-gray-700/50 hover:bg-gray-600 active:bg-gray-800 text-white rounded-lg text-xs font-bold transition-all pointer-events-auto">
          🐞
        </button>

        <button @click="pauseGame" 
                v-if="gameState === 'playing'"
                class="w-[45px] md:w-[80px] aspect-square active:scale-95 transition-transform pointer-events-auto outline-none">
          <img src="/btn_pause.png" class="w-full h-full object-contain drop-shadow-xl hover:brightness-110" alt="暂停" />
        </button>
      </div>

      <div class="absolute bottom-[6%] left-[6%] z-50 w-[80px] md:w-[147px] aspect-[147/146] pointer-events-auto">
        <button @click="triggerAccelerate"
                :disabled="isAccelerating || gameState !== 'playing' || currentEnergy < MAX_ENERGY"
                class="w-full h-full active:scale-95 transition-transform outline-none">
           <img :src="(isAccelerating || gameState !== 'playing' || currentEnergy < MAX_ENERGY) ? '/btn_accelerate_disabled.png' : '/btn_accelerate_active.png'" 
                class="w-full h-full object-contain drop-shadow-xl hover:brightness-105" alt="加速大招" />
        </button>
      </div>

      <div class="absolute bottom-[6%] left-1/2 -translate-x-1/2 z-50 w-[300px] md:w-[537px] aspect-[537/47] pointer-events-none">
        <img src="/ui_energy_bg.png" class="absolute inset-0 w-full h-full object-contain drop-shadow-lg" />
        
        <div class="absolute left-[4%] top-[12%] h-[76%] z-0 rounded-r-md overflow-hidden transition-all duration-100 ease-linear"
             :style="{ width: `${(currentEnergy / MAX_ENERGY) * 92}%` }">
          <img src="/ui_energy_fill.png" class="absolute left-0 top-0 h-full w-[300px] md:w-[537px] max-w-none object-cover" />
        </div>
      </div>

      <div class="pointer-events-none"
           style="
             position: absolute;
             bottom: 6%;
             right: 8%;
             width: 12%;
             min-width: 40px;
             max-width: 75px;
             aspect-ratio: 75 / 309;
             z-index: 9998;
             display: flex;
             justify-content: center;
             align-items: center;
           ">
        <img src="/ui_joystick_track.png" class="absolute inset-0 w-full h-full object-contain drop-shadow-lg" />
        <img src="/ui_joystick_knob.png" class="absolute w-[120%] h-auto object-contain z-10 transition-transform duration-75 ease-out drop-shadow-md"
             :style="{ transform: `translateY(${knobOffsetY}px)` }" />
      </div>

      <div 
        v-once
        ref="joystickContainer" 
        class="pointer-events-auto"
        style="
          position: absolute;
          bottom: 6%;
          right: 4%;
          width: 20%; 
          min-width: 100px;
          aspect-ratio: 1 / 1;
          z-index: 9999;
          touch-action: none;
          opacity: 0; 
        "
      ></div>

      <transition enter-active-class="transition-opacity duration-500" enter-from-class="opacity-0" enter-to-class="opacity-100"
                  leave-active-class="transition-opacity duration-500" leave-from-class="opacity-100" leave-to-class="opacity-0">
        <div v-if="gameState === 'start'" 
             class="absolute inset-0 w-full h-full bg-[#1a1a1a] pointer-events-auto flex flex-col justify-end items-center pb-[12%]" 
             style="z-index: 100000;">
          <img src="/bg_start.png" class="absolute inset-0 w-full h-full object-cover object-center" alt="花车跑酷背景" />
          <button @click="startGame" 
                  class="relative z-10 active:scale-95 hover:brightness-110 hover:scale-105 transition-all duration-200 outline-none drop-shadow-2xl">
            <img src="/btn_start.png" class="w-[200px] md:w-[280px] h-auto object-contain" alt="开始游戏" />
          </button>
        </div>
      </transition>

      <transition enter-active-class="transition-opacity duration-300" enter-from-class="opacity-0" enter-to-class="opacity-100"
                  leave-active-class="transition-opacity duration-200" leave-from-class="opacity-100" leave-to-class="opacity-0">
        <div v-if="gameState === 'paused'" 
             class="absolute inset-0 bg-black/60 backdrop-blur-md flex flex-col justify-center items-center pointer-events-auto" 
             style="z-index: 99999;">
          <h1 class="text-4xl md:text-5xl font-black text-white mb-10 tracking-[0.2em] drop-shadow-lg">游戏已暂停</h1>
          <div class="flex gap-6">
            <button @click="resumeGame" class="px-8 py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-lg md:text-xl rounded-full shadow-[0_4px_20px_rgba(79,70,229,0.5)] active:scale-95 transition-transform border border-indigo-400/30">
              ▶️ 继续游戏
            </button>
            <button @click="restartGame" class="px-8 py-3 bg-gray-700 hover:bg-gray-600 text-white font-bold text-lg md:text-xl rounded-full shadow-lg active:scale-95 transition-transform border border-gray-500/30">
              🔄 重新开始
            </button>
          </div>
        </div>
      </transition>

      <transition enter-active-class="transition-opacity duration-500" enter-from-class="opacity-0" enter-to-class="opacity-100"
                  leave-active-class="transition-opacity duration-300" leave-from-class="opacity-100" leave-to-class="opacity-0">
        <div v-if="gameState === 'gameover'" 
             class="absolute inset-0 bg-black/70 backdrop-blur-sm flex flex-col justify-center items-center pointer-events-auto" 
             style="z-index: 99999;">
          <h1 class="text-4xl md:text-6xl font-black text-red-500 mb-2 drop-shadow-[0_0_20px_rgba(239,68,68,0.8)] tracking-widest">车抛锚了</h1>
          <p class="text-gray-300 mb-8 text-lg font-bold">请查修后再上路</p>
          <button @click="restartGame" class="px-8 py-3 bg-gradient-to-b from-yellow-400 to-yellow-600 hover:from-yellow-300 hover:to-yellow-500 text-black font-black text-xl rounded-full shadow-[0_0_30px_rgba(234,179,8,0.5)] active:scale-95 transition-transform">
            重新开始
          </button>
        </div>
      </transition>
    
    </div>
  </div>
</template>

<style scoped>
.game-text-cyan {
  color: #a5f3fc;
  text-shadow: 
    -2px -2px 0 #0c4a6e,  
     2px -2px 0 #0c4a6e,
    -2px  2px 0 #0c4a6e,
     2px  2px 0 #0c4a6e,
     0px  4px 6px rgba(0,0,0,0.6);
}

.game-text-yellow {
  color: #fef08a;
  text-shadow: 
    -2px -2px 0 #713f12,  
     2px -2px 0 #713f12,
    -2px  2px 0 #713f12,
     2px  2px 0 #713f12,
     0px  4px 6px rgba(0,0,0,0.6);
}

:deep(.nipple) { opacity: 0 !important; visibility: hidden !important; }
</style>