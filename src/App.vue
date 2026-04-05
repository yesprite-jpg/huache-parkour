<script setup>
import { onMounted, ref, shallowRef } from 'vue';
import { Application, Texture, Assets, TilingSprite } from 'pixi.js';
import { Spine, TextureAtlas, AtlasAttachmentLoader, SkeletonJson } from '@esotericsoftware/spine-pixi-v7';

const canvasContainer = ref(null);

// ==========================================
// 🥇 Phase 1 & 3: 动态速率闭环状态管理
// ==========================================
const baseSpeed = 1.8; // 常态完美抓地速度
const maxSpeed = 25.0; // 极速狂飙速度

// currentSpeed 负责每帧渲染，targetSpeed 负责接受指令
const currentSpeed = ref(baseSpeed); 
const targetSpeed = ref(baseSpeed); 

// 状态锁：防止在加速/降速期间玩家狂点按钮导致定时器和状态机错乱
const isAccelerating = ref(false);

const spineCarInstance = shallowRef(null);

// ==========================================
// 🥉 Phase 3: 核心状态机与物理加速闭环
// ==========================================
const triggerAccelerate = () => {
  // 如果花车没加载好，或者正在加速流程中，直接拦截
  if (!spineCarInstance.value || isAccelerating.value) return;

  // 1. 状态锁定并设定高速目标
  isAccelerating.value = true;
  targetSpeed.value = maxSpeed;

  // 2. 强制打断当前动作并循环播放 jiasu 动画
  spineCarInstance.value.state.setAnimation(0, 'jiasu', true);
  console.log(`⚡ 触发大招！物理极速目标 -> ${maxSpeed}`);

  // 3. 设定加速状态持续时间（这里设定为 3 秒）
  setTimeout(() => {
    // 4. 恢复基础速度目标，触发 Ticker 中的平滑减速
    targetSpeed.value = baseSpeed;
    console.log(`📉 大招结束，进入降速阻尼态！物理极速目标 -> ${baseSpeed}`);

    // 5. 调用 Spine 排队 API 实现丝滑降速动画闭环
    // 第一步：播放 jiasu-xingshi 过渡动画 (loop: false)
    spineCarInstance.value.state.setAnimation(0, 'jiasu-xingshi', false);
    
    // 第二步：排队播放常态 xingshi 动画 (loop: true, delay: 0 表示上一个播完立刻无缝衔接)
    spineCarInstance.value.state.addAnimation(0, 'xingshi', true, 0);

    // 6. 估算过渡动画播放完毕的时间（约 1 秒），解锁按钮
    setTimeout(() => {
      isAccelerating.value = false;
      console.log("✅ 状态机完全重置，可再次触发加速！");
    }, 1000);

  }, 3000); // 3000ms = 加速狂飙持续 3 秒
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
    console.log("🚀 启动：终极原生加载模式 (加持反缓存魔法)...");

    const bgTexture = await Assets.load('/bg.jpg');
    const background = new TilingSprite(bgTexture, 1624, 750);
    app.stage.addChildAt(background, 0); 
    
    // ==========================================
    // 🥉 Phase 3 引擎层：注入 Lerp 数学插值计算阻尼
    // ==========================================
    app.ticker.add((delta) => {
      // 线性插值 (Lerp)：当前速度 += (目标速度 - 当前速度) * 阻尼系数
      // 这里的 0.05 是平滑系数，数值越小回落越平缓，越大则越突兀
      if (Math.abs(targetSpeed.value - currentSpeed.value) > 0.01) {
        currentSpeed.value += (targetSpeed.value - currentSpeed.value) * 0.05 * delta;
      } else {
        // 防止无限逼近带来的极小浮点数运算，强行吸附
        currentSpeed.value = targetSpeed.value;
      }

      // 使用计算后的平滑速度驱动背景滚动
      background.tilePosition.x -= currentSpeed.value * delta;
    });

    console.log("✅ 地平线铺设完毕，带有智能阻尼的物理跑步机已启动！");

    // ==========================================
    // 🔒 核心算法区：防缓存暴力破解 (已锁定，禁止修改)
    // ==========================================
    const t = Date.now(); 

    const fetchFile = async (url, type) => {
      const res = await fetch(`${url}?t=${t}`);
      if (!res.ok || res.headers.get('content-type')?.includes('text/html')) {
        throw new Error(`\n\n🚨 致命错误：找不到物理文件【${url}】！\n👉 请严格检查项目根目录下的 public 文件夹，确认文件是否存在，且没有隐藏扩展名 (如 hc.json.json)。\n\n`);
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
      img.onerror = () => reject(new Error("\n\n🚨 图片 /hc.png 物理加载失败！请确认它真的在 public 文件夹下！\n\n"));
    });

    console.log("✅ 缓存已被打穿，物理文件加载成功，开始强行注入...");

    const pixiTexture = Texture.from(img);

    const fakeSpineTexture = {
      texture: pixiTexture, 
      setFilters: () => {}, 
      setWraps: () => {},   
      dispose: () => {}     
    };

    const textureAtlas = new TextureAtlas(atlasText);
    for (const page of textureAtlas.pages) {
      page.setTexture(fakeSpineTexture);
    }

    const atlasLoader = new AtlasAttachmentLoader(textureAtlas);
    const skeletonParser = new SkeletonJson(atlasLoader);
    const skeletonData = skeletonParser.readSkeletonData(skeletonJsonData);

    const car = new Spine(skeletonData);
    console.log("🎉 花车实体生成！恭喜你打爆了所有底层沙箱和幽灵缓存！", car);

    car.x = 425; 
    car.y = 622; 
    car.scale.set(0.3); 
    
    spineCarInstance.value = car;

    const animName = 'xingshi'; 
    const anim = car.skeleton.data.findAnimation(animName);
    
    if (anim) {
      car.state.setAnimation(0, animName, true);
    } else {
      console.warn(`⚠️ 未找到名为 "${animName}" 的动画`);
    }

    app.stage.addChild(car); 

  } catch (error) {
    console.error(error);
  }
});
</script>

