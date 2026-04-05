<script setup>
import { onMounted, ref, shallowRef } from 'vue';
import { Application, Texture, Assets, TilingSprite } from 'pixi.js';
import { Spine, TextureAtlas, AtlasAttachmentLoader, SkeletonJson } from '@esotericsoftware/spine-pixi-v7';

const canvasContainer = ref(null);

// ==========================================
// 🥇 Phase 1: 物理与视觉同步全局响应式变量
// ==========================================
// 已根据您的最新测试截图更新为 1.8
const currentSpeed = ref(1.8); 

// ==========================================
// 🥈 Phase 2: 声明花车实例引用，打通 UI 与底层的通讯
// ==========================================
// 使用 shallowRef 避免 Vue 的深度 Proxy 代理破坏 Spine 复杂的内部属性
const spineCarInstance = shallowRef(null);

// UI 按钮触发的动作函数
const triggerAccelerate = () => {
  if (spineCarInstance.value) {
    // 调用 Spine 原生 API，强制打断当前动作并循环播放 jiasu
    spineCarInstance.value.state.setAnimation(0, 'jiasu', true);
    console.log("⚡ 测试指令下达：强制切入 [jiasu] 状态！");
  } else {
    console.warn("⚠️ 花车尚未加载完毕！");
  }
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

    // ==========================================
    // 🥇 加载国风背景图，并注入 Ticker 引擎让世界跑起来
    // ==========================================
    console.log("🖼️ 正在铺设底层画卷 (bg.jpg)...");
    const bgTexture = await Assets.load('/bg.jpg');
    const background = new TilingSprite(bgTexture, 1624, 750);
    app.stage.addChildAt(background, 0); 
    
    // 注入帧循环：利用 delta 保证不同刷新率屏幕下的速度一致性
    app.ticker.add((delta) => {
      background.tilePosition.x -= currentSpeed.value * delta;
    });
    console.log("✅ 地平线铺设完毕，物理跑步机已启动！");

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

    // ==========================================
    // 物理坐标锁定、尺寸降维与暴露引用
    // ==========================================
    car.x = 425; 
    car.y = 622; 
    car.scale.set(0.3); 
    
    // 🥈 Phase 2: 将实例挂载到外部响应式变量上，供给 UI 调用
    spineCarInstance.value = car;

    const animName = 'xingshi'; 
    const anim = car.skeleton.data.findAnimation(animName);
    
    if (anim) {
      car.state.setAnimation(0, animName, true);
      console.log(`▶️ 动画 [${animName}] 播放成功！花车跑起来了！`);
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
      class="absolute bottom-10 left-1/2 -translate-x-1/2 z-50 px-10 py-4 bg-gradient-to-r from-orange-500 to-red-600 hover:from-orange-400 hover:to-red-500 text-white text-xl font-black rounded-full shadow-[0_0_20px_rgba(239,68,68,0.6)] active:scale-95 transition-all cursor-pointer border-2 border-red-300/30"
    >
      🚀 加速测试 (jiasu)
    </button>

    <div 
      class="absolute top-6 right-6 z-[9999] bg-gray-900/90 text-white p-4 rounded-xl shadow-2xl border border-gray-700 flex flex-row items-center gap-3 backdrop-blur-md"
      style="font-family: ui-sans-serif, system-ui, sans-serif;"
    >
      <div class="text-sm font-bold text-gray-300 border-r border-gray-700 pr-3">
        ⚙️ DevTools
      </div>
      <label class="text-sm font-medium whitespace-nowrap text-gray-400">车速匹配</label>
      <input type="range" v-model.number="currentSpeed" min="0" max="25" step="0.1" class="w-32 cursor-pointer accent-blue-500" />
      <input type="number" v-model.number="currentSpeed" min="0" max="25" step="0.1" class="w-16 px-2 py-1 bg-black border border-gray-600 rounded text-center text-sm outline-none focus:border-blue-500 transition-all font-mono" />
      <span class="text-xs text-gray-500">px/帧</span>
    </div>

  </div>
</template>