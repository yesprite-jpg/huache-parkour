<script setup>
import { onMounted, onUnmounted, ref, shallowRef, nextTick } from 'vue';
import { Application, Texture, Assets, TilingSprite, Graphics, Container, ALPHA_MODES, Sprite, AnimatedSprite, BLEND_MODES } from 'pixi.js';
import { Spine, TextureAtlas, AtlasAttachmentLoader, SkeletonJson } from '@esotericsoftware/spine-pixi-v7';
// 🚫【深度休眠】封印原摇杆库，保留退路
// import nipplejs from 'nipplejs';
import { Emitter } from '@pixi/particle-emitter'; 
import { Howl, Howler } from 'howler'; 

const canvasContainer = ref(null);
const joystickContainer = ref(null);
let joystickManager = null;

// ==========================================
// 🎵【音频引擎】资源预加载与实例管理
// ==========================================
const bgm = new Howl({ src: ['/bgm.mp3'], loop: true, volume: 0.5 });
const soundCoin = new Howl({ src: ['/sound_coin.mp3'], volume: 0.8 });
const soundDash = new Howl({ src: ['/sound_dash.mp3'], volume: 1.0 });
const soundGrow = new Howl({ src: ['/sound_grow.mp3'], volume: 1.0 });
const soundShrink = new Howl({ src: ['/sound_shrink.mp3'], volume: 1.0 });
const soundMove = new Howl({ src: ['/sound_move.mp3'], loop: true, volume: 0.6 });
const soundStop = new Howl({ src: ['/sound_stop.mp3'], volume: 1.0 });
// ⚡【新增】：UI 按钮点击反馈音效
const soundButton = new Howl({ src: ['/sound_button.mp3'], volume: 1.0 });

// ==========================================
// 🌟【全局缩放引擎】
// ==========================================
const appScale = ref(1);
const DESIGN_WIDTH = 1624;
const DESIGN_HEIGHT = 750;

const updateScale = () => {
  const screenW = window.innerWidth;
  const screenH = window.innerHeight;
  appScale.value = Math.min(screenW / DESIGN_WIDTH, screenH / DESIGN_HEIGHT);
};

// ==========================================
// 📊 真实计分与状态机数据
// ==========================================
const gameState = ref('loading'); 

const totalCoins = ref(0);         
const runDistance = ref(0);        
let internalDistance = 0;          

const MAX_ENERGY = 20;             
const currentEnergy = ref(MAX_ENERGY); 

const isInvincible = ref(false);   
const invincibleTimer = ref(0);    

// ⚡【新增】：全局静音状态控制
const isGlobalMuted = ref(false);
const toggleMute = () => {
  isGlobalMuted.value = !isGlobalMuted.value;
  Howler.mute(isGlobalMuted.value);
  // 如果是取消静音，播放一下按键音作为反馈确认
  if (!isGlobalMuted.value) {
    soundButton.play();
  }
};

// ==========================================
// ⏳【进度条引擎】资源任务追踪器
// ==========================================
// ⚡ 精确计算：8(Assets) + 1(星星) + 10(Spine文本) + 5(Spine图片) + 8(音频) = 32个任务
const TOTAL_LOAD_TASKS = 32;
const loadedTasksCount = ref(0);
const loadingProgress = ref(0);

const completeTask = () => {
  loadedTasksCount.value++;
  loadingProgress.value = Math.min(100, Math.floor((loadedTasksCount.value / TOTAL_LOAD_TASKS) * 100));
};

const track = (promise) => promise.then(res => { completeTask(); return res; });

const loadSpineImgTracked = (src) => new Promise((resolve, reject) => {
  const img = new Image(); 
  img.src = src;
  img.onload = () => { completeTask(); resolve(img); };
  img.onerror = reject;
});

// ==========================================
// 🕹️ 原生 Pointer 绝对位置控制器 (方案 B)
// ==========================================
const joystickTrackRef = ref(null);
const sliderRatio = ref(0.5); 
const knobOffsetY = ref(0);   
let isDraggingSlider = false;

