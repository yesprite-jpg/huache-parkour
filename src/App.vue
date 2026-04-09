<script setup>
import { onMounted, onUnmounted, ref, shallowRef, nextTick } from 'vue';
import { Application, Texture, Assets, TilingSprite, Graphics, Container } from 'pixi.js';
import { Spine, TextureAtlas, AtlasAttachmentLoader, SkeletonJson } from '@esotericsoftware/spine-pixi-v7';
import nipplejs from 'nipplejs';

const canvasContainer = ref(null);
const joystickContainer = ref(null);
let joystickManager = null;

// ==========================================
// 📊 调试面板与核心状态
// ==========================================
const debugInfo = ref({
  joystickInit: '⏳ 等待环境就绪...',
  velocityY: '0.000',
  carY: 0,
  activeEntities: 0, 
  nextSpawnIn: 0 
});

// 🌟 状态机扩充：playing (游玩), paused (暂停), gameover (结束)
const gameState = ref('playing'); 

// ==========================================
// 🥇 物理参数管理
// ==========================================
const baseSpeed = 4.0; // 提速到 4.0
const maxSpeed = 25.0; 
const currentSpeed = ref(baseSpeed); 
const targetSpeed = ref(baseSpeed); 
const isAccelerating = ref(false);
const spineCarInstance = shallowRef(null);
const currentSkin = ref('xiaoche'); 

const isDebugHitboxVisible = ref(false); 

const MIN_Y = 526; // 限制下潜深度，根据 Figma 调整
const MAX_Y = 700; 
const MOVE_MULTIPLIER = 18.0; // 提高灵敏度，配合 4.0 的车速

let joystickVelocityY = 0; 
let frameCount = 0;

// ==========================================
// ⏸️ 核心机制：暂停与恢复逻辑
// ==========================================
const pauseGame = () => {
  if (gameState.value !== 'playing') return;
  gameState.value = 'paused';
  
  // 1. 清除摇杆残留推力，防止恢复瞬间发生瞬移
  joystickVelocityY = 0; 
  
  // 2. 冻结 Spine 动画的时间轴
  if (spineCarInstance.value) {
    spineCarInstance.value.state.timeScale = 0; 
  }
};

const resumeGame = () => {
  if (gameState.value !== 'paused') return;
  gameState.value = 'playing';
  
  // 恢复 Spine 动画的时间轴
  if (spineCarInstance.value) {
    spineCarInstance.value.state.timeScale = 1; 
  }
};

const toggleSkin = () => {
  if (!spineCarInstance.value || gameState.value !== 'playing') return;
  currentSkin.value = currentSkin.value === 'dache' ? 'xiaoche' : 'dache';
  spineCarInstance.value.skeleton.setSkinByName(currentSkin.value);
  spineCarInstance.value.skeleton.setSlotsToSetupPose();
};

