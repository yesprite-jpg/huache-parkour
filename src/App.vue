<script setup>
import { onMounted, ref, shallowRef } from 'vue';
import { Application, Texture, Assets, TilingSprite } from 'pixi.js';
import { Spine, TextureAtlas, AtlasAttachmentLoader, SkeletonJson } from '@esotericsoftware/spine-pixi-v7';

const canvasContainer = ref(null);

// ==========================================
// 🥇 状态管理：物理速度、动画同步与皮肤管理
// ==========================================
const baseSpeed = 1.8; 
const maxSpeed = 25.0; 
const currentSpeed = ref(baseSpeed); 
const targetSpeed = ref(baseSpeed); 
const isAccelerating = ref(false);
const spineCarInstance = shallowRef(null);

// 皮肤状态管理
const currentSkin = ref('dache'); // 默认初始皮肤为大车

// ==========================================
// 👕 换肤交互逻辑
// ==========================================
const toggleSkin = () => {
  if (!spineCarInstance.value) return;
  
  // 切换状态
  currentSkin.value = currentSkin.value === 'dache' ? 'xiaoche' : 'dache';
  
  // 调用 Spine 官方 API 应用新皮肤
  spineCarInstance.value.skeleton.setSkinByName(currentSkin.value);
  
  // 必须调用：重置所有插槽到 Setup Pose，防止不同皮肤的部件相互残留穿模
  spineCarInstance.value.skeleton.setSlotsToSetupPose();
  
  console.log(`👗 皮肤已成功切换为: ${currentSkin.value}`);
};

// ==========================================
// 🥉 Phase 3.2: 动画主导物理起停
// ==========================================
const triggerAccelerate = () => {
  if (!spineCarInstance.value || isAccelerating.value) return;

  isAccelerating.value = true;
  
  spineCarInstance.value.state.setAnimation(0, 'xingshi-jiasu', false);
  spineCarInstance.value.state.addAnimation(0, 'jiasu', true, 0);

  console.log("🎬 [xingshi-jiasu] 蓄力开始，等待 Spine 引擎发射 burst 信号...");

  setTimeout(() => {
    console.log("🎬 大招时限结束，播放 [jiasu-xingshi]，等待 Spine 引擎发射 burst2 刹车信号...");
    
    spineCarInstance.value.state.setAnimation(0, 'jiasu-xingshi', false);
    spineCarInstance.value.state.addAnimation(0, 'xingshi', true, 0);

    setTimeout(() => {
      isAccelerating.value = false;
      console.log("✅ 状态机重置完毕，可再次触发！");
    }, 3000); 
  }, 4000);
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
  canvasContainer.value.appendChild(app.view);

  try {
    const bgTexture = await Assets.load('/bg.jpg');
    const background = new TilingSprite(bgTexture, 1624, 750);
    app.stage.addChildAt(background, 0); 
    
    app.ticker.add((delta) => {
      const lerpFactor = targetSpeed.value > currentSpeed.value ? 0.08 : 0.04;
      if (Math.abs(targetSpeed.value - currentSpeed.value) > 0.01) {
        currentSpeed.value += (targetSpeed.value - currentSpeed.value) * lerpFactor * delta;
      } else {
        currentSpeed.value = targetSpeed.value;
      }
      background.tilePosition.x -= currentSpeed.value * delta;
    });

    // ==========================================
    // 🔒 核心加载算法 (已严格锁定)
    // ==========================================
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
    
    // 初始化时强制设置一次默认皮肤，保障视觉一致性
    car.skeleton.setSkinByName(currentSkin.value);
    car.skeleton.setSlotsToSetupPose();

    spineCarInstance.value = car;

    // ==========================================
    // 💎 双重信号监听器
    // ==========================================
    car.state.addListener({
      event: (entry, event) => {
        if (event.data.name === 'burst') {
          console.log("🔥 [起步指令] 捕获 burst 信号！执行物理弹射...");
          currentSpeed.value = 10.0; 
          targetSpeed.value = maxSpeed; 
        } 
        else if (event.data.name === 'burst2') {
          console.log("🛑 [刹车指令] 捕获 burst2 信号！执行平滑阻尼降速...");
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
});
</script>

<template>
  <div class="w-screen h-screen flex justify-center items-center bg-black p-4 relative overflow-hidden">
    <div ref="canvasContainer" class="w-full max-w-[1624px] aspect-[1624/750] overflow-hidden rounded-lg shadow-2xl relative border border-gray-800"></div>

    <button 
      @click="triggerAccelerate"
      :disabled="isAccelerating"
      :class="[
        'absolute bottom-10 left-1/2 -translate-x-1/2 z-50 px-10 py-4 text-xl font-black rounded-full transition-all border-2 outline-none',
        isAccelerating 
          ? 'bg-gray-700 border-gray-600 text-gray-500 cursor-not-allowed opacity-80' 
          : 'bg-gradient-to-r from-orange-500 to-red-600 hover:from-orange-400 hover:to-red-500 text-white shadow-[0_0_30px_rgba(239,68,68,0.4)] active:scale-95 cursor-pointer border-red-300/30'
      ]"
    >
      {{ isAccelerating ? '⚡ 正在冲刺...' : '🚀 释放大招' }}
    </button>

    <div class="absolute top-6 right-6 z-[9999] bg-gray-900/90 text-white p-4 rounded-xl shadow-2xl border border-gray-700 flex flex-row items-center gap-3 backdrop-blur-md" style="font-family: monospace;">
      <div class="text-sm font-bold text-gray-400 border-r border-gray-700 pr-3">DEBUG</div>
      <label class="text-xs uppercase tracking-tighter text-gray-500">Target Speed</label>
      <input type="number" v-model.number="targetSpeed" step="0.1" class="w-16 bg-black border border-gray-600 rounded text-center text-sm text-blue-400 outline-none" disabled title="已由 Spine Event 接管" />
      <span class="text-[10px] text-gray-600">PX/F</span>

      <div class="border-l border-gray-700 pl-3 ml-1 flex items-center">
        <button 
          @click="toggleSkin" 
          class="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-500 active:bg-indigo-700 rounded text-xs font-bold transition-all shadow-[0_0_10px_rgba(79,70,229,0.4)] tracking-wide"
        >
          👗 换车: {{ currentSkin === 'dache' ? '大车' : '小车' }}
        </button>
      </div>
    </div>
  </div>
</template>