<template>
  <div class="w-screen h-screen flex justify-center items-center bg-black p-4 relative overflow-hidden">
    
    <div ref="canvasContainer" class="w-full max-w-[1624px] aspect-[1624/750] overflow-hidden rounded-lg shadow-2xl relative"></div>

    <button 
      @click="triggerAccelerate"
      :disabled="isAccelerating"
      :class="[
        'absolute bottom-10 left-1/2 -translate-x-1/2 z-50 px-10 py-4 text-xl font-black rounded-full transition-all border-2',
        isAccelerating 
          ? 'bg-gray-600 border-gray-500 text-gray-400 cursor-not-allowed scale-95 opacity-80' 
          : 'bg-gradient-to-r from-orange-500 to-red-600 hover:from-orange-400 hover:to-red-500 text-white shadow-[0_0_20px_rgba(239,68,68,0.6)] active:scale-95 cursor-pointer border-red-300/30'
      ]"
    >
      {{ isAccelerating ? '🚀 狂飙中...' : '🚀 加速大招 (jiasu)' }}
    </button>

    <div 
      class="absolute top-6 right-6 z-[9999] bg-gray-900/90 text-white p-4 rounded-xl shadow-2xl border border-gray-700 flex flex-row items-center gap-3 backdrop-blur-md"
      style="font-family: ui-sans-serif, system-ui, sans-serif;"
    >
      <div class="text-sm font-bold text-gray-300 border-r border-gray-700 pr-3">
        ⚙️ DevTools
      </div>
      <label class="text-sm font-medium whitespace-nowrap text-gray-400">目标车速</label>
      <input type="range" v-model.number="targetSpeed" min="0" max="40" step="0.1" class="w-32 cursor-pointer accent-blue-500" />
      <input type="number" v-model.number="targetSpeed" min="0" max="40" step="0.1" class="w-16 px-2 py-1 bg-black border border-gray-600 rounded text-center text-sm outline-none focus:border-blue-500 transition-all font-mono" />
      <span class="text-xs text-gray-500">px/帧</span>
    </div>

  </div>
</template>