const triggerAccelerate = () => {
  if (!spineCarInstance.value || isAccelerating.value || gameState.value !== 'playing') return;
  isAccelerating.value = true;
  spineCarInstance.value.state.setAnimation(0, 'xingshi-jiasu', false);
  spineCarInstance.value.state.addAnimation(0, 'jiasu', true, 0);

  setTimeout(() => {
    if(gameState.value !== 'playing') return; 
    spineCarInstance.value.state.setAnimation(0, 'jiasu-xingshi', false);
    spineCarInstance.value.state.addAnimation(0, 'xingshi', true, 0);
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
  // ==========================================
  // 🎮 1. Pixi 引擎与核心渲染层级
  // ==========================================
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

  try {
    const bgTexture = await Assets.load('/bg.jpg');
    const background = new TilingSprite(bgTexture, 1624, 750);
    app.stage.addChildAt(background, 0); 
    
    const entityLayer = new Container();
    app.stage.addChild(entityLayer);

    const debugGraphics = new Graphics();
    debugGraphics.zIndex = 999;
    app.stage.addChild(debugGraphics);
    app.stage.sortableChildren = true;

    // ==========================================
    // 🧱 核心系统：阵列生成器与对象池
    // ==========================================
    const objectPool = { coin: [], obstacle: [], prop: [] };
    const activeEntities = []; 

    const PATTERNS = [
      {
        width: 600, 
        items: [
          { type: 'coin', dx: 0, dy: 0 },
          { type: 'coin', dx: 100, dy: -80 },
          { type: 'obstacle', dx: 200, dy: 100 }, 
          { type: 'prop', dx: 200, dy: -120 },    
          { type: 'coin', dx: 300, dy: -80 },
          { type: 'coin', dx: 400, dy: 0 }
        ]
      },
      {
        width: 500, 
        items: [
          { type: 'obstacle', dx: 0, dy: -120 },   
          { type: 'coin', dx: 150, dy: 0 },        
          { type: 'coin', dx: 250, dy: 0 },
          { type: 'obstacle', dx: 400, dy: 120 }   
        ]
      },
      {
        width: 300, 
        items: [
          { type: 'coin', dx: 0, dy: 0 },
          { type: 'coin', dx: 100, dy: 0 },
          { type: 'coin', dx: 200, dy: 0 },
          { type: 'coin', dx: 300, dy: 0 }
        ]
      }
    ];

    let patternTimer = 0;
    let dynamicSpawnInterval = 60; 

    const spawnEntity = (type, x, y) => {
      let obj = objectPool[type].pop();
      if (!obj) {
        obj = new Graphics();
        if (type === 'coin') {
          obj.beginFill(0xFFD700).drawRect(-30, -30, 60, 60).endFill(); 
        } else if (type === 'obstacle') {
          obj.beginFill(0xFF3333).drawRect(-40, -40, 80, 80).endFill(); 
        } else if (type === 'prop') {
          obj.beginFill(0x10B981).drawRect(-35, -35, 70, 70).endFill(); 
        }
      }
      obj.x = x;
      obj.y = y;
      obj.visible = true;
      entityLayer.addChild(obj); 
      activeEntities.push({ view: obj, type: type });
    };

    // ==========================================
    // ⚙️ 核心帧循环 (Ticker Loop)
    // ==========================================
    app.ticker.add((delta) => {
      // 🌟 拦截器：如果处于暂停状态，直接跳过本帧所有物理运算与渲染，实现画面绝对冻结
      if (gameState.value === 'paused') return; 

      frameCount++; 
      debugGraphics.clear();

      if (gameState.value === 'playing') {
        const lerpFactor = targetSpeed.value > currentSpeed.value ? 0.08 : 0.04;
        if (Math.abs(targetSpeed.value - currentSpeed.value) > 0.01) {
          currentSpeed.value += (targetSpeed.value - currentSpeed.value) * lerpFactor * delta;
        } else {
          currentSpeed.value = targetSpeed.value;
        }
      } else {
        currentSpeed.value = 0; 
      }
      
      background.tilePosition.x -= currentSpeed.value * delta;

      if (spineCarInstance.value && joystickVelocityY !== 0 && gameState.value === 'playing') {
        let nextY = spineCarInstance.value.y - (joystickVelocityY * MOVE_MULTIPLIER * delta);
        spineCarInstance.value.y = Math.max(MIN_Y, Math.min(MAX_Y, nextY));
      }

      let carHurtBox = { x: 0, y: 0, width: 0, height: 0 };
      let carPickupBox = { x: 0, y: 0, width: 0, height: 0 };

      if (spineCarInstance.value) {
        const car = spineCarInstance.value;
        const b = car.getBounds(); 

        carHurtBox = { 
          x: b.x + b.width * 0.2, 
          y: b.y + b.height * 0.2, 
          width: b.width * 0.6, 
          height: b.height * 0.6 
        };

        carPickupBox = {
          x: b.x,
          y: b.y + b.height * 0.1, 
          width: b.width * 1.05, 
          height: b.height * 0.8
        };

        if (isDebugHitboxVisible.value) {
          debugGraphics.lineStyle(2, 0xFF0000, 1);
          debugGraphics.drawRect(carHurtBox.x, carHurtBox.y, carHurtBox.width, carHurtBox.height);
          
          debugGraphics.lineStyle(2, 0x00FF00, 1);
          debugGraphics.drawRect(carPickupBox.x, carPickupBox.y, carPickupBox.width, carPickupBox.height);
        }
      }

      if (gameState.value === 'playing') {
        patternTimer += delta;
        if (patternTimer >= dynamicSpawnInterval) {
          patternTimer = 0; 
          const randomPattern = PATTERNS[Math.floor(Math.random() * PATTERNS.length)];
          const startX = 1700; 
          const baseY = Math.random() * 40 + 600; 

          randomPattern.items.forEach(item => {
            spawnEntity(item.type, startX + item.dx, baseY + item.dy);
          });

          const totalDistanceNeeded = randomPattern.width + 250; 
          const safeSpeed = Math.max(0.1, currentSpeed.value); 
          dynamicSpawnInterval = totalDistanceNeeded / safeSpeed;
        }
      }

      for (let i = activeEntities.length - 1; i >= 0; i--) {
        const entity = activeEntities[i];
        entity.view.x -= currentSpeed.value * delta;

        let eAABB = { x: 0, y: 0, width: 0, height: 0 };
        
        if (entity.type === 'coin') {
          eAABB = { x: entity.view.x - 40, y: entity.view.y - 40, width: 80, height: 80 }; 
        } 
        else if (entity.type === 'prop') {
          eAABB = { x: entity.view.x - 45, y: entity.view.y - 45, width: 90, height: 90 };
        } 
        else if (entity.type === 'obstacle') {
          eAABB = { x: entity.view.x - 30, y: entity.view.y - 30, width: 60, height: 60 }; 
        }

        if (isDebugHitboxVisible.value) {
          if(entity.type === 'obstacle') debugGraphics.lineStyle(2, 0xFF0000, 1);     
          else if(entity.type === 'coin') debugGraphics.lineStyle(2, 0xFFFF00, 1);    
          else if(entity.type === 'prop') debugGraphics.lineStyle(2, 0x00FFFF, 1);    
          debugGraphics.drawRect(eAABB.x, eAABB.y, eAABB.width, eAABB.height);
        }

        if (gameState.value === 'playing') {
          let isHit = false;

          if (entity.type === 'obstacle') {
            isHit = checkAABB(carHurtBox, eAABB);
          } else if (entity.type === 'coin' || entity.type === 'prop') {
            isHit = checkAABB(carPickupBox, eAABB);
          }

          if (isHit) {
            entity.view.visible = false;
            entityLayer.removeChild(entity.view); 
            objectPool[entity.type].push(entity.view); 
            activeEntities.splice(i, 1); 

            if (entity.type === 'prop') {
              currentSkin.value = 'dache';
              spineCarInstance.value.skeleton.setSkinByName('dache');
              spineCarInstance.value.skeleton.setSlotsToSetupPose();
            } 
            else if (entity.type === 'obstacle') {
              if (currentSkin.value === 'dache') {
                currentSkin.value = 'xiaoche';
                spineCarInstance.value.skeleton.setSkinByName('xiaoche');
                spineCarInstance.value.skeleton.setSlotsToSetupPose();
              } else {
                gameState.value = 'gameover';
                targetSpeed.value = 0;
                currentSpeed.value = 0; 
                joystickVelocityY = 0;  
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

      if (frameCount % 10 === 0) {
        debugInfo.value.velocityY = joystickVelocityY.toFixed(3);
        debugInfo.value.carY = spineCarInstance.value ? spineCarInstance.value.y : 0;
        debugInfo.value.activeEntities = activeEntities.length;
        debugInfo.value.nextSpawnIn = Math.max(0, Math.round(dynamicSpawnInterval - patternTimer));
      }
    });

    // =========================================================================
    // 🔒【绝对保护区 1：花车加载与骨骼逻辑模块】-- 开始 -- 严禁修改
    // =========================================================================
    const t = Date.now(); 
    const fetchFile = async (url, type) => {
      const res = await fetch(`${url}?t=${t}`);
      if (!res.ok || res.headers.get('content-type')?.includes('text/html')) {
        throw new Error(`致命错误：文件丢失【${url}】`);
      }
      return type === 'json' ? res.json() : res.text();
    };

    const [atlasText, skeletonJsonData] = await Promise.all([
      fetchFile('/hc.atlas', 'text'),
      fetchFile('/hc.json', 'json')
    ]);

    const img = new Image();
    img.src = `/hc.png?t=${t}`; 
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
    });

    const pixiTexture = Texture.from(img);
    const fakeSpineTexture = { texture: pixiTexture, setFilters: () => {}, setWraps: () => {}, dispose: () => {} };
    const textureAtlas = new TextureAtlas(atlasText);
    for (const page of textureAtlas.pages) { page.setTexture(fakeSpineTexture); }
    const atlasLoader = new AtlasAttachmentLoader(textureAtlas);
    const skeletonParser = new SkeletonJson(atlasLoader);
    const skeletonData = skeletonParser.readSkeletonData(skeletonJsonData);

    const car = new Spine(skeletonData);
    car.x = 425;  
    car.y = 622; 
    car.scale.set(0.3); 
    
    car.skeleton.setSkinByName(currentSkin.value);
    car.skeleton.setSlotsToSetupPose();
    spineCarInstance.value = car;

    car.state.addListener({
      event: (entry, event) => {
        if (event.data.name === 'burst') {
          currentSpeed.value = 10.0; 
          targetSpeed.value = maxSpeed; 
        } 
        else if (event.data.name === 'burst2') {
          targetSpeed.value = baseSpeed; 
        }
      }
    });

    const anim = car.skeleton.data.findAnimation('xingshi');
    if (anim) { car.state.setAnimation(0, 'xingshi', true); }

    app.stage.addChild(car); 
    // =========================================================================
    // 🔒【绝对保护区 1：花车加载与骨骼逻辑模块】-- 结束 -- 严禁修改
    // =========================================================================

  } catch (error) {
    console.error(error);
  }

  // =========================================================================
  // 🔒【绝对保护区 2：摇杆交互控制模块】-- 开始 -- 严禁修改
  // =========================================================================
  await nextTick();
  await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 100)));

  if (joystickManager) {
    joystickManager.destroy();
    joystickManager = null;
  }

  if (!joystickContainer.value) {
    debugInfo.value.joystickInit = '❌ 容器丢失';
    return;
  }

  const rect = joystickContainer.value.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) {
    debugInfo.value.joystickInit = `❌ 容器无尺寸`;
    return;
  }

  try {
    joystickManager = nipplejs.create({
      zone: joystickContainer.value,
      mode: 'static',
      position: { left: '50%', top: '50%' },
      color: 'black',
      size: 80, 
      lockY: true,
      catchDistance: 100
    });
    
    debugInfo.value.joystickInit = '✅ 摇杆已连接';

    const joystickInstance = joystickManager[0] || joystickManager;

    joystickInstance.on('move', (evt, data) => {
      const payload = data || evt.data || evt;
      if (payload?.angle?.radian !== undefined && payload?.force !== undefined) {
        const yVal = Math.sin(payload.angle.radian) * payload.force;
        if (typeof yVal === 'number' && !isNaN(yVal)) {
          joystickVelocityY = Math.max(-1.0, Math.min(1.0, yVal));
        }
      }
    });

    joystickInstance.on('end', () => {
      joystickVelocityY = 0;
    });

  } catch (error) {
    debugInfo.value.joystickInit = `❌ 初始化崩溃`;
    console.error('🕹️ nipplejs 崩溃:', error);
  }
  // =========================================================================
  // 🔒【绝对保护区 2：摇杆交互控制模块】-- 结束 -- 严禁修改
  // =========================================================================
});

