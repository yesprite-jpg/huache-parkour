<script setup>
import { onMounted, ref } from 'vue';
// 🚨 新增引入 Assets (加载器) 和 TilingSprite (平铺精灵，专为跑酷滚动设计)
import { Application, Texture, Assets, TilingSprite } from 'pixi.js';
import { Spine, TextureAtlas, AtlasAttachmentLoader, SkeletonJson } from '@esotericsoftware/spine-pixi-v7';

const canvasContainer = ref(null);

onMounted(async () => {
  const app = new Application({
    width: 1624,
    height: 750,
    backgroundColor: 0x222222,
    resolution: window.devicePixelRatio || 1,
    autoDensity: true,
  });
  
  // 强制 Canvas 元素宽高 100% 撑满父级容器，配合外层 CSS 实现等比缩放
  app.view.style.width = '100%';
  app.view.style.height = '100%';
  canvasContainer.value.appendChild(app.view);

  try {
    console.log("🚀 启动：终极原生加载模式 (加持反缓存魔法)...");

    // ==========================================
    // 🥇 P1/P3 优先级：加载国风背景图，建立地平线物理参考系
    // ==========================================
    console.log("🖼️ 正在铺设底层画卷 (bg.jpg)...");
    const bgTexture = await Assets.load('/bg.jpg');
    // 使用 TilingSprite 以便日后一行代码实现向左无限滚动
    const background = new TilingSprite(bgTexture, 1624, 750);
    app.stage.addChildAt(background, 0); // 强制塞入第 0 层（最底层）
    console.log("✅ 地平线与画卷建立完毕！");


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
    // 🥈 P2 优先级：坐标锁定与尺度微调
    // ==========================================
    // 强制锁定规范产出的绝对坐标
    car.x = 425; 
    car.y = 622; 
    
    // 🚨 解除封印：按 30% 比例缩放 Spine 原始图集，使其完美贴合 407x193 的视觉包围盒
    car.scale.set(0.3); 

    const animName = 'xingshi'; 
    const anim = car.skeleton.data.findAnimation(animName);
    
    if (anim) {
      car.state.setAnimation(0, animName, true);
      console.log(`▶️ 动画 [${animName}] 播放成功！花车跑起来了！`);
    } else {
      console.warn(`⚠️ 未找到名为 "${animName}" 的动画`);
    }

    app.stage.addChild(car); // 花车添加至舞台（默认在背景层之上）

  } catch (error) {
    console.error(error);
  }
});
</script>

<template>
  <div class="w-screen h-screen flex justify-center items-center bg-black p-4">
    <div ref="canvasContainer" class="w-full max-w-[1624px] aspect-[1624/750] overflow-hidden rounded-lg shadow-2xl relative"></div>
  </div>
</template>