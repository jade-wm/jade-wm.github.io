/* JADE-WM · Interactive Showcase Controller
 * Combines Fly UI editorial restraint, SuperMimic-style 3D World-Model Ghost scrubber
 * & live FP32 Jacobian inspector, scroll-linked SVG architecture, and HiDPI scrubbable charts.
 */
(() => {
  'use strict';

  const state = {
    lang: 'zh',
    theme: document.documentElement.getAttribute('data-theme') || 'light',
    wmMode: 'off',
    wmData: null,
    jacSnapKey: 'leap_apex',
    jacHoverCell: null,
    archTab: 'loop',
    archNode: 'fit',
    cmpKey: 'ab_snap',
    curveTab: 'jacobian',
    curveIdx: 1,
    curvesData: null,
    benchTab: 'wmfidelity',
    faqAllOpen: false
  };

  /* ==================== Bilingual Copy ==================== */
  const COPY = {
    zh: {
      'nav.closer': '世界模型预测',
      'nav.loop': '反置灰盒',
      'nav.demo': '在线试玩',
      'nav.compare': '同屏对拍',
      'nav.data': '数据与曲线',
      'nav.try': '试玩',

      'hero.eyebrow': 'JADE-WM · Jacobian-Aligned Differentiable Electro-Mechanical World Model',
      'hero.title': '因果梯度，不再盲猜。<br>一个世界模型统管机电七域。',
      'hero.sub': '反置灰盒可微世界模型在严格 IEEE-FP32 下统一 2000 Hz 延迟队列、DM-J8009P 二次 ESR 母线压降与五连杆接触动力学。单卡 A100 仅需 19 分钟短时域 BPTT，精调出 577 KiB STM32H7 单网络策略。',
      'hero.cta': '启动实时神经想象',
      'hero.secondary': '近看未来轨迹扇对拍',
      'hero.f1': '无损马尔可夫 (s_t, q_t, p) 步进力矩残差（v1 隐藏队列泄漏为 50.83 Nm）',
      'hero.f2': 'H=1 轮力矩→俯仰角因果梯度同号率，H=4 跨步雅可比余弦达 0.863',
      'hero.f3': '单卡完成六技能短时域 WM-BPTT + Rank-12 LoRM 精调，480 轮零 NaN',
      'hero.f4': 'STM32H723VG 全部激活 RAM（+0 B 零增长，8 类 Cube.AI 原生算子）',

      'wm.kicker': 'JADE-WM · +60..+240 ms 多步开环未来轨迹扇',
      'wm.title': '近看世界模型预测。<br>仿真器与未来轨迹扇，同框对拍。',
      'wm.lead': '原色机身（深灰底盘与铝合金五连杆）为 2000 Hz 闭链气弹簧 MuJoCo 真实仿真；天蓝色多步残影扇为训练好的 JADE-WM（wm_v2_best.pt）在不调用物理引擎的情况下，仅凭无损 (s_t[34], q_t[278], p[107]) 连续向前开环推演的 +60..+240 ms 未来轨迹。',
      'wm.keySim': 'MuJoCo 闭链真实物理',
      'wm.keyWm': 'JADE-WM 开环未来轨迹扇 (+60..+240 ms)',
      'wm.c1Title': '策略闭环运行',
      'wm.c1Desc': 'Rank-12 LoRM 策略直接在世界模型预测的观测上闭环驱动。<b>天蓝色 +60..+240 ms 未来轨迹扇全程紧贴跃起缓冲与 2.0 m/s 急刹</b>，支撑单卡 19 分钟短时域策略梯度精调。',
      'wm.c2Title': '中途切断策略',
      'wm.c2Desc': '1.1 s 跃起腾空顶点与 5.7 s 高速冲刺中途将电机力矩置零。<b>JADE-WM 连续开环预判重力与 340 N 三次气弹簧下的自由下落与触地坍塌</b>——证明它学到的是真实被动物理，而非背诵动作轨迹。',
      'wm.c3Title': '低摩擦打滑与母线压降',
      'wm.c3Desc': '6.8 s 急刹瞬间地面摩擦骤降至 μ = 0.22 且超电母线收紧至 320 W。<b>由于 p[107] 显式暴露摩擦与内阻，未来轨迹扇准确预判车轮打滑滑移与端电压下探。</b>',
      'wm.holdoutNote': 'wm_v2_best.pt · 56,143 留出窗口实测',
      'wm.markOff': '切断策略',
      'wm.markSlip': '摩擦 μ = 0.22 · 320 W',
      'wm.jacKicker': '严格 IEEE-FP32 一阶自动微分',
      'wm.jacTitle': '实时检视 6 × 6 解析雅可比 ∂s<sub>t+1</sub> / ∂a<sub>t</sub>',
      'wm.jacDesc': '切换三种典型物理时刻并悬停热力图单元格，查看 JADE-WM 穿过 20 子步环形延迟与 DM-J8009P 二次端电压判别式反传至 6 轴动作的真实导数（蓝色为正响应，珊瑚红为负响应）。',
      'wm.js1': '跃起腾空顶点',
      'wm.js2': '2.0 m/s 高腿冲刺',
      'wm.js3': 'μ=0.22 + 320W 压降急刹',
      'wm.jacHover': '悬停网格查看 ∂状态 / ∂动作',

      'arch.kicker': '工作原理 · 反置灰盒与短时域 BPTT',
      'arch.title': '一个闭环，两组学习器。<br>已知物理绝不重学。',
      'arch.lead': '策略梯度从不穿过非光滑接触仿真器。我们将全部已知的 2000 Hz 延迟环形队列、双次 PD 与 DM-J8009P 二次 ESR 母线压降剥离为严格 FP32 解析层，切断状态-动作共线性捷径，让残差集成网络只学习未知的五连杆接触动力学。',
      'arch.t1': 'Collect · Fit · Imagine 闭环',
      'arch.t2': '反置灰盒内部与 STM32 部署',

      'demo.kicker': 'Live Imagination · 浏览器内纯神经世界模型实时推演',
      'demo.title': '浏览器正在梦出这台机器人。<br>也可一键接入 MuJoCo 同框对拍。',
      'demo.lead': '默认无物理引擎：Web Worker 以 100 Hz 直接运行 12.8 MiB IEEE-FP32 JADE-WM 完整 5 成员世界模型（wm_v2_best.pt）与 2000 Hz 解析母线层。点击左上角「MuJoCo」即可从世界模型当前信念直接生成真实 2000 Hz 闭链物理同框 1v1 对拍，亦可随时开启 +60..+180 ms 未来轨迹扇。',
      'demo.note': '12.8 MB JADE-WM v2 · 100 Hz 纯浏览器神经推演 · 支持拖拽扰动与摩擦调节',
      'demo.meta': '左上角可切换「未来轨迹扇」与「MuJoCo 真实物理」· 底部可切断策略、调低摩擦或热切换 LoRM / s1_240',
      'demo.newTab': '新标签页全屏打开',
      'demo.launch': '启动实时神经想象',
      'demo.stop': '停止',

      'cmp.kicker': '同一极限工况 · 两代策略同屏对拍',
      'cmp.title': '24.8 kN 砸底，归零。',
      'cmp.lead': '单步蒸馏（DAgger）看不见当前轮力矩在 80 ms 后引发的质心俯仰角动量耦合；而无视母线内阻的策略会在爆发推伸时触发端电压削顶。世界模型多步解析梯度让单一权重同时获得前瞻抗仰与柔和触地。',
      'cmp.t1': 'G5e 高腿 -2↔+2 急反向',
      'cmp.t2': 'G7 450 mm 压降跳台',
      'cmp.t3': 'G1 两级台阶柔触攀爬',
      'cmp.leftTitle': 'Stage 1 DAgger 基线 (s1_240)',
      'cmp.rightTitle': 'JADE-WM LoRM (1 A100 × 19 min)',
      'cmp.soloToggle': '四项突破技能洁净白棚单机位录制',
      'cmp.solo1': 'G5e 0.33 m 高腿急反向：min pitch -1.5°，0 N 触地',
      'cmp.solo2': 'G7 压降跳箱：轴距跃高 48.7 cm，Ve_min 18.73 V',
      'cmp.solo3': 'G1 两级 20 cm 台阶：12/12 满贯，撞击力降 2.0 kN',
      'cmp.solo4': 'G2 高地下行：主动空中收腿 84.6 mm，60-seed 60/60',

      'num.kicker': '雅可比审计 · 收敛曲线 · 板端规格',
      'num.title': '为什么是 40 毫秒，<br>每一组梯度都有据可查。',
      'num.lead': '在 56,143 个留出窗口与 112 组单环境双尺度有限差分探针上实测：地形域在 H=4 (40 ms) 兼具 0.863 雅可比余弦与 98.6% 因果同号率，而 360° 翻身域在 80 ms 上物理 C¹ 自洽度仅 0.06，直接决定了分层短时域护栏设计。',
      'num.c1': '雅可比 vs 步长 H',
      'num.c2': '19 min BPTT 收敛日志',
      'num.curveHint': '移动鼠标或按左右方向键逐点检视实测记录',
      'num.bKicker': '门禁对拍与消融实验',
      'num.bTitle': '从 True Gate 0 到真实板端口径盲测。',
      'num.t1': '世界模型 v1 → v2',
      'num.t2': 'Stage 4 原生闸门',
      'num.t3': 'LoRM 与板端资源',

      'sp.wmsub': '反置灰盒可微机电世界模型（单卡 NVIDIA A100 80GB 实测）',
      'sp.contract': '马尔可夫状态契约',
      'sp.terrain': '地形几何库',
      'sp.bus': '解析机电前端',
      'sp.ens': '残差接触网络',
      'sp.holdout': 'Gate 1A 穷举留出窗',
      'sp.jac': 'Gate 1B 雅可比 (H=1 / 4)',
      'sp.wall': 'Stage 4 训练耗时',

      'sp.h7sub': '底盘六合一策略板端代码生成（ST Edge AI Core v10.1.0 实测）',
      'sp.core': '主控处理器',
      'sp.arch': '网络拓扑',
      'sp.io': '张量接口',
      'sp.params': '参数与乘加量',
      'sp.flash': '权重 Flash (RO)',
      'sp.ram': '激活 RAM (RW)',
      'sp.ops': '算子白名单与误差',

      'faq.title': '常见问题。',
      'faq.expand': '全部展开',
      'faq.collapse': '全部收起',
      'cite.title': 'JADE-WM · 雅可比对齐的可微机电轮腿世界模型',
      'cite.copy': '复制',
      'cite.copied': '已复制',
      'cite.scope': 'JADE-WM · 反置灰盒可微世界模型与 Rank-12 LoRM 板端策略'
    },
    en: {
      'nav.closer': 'World Model',
      'nav.loop': 'Grey-Box Loop',
      'nav.demo': 'Live Sandbox',
      'nav.compare': 'Side-by-Side',
      'nav.data': 'Data & Curves',
      'nav.try': 'Try Live',

      'hero.eyebrow': 'JADE-WM · Jacobian-Aligned Differentiable Electro-Mechanical World Model',
      'hero.title': 'Causal gradients, not guesswork.<br>One world model across seven domains.',
      'hero.sub': 'An inverted grey-box world model in strict IEEE-FP32 unifies 2000 Hz delay rings, DM-J8009P quadratic ESR bus sag, and 5-bar contact dynamics—refining a 577 KiB STM32H7 policy in 19 minutes on a single A100.',
      'hero.cta': 'Start Live Imagination',
      'hero.secondary': 'Inspect future trajectory fan',
      'hero.f1': 'Lossless Markov (s_t, q_t, p) step-1 torque residual (vs. 50.83 Nm hidden-FIFO leak in v1)',
      'hero.f2': 'H=1 wheel-torque-to-pitch causal sign match, with 0.863 multi-step cosine at H=4',
      'hero.f3': 'Single-GPU 6-skill short-horizon WM-BPTT + Rank-12 LoRM refinement, 0 NaN across 480 iters',
      'hero.f4': 'Total STM32H723VG activation RAM (+0 B growth, 8 native X-CUBE-AI operators)',

      'wm.kicker': 'JADE-WM · +60..+240 ms Open-Loop Future Trajectory Fan',
      'wm.title': 'Take a closer look.<br>Simulator and future fan, in the same frame.',
      'wm.lead': 'The solid CAD robot (carbon-gunmetal chassis and CNC aluminum 5-bar legs) is the 2000 Hz closed-chain gas-spring MuJoCo simulator; the sky-blue stroboscopic ghosts are JADE-WM (wm_v2_best.pt) rolling out +60..+240 ms ahead purely open-loop from (s_t[34], q_t[278], p[107]).',
      'wm.keySim': 'MuJoCo Closed-Chain Sim',
      'wm.keyWm': 'JADE-WM Future Trajectory Fan (+60..+240 ms)',
      'wm.c1Title': 'Policy on',
      'wm.c1Desc': 'The Rank-12 LoRM policy acts closed-loop on JADE-WM’s predicted observations. <b>The +60..+240 ms sky-blue future fan tracks both leap landing and 2.0 m/s hard braking</b>, powering 19-min BPTT.',
      'wm.c2Title': 'Policy off',
      'wm.c2Desc': 'At 1.1 s mid-air and 5.7 s at full sprint, motor torque limits cut to zero. <b>JADE-WM predicts free-fall and 340 N gas-spring collapse open-loop</b>—proving it learned true passive mechanics rather than memorized trajectories.',
      'wm.c3Title': 'Slippery floor & bus sag',
      'wm.c3Desc': 'At 6.8 s under hard braking, tire friction drops to μ = 0.22 with a 320 W cap-bus limit. <b>Conditioned on p[107], the future fan predicts wheel hydroplaning and terminal voltage sag.</b>',
      'wm.holdoutNote': 'wm_v2_best.pt · 56,143 holdout windows',
      'wm.markOff': 'Policy off',
      'wm.markSlip': 'Friction 0.22 · 320 W',
      'wm.jacKicker': 'Strict IEEE-FP32 First-Order Autograd',
      'wm.jacTitle': 'Inspect 6 × 6 Analytic Jacobian ∂s<sub>t+1</sub> / ∂a<sub>t</sub>',
      'wm.jacDesc': 'Switch across three physical regimes and hover any cell to inspect exact derivatives backpropagated through the 20-substep delay ring and DM-J8009P quadratic ESR bus sag (blue = positive, coral = negative).',
      'wm.js1': 'Mid-air leap apex',
      'wm.js2': '2.0 m/s tall-leg sprint',
      'wm.js3': 'μ=0.22 + 320W brake',
      'wm.jacHover': 'Hover cells to inspect ∂state / ∂action',

      'arch.kicker': 'How It Works · Inverted Grey-Box & Short-Horizon BPTT',
      'arch.title': 'One loop. Two learners.<br>Never relearn known physics.',
      'arch.lead': 'Policy gradients never pass through the non-smooth contact simulator. Known 2000 Hz delay queues, dual PD, and DM-J8009P quadratic ESR sag execute in strict FP32, while a zero-shortcut residual ensemble models only unknown contact dynamics.',
      'arch.t1': 'Collect · Fit · Imagine Loop',
      'arch.t2': 'Inverted Grey-Box & STM32 Target',

      'demo.kicker': 'Live Imagination · Pure Neural World Model in Your Browser',
      'demo.title': 'Your browser is dreaming this robot.<br>Check it against MuJoCo anytime.',
      'demo.lead': 'Zero physics engine by default: a Web Worker runs the full 5-member 12.8 MiB IEEE-FP32 JADE-WM network (wm_v2_best.pt) and 2000 Hz analytical bus layer live at 100 Hz. Toggle MuJoCo top-left to spawn real 2000 Hz closed-chain physics directly from the network’s belief, or toggle the +60..+180 ms future trajectory fan.',
      'demo.note': '12.8 MB JADE-WM v2 · 100 Hz browser neural dreaming · Drag chassis & sweep friction live',
      'demo.meta': 'Toggle Future fan & MuJoCo ground truth top-left · Cut policy, lower friction, or swap LoRM / s1_240 in dock',
      'demo.newTab': 'Open full screen',
      'demo.launch': 'Start live imagination',
      'demo.stop': 'Stop',

      'cmp.kicker': 'One Stress Test · Two Policies Side by Side',
      'cmp.title': '24.8 kN chassis slam, eliminated.',
      'cmp.lead': 'Single-step DAgger cannot foresee the 80 ms angular-momentum pitch kick caused by an aggressive wheel torque reversal, nor terminal voltage clipping during explosive extension. Multi-step world-model gradients resolve both in one network.',
      'cmp.t1': 'G5e Tall-Leg -2↔+2 Snap',
      'cmp.t2': 'G7 450 mm Cap-Sag Vault',
      'cmp.t3': 'G1 2-Step Soft-Touch Stair',
      'cmp.leftTitle': 'Stage 1 DAgger Baseline (s1_240)',
      'cmp.rightTitle': 'JADE-WM LoRM (1 A100 × 19 min)',
      'cmp.soloToggle': 'Clean white-studio solo captures across four breakthrough gates',
      'cmp.solo1': 'G5e 0.33 m tall-leg snap reversal: min pitch -1.5°, 0 N hit',
      'cmp.solo2': 'G7 sag vault: 48.7 cm wheelbase clearance, Ve_min 18.73 V',
      'cmp.solo3': 'G1 two-step 20 cm stair: 12/12 pass, -2.0 kN lower impact',
      'cmp.solo4': 'G2 highland drop: 84.6 mm active air tuck, 60-seed 60/60',

      'num.kicker': 'Jacobian Audit · Training Logs · On-Board Footprint',
      'num.title': 'Why 40 milliseconds.<br>Every gradient audited against finite differences.',
      'num.lead': 'Measured across 56,143 holdout windows and 112 dual-scale finite-difference probes: terrain skills peak at H=4 (40 ms) with 0.863 Jacobian cosine and 98.6% sign match, whereas 360° self-righting drops to 0.06 C¹ self-consistency at 80 ms.',
      'num.c1': 'Jacobian vs. Horizon H',
      'num.c2': '19-Min BPTT Convergence Log',
      'num.curveHint': 'Move pointer or press Left/Right arrow keys to scrub logged data',
      'num.bKicker': 'Gate Benchmarks & Ablations',
      'num.bTitle': 'From True Gate 0 to native board-contract holdouts.',
      'num.t1': 'World Model v1 → v2',
      'num.t2': 'Stage 4 Native Gates',
      'num.t3': 'LoRM & MCU Footprint',

      'sp.wmsub': 'Inverted Grey-Box Differentiable World Model (Single NVIDIA A100 80GB)',
      'sp.contract': 'Markov State Contract',
      'sp.terrain': 'Heightfield Bank',
      'sp.bus': 'Analytic Bus Front-End',
      'sp.ens': 'Residual Contact Net',
      'sp.holdout': 'Gate 1A Exhaustive Holdout',
      'sp.jac': 'Gate 1B Jacobian (H=1 / 4)',
      'sp.wall': 'Stage 4 Wall-Clock Time',

      'sp.h7sub': 'Unified 6-Skill On-Board Codegen (Verified with ST Edge AI Core v10.1.0)',
      'sp.core': 'Target Microcontroller',
      'sp.arch': 'Policy Topology',
      'sp.io': 'Tensor Interface',
      'sp.params': 'Parameters & MACCs',
      'sp.flash': 'Weight Flash (RO)',
      'sp.ram': 'Activation RAM (RW)',
      'sp.ops': 'Operator Whitelist & Error',

      'faq.title': 'Questions, answered.',
      'faq.expand': 'Expand all',
      'faq.collapse': 'Collapse all',
      'cite.title': 'JADE-WM · Jacobian-Aligned Differentiable Electro-Mechanical World Model',
      'cite.copy': 'Copy',
      'cite.copied': 'Copied',
      'cite.scope': 'JADE-WM · Inverted Grey-Box World Model & Rank-12 LoRM Policy'
    }
  };

  /* ==================== Architecture Node Inspector Copy ==================== */
  const ARCH_DETAILS = {
    collect: {
      badge: '7 Domains · 8-Branch Orthogonal Secants',
      zh: {
        title: '01 · 全七域马尔可夫采样与 8 路反事实割线探针',
        text: '在平地、陡坡、起伏小陀螺、台阶、高地、跳台与翻身 7 个 MuJoCo 域同步提取无损 (s_t[34], q_t[278], p[107])，并对同一物理锚点注入 8 路正交动作微扰 Δa 以直接监督方向导数；单环境求解异常按 phys_ok 局部剔除（whole_rollout=False）。'
      },
      en: {
        title: '01 · 7-Domain Lossless Markov Rollouts & 8-Branch Secant Probes',
        text: 'Collects lossless (s_t[34], q_t[278], p[107]) transitions across Flat, Slope, Gyro, Stair, Highland, Jump, and Self-Righting, branching 8 orthogonal action perturbations Δa per anchor to supervise directional derivatives directly while isolating single-env solver faults.'
      }
    },
    fit: {
      badge: 'cos(MJ_FD, WM_AD) = 0.947 @ H=1 · 0.863 @ H=4',
      zh: {
        title: '02 · 严格 IEEE-FP32 世界模型训练（禁用 bf16 截断）',
        text: '4,000 步课程（k: 1→4→8→16）联合优化多步姿态/速度/间隙残差与反事实割线损失。全程强制 IEEE-FP32：在 True Gate 0.4 中，3 步母线电压梯度余弦从 bf16 的 0.0034 恢复至 0.999934。'
      },
      en: {
        title: '02 · Strict IEEE-FP32 World-Model Fitting (bf16 Disabled)',
        text: 'Trains for 4,000 steps across an H: 1→4→8→16 curriculum with counterfactual directional secant supervision. Enforcing IEEE-FP32 restores 3-step bus-voltage gradient cosine from 0.0034 (under bf16) to 0.999934.'
      }
    },
    imagine: {
      badge: 'H_terrain = 4 (40 ms) · H_flat = 8 (80 ms) · SR bptt_w = 0',
      zh: {
        title: '03 · 带软接触护栏的分层短时域想象推演',
        text: '冻结 wm_v2_best.pt 权重防止策略剥削模型漏洞；地形与跳跃域采用高信噪比 H=4 (40 ms) + 175 维特权双 Critic 终端价值引导，台阶棱边刮擦/非轮触地处自动触发约 16% 斜率衰减，并逐拍累加 softplus(v_floor - V_eff(t)) 母线压降惩罚。'
      },
      en: {
        title: '03 · Guarded Short-Horizon Imagination with Soft Contact Attenuation',
        text: 'Freezes wm_v2_best.pt to prevent model exploitation; rolls out H=4 (40 ms) on terrain/jump and H=8 (80 ms) on flat with a 175-D Twin Privileged Critic bootstrap, ~16% edge-scrape gradient attenuation, and per-step V_eff brownout penalties.'
      }
    },
    bptt: {
      badge: '1 A100 × 18.8 min · 120 Iters · 0 NaN',
      zh: {
        title: '04 · 一阶解析 BPTT 与在线 MuJoCo 真实锚定',
        text: '反向传播仅取一阶自动微分（create_graph=False），结合在线真实 MuJoCo 状态锚定与外环传感器噪声注入，在单张 NVIDIA A100 上 18.8 分钟完成 120 轮精调，全程 0 次 NaN，无需数千环境 PPO 海量采样。'
      },
      en: {
        title: '04 · First-Order Analytic BPTT with Online MuJoCo Anchoring',
        text: 'Backpropagates exact first-order gradients (create_graph=False) from imagined returns into the Rank-12 LoRM policy while anchoring start states on live noisy MuJoCo rollouts—converging in 18.8 minutes (120 iters, 0 NaN) on one A100.'
      }
    },
    contract: {
      badge: 'Markov Torque Residual: 50.83 Nm (v1) → 0.0000 Nm (v2)',
      zh: {
        title: '419 维无损马尔可夫状态契约 + 87 张 1.0 cm 高度图',
        text: 'Codex 审计揭示 v1 仅喂 23 维条件并遗漏电机延迟队列，导致同状态不同历史力矩残差高达 50.83 Nm。v2 显式打包 s_t[34]、全部 2000 Hz 环形缓冲区 q_t[278] 与刚体/阻尼/气弹簧/电气参数 p[107]，单步力矩与能量残差严格归零。'
      },
      en: {
        title: '419-D Lossless Markov Contract + 87 × 1.0 cm Heightfields',
        text: 'Eliminates v1’s 50.83 Nm hidden-queue residual by explicitly passing s_t[34], the full 2000 Hz actuator & supercap internal state q_t[278], all randomized physical parameters p[107], and 1.0 cm 3D wheel/knee terrain clearances.'
      }
    },
    bus2k: {
      badge: 'Exact Substep Error 7.82e-5 Nm · V_eff MAE 0.0013 V',
      zh: {
        title: 'DiffActuatorBusLayer · 20×0.5 ms 解析机电与超电母线层',
        text: '把 STM32 RLControl.cpp 推理锁存抖动、200 Hz 双次 PD、0..20.5 ms 跨步髋延迟环形队列及 DM-J8009P 铜损 + 二次 ESR 端电压方程写成严格可微 FP32 解析算子，无需神经网络重新猜延迟队列算法。'
      },
      en: {
        title: 'DiffActuatorBusLayer · 20×0.5 ms Analytic Actuator & Cap-Bus ODE',
        text: 'Executes STM32 RLControl.cpp inference latching, 200 Hz dual PD, 0..20.5 ms 4-channel hip torque rings, and DM-J8009P copper loss + quadratic ESR bus sag analytically in FP32—matching MuJoCo to 7.82e-5 Nm and 0.0013 V.'
      }
    },
    ensemble: {
      badge: 'Zero Action-Shortcut Collinearity · 99.2% Wheel→Pitch Sign',
      zh: {
        title: '零捷径 5× 残差接触集成网络',
        text: '彻底剔除旧版直接喂入刚体网络的 a_t、a_{t-1} 与 V_eff 捷径输入——刚体残差 MLP 只能通过解析机电层输出的上下半步真实轴冲量 (τ_h1, τ_h2) 影响下一帧姿态，从根源根除闭环状态-力矩共线性反号。'
      },
      en: {
        title: 'Zero-Shortcut 5× Residual Rigid-Contact Ensemble',
        text: 'Strips raw actions a_t, a_{t-1}, and V_eff shortcuts from the rigid-body MLP. The 5-member ensemble only sees physically realized half-step impulses (τ_h1, τ_h2), p_mech[56], and 1.0 cm terrain clearances—fixing causal sign inversion.'
      }
    },
    stm32: {
      badge: '577.30 KiB Flash · 7.70 KiB RAM (+0 B) · max_err 7.87e-6',
      zh: {
        title: 'Rank-12 LoRM 低秩权重调制 → STM32H723VG 100 Hz 部署',
        text: '世界模型只在训练端运行；部署端通过 Δh_l = B_l(α_l ⊙ (A_l x_l)) 在冻结干路上叠加秩 12 任务子空间，仅增 50.1 KiB Flash 且激活峰值 RAM 维持 7,880 B 零增长，全部由 8 类 X-CUBE-AI 白名单算子组成。'
      },
      en: {
        title: 'Rank-12 LoRM Subspace Modulation → STM32H723VG @ 100 Hz',
        text: 'JADE-WM stays at train time; on the MCU, factorized Rank-12 Low-Rank Modulation Δh_l = B_l(α_l ⊙ (A_l x_l)) adds task-specific weight subspaces for +50.1 KiB Flash and +0 B activation RAM (7.70 KiB) using 8 native Cube.AI ops.'
      }
    }
  };

  /* ==================== Side-by-Side Comparison Data ==================== */
  const CMP_ITEMS = {
    ab_snap: {
      video: 'media/videos/ab_snap.mp4',
      poster: 'media/posters/ab_snap.jpg',
      metric: '3/4 Falls (24.8 kN) → 4/4 PASS (0.0 N · min pitch -1.5°)',
      zh: {
        left: '后仰倾覆 · 峰值 24.8 kN',
        right: '4/4 零跌倒 · 0.0 N · -1.5°',
        caption: '0.33 m 高腿姿态下执行 -2.0 ↔ +2.0 m/s 瞬时急反向：Stage 1 单步蒸馏基线因看不见多步角动量耦合而后仰砸底（24.8 kN）；JADE-WM H=8 解析梯度提前压住俯仰角动量，全程最小俯仰仅 -1.5°、零非轮触地。'
      },
      en: {
        left: 'Rearward flip · 24.8 kN slam',
        right: '4/4 0 falls · 0.0 N · -1.5°',
        caption: 'Instantaneous -2.0 ↔ +2.0 m/s command reversal at 0.33 m tall leg height: Stage 1 DAgger flips backward (24.8 kN chassis impact), while JADE-WM H=8 BPTT preemptively counters pitch momentum (min pitch -1.5°, 0.0 N hit).'
      }
    },
    ab_jump: {
      video: 'media/videos/ab_jump.mp4',
      poster: 'media/posters/ab_jump.jpg',
      metric: 'G7 Vault: 8/15 (Ve 18.68 V) → 10/15 PASS (450mm@4g 5/5 · Ve 18.73 V)',
      zh: {
        left: '母线压降削顶 · 前轮撞墙',
        right: '450mm 5/5 满贯 · 跃高 48.7 cm',
        caption: '在超电降级压降条件下冲击 450 mm 垂直高台：无母线压降梯度的基线在爆发推伸末段遭遇反电动势与端电压饱和而挂壁；JADE-WM 通过 DiffActuatorBusLayer 调配起跳功率曲线，稳健跃上台面。'
      },
      en: {
        left: 'Bus-sag torque clip · hits riser',
        right: '450mm 5/5 clear · wb 48.7 cm',
        caption: 'Approaching a 450 mm sheer monolith under supercap voltage sag: the baseline clips against DM-J8009P back-EMF saturation during push-off, whereas JADE-WM’s differentiable cap-bus gradients shape launch power to clear cleanly.'
      }
    },
    ab_stair: {
      video: 'media/videos/ab_stair.mp4',
      poster: 'media/posters/ab_stair.jpg',
      metric: 'G1 Stair: 11/12 (14.9 kN, 24.9 rad/s) → 12/12 PASS (12.9 kN, 21.9 rad/s)',
      zh: {
        left: '11/12 · 中位冲击 14.9 kN',
        right: '12/12 满贯 · 冲击降 2.0 kN',
        caption: '连续攀爬两级 20 cm 台阶（真实板端 bias=OFF 契约）：经 JADE-WM H=4 地形短时域精调的 LoRM (v14base) 达成 12/12 全通过，中位接触峰值力下降 2.0 kN，髋峰值角速度从 24.9 降至 21.9 rad/s。'
      },
      en: {
        left: '11/12 · 14.9 kN median impact',
        right: '12/12 full clear · -2.0 kN softer',
        caption: 'Two-step 20 cm stair ascent under true board bias=OFF contract: JADE-WM H=4 guarded BPTT (lorm_v14base) achieves 12/12 pass while cutting median peak impact by 2.0 kN and peak hip velocity from 24.9 to 21.9 rad/s.'
      }
    }
  };

  /* ==================== Benchmark Suites ==================== */
  const BENCHMARKS = {
    wmfidelity: {
      sub: {
        zh: 'True Gate 0 物理对齐与 Gate 1B 单环境有限差分雅可比审计（全量实测）',
        en: 'True Gate 0 physical parity & Gate 1B single-env finite-difference Jacobian audit'
      },
      legend: {
        zh: '浅灰：旧版 v1 世界模型  ·  深色：JADE-WM v2 (IEEE-FP32)',
        en: 'Muted: Legacy v1 WM  ·  Dark: JADE-WM v2 (IEEE-FP32)'
      },
      rows: [
        {
          zh: '马尔可夫步进力矩一致度', en: 'Markov Step-1 Torque Consistency',
          tag: '50.83 Nm leak → 0.0000 Nm',
          basePct: 8, oursPct: 100, baseTxt: '50.83 Nm', oursTxt: '0.000 Nm', gain: '100% Exact'
        },
        {
          zh: '3 步母线电压梯度余弦 (AD vs FD)', en: '3-Step Bus V_eff Gradient Cosine',
          tag: 'bf16 0.0034 → FP32 0.99993',
          basePct: 3, oursPct: 100, baseTxt: '0.0034', oursTxt: '0.9999', gain: '+0.9965'
        },
        {
          zh: 'H=1 轮力矩→俯仰因果同号率', en: 'H=1 Wheel→Pitch Causal Sign Match',
          tag: '112 single-env probes (10 ms)',
          basePct: 51, oursPct: 99.2, baseTxt: '~51% flip', oursTxt: '99.2%', gain: '99.2% Sign'
        },
        {
          zh: 'H=4 跨步机械雅可比余弦', en: 'H=4 Multi-Step Mech Jacobian Cos',
          tag: '40 ms guarded BPTT horizon',
          basePct: 24, oursPct: 86.3, baseTxt: 'collinear', oursTxt: '0.8629', gain: '95.8% Sign'
        },
        {
          zh: 'Gate 1A 独立留出集 160 ms 验收', en: 'Gate 1A 160 ms Open-Loop Holdout',
          tag: '10% unseen DR envs (score ≤ 1.0)',
          basePct: 38, oursPct: 94, baseTxt: 'drift', oursTxt: '7/7 PASS', gain: 'score 0.614'
        }
      ]
    },
    stage4gates: {
      sub: {
        zh: '原生未删减评测环境（含传感器噪声、5 ms IMU / 8–10 ms 髋延迟、420 W 超电母线限幅）',
        en: 'Native unmodified gates (full sensor noise, 5 ms IMU / 8–10 ms hip delay, 420 W bus limit)'
      },
      legend: {
        zh: '浅灰：基线策略 (s1_240 / v14)  ·  深色：JADE-WM Stage 4 LoRM',
        en: 'Muted: Baseline (s1_240 / v14)  ·  Dark: JADE-WM Stage 4 LoRM'
      },
      rows: [
        {
          zh: 'G5e 四腿高 -2↔+2 m/s 急反向', en: 'G5e 4-Height -2↔+2 Snap Reversal',
          tag: 's1_240 (1/4) → lorm_h8cal (4/4)',
          basePct: 25, oursPct: 100, baseTxt: '1/4 (24kN)', oursTxt: '4/4 (0 N)', gain: 'min_p -1.5°'
        },
        {
          zh: 'G7 超电母线压降跳台总通过率', en: 'G7 Cap-Bus Sag Monolith Vault',
          tag: '450/480mm @ 4g + 450mm @ 3g',
          basePct: 53.3, oursPct: 66.7, baseTxt: '8 / 15', oursTxt: '10 / 15', gain: '450@4g 5/5'
        },
        {
          zh: 'G1 两级台阶满贯与柔触降载', en: 'G1 Two-Step Stair Ascent & Impact',
          tag: 'v14_merge → lorm_v14base',
          basePct: 91.7, oursPct: 100, baseTxt: '11/12 14.9kN', oursTxt: '12/12 12.9kN', gain: '-2.0 kN Hit'
        },
        {
          zh: 'G2 高地下行主动空中收腿', en: 'G2 Highland Drop Active Air-Tuck',
          tag: '12/12 PASS · 2 total hits',
          basePct: 75.9, oursPct: 84.6, baseTxt: '75.9 mm', oursTxt: '84.6 mm', gain: 'hdq 15.4'
        },
        {
          zh: '60-Seed 高地盲测 (板端真实契约)', en: '60-Seed Blind Highland Holdout',
          tag: 'bias=True board contract · 0 falls',
          basePct: 96.7, oursPct: 100, baseTxt: '58 / 60', oursTxt: '60 / 60', gain: '0 Falls'
        }
      ]
    },
    lormablation: {
      sub: {
        zh: 'STM32H723VGT6 (1 MiB Flash / 564 KiB RAM) 板端资源开销与架构对拍',
        en: 'STM32H723VGT6 (1 MiB Flash / 564 KiB RAM) on-board cost & LoRM ablation'
      },
      legend: {
        zh: '浅灰：标准 FiLM Actor (134k)  ·  深色：Rank-12 LoRM Actor (146.9k)',
        en: 'Muted: Standard FiLM (134k)  ·  Dark: Rank-12 LoRM (146.9k)'
      },
      rows: [
        {
          zh: 'STM32 激活峰值 RAM (RW)', en: 'STM32 Peak Activation RAM (RW)',
          tag: 'stedgeai v10.1.0 · out of 564 KiB',
          basePct: 14, oursPct: 14, baseTxt: '7.70 KiB', oursTxt: '7.70 KiB', gain: '+0 B RAM'
        },
        {
          zh: 'STM32 权重 Flash 占用 (RO)', en: 'STM32 Weight Flash Footprint (RO)',
          tag: '527.2 KiB → 577.3 KiB / 1024 KiB',
          basePct: 51.5, oursPct: 56.4, baseTxt: '527.2 KiB', oursTxt: '577.3 KiB', gain: '+9.5% Flash'
        },
        {
          zh: '100 Hz 单帧推理乘加量 (MACC)', en: '100 Hz Per-Step Inference MACCs',
          tag: 'Cortex-M7 @ 550 MHz (<0.6 ms)',
          basePct: 58, oursPct: 63.5, baseTxt: '144.6 k', oursTxt: '158.3 k', gain: '+13.7k MACC'
        },
        {
          zh: 'G4 120 rpm 高低腿小陀螺净漂移', en: 'G4 120 rpm High-Low Gyro Drift',
          tag: 'Lower is better (inverted bar)',
          basePct: 48, oursPct: 92, baseTxt: '5.3 cm', oursTxt: '1.2 cm', gain: '-77% Drift'
        },
        {
          zh: 'ONNX 与 PyTorch FP32 对拍精度', en: 'ONNX vs. PyTorch Bitwise Parity',
          tag: '8 Cube.AI native ops · static batch=1',
          basePct: 98, oursPct: 100, baseTxt: '1.38e-5', oursTxt: '7.87e-6', gain: '8 Ops Clean'
        }
      ]
    }
  };

  /* ==================== FAQ Data ==================== */
  const FAQS = [
    {
      zh: {
        q: '为什么旧版世界模型 Loss 收敛得很好，用来做 Actor BPTT 却把策略训坏？',
        a: 'Loss 收敛不等于因果梯度正确。旧版 v1 把物理条件压缩为 23 维（执行器仅 3 维且两维写死），遗漏了 2000 Hz 环形延迟队列并允许当前动作直接绕过机电层进入刚体 MLP。网络虽然拟合了条件期望 E_p[f(s,a,p)|s,a]，但闭环数据中的状态-动作共线性导致 ∂s_{t+1}/∂a_t 大面积反号。JADE-WM 补齐 419 维无损马尔可夫契约并切断动作捷径后，H=1 轮力矩→俯仰同号率达到 99.2%。'
      },
      en: {
        q: 'Why did the legacy v1 world model achieve low validation loss yet corrupt the policy under BPTT?',
        a: 'Low prediction loss does not imply valid action gradients. Legacy v1 compressed physics conditioning to 23 dims, omitted internal 2000 Hz delay queues (leaving a 50.83 Nm step-1 torque ambiguity), and fed raw action shortcuts straight into the rigid-body MLP. It learned the marginal expectation E_p[f(s,a,p)|s,a] with inverted closed-loop ∂s/∂a signs. JADE-WM restores the full 419-D Markov state and enforces zero-shortcut analytic torque routing, reaching 99.2% causal sign match.'
      }
    },
    {
      zh: {
        q: '什么叫「反置灰盒（Inverted Grey-Box）」架构？为什么不让神经网络直接端到端预测？',
        a: '传统灰盒往往用简化线性刚体方程配神经网络补执行器；轮腿底盘恰恰相反——2000 Hz 指令锁存、环形延迟队列、双次 PD、C620 限幅和 DM-J8009P 铜损/二次 ESR 超电母线方程在固件与仿真器中是 100% 已知的精确代数关系，唯独五连杆闭链多点非光滑接触难以解析求导。JADE-WM 把已知机电与母线层全部写成严格 FP32 可微算子，让 5× 残差网络只拟合未知接触残差。'
      },
      en: {
        q: 'What makes JADE-WM an "Inverted Grey-Box", and why not train an end-to-end black-box network?',
        a: 'Classic grey-box robotics pairs simplified rigid-body templates with neural actuator residuals. On a closed-chain wheel-leg with a supercapacitor bus, the exact opposite is known: 2000 Hz command latching, delay rings, 200 Hz dual PD, and DM-J8009P copper-loss + quadratic ESR voltage sag are exact white-box equations, while 5-bar multi-contact impacts are unknown. JADE-WM computes the entire actuator-electrical chain analytically in FP32 and reserves the 5× neural ensemble strictly for rigid-contact residuals.'
      }
    },
    {
      zh: {
        q: '为什么世界模型必须关闭 bfloat16 混合精度、强制使用严格 IEEE-FP32？',
        a: '在 True Gate 0.4 对拍中，2000 Hz 20 子步串联解算二次判别式 V_cap² - 4·R_bus·P_draw 与环形延迟插值时，bfloat16 仅有的 7 位尾数会把跨 3 步的微小电压与延迟导数直接截断为量化台阶，导致解析梯度与中心差分余弦跌至 0.0034。切换严格 IEEE-FP32 后，3 步串联余弦立即恢复至 0.999934，且在 A100 TensorFloat-32 关闭下 4,000 步仅需十余分钟。'
      },
      en: {
        q: 'Why is bfloat16 autocast forbidden in favor of strict IEEE-FP32 throughout JADE-WM?',
        a: 'Across 20 × 0.5 ms substeps per 10 ms control tick, differentiating through the quadratic ESR discriminant V_cap² - 4·R_bus·P_draw and sub-millisecond ring interpolation under bfloat16’s 7-bit mantissa quantizes small cross-step derivatives to zero—collapsing 3-step gradient cosine to 0.0034 in True Gate 0.4. Strict IEEE-FP32 restores cosine alignment to 0.999934 with zero NaNs.'
      }
    },
    {
      zh: {
        q: '为什么地形与跳跃域选用 H=4 (40 ms) 而不是更长的 16 步 BPTT，且翻身域（SR）权重设为 0？',
        a: '这一设计直接来自 Gate 1B 双尺度有限差分自洽度审计：台阶与跳跃在 H=4 (40 ms) 保持 0.863 雅可比余弦与 98.6% 同号率，配合 175 维特权 Critic 即可兼顾远期价值与低方差梯度；而 360° 翻身域因多面壳体碰撞叠加 0.7 Nm 干摩擦，连 MuJoCo 物理引擎自身在 80 ms 上的双尺度差分自洽度都跌至 0.06（0/16 光滑探针）。在物理本质非光滑处强行多步求导只会注入梯度噪声，因此 SR 保持教师锚定（bptt_w = 0）。'
      },
      en: {
        q: 'Why use H=4 (40 ms) on terrain/jump instead of H=16, and why set BPTT weight to zero on Self-Righting?',
        a: 'Gate 1B’s dual-scale finite-difference audit measured MuJoCo’s own C¹ smoothness before trusting any gradient. At H=4 (40 ms), terrain and jump maintain 0.863 Jacobian cosine and 98.6% causal sign match while a 175-D Twin Privileged Critic supplies long-horizon value. Conversely, 360° self-righting involves multi-face shell impacts plus 0.7 Nm dry friction, dropping MuJoCo’s own 80 ms C¹ self-consistency to 0.06 (0/16 smooth probes)—proving SR must remain distillation-anchored rather than differentiated through.'
      }
    },
    {
      zh: {
        q: '为什么 Rank-12 LoRM 会比原版策略多用约 50.1 KiB Flash，但激活 RAM 却是 +0 B 零增长？',
        a: '原版 FiLM 仅对每层输出通道做逐维缩放平移，六技能共享同一组主干矩阵列空间；Rank-12 LoRM 为三层主干（65→256→128→64）新增分解低秩基 A_l ∈ R^{12×d_in} 与 B_l ∈ R^{d_out×12} 及 36 维门控头，共新增 12,831 个 FP32 权重参数（12,831 × 4 B ≈ 50.12 KiB Flash）。由于推理时低秩支路作为逐层残差立即累加进同一块工作缓冲区并原地复用，ST Edge AI Core v10.1.0 实测峰值激活 RAM 保持 7,880 B（7.70 KiB）一字节不增。'
      },
      en: {
        q: 'Why does Rank-12 LoRM add 50.1 KiB of Flash while keeping STM32 activation RAM growth at +0 B?',
        a: 'Standard FiLM scales layer activations channel-wise while forcing all 6 skills to share identical trunk weight matrices. Rank-12 LoRM adds factorized bases A_l ∈ R^{12×d_in} and B_l ∈ R^{d_out×12} across the 3 trunk layers (65→256→128→64), totaling +12,831 FP32 parameters (+50.12 KiB RO Flash). Because each rank-12 branch accumulates in-place into the layer buffer before the next layer executes, ST Edge AI Core v10.1.0 reuses the exact same 7,880 B (7.70 KiB) RW activation buffer.'
      }
    },
    {
      zh: {
        q: '当前模型还有哪些诚实暴露的物理边界？上车该如何选型？',
        a: '两项物理边界在报告中如实公开：① 无前视外感知盲爬 20°–30° 低腿（0.25 m）陡坡坡脚时，前轮未触坡前底盘前唇已先抵住坡面（需配合前视 ToF 预抬腿）；② G8 崎岖地形切换后若按严格连续 80 步驻留不倒口径统计为 47.9%（平地为 100.0%）。选型上：综合爬梯柔触（G1 12/12, -2 kN）、高地收腿（60/60）与 480 mm 跳台优先选 lorm_v14base；专攻高速急反向（osc -0.432 m）与满贯 450 mm 压降跳箱（10/15）可选 lorm_h8cal。'
      },
      en: {
        q: 'What physical boundaries remain honestly exposed, and which checkpoint should be deployed?',
        a: 'Two physical limits are reported transparently: (1) blind low-leg (0.25 m) entry into 20°–30° steep ramp toes contacts the front chassis lip before the tires touch the slope (resolved when paired with forward ToF pre-lift); (2) under our stricter continuous-80-step post-handoff metric, uneven-terrain G8 survival is 47.9% (vs. 100.0% on flat). Choose lorm_v14base for all-around G1 12/12 soft stair ascent, 60/60 highland, and 480 mm vaults; choose lorm_h8cal for aggressive snap-reversals and 10/15 sag-bus vaults.'
      }
    }
  ];

  /* ==================== Helpers ==================== */
  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => Array.from(document.querySelectorAll(sel));
  const clamp = (x, lo, hi) => (x < lo ? lo : x > hi ? hi : x);
  const pad2 = (n) => String(Math.max(0, Math.round(n))).padStart(2, '0');
  const fmtSigned = (v, d = 1) => `${v >= 0 ? '+' : ''}${Number(v).toFixed(d)}`;

  function getCssToken(name, fallback) {
    const val = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
    return val || fallback;
  }

  /* ==================== Theme & Bilingual Switching ==================== */
  function applyTheme(nextTheme) {
    state.theme = nextTheme;
    document.documentElement.setAttribute('data-theme', nextTheme);
    const icon = $('#themeIcon');
    if (icon) {
      icon.innerHTML = nextTheme === 'dark'
        ? '<circle cx="10" cy="10" r="4.2"/><path d="M10 2.2v2M10 15.8v2M2.2 10h2M15.8 10h2M4.5 4.5l1.4 1.4M14.1 14.1l1.4 1.4M15.5 4.5l-1.4 1.4M5.9 14.1l-1.4 1.4"/>'
        : '<path d="M16.5 11.8A6.8 6.8 0 0 1 8.2 3.5a7 7 0 1 0 8.3 8.3Z"/>';
    }
    drawJacobianHeatmap();
    drawInteractiveCurve();
    syncSandboxIframe();
  }

  function applyLang(nextLang) {
    state.lang = nextLang;
    document.documentElement.lang = nextLang === 'zh' ? 'zh-CN' : 'en';
    const dict = COPY[nextLang];
    $$('[data-i18n]').forEach((el) => {
      const key = el.getAttribute('data-i18n');
      if (!dict[key]) return;
      if (dict[key].includes('<br>') || dict[key].includes('<b>') || dict[key].includes('<sub>')) {
        el.innerHTML = dict[key];
      } else {
        el.textContent = dict[key];
      }
    });
    const langBtn = $('#langBtn');
    if (langBtn) langBtn.textContent = nextLang === 'zh' ? 'EN' : '中文';

    renderArchInspector();
    renderComparisonMeta();
    renderBenchmarks();
    renderFaqList();
    refreshWmViewerLocale();
    drawJacobianHeatmap();
    updateJacHoverReadout();
    updateCurveHeader();
    drawInteractiveCurve();
    syncSandboxIframe();
  }

  function syncSandboxIframe() {
    const frame = $('#demoInlineFrame');
    if (frame && frame.contentWindow) {
      try {
        frame.contentWindow.postMessage({ type: 'jadewm-sync', theme: state.theme, lang: state.lang }, '*');
      } catch (_) {}
    }
  }

  /* ==================== Video Play / Pause Buttons ==================== */
  function setPauseBtnGlyph(btn, paused) {
    if (!btn) return;
    btn.innerHTML = paused
      ? '<svg width="14" height="14" viewBox="0 0 20 20" fill="currentColor"><path d="M6.5 4.5l10 5.5-10 5.5V4.5z"/></svg>'
      : '<svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="7" y1="4" x2="7" y2="16"/><line x1="13" y1="4" x2="13" y2="16"/></svg>';
  }

  function bindMediaToggle(videoEl, btnEl) {
    if (!videoEl || !btnEl) return;
    btnEl.addEventListener('click', () => {
      if (videoEl.paused) {
        videoEl.play().catch(() => {});
        setPauseBtnGlyph(btnEl, false);
      } else {
        videoEl.pause();
        setPauseBtnGlyph(btnEl, true);
      }
    });
  }

  /* ==================== Section 2: SuperMimic 3-Video Shared-Clock Closer Look + FP32 Jacobian ==================== */
  const JAC_ROWS = ['Vx', 'g_x', 'Z_rel', 'ω_whL', 'ω_hLf', 'V_eff'];
  const JAC_COLS = ['ΔL_f', 'ΔL_b', 'ΔL_w', 'ΔR_f', 'ΔR_b', 'ΔR_w'];

  const FALLBACK_JAC_SNAPSHOTS = {
    leap_apex: [
      [0.014, -0.012, 0.168, 0.013, -0.011, 0.165],
      [-0.088, 0.082, 0.124, -0.086, 0.080, 0.122],
      [0.095, -0.091, 0.012, 0.094, -0.089, 0.011],
      [-0.022, 0.019, 0.342, -0.008, 0.007, 0.014],
      [0.412, -0.105, -0.024, 0.018, -0.012, -0.005],
      [-0.245, -0.238, -0.042, -0.241, -0.235, -0.041]
    ],
    high_speed_sprint: [
      [0.042, -0.038, 0.236, 0.041, -0.037, 0.234],
      [-0.146, 0.139, 0.218, -0.144, 0.137, 0.215],
      [0.128, -0.122, 0.024, 0.126, -0.120, 0.023],
      [-0.035, 0.031, 0.388, -0.012, 0.010, 0.019],
      [0.376, -0.094, -0.038, 0.015, -0.011, -0.008],
      [-0.312, -0.298, -0.056, -0.309, -0.295, -0.055]
    ],
    low_mu_braking: [
      [0.018, -0.016, 0.074, 0.017, -0.015, 0.072],
      [-0.118, 0.112, 0.068, -0.116, 0.110, 0.066],
      [0.108, -0.104, 0.009, 0.107, -0.102, 0.009],
      [-0.019, 0.017, 0.465, -0.006, 0.005, 0.012],
      [0.354, -0.088, -0.019, 0.014, -0.010, -0.004],
      [-0.368, -0.352, -0.064, -0.364, -0.349, -0.063]
    ]
  };

  let refreshWmViewerLocale = () => {};

  function getActiveJacMatrix() {
    const snaps = state.wmData && state.wmData.jacobian_snapshots;
    if (snaps && snaps[state.jacSnapKey] && Array.isArray(snaps[state.jacSnapKey].matrix)) {
      return snaps[state.jacSnapKey].matrix;
    }
    return FALLBACK_JAC_SNAPSHOTS[state.jacSnapKey] || FALLBACK_JAC_SNAPSHOTS.leap_apex;
  }

  function drawJacobianHeatmap() {
    const canvas = $('#jacCanvas');
    if (!canvas) return;
    const mat = getActiveJacMatrix();

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssSize = 184;
    if (canvas.width !== Math.round(cssSize * dpr)) {
      canvas.width = Math.round(cssSize * dpr);
      canvas.height = Math.round(cssSize * dpr);
    }
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssSize, cssSize);

    const isDark = state.theme === 'dark';
    const labelSec = getCssToken('--label-secondary', isDark ? '#98989d' : '#6e6e73');
    const borderCol = getCssToken('--separator', isDark ? '#38383a' : '#d2d2d7');
    const labelMain = getCssToken('--label', isDark ? '#f5f5f7' : '#1d1d1f');

    const padL = 34;
    const padT = 20;
    const gridW = cssSize - padL - 4;
    const gridH = cssSize - padT - 4;
    const cellW = gridW / 6;
    const cellH = gridH / 6;

    const rowMax = new Float64Array(6);
    for (let r = 0; r < 6; r++) {
      let mRow = 1e-4;
      for (let c = 0; c < 6; c++) {
        mRow = Math.max(mRow, Math.abs(mat[r][c]));
      }
      rowMax[r] = mRow;
    }

    ctx.font = '500 8.5px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillStyle = labelSec;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let c = 0; c < 6; c++) {
      ctx.fillText(JAC_COLS[c], padL + (c + 0.5) * cellW, 10);
    }
    ctx.textAlign = 'right';
    for (let r = 0; r < 6; r++) {
      ctx.fillText(JAC_ROWS[r], padL - 4, padT + (r + 0.5) * cellH);
    }

    for (let r = 0; r < 6; r++) {
      for (let c = 0; c < 6; c++) {
        const v = mat[r][c];
        const norm = clamp(v / rowMax[r], -1, 1);
        const mag = Math.pow(Math.abs(norm), 0.72);
        const base = isDark ? [34, 36, 40] : [244, 245, 248];
        const target = norm >= 0
          ? (isDark ? [10, 132, 255] : [0, 113, 227])
          : (isDark ? [255, 69, 58] : [232, 58, 48]);
        const rgb = base.map((b, i) => Math.round(b + (target[i] - b) * mag));

        const x = padL + c * cellW + 1;
        const y = padT + r * cellH + 1;
        ctx.fillStyle = `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
        ctx.beginPath();
        ctx.roundRect(x, y, cellW - 2, cellH - 2, 3);
        ctx.fill();

        if (state.jacHoverCell && state.jacHoverCell.r === r && state.jacHoverCell.c === c) {
          ctx.strokeStyle = labelMain;
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    }

    ctx.strokeStyle = borderCol;
    ctx.lineWidth = 0.75;
    ctx.strokeRect(padL, padT, gridW, gridH);
    ctx.restore();
  }

  function updateJacHoverReadout() {
    const info = $('#jacHoverInfo');
    if (!info) return;
    if (!state.jacHoverCell) {
      info.textContent = COPY[state.lang]['wm.jacHover'];
      return;
    }
    const mat = getActiveJacMatrix();
    const { r, c } = state.jacHoverCell;
    const val = mat[r][c];
    info.textContent = `∂${JAC_ROWS[r]} / ∂${JAC_COLS[c]} = ${val >= 0 ? '+' : ''}${val.toFixed(4)}`;
  }

  function initWmCloserLook() {
    const chips = $$('#chips .chip');
    const vwDesc = $('#vwDesc');
    const rail = $('#rail');
    const vids = $$('#wmStageBox video');
    if (!vids.length || !rail) return;

    let vid = vids.find((v) => v.classList.contains('on')) || vids[0];
    const vLabel = vid.getAttribute('aria-label') || 'World-model viewer';
    const scrub = $('#scrub');
    const scrubMotion = $('#scrubMotion');
    const scrubSec = $('#scrubSec');
    const stageRead = $('#stageRead');
    const ticks = $('#ticks');
    const sPlay = $('#scrubPlay');
    const sIcon = $('#scrubIcon');
    const rsegs = $$('#rtrack .rseg');
    const vBox = $('#wmStageBox');
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

    let FPS = 30;
    let dur = 9.20;
    let POSTER = 1.30;
    let MOTIONS = [
      { name_zh: '高腿跃起', name_en: 'Dynamic leap', tick_zh: '跃起', tick_en: 'Leap', f0: 0 },
      { name_zh: '冲刺与急刹', name_en: 'Sprint & stop', tick_zh: '冲刺', tick_en: 'Sprint', f0: 126 }
    ];
    let T_OFF = [1.20, 5.70];
    let SLIP = 6.80;
    const GAP = 3;

    let sRaf = 0, vPlaying = false, swap = 0, vwWant = !reduce.matches, vwSeen = false, curM = -1, fadeT = 0;

    function motionName(k, short) {
      const m = MOTIONS[k] || MOTIONS[0];
      if (state.lang === 'en') return short ? m.tick_en : m.name_en;
      return short ? m.tick_zh : m.name_zh;
    }

    function nFrames() { return Math.round(dur * FPS); }
    function mStart(k) { return MOTIONS[k].f0 / FPS; }
    function mEnd(k) { return k + 1 < MOTIONS.length ? mStart(k + 1) : dur; }
    function atEnd(v) { return v.ended || (v.duration > 0 && v.currentTime >= v.duration - 0.008); }
    function nearEnd(v) { return v.duration > 0 && v.currentTime >= v.duration - 0.25; }

    function openChip(chip) {
      chips.forEach((c) => {
        const on = c === chip;
        if (on) c.setAttribute('data-open', '');
        else c.removeAttribute('data-open');
        const b = c.querySelector('button');
        if (b) b.setAttribute('aria-pressed', String(on));
      });
      const p = chip.querySelector('p');
      if (vwDesc && p) vwDesc.innerHTML = p.innerHTML;
      const mode = chip.getAttribute('data-layer') || 'off';
      state.wmMode = mode;
      rail.setAttribute('data-mode', mode);
    }

    function paintScrub(t) {
      const f = Math.max(0, Math.min(nFrames() - 1, Math.floor(t * FPS + 1e-6)));
      const k = f >= MOTIONS[1].f0 ? 1 : 0;
      const lt = Math.max(0, t - mStart(k)).toFixed(1);
      const last = (k + 1 < MOTIONS.length ? MOTIONS[k + 1].f0 : nFrames()) - 1 - MOTIONS[k].f0;
      if (scrub) scrub.value = String(t);
      if (k !== curM) {
        curM = k;
        if (scrubMotion) scrubMotion.textContent = motionName(k, false);
        $$('#ticks .tn').forEach((e, j) => e.classList.toggle('cur', j === k));
      }
      if (scrubSec) scrubSec.textContent = ` ${lt} s`;
      if (stageRead) stageRead.textContent = `Frame ${f - MOTIONS[k].f0} / ${last}`;
      for (let j = 0; j < rsegs.length; j++) {
        const fill = Math.max(0, Math.min(1, (t - mStart(j)) / Math.max(0.01, mEnd(j) - mStart(j))));
        rsegs[j].style.setProperty('--f', fill.toFixed(4));
      }
    }

    function paintTicks() {
      if (!ticks || rsegs.length < 2) return;
      const W = ticks.clientWidth;
      const pc = (t) => `${((t / dur) * 100).toFixed(3)}%`;
      const cut = pc(mStart(1));
      rsegs[0].style.left = '0';
      rsegs[0].style.width = `calc(${cut} - ${GAP}px)`;
      rsegs[1].style.left = `calc(${cut} + ${GAP}px)`;
      rsegs[1].style.right = '0';

      const rkOff = $$('#rtrack .rk-off');
      const rmOff = $$('#rmarks .rm-off');
      const rkSlip = $('#rtrack .rk-slip');
      const rmSlip = $('#rmSlip');
      T_OFF.forEach((t, j) => {
        if (rkOff[j]) rkOff[j].style.left = pc(t);
        if (rmOff[j]) rmOff[j].style.left = pc(t);
      });
      if (rkSlip) {
        rkSlip.style.left = pc(SLIP);
        rkSlip.style.width = pc(Math.max(0, mEnd(1) - SLIP));
      }
      if (rmSlip) rmSlip.style.left = pc((SLIP + mEnd(1)) / 2);

      if (!W) return;
      const step = W / dur >= 36 ? 1 : 2;
      let html = '';
      MOTIONS.forEach((_, k) => {
        const t0 = mStart(k);
        const leftPx = ((t0 / dur) * W + (k ? GAP : 0)).toFixed(1);
        html += `<span class="tn${k === curM ? ' cur' : ''}" style="left:${leftPx}px">${motionName(k, W < 420)}</span>`;
        for (let q = 1; t0 + q < mEnd(k) - 1e-6; q++) {
          const x = (((t0 + q) / dur) * W).toFixed(1);
          html += `<i style="left:${x}px"></i>`;
          if (q % step === 0) html += `<span class="tl" data-k="${k}" style="left:${x}px">${q} s</span>`;
        }
      });
      ticks.innerHTML = html;

      const names = $$('#ticks .tn');
      let right = 0, seg = -1;
      $$('#ticks .tl').forEach((e) => {
        const k = Number(e.getAttribute('data-k'));
        const w = e.offsetWidth;
        const x = parseFloat(e.style.left);
        if (k !== seg) {
          seg = k;
          right = names[k] ? (names[k].offsetLeft + names[k].offsetWidth) : 0;
        }
        const lim = (k + 1 < names.length && names[k + 1]) ? names[k + 1].offsetLeft : W + 14;
        if (x - w / 2 < right + 8 || x + w / 2 > lim - 8) e.style.display = 'none';
        else right = x + w / 2;
      });
    }

    function setIcon() {
      if (sIcon) sIcon.setAttribute('d', vPlaying ? 'M3 1.5h3v11H3zM8 1.5h3v11H8z' : 'M3 1.5v11l9.5-5.5z');
      if (sPlay) sPlay.setAttribute('aria-label', vPlaying ? 'Pause the video' : 'Play the video');
    }

    function paintSeam(on) {
      if (!vBox) return;
      if (on) {
        clearTimeout(fadeT);
        vBox.classList.add('fade', 'seam');
      } else if (vBox.classList.contains('seam')) {
        vBox.classList.remove('seam');
        clearTimeout(fadeT);
        fadeT = setTimeout(() => vBox.classList.remove('fade'), 280);
      }
    }

    function align() {
      const x = vid.currentTime;
      const e = atEnd(vid);
      vids.forEach((v) => {
        if (v !== vid && v.readyState >= 1 && (e ? !atEnd(v) : Math.abs(v.currentTime - x) > 0.002)) {
          v.currentTime = e ? v.duration : x;
        }
      });
    }

    function follow() {
      if (!vPlaying || vid.paused || vid.seeking || atEnd(vid)) return;
      const x = vid.currentTime;
      vids.forEach((v) => {
        if (v === vid || v.readyState < 1 || v.seeking) return;
        const d = v.currentTime - x;
        if (Math.abs(d) > 0.45) { v.currentTime = x; return; }
        const r = Math.abs(d) < 0.012 ? 1 : Math.round(Math.max(0.5, Math.min(1.5, 1 - 2 * d)) * 20) / 20;
        if (v.playbackRate !== r) v.playbackRate = r;
        if (v.paused && !atEnd(v)) v.play().catch(() => {});
      });
    }

    function vTick() {
      paintScrub(vid.currentTime);
      follow();
      paintSeam(vPlaying && nearEnd(vid));
      sRaf = vPlaying ? requestAnimationFrame(vTick) : 0;
    }

    function play() {
      vPlaying = true;
      vwWant = true;
      setIcon();
      vid.playbackRate = 1;
      vid.play().catch(() => {
        vPlaying = false;
        setIcon();
      });
      if (!sRaf) sRaf = requestAnimationFrame(vTick);
    }

    function pause(keepWant) {
      vPlaying = false;
      if (!keepWant) vwWant = false;
      setIcon();
      paintSeam(false);
      vids.forEach((v) => { v.pause(); v.playbackRate = 1; });
      if (sRaf) cancelAnimationFrame(sRaf);
      sRaf = 0;
      paintScrub(vid.currentTime);
      align();
    }

    function restartAll() {
      vids.forEach((v) => { if (v.readyState >= 1) v.currentTime = 0; });
    }

    function vwSync() {
      if (vwWant && vwSeen && !document.hidden) {
        if (!vPlaying) {
          if (atEnd(vid)) restartAll();
          play();
        }
      } else if (vPlaying) {
        pause(true);
      }
    }

    vids.forEach((v) => {
      v.addEventListener('ended', () => {
        if (v === vid) {
          restartAll();
          if (vPlaying) play();
          else { setIcon(); paintScrub(0); }
        }
      });
    });

    function showLayer(layer) {
      const next = vids.find((v) => v.getAttribute('data-layer') === layer);
      if (!next || next === vid) return;
      const id = ++swap;
      const ended = atEnd(vid);
      const x = vid.currentTime;
      vid = next;

      function reveal() {
        next.removeEventListener('seeked', reveal);
        if (id !== swap) return;
        vids.forEach((v) => {
          v.classList.toggle('on', v === next);
          if (v === next) {
            v.removeAttribute('aria-hidden');
            v.setAttribute('aria-label', vLabel);
          } else {
            v.setAttribute('aria-hidden', 'true');
            v.removeAttribute('aria-label');
          }
        });
        if (vPlaying && !atEnd(next)) play();
        else { vPlaying = false; pause(true); }
      }

      const ready = next.readyState >= 2 && !next.seeking;
      if (ready && (ended ? atEnd(next) : (vPlaying ? (!next.paused && Math.abs(next.currentTime - x) <= 0.05) : Math.abs(next.currentTime - x) <= 0.01))) {
        reveal();
        return;
      }
      vids.forEach((v) => v.pause());
      next.addEventListener('seeked', reveal);
      const seek = () => { next.currentTime = ended ? next.duration : x; };
      if (next.readyState >= 1) seek();
      else { next.addEventListener('loadedmetadata', seek, { once: true }); next.load(); }
    }

    chips.forEach((c) => {
      const btn = c.querySelector('button');
      if (btn) {
        btn.addEventListener('click', () => {
          openChip(c);
          showLayer(c.getAttribute('data-layer'));
        });
      }
    });

    function onMeta() {
      if (Number.isFinite(vid.duration) && vid.duration > 0) {
        dur = vid.duration;
        if (scrub) scrub.max = String(dur);
        paintTicks();
      }
      paintScrub(vid.currentTime);
    }
    if (vid.readyState >= 1) onMeta();
    else vid.addEventListener('loadedmetadata', onMeta, { once: true });

    let sTo = -1, sRq = 0;
    function scrubSeek() {
      sRq = 0;
      if (sTo < 0) return;
      if (vid.seeking) { sRq = requestAnimationFrame(scrubSeek); return; }
      vid.currentTime = sTo;
      sTo = -1;
    }

    // Hydrate #closer studio clips into in-memory Blob URLs so random-access frame scrubbing
    // and instant mode-pill swaps work 100% frame-accurately even on static servers without HTTP 206 Range support.
    vids.forEach((v) => {
      const rawSrc = v.getAttribute('src');
      if (!rawSrc || rawSrc.startsWith('blob:')) return;
      fetch(rawSrc)
        .then((r) => (r.ok ? r.blob() : null))
        .then((blob) => {
          if (!blob) return;
          const tPrev = v.currentTime || 0;
          const wasActivePlaying = (v === vid && vPlaying);
          const blobUrl = URL.createObjectURL(blob);
          v.src = blobUrl;
          const restore = () => {
            if (tPrev > 0.005) v.currentTime = Math.min(tPrev, v.duration || dur);
            if (wasActivePlaying) v.play().catch(() => {});
          };
          if (v.readyState >= 1) restore();
          else v.addEventListener('loadedmetadata', restore, { once: true });
        })
        .catch(() => {});
    });

    if (scrub) {
      scrub.addEventListener('input', () => {
        const t = Number(scrub.value);
        if (vPlaying) pause(false);
        sTo = t;
        paintScrub(t);
        if (!sRq) sRq = requestAnimationFrame(scrubSeek);
      });
      scrub.addEventListener('change', () => {
        if (sRq) cancelAnimationFrame(sRq);
        sRq = 0; sTo = -1;
        vid.currentTime = Number(scrub.value);
        align();
      });
    }

    if (sPlay) {
      sPlay.addEventListener('click', () => {
        if (vPlaying) pause(false);
        else if (atEnd(vid)) { restartAll(); vwSeen = true; play(); }
        else play();
      });
    }

    refreshWmViewerLocale = () => {
      const open = chips.find((c) => c.hasAttribute('data-open')) || chips[0];
      if (open && vwDesc) {
        const p = open.querySelector('p');
        if (p) vwDesc.innerHTML = p.innerHTML;
      }
      curM = -1;
      paintTicks();
      paintScrub(vid.currentTime || 0);
    };

    openChip(chips.find((c) => c.hasAttribute('data-open')) || chips[0]);
    paintTicks();
    paintScrub(0);
    window.addEventListener('resize', () => requestAnimationFrame(paintTicks));

    if ('IntersectionObserver' in window && vBox) {
      new IntersectionObserver((es) => {
        vwSeen = es[0].intersectionRatio >= 0.45;
        vwSync();
      }, { threshold: [0, 0.45] }).observe(vBox);
    } else {
      vwSeen = true;
      vwSync();
    }
    document.addEventListener('visibilitychange', vwSync);

    if (reduce.matches) {
      const hold = () => { vids.forEach((v) => { v.currentTime = Math.min(POSTER, dur); }); paintScrub(vid.currentTime); };
      if (vid.readyState >= 1) hold();
      else vid.addEventListener('loadedmetadata', hold, { once: true });
    }

    // Wire 6x6 Jacobian snapshot selector & hover canvas
    $$('#jacSnapSeg .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.jacSnapKey = btn.getAttribute('data-jsnap') || 'leap_apex';
        $$('#jacSnapSeg .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
        drawJacobianHeatmap();
        updateJacHoverReadout();
      });
    });

    const jacCanvas = $('#jacCanvas');
    if (jacCanvas) {
      jacCanvas.addEventListener('pointermove', (e) => {
        const rect = jacCanvas.getBoundingClientRect();
        const scale = 184 / Math.max(1, rect.width);
        const x = (e.clientX - rect.left) * scale;
        const y = (e.clientY - rect.top) * scale;
        const padL = 34, padT = 20;
        const cellW = (184 - padL - 4) / 6;
        const cellH = (184 - padT - 4) / 6;
        const c = Math.floor((x - padL) / cellW);
        const r = Math.floor((y - padT) / cellH);
        state.jacHoverCell = (r >= 0 && r < 6 && c >= 0 && c < 6) ? { r, c } : null;
        drawJacobianHeatmap();
        updateJacHoverReadout();
      });
      jacCanvas.addEventListener('pointerleave', () => {
        state.jacHoverCell = null;
        drawJacobianHeatmap();
        updateJacHoverReadout();
      });
    }
    drawJacobianHeatmap();

    fetch('assets/data/jadewm_wm_overlay.json?v=20261223c')
      .then((r) => r.json())
      .then((meta) => {
        state.wmData = meta;
        if (meta.fps) FPS = meta.fps;
        if (meta.duration_s) {
          dur = meta.duration_s;
          if (scrub) scrub.max = String(dur);
        }
        if (meta.poster_time_s) POSTER = meta.poster_time_s;
        if (Array.isArray(meta.motions) && meta.motions.length === 2) MOTIONS = meta.motions;
        if (Array.isArray(meta.t_off_s)) T_OFF = meta.t_off_s;
        if (typeof meta.slip_start_s === 'number') SLIP = meta.slip_start_s;
        curM = -1;
        paintTicks();
        paintScrub(vid.currentTime || 0);
        drawJacobianHeatmap();
      })
      .catch(() => {
        drawJacobianHeatmap();
      });
  }

  /* ==================== Section 3: Architecture Diagram & Scroll Wires ==================== */
  function renderArchInspector() {
    const item = ARCH_DETAILS[state.archNode] || ARCH_DETAILS.fit;
    const copy = item[state.lang];
    const titleEl = $('#archTitle');
    const textEl = $('#archText');
    const badgeEl = $('#archBadge');
    if (titleEl) titleEl.textContent = copy.title;
    if (textEl) textEl.textContent = copy.text;
    if (badgeEl) badgeEl.textContent = item.badge;
  }

  function initArchSection() {
    $$('#archTabs .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.arch;
        state.archTab = tab;
        $$('#archTabs .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
        const loopWrap = $('#archLoopWrap');
        const greyWrap = $('#archGreyWrap');
        if (loopWrap) loopWrap.style.display = tab === 'loop' ? 'block' : 'none';
        if (greyWrap) greyWrap.style.display = tab === 'greybox' ? 'block' : 'none';

        state.archNode = tab === 'loop' ? 'fit' : 'bus2k';
        $$('.arch-node').forEach((g) => g.classList.toggle('selected', g.dataset.node === state.archNode));
        prepareArchWires();
        renderArchInspector();
      });
    });

    $$('.arch-node').forEach((node) => {
      node.addEventListener('click', () => {
        state.archNode = node.dataset.node;
        $$('.arch-node').forEach((g) => g.classList.toggle('selected', g === node));
        renderArchInspector();
      });
    });

    prepareArchWires();
    renderArchInspector();
  }

  function prepareArchWires() {
    $$('.arch-wire-fill').forEach((path) => {
      try {
        const len = path.getTotalLength();
        if (len > 0) {
          path.dataset.len = String(len);
          path.style.strokeDasharray = `${len}`;
          path.style.strokeDashoffset = `${len * 0.15}`;
        }
      } catch (_) {}
    });
  }

  /* ==================== Section 4: Inline Live Neural Imagination Slot ==================== */
  function initSandboxModal() {
    const box = $('#demoBox');
    const cta = $('#demoInlineCta');
    const poster = $('#demoPosterImg');
    const startBtn = $('#startInlineDemoBtn');
    const stopBtn = $('#stopInlineDemoBtn');
    const scrollLaunchers = ['#navDemoBtn', '#heroDemoBtn'].map($).filter(Boolean);

    function startInlineDemo() {
      if (!box) return;
      let frame = $('#demoInlineFrame');
      if (!frame) {
        frame = document.createElement('iframe');
        frame.id = 'demoInlineFrame';
        frame.className = 'demo-inline-frame';
        frame.title = 'JADE-WM Live Neural Imagination';
        frame.src = `demo/index.html?v=20261223c&embedded=1&theme=${encodeURIComponent(state.theme)}&lang=${encodeURIComponent(state.lang)}`;
        box.appendChild(frame);
      }
      if (cta) cta.style.display = 'none';
      if (poster) poster.style.opacity = '0';
      if (stopBtn) stopBtn.hidden = false;
    }

    function stopInlineDemo() {
      const frame = $('#demoInlineFrame');
      if (frame) frame.remove();
      if (cta) cta.style.display = '';
      if (poster) poster.style.opacity = '1';
      if (stopBtn) stopBtn.hidden = true;
    }

    if (startBtn) startBtn.addEventListener('click', startInlineDemo);
    if (stopBtn) stopBtn.addEventListener('click', stopInlineDemo);
    scrollLaunchers.forEach((btn) => {
      btn.addEventListener('click', () => {
        const sec = $('#demo');
        if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'center' });
        startInlineDemo();
      });
    });
  }

  /* ==================== Section 5: Side-by-Side Switcher ==================== */
  function renderComparisonMeta() {
    const item = CMP_ITEMS[state.cmpKey] || CMP_ITEMS.ab_snap;
    const copy = item[state.lang];
    const metricEl = $('#cmpMetric');
    const leftEl = $('#cmpLeftStat');
    const rightEl = $('#cmpRightStat');
    const capEl = $('#cmpCaption');
    if (metricEl) metricEl.textContent = item.metric;
    if (leftEl) leftEl.textContent = copy.left;
    if (rightEl) rightEl.textContent = copy.right;
    if (capEl) capEl.textContent = copy.caption;
  }

  function initComparisonSection() {
    $$('#cmpTabs .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.cmp;
        state.cmpKey = key;
        $$('#cmpTabs .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
        const item = CMP_ITEMS[key] || CMP_ITEMS.ab_snap;
        const vid = $('#cmpVideo');
        const pauseBtn = $('#cmpPauseBtn');
        if (vid) {
          vid.poster = item.poster;
          const src = vid.querySelector('source');
          if (src) src.src = item.video;
          else vid.src = item.video;
          vid.load();
          vid.play().then(() => setPauseBtnGlyph(pauseBtn, false)).catch(() => {});
        }
        renderComparisonMeta();
      });
    });
    renderComparisonMeta();
  }

  /* ==================== Section 6: Scrubbable Interactive Chart ==================== */
  const JACOBIAN_HORIZON_PTS = [
    {
      hLabel: 'H=1 (10 ms)',
      horizonMs: 10,
      mechCos: 0.9466,
      wpSign: 0.9921,
      busCos: 0.9207,
      srC1: 0.580,
      noteZh: '单步解析机电对齐（全 4/4 闸门 PASS）',
      noteEn: 'Single-step electro-mechanical parity (4/4 PASS)'
    },
    {
      hLabel: 'H=4 (40 ms)',
      horizonMs: 40,
      mechCos: 0.8629,
      wpSign: 0.9856,
      busCos: 0.8956,
      srC1: 0.235,
      noteZh: '地形与跳跃 BPTT 黄金时域（Jump cos=0.836）',
      noteEn: 'Terrain & Jump guarded BPTT sweet spot (Jump cos=0.836)'
    },
    {
      hLabel: 'H=8 (80 ms)',
      horizonMs: 80,
      mechCos: 0.7660,
      wpSign: 0.9659,
      busCos: 0.7523,
      srC1: 0.060,
      noteZh: '平地长时域（Flat cos=0.861 / bus=0.986；SR C¹=0.06 不可微）',
      noteEn: 'Flat long horizon (Flat cos=0.861 / bus=0.986; SR C¹=0.06 non-smooth)'
    }
  ];

  function updateCurveHeader() {
    const titleEl = $('#curveTitle');
    const subEl = $('#curveSubtitle');
    if (!titleEl || !subEl) return;
    if (state.curveTab === 'jacobian') {
      titleEl.textContent = state.lang === 'zh'
        ? 'Gate 1B 跨步长雅可比对齐度 (MJ_FD vs WM_AD)'
        : 'Gate 1B Horizon-Jacobian Alignment (MJ_FD vs. WM_AD)';
      subEl.textContent = state.lang === 'zh'
        ? '蓝线：轮→俯仰同号率 · 黑线：机械雅可比余弦 · 绿线：母线电压梯度余弦 · 红虚线：翻身域物理 C¹ 自洽度'
        : 'Blue: Wheel→Pitch Sign · Graphite: Mech Cosine · Green: Cap-Bus V_eff Cosine · Red Dashed: 360° SR C¹ Smoothness';
    } else {
      titleEl.textContent = state.lang === 'zh'
        ? 'Stage 4 单卡 A100 短时域 WM-BPTT 实测收敛日志 (18.6 min · 120 Iters)'
        : 'Stage 4 Single-A100 Guarded WM-BPTT Convergence Log (18.6 min · 120 Iters)';
      subEl.textContent = state.lang === 'zh'
        ? '蓝线：LoRM (v14base) 想象回报 · 黑线：LoRM (H8-Snap) 想象回报 · 灰虚线：175 维特权双 Critic 损失'
        : 'Blue: LoRM (v14base) Imagined Return · Graphite: LoRM (H8-Snap) Return · Gray Dashed: 175-D Twin Critic Loss';
    }
  }

  function getCurvePointCount() {
    if (state.curveTab === 'jacobian') return JACOBIAN_HORIZON_PTS.length;
    const arr = state.curvesData && state.curvesData.bptt_lorm;
    return arr && arr.length ? arr.length : 0;
  }

  function drawInteractiveCurve() {
    const canvas = $('#curveCanvas');
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(320, Math.round(rect.width || 960));
    const cssH = 240;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);

    const colLabel = getCssToken('--label', '#1d1d1f');
    const colSec = getCssToken('--label-secondary', '#6e6e73');
    const colTer = getCssToken('--label-tertiary', '#86868b');
    const colSep = getCssToken('--separator', '#d2d2d7');
    const colBlue = getCssToken('--info', '#0071e3');
    const colBlueSoft = getCssToken('--info-soft', 'rgba(0,113,227,0.10)');
    const colGreen = getCssToken('--success', '#248a3d');
    const colRed = getCssToken('--danger', '#d70015');

    const padL = 48, padR = 24, padT = 22, padB = 34;
    const plotW = cssW - padL - padR;
    const plotH = cssH - padT - padB;

    // Horizontal subtle hairlines
    ctx.font = '500 11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textBaseline = 'middle';

    if (state.curveTab === 'jacobian') {
      const pts = JACOBIAN_HORIZON_PTS;
      const activeIdx = clamp(state.curveIdx, 0, pts.length - 1);
      state.curveIdx = activeIdx;

      for (let g = 0; g <= 4; g++) {
        const val = g * 0.25;
        const y = padT + plotH * (1 - val);
        ctx.strokeStyle = colSep;
        ctx.lineWidth = g === 0 ? 1 : 0.7;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();

        ctx.fillStyle = colSec;
        ctx.textAlign = 'right';
        ctx.fillText(val.toFixed(2), padL - 10, y);
      }

      const xAt = (i) => padL + (i / (pts.length - 1)) * plotW;
      const yAt = (v) => padT + plotH * (1 - clamp(v, 0, 1.02));

      // Highlight H=4 (40 ms) sweet-spot band
      const xSweet = xAt(1);
      ctx.fillStyle = colBlueSoft;
      ctx.beginPath();
      ctx.roundRect(xSweet - 46, padT, 92, plotH, 8);
      ctx.fill();

      ctx.fillStyle = colBlue;
      ctx.textAlign = 'center';
      ctx.fillText(state.lang === 'zh' ? 'H=4 地形黄金窗' : 'H=4 Guarded Sweet Spot', xSweet, padT + 12);

      const seriesList = [
        { key: 'wpSign', color: colBlue, dash: [], width: 2.5 },
        { key: 'mechCos', color: colLabel, dash: [], width: 2.4 },
        { key: 'busCos', color: colGreen, dash: [], width: 2.1 },
        { key: 'srC1', color: colRed, dash: [5, 4], width: 2.0 }
      ];

      // Active scrubber hairline
      const ax = xAt(activeIdx);
      ctx.strokeStyle = colTer;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(ax, padT);
      ctx.lineTo(ax, padT + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      seriesList.forEach((s) => {
        ctx.strokeStyle = s.color;
        ctx.lineWidth = s.width;
        ctx.setLineDash(s.dash);
        ctx.beginPath();
        pts.forEach((p, i) => {
          const px = xAt(i), py = yAt(p[s.key]);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
        ctx.setLineDash([]);

        pts.forEach((p, i) => {
          const px = xAt(i), py = yAt(p[s.key]);
          ctx.fillStyle = s.color;
          ctx.beginPath();
          ctx.arc(px, py, i === activeIdx ? 4.8 : 3.2, 0, Math.PI * 2);
          ctx.fill();
        });
      });

      ctx.fillStyle = colSec;
      ctx.textAlign = 'center';
      pts.forEach((p, i) => {
        ctx.fillStyle = i === activeIdx ? colLabel : colSec;
        ctx.fillText(p.hLabel, xAt(i), padT + plotH + 18);
      });

      const cur = pts[activeIdx];
      const readout = $('#curveReadout');
      if (readout) {
        readout.textContent = `${cur.hLabel} · Mech cos=${cur.mechCos.toFixed(3)} · Wheel→Pitch=${(cur.wpSign * 100).toFixed(1)}% · Bus cos=${cur.busCos.toFixed(3)} · SR C¹=${cur.srC1.toFixed(2)} — ${state.lang === 'zh' ? cur.noteZh : cur.noteEn}`;
      }
    } else {
      const pts = (state.curvesData && state.curvesData.bptt_lorm) || [];
      if (!pts.length) {
        ctx.restore();
        return;
      }
      const activeIdx = clamp(state.curveIdx, 0, pts.length - 1);
      state.curveIdx = activeIdx;

      const minY = 14.0, maxY = 40.0;
      for (let g = 0; g <= 4; g++) {
        const val = minY + (g / 4) * (maxY - minY);
        const y = padT + plotH * (1 - g / 4);
        ctx.strokeStyle = colSep;
        ctx.lineWidth = g === 0 ? 1 : 0.7;
        ctx.beginPath();
        ctx.moveTo(padL, y);
        ctx.lineTo(padL + plotW, y);
        ctx.stroke();

        ctx.fillStyle = colSec;
        ctx.textAlign = 'right';
        ctx.fillText(val.toFixed(0), padL - 10, y);
      }

      const xAt = (i) => padL + (i / Math.max(1, pts.length - 1)) * plotW;
      const yAt = (v) => padT + plotH * (1 - clamp((v - minY) / (maxY - minY), 0, 1));
      const yCrit = (cLoss) => {
        // Map critic loss 8.5..11.5 cleanly onto plot height
        return padT + plotH * (1 - clamp((cLoss - 8.2) / (11.8 - 8.2), 0.05, 0.95));
      };

      // Scrubber vertical line
      const ax = xAt(activeIdx);
      ctx.strokeStyle = colTer;
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(ax, padT);
      ctx.lineTo(ax, padT + plotH);
      ctx.stroke();
      ctx.setLineDash([]);

      // Critic loss dashed
      ctx.strokeStyle = colTer;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      pts.forEach((p, i) => {
        const px = xAt(i), py = yCrit(p.crit_loss);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.setLineDash([]);

      // H8 return line
      ctx.strokeStyle = colLabel;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      pts.forEach((p, i) => {
        const px = xAt(i), py = yAt(p.bptt_ret_h8);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();

      // v14base return line (primary blue)
      ctx.strokeStyle = colBlue;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      pts.forEach((p, i) => {
        const px = xAt(i), py = yAt(p.bptt_ret);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();

      const cur = pts[activeIdx];
      [
        { y: yAt(cur.bptt_ret), c: colBlue },
        { y: yAt(cur.bptt_ret_h8), c: colLabel },
        { y: yCrit(cur.crit_loss), c: colTer }
      ].forEach((d) => {
        ctx.fillStyle = d.c;
        ctx.beginPath();
        ctx.arc(ax, d.y, 4.4, 0, Math.PI * 2);
        ctx.fill();
      });

      ctx.fillStyle = colSec;
      [0, 29, 59, 89, pts.length - 1].forEach((idx) => {
        if (idx < pts.length) {
          const p = pts[idx];
          ctx.textAlign = idx === 0 ? 'left' : (idx === pts.length - 1 ? 'right' : 'center');
          ctx.fillText(`It ${p.it} (${p.min_wall.toFixed(1)}m)`, xAt(idx), padT + plotH + 18);
        }
      });

      const readout = $('#curveReadout');
      if (readout) {
        readout.textContent = `Iter ${cur.it}/120 (${cur.min_wall.toFixed(2)} min) · Return(v14base)=${cur.bptt_ret.toFixed(2)} · Return(H8)=${cur.bptt_ret_h8.toFixed(2)} · CriticLoss=${cur.crit_loss.toFixed(2)} · EdgeAtten=${cur.att_rate.toFixed(1)}%`;
      }
    }

    ctx.restore();
  }

  function initCurveSection() {
    $$('#curveTabs .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.curveTab = btn.dataset.curve;
        $$('#curveTabs .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
        state.curveIdx = state.curveTab === 'jacobian' ? 1 : 119;
        updateCurveHeader();
        drawInteractiveCurve();
      });
    });

    const canvas = $('#curveCanvas');
    if (canvas) {
      const scrubAtClientX = (clientX) => {
        const count = getCurvePointCount();
        if (count <= 1) return;
        const rect = canvas.getBoundingClientRect();
        const padL = 48, padR = 24;
        const plotW = Math.max(1, rect.width - padL - padR);
        const u = clamp((clientX - rect.left - padL) / plotW, 0, 1);
        const idx = Math.round(u * (count - 1));
        if (idx !== state.curveIdx) {
          state.curveIdx = idx;
          drawInteractiveCurve();
        }
      };

      canvas.addEventListener('pointermove', (e) => scrubAtClientX(e.clientX));
      canvas.addEventListener('pointerdown', (e) => scrubAtClientX(e.clientX));
      canvas.addEventListener('keydown', (e) => {
        const count = getCurvePointCount();
        if (!count) return;
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          state.curveIdx = clamp(state.curveIdx - 1, 0, count - 1);
          drawInteractiveCurve();
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          state.curveIdx = clamp(state.curveIdx + 1, 0, count - 1);
          drawInteractiveCurve();
        }
      });
    }

    fetch('assets/data/jadewm_curves.json')
      .then((r) => r.json())
      .then((json) => {
        state.curvesData = json;
        updateCurveHeader();
        drawInteractiveCurve();
      })
      .catch(() => {
        updateCurveHeader();
        drawInteractiveCurve();
      });
  }

  /* ==================== Benchmark Bars ==================== */
  function renderBenchmarks() {
    const suite = BENCHMARKS[state.benchTab] || BENCHMARKS.wmfidelity;
    const subEl = $('#benchSub');
    const legEl = $('#benchLegend');
    const listEl = $('#benchList');
    if (subEl) subEl.textContent = suite.sub[state.lang];
    if (legEl) legEl.textContent = suite.legend[state.lang];
    if (!listEl) return;

    listEl.classList.remove('bars-in');
    listEl.innerHTML = suite.rows.map((r) => `
      <div class="bench-row">
        <div class="bench-name">
          <strong>${state.lang === 'zh' ? r.zh : r.en}</strong>
          <span>${r.tag}</span>
        </div>
        <div class="bar-pair">
          <div class="bar-line">
            <div class="bar-bg"><div class="bar-val-fill base" style="width:${r.basePct}%"></div></div>
            <span class="bar-num">${r.baseTxt}</span>
          </div>
          <div class="bar-line">
            <div class="bar-bg"><div class="bar-val-fill ours" style="width:${r.oursPct}%"></div></div>
            <span class="bar-num ours">${r.oursTxt}</span>
          </div>
        </div>
        <div class="bench-gain">${r.gain}</div>
      </div>
    `).join('');

    requestAnimationFrame(() => {
      requestAnimationFrame(() => listEl.classList.add('bars-in'));
    });
  }

  function initBenchmarkTabs() {
    $$('#benchTabs .seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.benchTab = btn.dataset.bench;
        $$('#benchTabs .seg-btn').forEach((b) => b.classList.toggle('active', b === btn));
        renderBenchmarks();
      });
    });
    renderBenchmarks();
  }

  /* ==================== Section 7: Borderless FAQ & Section 8: BibTeX ==================== */
  function renderFaqList() {
    const list = $('#faqList');
    const allBtn = $('#faqAllBtn');
    if (!list) return;

    const prevOpen = new Set(
      $$('#faqList .faq-row[data-open="true"]').map((el) => Number(el.dataset.idx))
    );
    if (prevOpen.size === 0 && !state.faqAllOpen) prevOpen.add(0);

    list.innerHTML = FAQS.map((item, idx) => {
      const copy = item[state.lang];
      const isOpen = state.faqAllOpen || prevOpen.has(idx);
      return `
        <div class="faq-row" data-idx="${idx}" data-open="${isOpen ? 'true' : 'false'}">
          <button class="faq-q" type="button" aria-expanded="${isOpen ? 'true' : 'false'}">
            <span>${copy.q}</span>
            <svg class="faq-plus" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">
              <path d="M10 4v12M4 10h12"/>
            </svg>
          </button>
          <div class="faq-a">${copy.a}</div>
        </div>
      `;
    }).join('');

    $$('#faqList .faq-row').forEach((row) => {
      const btn = row.querySelector('.faq-q');
      if (!btn) return;
      btn.addEventListener('click', () => {
        const next = row.getAttribute('data-open') !== 'true';
        row.setAttribute('data-open', next ? 'true' : 'false');
        btn.setAttribute('aria-expanded', next ? 'true' : 'false');
        const everyOpen = $$('#faqList .faq-row').every((r) => r.getAttribute('data-open') === 'true');
        state.faqAllOpen = everyOpen;
        if (allBtn) {
          allBtn.textContent = COPY[state.lang][everyOpen ? 'faq.collapse' : 'faq.expand'];
        }
      });
    });

    if (allBtn) {
      allBtn.textContent = COPY[state.lang][state.faqAllOpen ? 'faq.collapse' : 'faq.expand'];
    }
  }

  function initFaqAndBibtex() {
    const allBtn = $('#faqAllBtn');
    if (allBtn) {
      allBtn.addEventListener('click', () => {
        state.faqAllOpen = !state.faqAllOpen;
        $$('#faqList .faq-row').forEach((row) => {
          row.setAttribute('data-open', state.faqAllOpen ? 'true' : 'false');
          const b = row.querySelector('.faq-q');
          if (b) b.setAttribute('aria-expanded', state.faqAllOpen ? 'true' : 'false');
        });
        allBtn.textContent = COPY[state.lang][state.faqAllOpen ? 'faq.collapse' : 'faq.expand'];
      });
    }
    renderFaqList();

    const copyBtn = $('#copyBibBtn');
    const codeEl = $('#bibtexCode');
    if (copyBtn && codeEl) {
      copyBtn.addEventListener('click', () => {
        const txt = codeEl.textContent || '';
        navigator.clipboard?.writeText(txt).then(() => {
          copyBtn.textContent = COPY[state.lang]['cite.copied'];
          setTimeout(() => {
            copyBtn.textContent = COPY[state.lang]['cite.copy'];
          }, 1600);
        }).catch(() => {});
      });
    }
  }

  /* ==================== Scroll Reveal, Nav Highlight & Subtle Stage Motion ==================== */
  function initScrollChoreography() {
    const reveals = $$('.reveal');
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => {
        entries.forEach((ent) => {
          if (ent.isIntersecting) {
            ent.target.classList.add('in');
            io.unobserve(ent.target);
          }
        });
      }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
      reveals.forEach((el) => io.observe(el));
    } else {
      reveals.forEach((el) => el.classList.add('in'));
    }

    const navBar = $('.nav-bar');
    const navLinks = $$('.nav-links a');
    const sections = navLinks
      .map((a) => ({ link: a, sec: document.querySelector(a.getAttribute('href')) }))
      .filter((x) => x.sec);
    const heroCopy = $('.hero-copy');
    const heroMedia = $('.hero-media');
    const stages = $$('.scroll-stage');
    const loopSec = $('#loop');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let ticking = false;
    function onScrollFrame() {
      ticking = false;
      const sy = window.scrollY || 0;
      const vh = Math.max(1, window.innerHeight);

      if (navBar) navBar.classList.toggle('scrolled', sy > 16);

      // Active nav pill tracking
      let activeHref = '';
      for (const item of sections) {
        const r = item.sec.getBoundingClientRect();
        if (r.top <= vh * 0.36) activeHref = item.link.getAttribute('href');
      }
      navLinks.forEach((a) => a.classList.toggle('active', a.getAttribute('href') === activeHref));

      if (reduceMotion) return;

      // Subtle hero parallax
      const heroP = clamp(sy / (vh * 0.72), 0, 1);
      if (heroCopy) heroCopy.style.setProperty('--hero-p', heroP.toFixed(3));
      if (heroMedia) heroMedia.style.setProperty('--hero-p', heroP.toFixed(3));

      // Scroll-stage subtle scale-in
      stages.forEach((st) => {
        const r = st.getBoundingClientRect();
        const enter = clamp((vh - r.top) / (vh * 0.55), 0, 1);
        st.style.setProperty('--stage-p', enter.toFixed(3));
      });

      // Architecture SVG wire progress
      if (loopSec) {
        const r = loopSec.getBoundingClientRect();
        const p = clamp((vh * 0.75 - r.top) / (vh * 0.65), 0, 1);
        $$('.arch-wire-fill').forEach((wire) => {
          const len = Number(wire.dataset.len || 0);
          if (len > 0) {
            const seg = Number(wire.dataset.seg || 0);
            const segP = clamp((p - seg * 0.18) / 0.55, 0, 1);
            wire.style.strokeDashoffset = `${(len * (1 - segP)).toFixed(1)}`;
          }
        });
      }
    }

    window.addEventListener('scroll', () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(onScrollFrame);
      }
    }, { passive: true });

    window.addEventListener('resize', () => {
      drawJacobianHeatmap();
      drawInteractiveCurve();
      onScrollFrame();
    });

    onScrollFrame();
  }

  /* ==================== Boot ==================== */
  function init() {
    const themeBtn = $('#themeBtn');
    if (themeBtn) {
      themeBtn.addEventListener('click', () => {
        applyTheme(state.theme === 'light' ? 'dark' : 'light');
      });
    }

    const langBtn = $('#langBtn');
    if (langBtn) {
      langBtn.addEventListener('click', () => {
        applyLang(state.lang === 'zh' ? 'en' : 'zh');
      });
    }

    bindMediaToggle($('#heroVideo'), $('#heroPauseBtn'));
    bindMediaToggle($('#cmpVideo'), $('#cmpPauseBtn'));

    initWmCloserLook();
    initArchSection();
    initSandboxModal();
    initComparisonSection();
    initCurveSection();
    initBenchmarkTabs();
    initFaqAndBibtex();
    initScrollChoreography();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