onUnmounted(() => {
  if (joystickManager) {
    joystickManager.destroy();
    joystickManager = null;
  }
});
</script>

<template>
  <div class="w-screen h-screen flex justify-center items-center bg-black p-0 md:p-4 relative overflow-hidden">
    <div class="w-full max-w-[1624px] aspect-[1624/750] relative overflow-hidden md:rounded-lg shadow-2xl border border-gray-800 bg-gray-900">
      
      <div ref="canvasContainer" class="absolute inset-0 w-full h-full" style="z-index: 0;"></div>
      
      <div class="bg-gray-900/90 text-white p-3 rounded-xl shadow-xl border border-gray-700 flex flex-col gap-2 backdrop-blur-md" 
           style="position: absolute; top: 6%; left: 6%; z-index: 50; font-family: monospace; font-size: 12px; min-width: 180px; pointer-events: none;">
        <div class="flex justify-between border-b border-gray-700 pb-1 mb-1">
          <span class="text-gray-400 font-bold">📡 状态监控</span>
        </div>
        <div class="flex justify-between">
          <span class="text-gray-500">主状态:</span>
          <span :class="gameState === 'playing' ? 'text-green-400' : (gameState === 'paused' ? 'text-yellow-400' : 'text-red-500 font-black')">
            {{ gameState.toUpperCase() }}
          </span>
        </div>
        <div class="flex justify-between">
          <span class="text-gray-500">推力(Y):</span>
          <span class="text-cyan-400 font-bold">{{ debugInfo.velocityY }}</span>
        </div>
        <div class="flex justify-between">
          <span class="text-gray-500">实体(Pool):</span>
          <span class="text-pink-400">{{ debugInfo.activeEntities }}</span>
        </div>
      </div>

      <button @click="isDebugHitboxVisible = !isDebugHitboxVisible" 
              class="px-4 py-2 bg-gray-700 hover:bg-gray-600 active:bg-gray-800 text-white rounded-lg text-xs md:text-sm font-bold transition-all shadow-md pointer-events-auto"
              style="position: absolute; top: 18%; right: 6%; z-index: 50;">
        🐞 {{ isDebugHitboxVisible ? '隐藏判定框' : '显示判定框' }}
      </button>

      <!-- 🌟 UI 更新：右上角功能区聚合 (形态切换 + 暂停按钮) -->
      <div class="flex items-center gap-3" style="position: absolute; top: 6%; right: 6%; z-index: 50;">
        <button @click="toggleSkin" 
                :disabled="gameState !== 'playing'"
                :class="gameState === 'playing' ? 'bg-indigo-600 hover:bg-indigo-500 shadow-[0_0_10px_rgba(79,70,229,0.4)]' : 'bg-gray-600 opacity-50 cursor-not-allowed'"
                class="px-4 py-2 text-white rounded-lg text-xs md:text-sm font-bold transition-all pointer-events-auto">
          👗 {{ currentSkin === 'dache' ? '大车' : '小车' }}
        </button>
        
        <button @click="pauseGame" 
                v-if="gameState === 'playing'"
                class="px-4 py-2 bg-gray-800/80 hover:bg-gray-700 border border-gray-600 text-white rounded-lg text-xs md:text-sm font-bold transition-all backdrop-blur-md pointer-events-auto shadow-lg">
          ⏸️ 暂停
        </button>
      </div>

      <button @click="triggerAccelerate"
              :disabled="isAccelerating || gameState !== 'playing'"
              style="position: absolute; bottom: 10%; left: 8%; z-index: 50;"
              :class="[
                'px-6 py-3 md:px-10 md:py-4 text-sm md:text-xl font-black rounded-full transition-all border-2 outline-none pointer-events-auto',
                (isAccelerating || gameState !== 'playing')
                  ? 'bg-gray-700 border-gray-600 text-gray-500 cursor-not-allowed opacity-80' 
                  : 'bg-gradient-to-r from-orange-500 to-red-600 hover:from-orange-400 hover:to-red-500 text-white shadow-[0_0_30px_rgba(239,68,68,0.4)] active:scale-95 cursor-pointer border-red-300/30'
              ]">
        {{ isAccelerating ? '⚡ 冲刺中...' : '🚀 加速' }}
      </button>

      <div 
        v-once
        ref="joystickContainer" 
        class="pointer-events-auto"
        style="
          position: absolute;
          bottom: 8%;
          right: 8%;
          width: 12%;
          min-width: 80px;
          max-width: 150px;
          aspect-ratio: 1 / 1;
          z-index: 9999;
          touch-action: none;
          border-radius: 50%;
          background: rgba(255, 255, 255, 0.05);
          border: 2px dashed rgba(255, 255, 255, 0.2);
        "
      ></div>

      <!-- 🌟 UI 更新：游戏暂停遮罩面板 -->
      <transition enter-active-class="transition-opacity duration-300" enter-from-class="opacity-0" enter-to-class="opacity-100"
                  leave-active-class="transition-opacity duration-200" leave-from-class="opacity-100" leave-to-class="opacity-0">
        <div v-if="gameState === 'paused'" 
             class="absolute inset-0 bg-black/60 backdrop-blur-md flex flex-col justify-center items-center pointer-events-auto" 
             style="z-index: 99999;">
          <h1 class="text-4xl md:text-5xl font-black text-white mb-10 tracking-[0.2em] drop-shadow-lg">
            游戏已暂停
          </h1>
          <div class="flex gap-6">
            <button @click="resumeGame" 
                    class="px-8 py-3 bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-lg md:text-xl rounded-full shadow-[0_4px_20px_rgba(79,70,229,0.5)] active:scale-95 transition-transform border border-indigo-400/30">
              ▶️ 继续游戏
            </button>
            <button @click="restartGame" 
                    class="px-8 py-3 bg-gray-700 hover:bg-gray-600 text-white font-bold text-lg md:text-xl rounded-full shadow-lg active:scale-95 transition-transform border border-gray-500/30">
              🔄 重新开始
            </button>
          </div>
        </div>
      </transition>

      <!-- 游戏结束面板 -->
      <transition enter-active-class="transition-opacity duration-500" enter-from-class="opacity-0" enter-to-class="opacity-100"
                  leave-active-class="transition-opacity duration-300" leave-from-class="opacity-100" leave-to-class="opacity-0">
        <div v-if="gameState === 'gameover'" 
             class="absolute inset-0 bg-black/70 backdrop-blur-sm flex flex-col justify-center items-center pointer-events-auto" 
             style="z-index: 99999;">
          <h1 class="text-4xl md:text-6xl font-black text-red-500 mb-2 drop-shadow-[0_0_20px_rgba(239,68,68,0.8)] tracking-widest">
            车抛锚了
          </h1>
          <p class="text-gray-300 mb-8 text-lg font-bold">请查修后再上路</p>
          <button @click="restartGame" 
                  class="px-8 py-3 bg-gradient-to-b from-yellow-400 to-yellow-600 hover:from-yellow-300 hover:to-yellow-500 text-black font-black text-xl rounded-full shadow-[0_0_30px_rgba(234,179,8,0.5)] active:scale-95 transition-transform">
            重新开始
          </button>
        </div>
      </transition>
    
    </div>
  </div>
</template>