const TRACK_HEIGHT = 309; 
const KNOB_HEIGHT = 58;
const MAX_TRAVEL = TRACK_HEIGHT - KNOB_HEIGHT; 

const updateSlider = (clientY) => {
  if (!joystickTrackRef.value) return;
  const rect = joystickTrackRef.value.getBoundingClientRect();
  
  let offsetY = clientY - rect.top;
  offsetY = Math.max(0, Math.min(rect.height, offsetY));
  
  sliderRatio.value = offsetY / rect.height;
  knobOffsetY.value = (sliderRatio.value - 0.5) * MAX_TRAVEL;
};

const onPointerDown = (e) => {
  isDraggingSlider = true;
  e.target.setPointerCapture(e.pointerId); 
  updateSlider(e.clientY);
};

const onPointerMove = (e) => {
  if (!isDraggingSlider) return;
  updateSlider(e.clientY);
};

const onPointerUp = (e) => {
  isDraggingSlider = false;
  e.target.releasePointerCapture(e.pointerId);
};

// ==========================================
// 🥇 物理参数与特效实例池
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
const spineLightningInstance = shallowRef(null);
const spineEnergyTrackerInstance = shallowRef(null);

const fireworksInstances = []; 

const currentSkin = ref('xiaoche'); 
const isDebugHitboxVisible = ref(false); 

const MIN_Y = 526; 
const MAX_Y = 700; 

const BG_SPEED_RATIO = 1.0; 
const FG_SPEED_RATIO = 1.3; 

const VFX_SCALE = 1.5;     
const VFX_OFFSET_X = 70;   
const VFX_OFFSET_Y = 5;    

const BIANDA_SCALE = 0.7;      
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
  soundButton.play(); // ⚡ 触发按钮音效
  gameState.value = 'playing';
  
  if (!bgm.playing()) bgm.play(); 
  if (!soundMove.playing()) soundMove.play(); 

  if (spineCarInstance.value) spineCarInstance.value.state.timeScale = 1; 
  if (spineLightningInstance.value) spineLightningInstance.value.state.timeScale = 1;
  if (spineEnergyTrackerInstance.value) spineEnergyTrackerInstance.value.state.timeScale = 1;
  fireworksInstances.forEach(fw => fw.play());
};

const pauseGame = () => {
  if (gameState.value !== 'playing') return;
  soundButton.play(); // ⚡ 触发按钮音效
  gameState.value = 'paused';
  joystickVelocityY = 0; 
  
  bgm.volume(0.15);
  soundMove.volume(0.15);

  if (spineCarInstance.value) spineCarInstance.value.state.timeScale = 0; 
  if (spineVfxInstance.value) spineVfxInstance.value.state.timeScale = 0; 
  if (spineBiandaInstance.value) spineBiandaInstance.value.state.timeScale = 0; 
  if (spineBianxiaoInstance.value) spineBianxiaoInstance.value.state.timeScale = 0; 
  if (spineLightningInstance.value) spineLightningInstance.value.state.timeScale = 0;
  if (spineEnergyTrackerInstance.value) spineEnergyTrackerInstance.value.state.timeScale = 0;
  fireworksInstances.forEach(fw => fw.stop());
};

const resumeGame = () => {
  if (gameState.value !== 'paused') return;
  soundButton.play(); // ⚡ 触发按钮音效
  gameState.value = 'playing';
  
  bgm.volume(0.5);
  soundMove.volume(0.6);

  if (spineCarInstance.value) spineCarInstance.value.state.timeScale = 1; 
  if (spineVfxInstance.value) spineVfxInstance.value.state.timeScale = 1; 
  if (spineBiandaInstance.value) spineBiandaInstance.value.state.timeScale = 1; 
  if (spineBianxiaoInstance.value) spineBianxiaoInstance.value.state.timeScale = 1; 
  if (spineLightningInstance.value) spineLightningInstance.value.state.timeScale = 1;
  if (spineEnergyTrackerInstance.value) spineEnergyTrackerInstance.value.state.timeScale = 1;
  fireworksInstances.forEach(fw => fw.play());
};

