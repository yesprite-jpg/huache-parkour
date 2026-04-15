<template>
  <div class="w-screen h-screen bg-gray-900 flex flex-col items-center justify-center p-10 text-white">
    <h2 class="mb-4 text-xl font-bold">方案 B：原生 Pointer 绝对映射沙盒测试</h2>
    
    <div class="relative bg-black border-2 border-gray-700 overflow-hidden" 
         style="width: 812px; height: 375px;">
      
      <div class="absolute w-full bg-gray-800/30" 
           :style="{ top: '263px', height: '87px' }">
        <span class="text-[10px] text-gray-500 ml-2">街道移动区域 (MIN_Y ~ MAX_Y)</span>
      </div>

      <div class="absolute left-20 w-12 h-8 bg-yellow-500 rounded flex items-center justify-center text-[10px] font-bold text-black"
           :style="{ top: `${currentCarY / 2}px` }">
        花车
      </div>

      <div 
        ref="trackRef"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerUp"
        @pointercancel="onPointerUp"
        class="absolute right-10 top-10 w-12 h-64 bg-amber-900/40 border border-amber-900/60 rounded-full touch-none flex justify-center cursor-pointer"
      >
        <div class="absolute w-10 h-6 bg-amber-600 rounded-md shadow-lg pointer-events-none"
             :style="{ top: `${knobTop}px` }">
        </div>
        <span class="absolute -bottom-6 text-[10px] whitespace-nowrap">绝对位置操作杆</span>
      </div>
    </div>

    <div class="mt-8 grid grid-cols-2 gap-8 text-sm bg-gray-800 p-4 rounded-lg">
      <div>
        <p>滑块比例 (0~1): <span class="text-cyan-400 font-mono">{{ sliderRatio.toFixed(3) }}</span></p>
        <p>逻辑坐标 Y: <span class="text-yellow-400 font-mono">{{ Math.round(currentCarY) }}</span></p>
      </div>
      <div class="text-gray-400">
        <p>• 点击并拖拽右侧木纹区域</p>
        <p>• 松手后，花车和滑块均应【悬停】</p>
      </div>
    </div>

    <button @click="$emit('close')" class="mt-8 px-6 py-2 bg-red-600 rounded-full text-white font-bold hover:bg-red-500">
      返回主游戏
    </button>
  </div>
</template>

<script setup>
import { ref } from 'vue';

// 核心参数设定 (严格对照主程序文档)
const MIN_Y = 526;
const MAX_Y = 700;
const TRACK_HEIGHT = 256; // 沙盒中模拟轨道的高度 (单位 px)
const KNOB_HEIGHT = 24;  // 滑块自身高度

const trackRef = ref(null);
const sliderRatio = ref(0.5); // 0 为顶端，1 为底端
const currentCarY = ref(613); // 初始中间位置
const knobTop = ref(116);    // 滑块在容器内的像素 top

let isDragging = false;

// 核心映射函数
const updatePosition = (clientY) => {
  if (!trackRef.value) return;
  const rect = trackRef.value.getBoundingClientRect();
  
  // 1. 获取点击位置相对于轨道顶部的像素偏移 (Clamp 限制在轨道内)
  let offsetY = clientY - rect.top;
  offsetY = Math.max(0, Math.min(rect.height, offsetY));
  
  // 2. 更新滑块视觉位置 (让滑块中心对准手指)
  knobTop.value = offsetY - (KNOB_HEIGHT / 2);
  // 限制滑块视觉不超出轨道
  knobTop.value = Math.max(0, Math.min(rect.height - KNOB_HEIGHT, knobTop.value));

  // 3. 计算 0~1 的绝对比例
  sliderRatio.value = offsetY / rect.height;

  // 4. 将比例映射到花车逻辑坐标 (线性插值公式)
  // 公式：CarY = MIN_Y + (比例 * (MAX_Y - MIN_Y))
  currentCarY.value = MIN_Y + (sliderRatio.value * (MAX_Y - MIN_Y));
};

const onPointerDown = (e) => {
  isDragging = true;
  e.target.setPointerCapture(e.pointerId); // 锁定触控
  updatePosition(e.clientY);
};

const onPointerMove = (e) => {
  if (!isDragging) return;
  updatePosition(e.clientY);
};

const onPointerUp = (e) => {
  isDragging = false;
  e.target.releasePointerCapture(e.pointerId);
  console.log("操作结束：位置已悬停");
};
</script>

<style scoped>
/* 针对触控设备的优化，防止滚动干扰 */
.touch-none {
  touch-action: none;
}
</style>