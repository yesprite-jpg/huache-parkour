<script setup>
import { onMounted, onUnmounted, ref, shallowRef, nextTick } from 'vue';
import { Application, Texture, Assets, TilingSprite, Graphics, Container } from 'pixi.js';
import { Spine, TextureAtlas, AtlasAttachmentLoader, SkeletonJson } from '@esotericsoftware/spine-pixi-v7';
import nipplejs from 'nipplejs';

const canvasContainer = ref(null);
const joystickContainer = ref(null);
let joystickManager = null;

// ==========================================
// 📊 调试面板状态
// ==========================================
const debugInfo = ref({
  joystickInit: '⏳ 等待环境就绪...',
  velocityY: '0.000',
  carY: 0,
  activeEntities: 0, 
  nextSpawnIn: 0 
});

// ==========================================
// 🥇 状态管理
// ==========================================
const baseSpeed = 1.8; 
const maxSpeed = 25.0; 
const currentSpeed = ref(baseSpeed); 
const targetSpeed = ref(baseSpeed); 
const isAccelerating = ref(false);
const spineCarInstance = shallowRef(null);
const currentSkin = ref('dache'); 

const MIN_Y = 522; 
const MAX_Y = 700; 
const MOVE_MULTIPLIER = 12.0; 

let joystickVelocityY = 0; 
let frameCount = 0;

const toggleSkin = () => {
  if (!spineCarInstance.value) return;
  currentSkin.value = currentSkin.value === 'dache' ? 'xiaoche' : 'dache';
  spineCarInstance.value.skeleton.setSkinByName(currentSkin.value);
  spineCarInstance.value.skeleton.setSlotsToSetupPose();
};

const triggerAccelerate = () => {
  if (!spineCarInstance.value || isAccelerating.value) return;
  isAccelerating.value = true;
  spineCarInstance.value.state.setAnimation(0, 'xingshi-jiasu', false);
  spineCarInstance.value.state.addAnimation(0, 'jiasu', true, 0);

  setTimeout(() => {
    spineCarInstance.value.state.setAnimation(0, 'jiasu-xingshi', false);
    spineCarInstance.value.state.addAnimation(0, 'xingshi', true, 0);
    setTimeout(() => {
      isAccelerating.value = false;
    }, 3000); 
  }, 4000);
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

    // ==========================================
    // 🧱 P0 核心系统：阵列生成器与对象池
    // ==========================================
    // 🌟 修改点 1：对象池增加 'prop' (道具) 类型
    const objectPool = { coin: [], obstacle: [], prop: [] };
    const activeEntities = []; 

    // 🌟 修改点 2：极其宽松、高爽感的阵列设计
    const PATTERNS = [
      {
        // 阵列 1：图 2 同款爽感大抛物线（完美引导跳跃）
        width: 600, 
        items: [
          { type: 'coin', dx: 0, dy: 0 },
          { type: 'coin', dx: 100, dy: -80 },
          { type: 'obstacle', dx: 200, dy: 100 }, // 底部设置门槛的红块
          { type: 'prop', dx: 200, dy: -150 },    // 弧线最高点放绿色道具
          { type: 'coin', dx: 300, dy: -80 },
          { type: 'coin', dx: 400, dy: 0 }
        ]
      },
      {
        // 阵列 2：大开大合的错位走廊（替代之前的死亡之墙）
        width: 500, 
        items: [
          { type: 'obstacle', dx: 0, dy: -120 },   // 上方红块
          { type: 'coin', dx: 150, dy: 0 },        // 中间给两个引导金币
          { type: 'coin', dx: 250, dy: 0 },
          { type: 'obstacle', dx: 400, dy: 120 }   // 极远处下方红块，留足躲避空间
        ]
      },
      {
        // 阵列 3：纯奖励直线（释放压力）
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

    // 🏭 对象工厂
    const spawnEntity = (type, x, y) => {
      let obj = objectPool[type].pop();
      if (!obj) {
        obj = new Graphics();
        if (type === 'coin') {
          obj.beginFill(0xFFD700).drawRect(-30, -30, 60, 60).endFill(); // 黄块 (金币)
        } else if (type === 'obstacle') {
          obj.beginFill(0xFF3333).drawRect(-40, -40, 80, 80).endFill(); // 红块 (障碍)
        } else if (type === 'prop') {
          // 🌟 修改点 3：画一个绿块代表可以吃的大道具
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
      frameCount++; 
      
      const lerpFactor = targetSpeed.value > currentSpeed.value ? 0.08 : 0.04;
      if (Math.abs(targetSpeed.value - currentSpeed.value) > 0.01) {
        currentSpeed.value += (targetSpeed.value - currentSpeed.value) * lerpFactor * delta;
      } else {
        currentSpeed.value = targetSpeed.value;
      }
      
      background.tilePosition.x -= currentSpeed.value * delta;

      if (spineCarInstance.value && joystickVelocityY !== 0) {
        let nextY = spineCarInstance.value.y - (joystickVelocityY * MOVE_MULTIPLIER * delta);
        spineCarInstance.value.y = Math.max(MIN_Y, Math.min(MAX_Y, nextY));
      }

      // 阵列生成逻辑
      patternTimer += delta;
      if (patternTimer >= dynamicSpawnInterval) {
        patternTimer = 0; 
        
        const randomPattern = PATTERNS[Math.floor(Math.random() * PATTERNS.length)];
        const startX = 1700; 
        const baseY = Math.random() * 40 + 600; // 稍微降低整体生成基准线，让车更容易向上滑

        randomPattern.items.forEach(item => {
          spawnEntity(item.type, startX + item.dx, baseY + item.dy);
        });

        const totalDistanceNeeded = randomPattern.width + 250; 
        const safeSpeed = Math.max(0.1, currentSpeed.value); 
        dynamicSpawnInterval = totalDistanceNeeded / safeSpeed;
      }

      // 回收逻辑
      for (let i = activeEntities.length - 1; i >= 0; i--) {
        const entity = activeEntities[i];
        entity.view.x -= currentSpeed.value * delta;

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
          <span class="text-gray-500">摇杆:</span>
          <span :class="debugInfo.joystickInit.includes('✅') ? 'text-green-400' : 'text-yellow-400'">
            {{ debugInfo.joystickInit }}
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
        <div class="flex justify-between">
          <span class="text-gray-500">下拨阵列倒数:</span>
          <span class="text-green-300 font-bold">{{ debugInfo.nextSpawnIn }} 帧</span>
        </div>
      </div>

      <div class="flex items-center" style="position: absolute; top: 6%; right: 6%; z-index: 50;">
        <button @click="toggleSkin" 
                class="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 rounded-lg text-xs md:text-sm font-bold transition-all shadow-[0_0_10px_rgba(79,70,229,0.4)] tracking-wide pointer-events-auto">
          👗 {{ currentSkin === 'dache' ? '大车' : '小车' }}
        </button>
      </div>

      <button @click="triggerAccelerate"
              :disabled="isAccelerating"
              style="position: absolute; bottom: 10%; left: 8%; z-index: 50;"
              :class="[
                'px-6 py-3 md:px-10 md:py-4 text-sm md:text-xl font-black rounded-full transition-all border-2 outline-none pointer-events-auto',
                isAccelerating 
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
    
    </div>
  </div>
</template>