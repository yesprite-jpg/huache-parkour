<script setup>
import { onMounted, onUnmounted, ref, shallowRef, nextTick } from 'vue';
import { Application, Texture, Assets, TilingSprite } from 'pixi.js';
import { Spine, TextureAtlas, AtlasAttachmentLoader, SkeletonJson } from '@esotericsoftware/spine-pixi-v7';
import nipplejs from 'nipplejs';

const canvasContainer = ref(null);
const joystickContainer = ref(null);
let joystickManager = null;

// ==========================================
// 📊 调试面板状态（受 Ticker 节流保护，不拖垮性能）
// ==========================================
const debugInfo = ref({
  joystickInit: '⏳ 等待环境就绪...',
  velocityY: '0.000',
  carY: 0
});

// ==========================================
// 🥇 状态管理：物理速度、动画同步与皮肤管理
// ==========================================
const baseSpeed = 1.8; 
const maxSpeed = 25.0; 
const currentSpeed = ref(baseSpeed); 
const targetSpeed = ref(baseSpeed); 
const isAccelerating = ref(false);
const spineCarInstance = shallowRef(null);
const currentSkin = ref('dache'); 

// ==========================================
// 🕹️ 交互管理：摇杆状态与物理边界
// ==========================================
const MIN_Y = 522; 
const MAX_Y = 700; 
const MOVE_MULTIPLIER = 12.0; 

// 【底层生命线】：专供 PixiJS 高速读取的普通变量，绝不惊动 Vue 响应式
let joystickVelocityY = 0; 
// 专用于节流的帧计数器
let frameCount = 0;

// ==========================================
// 👕 换肤交互逻辑
// ==========================================
const toggleSkin = () => {
  if (!spineCarInstance.value) return;
  currentSkin.value = currentSkin.value === 'dache' ? 'xiaoche' : 'dache';
  spineCarInstance.value.skeleton.setSkinByName(currentSkin.value);
  spineCarInstance.value.skeleton.setSlotsToSetupPose();
  console.log(`👗 皮肤已成功切换为: ${currentSkin.value}`);
};

// ==========================================
// 🥉 动画主导物理起停
// ==========================================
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
  // 🎮 1. Pixi 引擎与核心加载算法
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
    
    app.ticker.add((delta) => {
      frameCount++; // 帧计数累加
      
      const lerpFactor = targetSpeed.value > currentSpeed.value ? 0.08 : 0.04;
      if (Math.abs(targetSpeed.value - currentSpeed.value) > 0.01) {
        currentSpeed.value += (targetSpeed.value - currentSpeed.value) * lerpFactor * delta;
      } else {
        currentSpeed.value = targetSpeed.value;
      }
      background.tilePosition.x -= currentSpeed.value * delta;

      // 🏎️ Y 轴驱动逻辑
      if (spineCarInstance.value) {
        if (joystickVelocityY !== 0) {
          // ⚠️ 如果您在实机测试时发现“推上车向下，推下车向上”（方向反了）
          // 请将下面这行代码里的减号 (-) 改成加号 (+) 即可！
          let nextY = spineCarInstance.value.y - (joystickVelocityY * MOVE_MULTIPLIER * delta);
          spineCarInstance.value.y = Math.max(MIN_Y, Math.min(MAX_Y, nextY));
        }

        // 帧率节流渲染 UI：每 10 帧（约 166ms）才向 Vue 同步一次数据
        if (frameCount % 10 === 0) {
          debugInfo.value.velocityY = joystickVelocityY.toFixed(3);
          debugInfo.value.carY = spineCarInstance.value.y;
        }
      }
    });

    // ----- 以下为 Spine 加载算法 (严密锁定未触碰) -----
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

  } catch (error) {
    console.error(error);
  }

  // ==========================================
  // 🕹️ 2. 虚拟摇杆初始化（纯数学排雷版）
  // ==========================================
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

    // 🌟 【核心修复区】：获取底层实例，实行降维打击
    const joystickInstance = joystickManager[0] || joystickManager;

    joystickInstance.on('move', (evt, data) => {
      // 🛡️ 终极安全提取：解决版本参数偏移 Bug！
      // 只要数据在 data，或者藏在 evt.data 里，甚至就在 evt 里，都能无死角抓取
      const payload = data || evt.data || evt;

      // 可以注释掉，这只是为了给你确认数据用的
      // console.log('🕹️ 数据探针 - payload:', payload);

      // 📐 纯数学提取逻辑
      if (payload?.angle?.radian !== undefined && payload?.force !== undefined) {
        
        // 核心手术：利用三角函数硬算出 Y 轴推力
        const yVal = Math.sin(payload.angle.radian) * payload.force;
        
        // 再次严谨校验：确保算出的是合法数字
        if (typeof yVal === 'number' && !isNaN(yVal)) {
          // 钳制后静默赋值，绝不触碰 Vue 的响应式状态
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
          <span class="text-gray-500">花车(Y):</span>
          <span class="text-orange-400">{{ Math.round(debugInfo.carY) }}</span>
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