const triggerAccelerate = () => {
  if (!spineCarInstance.value || isAccelerating.value || gameState.value !== 'playing') return;
  if (currentEnergy.value < MAX_ENERGY) return; 

  currentEnergy.value = 0;
  isAccelerating.value = true;
  
  soundDash.play();
  soundMove.mute(true);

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

    soundStop.play();
    soundMove.mute(false);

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
  soundButton.play(); // ⚡ 触发按钮音效
  bgm.stop(); 
  soundMove.stop();
  soundDash.stop();

  // ⚡【新增】：给予极短暂的延迟，确保页面销毁前，能让玩家听到这声"滴"的反馈音
  setTimeout(() => {
    window.location.reload(); 
  }, 150);
};

onMounted(async () => {
  updateScale();
  window.addEventListener('resize', updateScale);

  // ⚡【加载改造】：新增对 soundButton 的预加载追踪
  const audioPromises = [bgm, soundCoin, soundDash, soundGrow, soundShrink, soundMove, soundStop, soundButton].map(
    sound => new Promise((resolve) => {
      if (sound.state() === 'loaded') resolve();
      else {
        sound.once('load', resolve);
        sound.once('loaderror', resolve); 
      }
    }).then(completeTask)
  );

  const app = new Application({
    width: DESIGN_WIDTH,
    height: DESIGN_HEIGHT,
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

  const ENERGY_BAR_WIDTH = 537;
  const ENERGY_BAR_HEIGHT = 47;
  const ENERGY_BAR_LEFT_OFFSET_PCT = 0.04; 
  const ENERGY_BAR_MAX_WIDTH_PCT = 0.92;   
  
  const startX = (DESIGN_WIDTH / 2) - (ENERGY_BAR_WIDTH / 2) + (ENERGY_BAR_WIDTH * ENERGY_BAR_LEFT_OFFSET_PCT);
  const maxWidthPx = ENERGY_BAR_WIDTH * ENERGY_BAR_MAX_WIDTH_PCT;
  const energyTrackerY = DESIGN_HEIGHT - 40 - (ENERGY_BAR_HEIGHT / 2);

  try {
    const [bgTexture, fgTexture, texCoin, texObstacle, texProp, fireSheet, texBtnActive, texBtnDisabled] = await Promise.all([
      track(Assets.load('/bg.jpg')),
      track(Assets.load('/qianjing.png')),
      track(Assets.load('/item_coin.png')),
      track(Assets.load('/item_obstacle.png')),
      track(Assets.load('/item_prop.png')),
      track(Assets.load('/fire.json')),
      track(Assets.load('/btn_accelerate_active.png')),
      track(Assets.load('/btn_accelerate_disabled.png'))
    ]);
    
    const background = new TilingSprite(bgTexture, DESIGN_WIDTH, DESIGN_HEIGHT);
    background.zIndex = 0;
    app.stage.addChild(background); 

    const fireworksLayer = new Container();
    fireworksLayer.zIndex = 5;
    app.stage.addChild(fireworksLayer);

    let fireTextures = [];
    if (fireSheet.animations && Object.keys(fireSheet.animations).length > 0) {
      fireTextures = fireSheet.animations[Object.keys(fireSheet.animations)[0]];
    } else {
      fireTextures = Object.values(fireSheet.textures);
    }

    for (let i = 0; i < 4; i++) {
      const fw = new AnimatedSprite(fireTextures);
      fw.anchor.set(0.5);
      fw.x = Math.random() * DESIGN_WIDTH;
      fw.y = 10 + Math.random() * 250;
      fw.scale.set(0.5 + Math.random() * 0.2);
      fw.animationSpeed = 0.3 + Math.random() * 0.2;
      fw.blendMode = BLEND_MODES.ADD;
      fw.alpha = 0.85; 
      fw.gotoAndPlay(Math.floor(Math.random() * fireTextures.length));
      fireworksLayer.addChild(fw);
      fireworksInstances.push(fw);
    }
    
    const entityLayer = new Container();
    entityLayer.zIndex = 10;
    app.stage.addChild(entityLayer);

    const vfxLayer = new Container();
    vfxLayer.zIndex = 25; 
    app.stage.addChild(vfxLayer);

    const foreground = new TilingSprite(fgTexture, DESIGN_WIDTH, DESIGN_HEIGHT);
    foreground.zIndex = 30;
    app.stage.addChild(foreground);

    const uiButtonLayer = new Container();
    uiButtonLayer.zIndex = 90;
    app.stage.addChild(uiButtonLayer);

    const ultBtnSprite = new Sprite(texBtnActive); 
    ultBtnSprite.anchor.set(0.5);
    ultBtnSprite.x = 60 + 147 / 2;
    ultBtnSprite.y = DESIGN_HEIGHT - 40 - 146 / 2;
    uiButtonLayer.addChild(ultBtnSprite);

    const starTexture = await track(Assets.load('/star.png'));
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

    const COIN_PATTERNS = [
      { width: 540, items: [
        { dx: 0, dy: 0 }, { dx: 60, dy: 0 }, { dx: 120, dy: 0 }, { dx: 180, dy: 0 }, { dx: 240, dy: 0 }, 
        { dx: 300, dy: 0 }, { dx: 360, dy: 0 }, { dx: 420, dy: 0 }, { dx: 480, dy: 0 }, { dx: 540, dy: 0 }
      ]},
      { width: 420, items: [
        { dx: 0, dy: 0 }, { dx: 60, dy: -20 }, { dx: 120, dy: -40 }, { dx: 180, dy: -50 }, 
        { dx: 240, dy: -50 }, { dx: 300, dy: -40 }, { dx: 360, dy: -20 }, { dx: 420, dy: 0 }
      ]},
      { width: 420, items: [
        { dx: 0, dy: 0 }, { dx: 60, dy: 20 }, { dx: 120, dy: 40 }, { dx: 180, dy: 50 }, 
        { dx: 240, dy: 50 }, { dx: 300, dy: 40 }, { dx: 360, dy: 20 }, { dx: 420, dy: 0 }
      ]},
      { width: 300, items: [
        { dx: 0, dy: -40 }, { dx: 60, dy: -40 }, { dx: 120, dy: -40 }, { dx: 180, dy: -40 }, { dx: 240, dy: -40 }, { dx: 300, dy: -40 },
        { dx: 0, dy: 40 }, { dx: 60, dy: 40 }, { dx: 120, dy: 40 }, { dx: 180, dy: 40 }, { dx: 240, dy: 40 }, { dx: 300, dy: 40 }
      ]}
    ];

    let coinTimer = 0;
    let obstacleTimer = 0;
    let nextCoinInterval = 60; 
    let nextObstacleInterval = 200; 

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
      if (gameState.value === 'paused' || gameState.value === 'start' || gameState.value === 'loading') return; 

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

        fireworksInstances.forEach(fw => {
          fw.x -= currentSpeed.value * delta * BG_SPEED_RATIO;
          if (fw.x < -200) {
            fw.x = DESIGN_WIDTH + 100 + Math.random() * 400;
            fw.y = 50 + Math.random() * 250;
            fw.scale.set(0.5 + Math.random() * 0.7);
            fw.animationSpeed = 0.3 + Math.random() * 0.2;
          }
        });

      } else {
        currentSpeed.value = 0; 
      }

      const isEnergyFull = currentEnergy.value >= MAX_ENERGY;
      const isUltAvailable = isEnergyFull && !isAccelerating.value && gameState.value === 'playing';

      if (isUltAvailable) {
        ultBtnSprite.texture = texBtnActive;
        if (spineLightningInstance.value && !spineLightningInstance.value.visible) {
          spineLightningInstance.value.visible = true;
          if (spineLightningInstance.value.skeleton.data.findAnimation('shandian')) {
             spineLightningInstance.value.state.setAnimation(0, 'shandian', true); 
          }
        }
      } else {
        ultBtnSprite.texture = texBtnDisabled;
        if (spineLightningInstance.value) {
          spineLightningInstance.value.visible = false;
        }
      }

      if (spineEnergyTrackerInstance.value) {
         if (currentEnergy.value > 0 && currentEnergy.value < MAX_ENERGY && !isAccelerating.value && gameState.value === 'playing') {
            const currentRatio = currentEnergy.value / MAX_ENERGY;
            spineEnergyTrackerInstance.value.x = startX + (maxWidthPx * currentRatio);
            
            if (!spineEnergyTrackerInstance.value.visible) {
               spineEnergyTrackerInstance.value.visible = true;
               if (spineEnergyTrackerInstance.value.skeleton.data.findAnimation('shandian')) {
                  spineEnergyTrackerInstance.value.state.setAnimation(0, 'shandian', true);
               }
            }
         } else {
            spineEnergyTrackerInstance.value.visible = false;
         }
      }
      
      background.tilePosition.x -= currentSpeed.value * delta * BG_SPEED_RATIO;
      foreground.tilePosition.x -= currentSpeed.value * delta * FG_SPEED_RATIO;

      if (spineCarInstance.value && gameState.value === 'playing') {
        const targetY = MIN_Y + (sliderRatio.value * (MAX_Y - MIN_Y));
        spineCarInstance.value.y += (targetY - spineCarInstance.value.y) * 0.15 * delta;
        spineCarInstance.value.y = Math.max(MIN_Y, Math.min(MAX_Y, spineCarInstance.value.y));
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
        const spawnX = 1700; 

        coinTimer += delta;
        if (coinTimer >= nextCoinInterval) {
          coinTimer = 0; 
          const pattern = COIN_PATTERNS[Math.floor(Math.random() * COIN_PATTERNS.length)];
          const baseY = Math.random() * 110 + 540; 
          
          const hasProp = Math.random() < 0.15;
          const propIndex = hasProp ? Math.floor(Math.random() * pattern.items.length) : -1;

          pattern.items.forEach((item, index) => {
            const entityType = (index === propIndex) ? 'prop' : 'coin';
            spawnEntity(entityType, spawnX + item.dx, baseY + item.dy);
          });
          
          nextCoinInterval = (pattern.width + 200 + Math.random() * 200) / Math.max(0.1, currentSpeed.value);
        }

        obstacleTimer += delta;
        if (obstacleTimer >= nextObstacleInterval) {
          obstacleTimer = 0; 
          const obstacleY = Math.random() * 250 + 540; 
          spawnEntity('obstacle', spawnX, obstacleY);

          const safeDistance = 800 + Math.random() * 300;
          nextObstacleInterval = safeDistance / Math.max(0.1, currentSpeed.value);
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
              soundCoin.play();
            }

            if (entity.type === 'prop') {
              if (currentSkin.value !== 'dache') {
                currentSkin.value = 'dache';
                
                soundGrow.play();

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
                
                soundShrink.play();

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
                bgm.stop();
                soundMove.stop();
                soundDash.stop();

                gameState.value = 'gameover';
                targetSpeed.value = 0; currentSpeed.value = 0;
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

    const t = Date.now(); 
    const fetchFile = async (url, type) => {
      const res = await fetch(`${url}?t=${t}`);
      if (!res.ok) throw new Error(`致命错误：文件丢失【${url}】`);
      const data = type === 'json' ? await res.json() : await res.text();
      completeTask();
      return data;
    };

    const [
      atlasText, skeletonJsonData, 
      vfxAtlasText, vfxJsonData, 
      biandaAtlasText, biandaJsonData,
      bianxiaoAtlasText, bianxiaoJsonData,
      lightningAtlasText, lightningJsonData
    ] = await Promise.all([
      fetchFile('/hc.atlas', 'text'),
      fetchFile('/hc.json', 'json'),
      fetchFile('/yanjiasu.atlas', 'text'),
      fetchFile('/yanjiasu.json', 'json'),
      fetchFile('/bianda2.atlas', 'text'),
      fetchFile('/bianda2.json', 'json'),
      fetchFile('/bianxiao1.atlas', 'text'),
      fetchFile('/bianxiao1.json', 'json'),
      fetchFile('/shandian.atlas', 'text'),
      fetchFile('/shandian.json', 'json')
    ]);

    const img = await loadSpineImgTracked(`/hc.png?t=${t}`); 
    const pixiTexture = Texture.from(img);
    pixiTexture.baseTexture.alphaMode = ALPHA_MODES.PMA;

    const fakeSpineTexture = { texture: pixiTexture, setFilters: () => {}, setWraps: () => {}, dispose: () => {} };
    const textureAtlas = new TextureAtlas(atlasText);
    for (const page of textureAtlas.pages) { page.setTexture(fakeSpineTexture); }
    const atlasLoader = new AtlasAttachmentLoader(textureAtlas);
    const skeletonParser = new SkeletonJson(atlasLoader);
    const skeletonData = skeletonParser.readSkeletonData(skeletonJsonData);
    const car = new Spine(skeletonData);
    car.x = 500; car.y = 613; car.scale.set(0.3); 
    
    car.skeleton.setSkinByName(currentSkin.value);
    car.skeleton.setSlotsToSetupPose();
    car.zIndex = 20;
    spineCarInstance.value = car;

    car.state.data.setMix('xingshi', 'fangda', 0);

    const vfxImg = await loadSpineImgTracked(`/yanjiasu.png?t=${t}`);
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

    const biandaImg = await loadSpineImgTracked(`/bianda2.png?t=${t}`);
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

    const bianxiaoImg = await loadSpineImgTracked(`/bianxiao1.png?t=${t}`);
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

    const lightningImg = await loadSpineImgTracked(`/shandian.png?t=${t}`);
    const lightningPixiTexture = Texture.from(lightningImg);
    lightningPixiTexture.baseTexture.alphaMode = ALPHA_MODES.PMA; 

    const lightningFakeTexture = { texture: lightningPixiTexture, setFilters: () => {}, setWraps: () => {}, dispose: () => {} };
    const lightningTextureAtlas = new TextureAtlas(lightningAtlasText);
    for (const page of lightningTextureAtlas.pages) { page.setTexture(lightningFakeTexture); }
    
    const lightningAtlasLoader = new AtlasAttachmentLoader(lightningTextureAtlas);
    const lightningSkeletonParser = new SkeletonJson(lightningAtlasLoader);
    const lightningSkeletonData = lightningSkeletonParser.readSkeletonData(lightningJsonData);
    
    const lightningVfx = new Spine(lightningSkeletonData);
    lightningVfx.x = ultBtnSprite.x; 
    lightningVfx.y = ultBtnSprite.y+20; 
    lightningVfx.scale.set(0.4); 
    lightningVfx.visible = false; 
    lightningVfx.zIndex = 95; 
    uiButtonLayer.addChild(lightningVfx);
    spineLightningInstance.value = lightningVfx;

    const energyTrackerVfx = new Spine(lightningSkeletonData);
    energyTrackerVfx.x = startX;
    energyTrackerVfx.y = energyTrackerY+20;
    energyTrackerVfx.scale.set(0.3); 
    energyTrackerVfx.visible = false; 
    energyTrackerVfx.zIndex = 95; 
    uiButtonLayer.addChild(energyTrackerVfx);
    spineEnergyTrackerInstance.value = energyTrackerVfx;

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

  } catch (error) {
    console.error(error);
  }

  await Promise.all(audioPromises);
  gameState.value = 'start';

  await nextTick();
  await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 100)));

});

onUnmounted(() => {
  window.removeEventListener('resize', updateScale);
});
</script>

<template>
  <div class="w-screen h-screen bg-[#111111] relative overflow-hidden">
    
    <div class="absolute top-1/2 left-1/2 origin-center bg-gray-900 shadow-2xl overflow-hidden"
         :style="{
           width: '1624px',
           height: '750px',
           transform: `translate(-50%, -50%) scale(${appScale})`
         }">
      
      <div ref="canvasContainer" class="absolute inset-0 w-[1624px] h-[750px]" style="z-index: 0;"></div>
      
      <div class="absolute top-[85px] left-[85px] flex gap-4 z-50 pointer-events-none">
        <div class="relative w-[240px] h-[60px]">
          <img src="/ui_panel_score.png" class="absolute inset-0 w-full h-full object-contain" />
          <div class="absolute right-[12%] top-0 h-full flex items-center justify-end">
            <span class="game-text-cyan text-3xl font-black italic tracking-wider">{{ totalCoins }}</span>
          </div>
        </div>
        <div class="relative w-[240px] h-[60px]">
          <img src="/ui_panel_distance.png" class="absolute inset-0 w-full h-full object-contain" />
          <div class="absolute right-[12%] top-0 h-full flex items-center justify-end">
            <span class="game-text-yellow text-3xl font-black italic tracking-wider">{{ runDistance }}</span>
          </div>
        </div>
      </div>

      <!-- ⚡【关键改动】将右上角按钮区提升为超高层级（100005），确保在任何页面下均可操作 -->
      <!-- 并加入 v-show 判断：仅在加载完成离开 loading 后才显现 -->
      <div v-show="gameState !== 'loading'" 
           class="absolute top-[80px] right-[80px] flex items-center gap-4 pointer-events-none" 
           style="z-index: 100005;">
        
        <button @click="isDebugHitboxVisible = !isDebugHitboxVisible" 
                class="px-4 py-2 bg-gray-700/50 hover:bg-gray-600 active:bg-gray-800 text-white rounded-lg text-xs font-bold transition-all pointer-events-auto">
          🐞
        </button>

        <!-- ⚡【新增】全局静音按钮 -->
        <button @click="toggleMute" 
                class="w-[64px] h-[64px] rounded-full bg-black/50 hover:bg-black/60 backdrop-blur-sm border-2 border-amber-600/80 flex items-center justify-center text-3xl active:scale-95 transition-all pointer-events-auto outline-none shadow-lg">
          {{ isGlobalMuted ? '🔇' : '🔊' }}
        </button>

        <button @click="pauseGame" 
                v-if="gameState === 'playing'"
                class="w-[80px] h-[80px] active:scale-95 transition-transform pointer-events-auto outline-none">
          <img src="/btn_pause.png" class="w-full h-full object-contain drop-shadow-xl hover:brightness-110" alt="暂停" />
        </button>
      </div>

      <div class="absolute bottom-[40px] left-[60px] z-[100] w-[147px] h-[146px] pointer-events-auto">
        <button @click="triggerAccelerate"
                :disabled="isAccelerating || gameState !== 'playing' || currentEnergy < MAX_ENERGY"
                class="w-full h-full opacity-0 cursor-pointer outline-none">
           <span class="sr-only">大招盲区触发器</span>
        </button>
      </div>

      <div class="absolute bottom-[40px] left-1/2 -translate-x-1/2 z-50 w-[537px] h-[47px] pointer-events-none">
        
        <div class="absolute left-[4%] top-[12%] h-[76%] z-0 rounded-r-md overflow-hidden transition-all duration-100 ease-linear"
             :style="{ width: `${(currentEnergy / MAX_ENERGY) * 92}%` }">
          <img src="/ui_energy_fill.png" class="absolute left-0 top-0 h-[36px] w-[537px] max-w-none object-cover" />
        </div>
        
        <img src="/ui_energy_bg.png" class="absolute inset-0 w-full h-full object-contain drop-shadow-lg relative z-10" />

      </div>

      <div 
        ref="joystickTrackRef"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
        class="pointer-events-auto absolute bottom-[40px] right-[80px] w-[75px] h-[309px] z-[9998] flex justify-center items-center touch-none cursor-pointer"
      >
        <img src="/ui_joystick_track.png" class="absolute inset-0 w-full h-full object-contain drop-shadow-lg pointer-events-none" />
        <img src="/ui_joystick_knob.png" class="absolute w-[90px] h-[58px] object-contain z-10 drop-shadow-md pointer-events-none"
             :style="{ transform: `translateY(${knobOffsetY}px)` }" />
      </div>

      <transition enter-active-class="transition-opacity duration-300" leave-active-class="transition-opacity duration-500" leave-to-class="opacity-0">
        <div v-if="gameState === 'loading'" 
             class="absolute inset-0 w-[1624px] h-[750px] bg-[#1a1a1a] flex flex-col justify-center items-center pointer-events-auto" 
             style="z-index: 100001;">
          
          <img src="/bg_start.png" class="absolute inset-0 w-full h-full object-cover object-center opacity-30" alt="背景" />
          
          <div class="relative z-10 w-[400px] flex flex-col items-center">
             <span class="text-amber-400 text-xl font-bold mb-4 tracking-widest drop-shadow-md">正在加载国风画卷... {{ loadingProgress }}%</span>
             
             <div class="w-full h-4 bg-gray-800 rounded-full overflow-hidden border border-gray-700 shadow-inner">
               <div class="h-full bg-gradient-to-r from-amber-600 to-yellow-400 transition-all duration-75 ease-out"
                    :style="{ width: `${loadingProgress}%` }"></div>
             </div>
          </div>
        </div>
      </transition>

      <transition enter-active-class="transition-opacity duration-500" enter-from-class="opacity-0" enter-to-class="opacity-100"
                  leave-active-class="transition-opacity duration-500" leave-from-class="opacity-100" leave-to-class="opacity-0">
        <div v-if="gameState === 'start'" 
             class="absolute inset-0 w-[1624px] h-[750px] bg-[#1a1a1a] pointer-events-auto flex flex-col justify-end items-center pb-[110px]" 
             style="z-index: 100000;">
          <img src="/bg_start.png" class="absolute inset-0 w-full h-full object-cover object-center" alt="背景" />
          <button @click="startGame" 
                  class="relative z-10 active:scale-95 hover:brightness-110 hover:scale-105 transition-all duration-200 outline-none drop-shadow-2xl">
            <img src="/btn_start.png" class="w-[400px] h-auto object-contain" alt="开始游戏" />
          </button>
        </div>
      </transition>

      <transition enter-active-class="transition-opacity duration-300" enter-from-class="opacity-0" enter-to-class="opacity-100"
                  leave-active-class="transition-opacity duration-200" leave-from-class="opacity-100" leave-to-class="opacity-0">
        <div v-if="gameState === 'paused'" 
             class="absolute inset-0 w-[1624px] h-[750px] bg-black/60 backdrop-blur-md pointer-events-auto" 
             style="z-index: 99999;">
          
          <img src="/pause.png" class="absolute inset-0 w-full h-full object-contain pointer-events-none drop-shadow-2xl" alt="暂停背景" />

          <div class="absolute bottom-[22%] flex gap-[100px] justify-center w-full">
            <button @click="resumeGame" 
                    class="w-[130px] h-[130px] active:scale-95 hover:brightness-110 hover:-translate-y-1 transition-all duration-200 outline-none">
              <img src="/goongame.png" class="w-full h-full object-contain drop-shadow-md" alt="继续游戏" />
            </button>

            <button @click="restartGame" 
                    class="w-[130px] h-[130px] active:scale-95 hover:brightness-110 hover:-translate-y-1 transition-all duration-200 outline-none">
              <img src="/restartgame.png" class="w-full h-full object-contain drop-shadow-md" alt="重新开始" />
            </button>
          </div>

        </div>
      </transition>

      <transition enter-active-class="transition-opacity duration-500" enter-from-class="opacity-0" enter-to-class="opacity-100"
                  leave-active-class="transition-opacity duration-300" leave-from-class="opacity-100" leave-to-class="opacity-0">
        <div v-if="gameState === 'gameover'" 
             class="absolute inset-0 w-[1624px] h-[750px] pointer-events-auto" 
             style="z-index: 99999;">
          
          <img src="/bg_end.jpg" class="absolute inset-0 w-full h-full object-contain pointer-events-none drop-shadow-2xl" alt="游戏结束" />

          <button @click="restartGame" 
                  class="absolute left-1/2 -translate-x-1/2 bottom-[32%] w-[220px] h-auto active:scale-95 hover:brightness-110 hover:-translate-y-1 transition-all duration-200 outline-none">
            <img src="/restart.png" class="w-full h-full object-contain drop-shadow-lg" alt="重新开始" />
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
</style>