<div align="center">

# Gargantua — 公式黑洞（Singularity of Equations）

**基于 WebGL / Three.js 构建的交互式 3D 黑洞视觉体验：实时史瓦西引力透镜光线追踪、50 条多方向动态 3D 竖直公式飘带、丝绸触碰交互涟漪与近距离时空粉碎特效。**

[English](./README.md) | **简体中文**

[![在线体验](https://img.shields.io/badge/在线体验-blackhole.jhw233.online-f0cd8a?style=for-the-badge)](https://blackhole.jhw233.online/)
[![Three.js](https://img.shields.io/badge/Three.js-WebGL2-111111?style=for-the-badge&logo=threedotjs)](https://threejs.org/)
[![Vite](https://img.shields.io/badge/Vite-6.x-646cff?style=for-the-badge&logo=vite&logoColor=white)](https://vitejs.dev/)

</div>

---

## 在线预览

直接点击下方链接在浏览器中体验（支持桌面端与移动端触控）：

👉 **https://blackhole.jhw233.online/**

---

## 核心特性

- **实时史瓦西引力透镜光线追踪核心**
  - 在自定义 GLSL 片元着色器中实时积分广义相对论史瓦西零测地线方程（$\frac{d^2\mathbf{r}}{d\lambda^2} = -\frac{3}{2} R_s h^2 \frac{\mathbf{r}}{|\mathbf{r}|^5}$），呈现纯黑事件视界阴影、锐利炽白光子环、相对论多普勒增亮以及向上/向下弯曲的引力透镜拱弧。
- **程序化 LaTeX 风格公式排版引擎**
  - 零外部依赖的高清 Canvas 2D 公式渲染器，内置 42 个经典物理、数学与化学公式（爱因斯坦场方程、斯托克斯定理、薛定谔方程、麦克斯韦方程组、波动方程、吉布斯自由能、贝叶斯定理、欧拉恒等式等），完整支持分数横线、大型积分/求和符号、根号、希腊字母与上下标，自动生成 4K 各向异性过滤纹理。
- **50 条全 3D 多方向动态竖直公式飘带**
  - **2 条巨幅长轨迹主飘带**：定制 4K 高信息密度专属卷轴（含科学标尺刻度、幽灵公式水印、14 行微轨理化公式与超大号主标题公式），长达 1.6+ 圈扫掠全屏并坠入黑洞。
  - **48 条中型与纤细高速辅助飘带**：按黄金角非对称分布在全 3D 球面各倾角方向，融合顺/逆时针混合自转、3D 陀螺进动与章动摆动、GPU 实时丝绸波动变形，并搭配 380 个全向螺旋吸入的 3D 漂浮公式粒子。
- **丝滑触碰与点击交互反馈**
  - 光标悬停或划过任意飘带时，飘带像丝绸般物理拨开并产生滑行波纹、局部公式炽金点亮、整条飘带产生共鸣高亮与流速加快。
  - 单击任意飘带可触发以 3D 落点为中心的**金色能量冲击波涟漪**，层层拨动周围飘带与漂浮公式。
- **近距离时空粉碎感（Tidal Shatter）**
  - 滚轮或双指拉近视角逼近事件视界时，画面渐进碎裂为径向拉伸的多边形 Voronoi 晶体碎片，伴随碎片撕裂位移、引力棱镜色散、炽金裂纹、3D 公式条带粉碎、相对论视野拉宽（FOV）与高频潮汐震颤。

---

## 交互说明

| 操作方式 | 视觉与交互效果 |
| --- | --- |
| **鼠标悬停 / 划过飘带** | 3D 丝绸物理拨动、局部炽金点亮、整条飘带共鸣加速 |
| **单击 / 轻点飘带** | 以点击处为震源释放扩散的 3D 金色冲击波涟漪 |
| **拖拽空白区域** | 360° 自由轨道旋转视角 |
| **按住黑洞核心 / 右键 / Shift+拖拽** | 实时拖拽黑洞位移并带动引力透镜变形，松手弹性回弹 |
| **滚轮 / 双指缩放** | 靠近黑洞触发渐进式时空粉碎特效（右下角显示 `TIDAL SHEAR`） |
| **`( EDGE VIEW )` / `( TOP VIEW )` 或快捷键 `1` / `2`** | 平滑切换经典侧视 Gargantua 视角与顶部俯视漩涡视角 |
| **`( CONTROLS )`** | 展开参数面板，实时调节轨道速度、引力透镜强度、光子泛光与粉碎强度 |
| **快捷键 `Space` / `R`** | 暂停或继续动画 / 一键重置视角与全部参数 |

---

## 本地快速启动

### Windows 一键启动
直接双击项目根目录的 [`start.bat`](./start.bat)，脚本会自动检测 Node.js、按需安装依赖、启动 Vite 本地服务并自动打开浏览器。

### 命令行启动
```bash
git clone https://github.com/jhw66/equation-black-hole.git
cd equation-black-hole
npm install
npm run dev
```

启动后在浏览器访问 `http://127.0.0.1:5173/`。

### 生产环境构建
```bash
npm run build
npm run preview
```

---

## 项目结构

```text
├── index.html                      # 极简 HUD 与全屏画布入口
├── start.bat                       # Windows 一键启动脚本
├── vite.config.js                  # Vite 构建配置
└── src/
    ├── main.js                     # Three.js 场景、后处理管线、相机与射线交互
    ├── equations/
    │   ├── mathRenderer.js         # 程序化 LaTeX 风格 AST 公式排版引擎（42 个公式）
    │   └── textures.js             # 4K 主卷轴、密集条带、内盘与精灵图集纹理生成
    ├── shaders/
    │   ├── blackHoleShader.js      # 全屏史瓦西零测地线光线追踪着色器
    │   └── shatterPass.js          # 近距离 Voronoi 晶体时空粉碎后处理通道
    ├── scene/
    │   ├── equationDisk.js         # 50 条多方向动态竖直飘带 + 380 个吸入公式粒子
    │   └── starfield.js            # 3400 颗深空闪烁星场
    └── styles/
        └── main.css                # 极简暗空风格 HUD 样式
```
