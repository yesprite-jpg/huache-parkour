<script setup>
import { onMounted, ref } from 'vue';
import { Application, Texture } from 'pixi.js';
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
  canvasContainer.value.appendChild(app.view);

  try {
    console.log("🚀 启动：终极原生加载模式 (加持反缓存魔法)...");

    // 🚨 核心破解：每次刷新生成一个绝对不重复的时间戳
    const t = Date.now(); 

    // 专属下载器：带有严格的 404 与 HTML 误判拦截，并强行打穿缓存
    const fetchFile = async (url, type) => {
      // 在 URL 后面贴上时间戳，骗过浏览器缓存
      const res = await fetch(`${url}?t=${t}`);
      
      // 如果状态码不是 200，或者本该是 JSON 却返回了 HTML (Vite 的 404 兜底页面)
      if (!res.ok || res.headers.get('content-type')?.includes('text/html')) {
        throw new Error(`\n\n🚨 致命错误：找不到物理文件【${url}】！\n👉 请严格检查项目根目录下的 public 文件夹，确认文件是否存在，且没有隐藏扩展名 (如 hc.json.json)。\n\n`);
      }
      return type === 'json' ? res.json() : res.text();
    };

    // 1. 获取文本数据（附带时间戳防缓存）
    const [atlasText, skeletonJsonData] = await Promise.all([
      fetchFile('/hc.atlas', 'text'),
      fetchFile('/hc.json', 'json')
    ]);

    // 2. 用纯前端最原始的 Image 对象硬扒图片
    const img = new Image();
    // 🚨 图片也加上时间戳，防止加载旧的失败缓存
    img.src = `/hc.png?t=${t}`; 
    
    // 强制等待图片下载完成
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error("\n\n🚨 图片 /hc.png 物理加载失败！请确认它真的在 public 文件夹下！\n\n"));
    });

    console.log("✅ 缓存已被打穿，物理文件加载成功，开始强行注入...");

    // 3. 图片下载好后，直接塞给 Pixi 变成可用贴图
    const pixiTexture = Texture.from(img);

    // 4. 鸭子类型伪装（绕过官方解析器死穴）
    const fakeSpineTexture = {
      texture: pixiTexture, 
      setFilters: () => {}, 
      setWraps: () => {},   
      dispose: () => {}     
    };

    // 5. 组装图集数据
    const textureAtlas = new TextureAtlas(atlasText);
    for (const page of textureAtlas.pages) {
      page.setTexture(fakeSpineTexture);
    }

    const atlasLoader = new AtlasAttachmentLoader(textureAtlas);
    const skeletonParser = new SkeletonJson(atlasLoader);
    const skeletonData = skeletonParser.readSkeletonData(skeletonJsonData);

    // 6. 见证奇迹的时刻
    const car = new Spine(skeletonData);
    console.log("🎉 花车实体生成！恭喜你打爆了所有底层沙箱和幽灵缓存！", car);

    // 7. 物理坐标系对齐 (剥离祥云干扰后的视觉重心)
    car.x = 425; 
    car.y = 622; 
    
    // 8. 修复后的安全播放动画逻辑 (使用真实的动画名称)
    const animName = 'xingshi'; // 使用 Spine 文件中真实的动画名称
    const anim = car.skeleton.data.findAnimation(animName);
    
    if (anim) {
      // 参数解释：(轨道编号, 动画名称, 是否循环播放)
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
  <div class="w-screen h-screen flex justify-center items-center bg-black">
    <div ref="canvasContainer" class="overflow-hidden rounded-lg shadow-2xl"></div>
  </div>
</template>