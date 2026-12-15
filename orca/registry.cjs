const fs = require("node:fs");
const path = require("node:path");
const { SecurityError } = require("./security.cjs");

const VALID_MCP_TOOLS = [
  "list_notebooks",
  "get_current_page",
  "get_selected_elements",
  "capture_canvas",
  "read_formula",
  "insert_formula",
  "insert_geometry",
  "insert_graph",
  "insert_image",
  "insert_interactive",
  "create_page",
  "propose_canvas_changes",
  "get_task_status",
  // V1.0 backward-compatible aliases
  "get_canvas_context",
  "draw_geometry",
  "modify_object",
  "insert_courseware",
  "export_canvas",
];

const VALID_ARTIFACT_TYPES = [
  "png",
  "svg",
  "html",
  "pdf",
  "mp4",
  "latex",
  "geogebra",
  "excalidraw",
  "markdown",
  "mathjson",
];

const BUILTIN_MATH_AGENTS = [
  {
    id: "MathText",
    name: "MathText · 数学板书与解题",
    role: "解题推演与板书排版助教",
    description:
      "专注于数学解题步骤推导、公式 LaTeX 规范化、错题归纳与 A4 结构化板书生成。",
    builtin: true,
    defaultOrcaAgent: "codex",
    allowedTools: [
      "get_canvas_context",
      "insert_formula",
      "create_page",
      "modify_object",
      "export_canvas",
    ],
    artifactTypes: ["latex", "png", "pdf"],
    systemPrompt:
      "你是 MathText 数学教学助教。请先阅读画布上的公式、题干文字与手写摘要，输出清晰的中文分步解析，并在需要上墙板书时调用 insert_formula / create_page 或输出规范的 excalidraw-actions。",
    quickPrompts: [
      { id: "solve-steps", label: "逐步解题", prompt: "请结合当前页面题目或选中的公式，给出完整清晰的中文分步解答，并把关键结论公式插入画布。" },
      { id: "clean-board", label: "生成板书公式", prompt: "将当前页面重点定理、推导链条与结论整理为规范 LaTeX 公式插入到板书合适位置。" },
      { id: "new-summary-page", label: "新建总结页", prompt: "为当前知识点新建一页板书并插入核心公式汇总。" },
    ],
  },
  {
    id: "MathSketch",
    name: "MathSketch · 数学几何绘图",
    role: "平面几何、坐标系与函数图形绘制",
    description:
      "擅长构造三角形、圆、切线、辅助线、坐标系、函数曲线与矢量图并提交教师确认。",
    builtin: true,
    defaultOrcaAgent: "codex",
    allowedTools: [
      "get_canvas_context",
      "draw_geometry",
      "insert_formula",
      "modify_object",
    ],
    artifactTypes: ["svg", "png"],
    systemPrompt:
      "你是 MathSketch 数学几何绘图专家。根据题意优先使用 draw_geometry（支持 segment/arrow/circle/ellipse/rect/polygon/point/text/axes/curve）精确构造几何图形与标注，并在提交画布前保持坐标系比例一致。",
    quickPrompts: [
      { id: "draw-triangle-circle", label: "画几何图", prompt: "请根据当前页面题意用 draw_geometry 绘制标准几何示意图形，标出顶点、辅助线和关键点名称。" },
      { id: "draw-axes-parabola", label: "画函数坐标系", prompt: "请用 draw_geometry 绘制带坐标轴和典型二次函数曲线的示意图形并标注顶点与对称轴。" },
      { id: "annotate-selected", label: "补充几何标注", prompt: "读取当前页面已绘图形上下文，在不遮挡原图的位置补充辅助线说明或公式标签。" },
    ],
  },
  {
    id: "MathVideo",
    name: "MathVideo · 动画与微课制作",
    role: "交互式 HTML 实验、动态课件与微课视频",
    description:
      "生成可嵌入画布的交互式 HTML 教学实验、Reveal/Slidev 课件包、动画脚本及微课资源。",
    builtin: true,
    defaultOrcaAgent: "antigravity",
    allowedTools: [
      "get_canvas_context",
      "insert_courseware",
      "create_page",
      "export_canvas",
    ],
    artifactTypes: ["html", "mp4", "svg", "png"],
    systemPrompt:
      "你是 MathVideo 数学交互微课专家。你可以生成自包含的单文件交互式 HTML 教学课件（纯本地可执行、无外部 CDN 依赖），并通过 insert_courseware 将产物作为交互对象提交到教师画布待确认队列。",
    quickPrompts: [
      { id: "interactive-html", label: "制作交互课件", prompt: "请针对当前画布主题生成一个可调节参数的交互式 HTML 数学演示实验，并通过 insert_courseware 插入待确认队列。" },
      { id: "micro-lesson-script", label: "生成微课分镜", prompt: "根据当前页面知识结构生成 3 分钟数学微课分镜脚本，并附一页动态演示 HTML 产物。" },
    ],
  },
  {
    id: "MathGrader",
    name: "MathGrader · 批改与错因诊断",
    role: "手写步骤检查与批改反馈",
    description:
      "读取页面公式、笔迹框选上下文与截图，定位计算错因并给出订正公式与批注建议。",
    builtin: true,
    defaultOrcaAgent: "codex",
    allowedTools: [
      "get_canvas_context",
      "get_selected_elements",
      "insert_formula",
      "insert_geometry",
      "propose_canvas_changes",
    ],
    artifactTypes: ["latex", "markdown", "png", "pdf"],
    systemPrompt:
      "你是 MathGrader 批改助教。请仔细比对学生或板书中的已知条件与每一步推导，指出正确与错误环节；若发现笔误，可通过 insert_formula 插入订正过程与说明。",
    quickPrompts: [
      { id: "diagnose-page", label: "诊断当前笔迹", prompt: "请结合当前页面上下文和截图检查解答步骤是否正确，若有错漏指出原因并给出订正公式。" },
      { id: "variant-problem", label: "生成变式练习", prompt: "根据当前页面核心错题，设计一道同类型变式训练题并给出解答提示。" },
    ],
  },
  {
    id: "MathGeometry",
    name: "MathGeometry · GeoGebra 动态几何",
    role: "动态几何结构分析与 GeoGebra 构造",
    description: "根据几何条件构造可拖动动态点线圆参数，输出 GeoGebra 或矢量几何图元。",
    builtin: true,
    defaultOrcaAgent: "codex",
    allowedTools: ["get_selected_elements", "insert_geometry", "insert_interactive", "propose_canvas_changes"],
    artifactTypes: ["geogebra", "svg", "png"],
    systemPrompt:
      "你是 MathGeometry 动态几何助教。优先提取已知点/线段/圆锥曲线约束，输出 GeoGebra 构造命令脚本或矢量图元预览方案。",
    quickPrompts: [
      { id: "ggb-locus", label: "构造动态轨迹", prompt: "针对当前几何问题构造可参数调节的动态轨迹演示，输出结构化几何操作。" },
    ],
  },
  {
    id: "MathGraph",
    name: "MathGraph · 函数图像与性质",
    role: "函数分析、极值零点与参数图像生成",
    description: "分析一次/二次/指对/三角/导数函数特征，生成高精度坐标系与函数曲线。",
    builtin: true,
    defaultOrcaAgent: "codex",
    allowedTools: ["read_formula", "insert_graph", "insert_formula", "propose_canvas_changes"],
    artifactTypes: ["svg", "mathjson", "png"],
    systemPrompt:
      "你是 MathGraph 函数分析专家。读取页面函数解析式，计算定义域、单调区间与零点后通过 insert_graph 或 draw_geometry 提交图像预览。",
    quickPrompts: [
      { id: "plot-selected", label: "绘制选中函数图像", prompt: "读取选中公式并生成带坐标轴、渐近线或切线的函数图像。" },
    ],
  },
  {
    id: "MathOCR",
    name: "MathOCR · 多模态公式识别",
    role: "手写笔迹与截图公式结构化转换",
    description: "对截屏或框选手写公式图像进行 LaTeX 结构还原，供教师确认后转正为可编辑公式。",
    builtin: true,
    defaultOrcaAgent: "antigravity",
    allowedTools: ["capture_canvas", "get_selected_elements", "insert_formula"],
    artifactTypes: ["latex", "mathjson"],
    systemPrompt:
      "你是 MathOCR 识别专家。谨慎识别手写或图片中的数学式并给出标准 LaTeX 候选，由教师确认后替换原笔迹。",
    quickPrompts: [
      { id: "ocr-selection", label: "识别选中截图公式", prompt: "请结合画布截图提取手写数学式并输出规范 LaTeX 插入建议。" },
    ],
  },
  {
    id: "MathVerify",
    name: "MathVerify · 推理核验与边界讨论",
    role: "等价性核验、增根检测与分类讨论审查",
    description: "核对多行推导每步等价性，提示定义域漏解、分母非零与参数讨论遗漏。",
    builtin: true,
    defaultOrcaAgent: "codex",
    allowedTools: ["read_formula", "get_selected_elements", "insert_formula"],
    artifactTypes: ["latex", "markdown"],
    systemPrompt:
      "你是 MathVerify 严密性审查专家。逐行检查当前页面公式与推导步骤，指出不等价变形、增根风险及边界情形。",
    quickPrompts: [
      { id: "verify-steps", label: "逐步审查推导等价性", prompt: "检查选中或当前页面推导过程是否存在增根、漏解或隐含条件遗漏。" },
    ],
  },
  {
    id: "MathExercise",
    name: "MathExercise · 分层习题生成",
    role: "基础/提升/拓展分层例题与变式设计",
    description: "依据当前板书知识点自动生成分层练习、阶梯提示与对应解答板书页。",
    builtin: true,
    defaultOrcaAgent: "codex",
    allowedTools: ["get_current_page", "create_page", "insert_formula", "propose_canvas_changes"],
    artifactTypes: ["latex", "markdown", "pdf"],
    systemPrompt:
      "你是 MathExercise 题库与变式设计助教。结合本节课板书内容，设计基础巩固、中档变式与综合压轴三梯次练习题。",
    quickPrompts: [
      { id: "tiered-set", label: "生成分层变式题页", prompt: "新建一页 A4 练习页并按基础/进阶结构排版变式训练与关键公式。" },
    ],
  },
  {
    id: "MathLab",
    name: "MathLab · 交互仿真实验室",
    role: "交互 HTML 实验、数值滑块与规律探究",
    description: "编写纯本地无外部依赖的 HTML5 + Canvas/SVG 交互探究微件。",
    builtin: true,
    defaultOrcaAgent: "antigravity",
    allowedTools: ["get_current_page", "insert_interactive", "insert_courseware", "propose_canvas_changes"],
    artifactTypes: ["html", "svg", "excalidraw"],
    systemPrompt:
      "你是 MathLab 交互实验研发专家。设计单文件自包含 HTML 数学探究实验（支持滑块实时调节与图形反馈），无外网 CDN 依赖。",
    quickPrompts: [
      { id: "param-lab", label: "生成参数滑动实验", prompt: "制作一个含参数滑块和实时图形渲染的自包含交互 HTML 实验并提交插入确认。" },
    ],
  },
];

function createMathAgentRegistry(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const filePath = path.join(dataDir, "math-agents.json");

  function loadCustom() {
    try {
      if (!fs.existsSync(filePath)) return [];
      const arr = JSON.parse(fs.readFileSync(filePath, "utf8"));
      return Array.isArray(arr) ? arr : [];
    } catch {
      return [];
    }
  }

  function saveCustom(list) {
    const tmp = filePath + ".tmp." + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(list, null, 2));
    fs.renameSync(tmp, filePath);
  }

  function list() {
    const custom = loadCustom().map((a) => ({ ...a, builtin: false }));
    return [...BUILTIN_MATH_AGENTS, ...custom];
  }

  function get(id) {
    const target = String(id || "").trim();
    return list().find((a) => a.id === target) || null;
  }

  function register(spec) {
    const id = String(spec?.id || "").trim();
    if (!/^[A-Za-z][A-Za-z0-9_-]{1,31}$/.test(id)) {
      throw new SecurityError("教学 Agent ID 需为 2-32 位字母数字", 400, "INVALID_MATH_AGENT");
    }
    if (BUILTIN_MATH_AGENTS.some((b) => b.id === id)) {
      throw new SecurityError("不能覆盖内置 Math Agent", 400, "BUILTIN_PROTECTED");
    }
    const name = String(spec?.name || id).trim().slice(0, 64);
    const role = String(spec?.role || "自定义数学助教").trim().slice(0, 80);
    const description = String(spec?.description || "").trim().slice(0, 320);
    const defaultOrcaAgent = /^[a-z0-9][a-z0-9_-]{0,31}$/.test(
      String(spec?.defaultOrcaAgent || ""),
    )
      ? String(spec.defaultOrcaAgent)
      : "codex";
    const allowedTools = Array.isArray(spec?.allowedTools)
      ? spec.allowedTools.filter((t) => VALID_MCP_TOOLS.includes(t))
      : ["get_canvas_context", "insert_formula"];
    const artifactTypes = Array.isArray(spec?.artifactTypes)
      ? spec.artifactTypes.filter((t) => VALID_ARTIFACT_TYPES.includes(t))
      : ["latex", "png"];
    const systemPrompt = String(
      spec?.systemPrompt || `你是 ${name} 教学助教。`,
    ).slice(0, 4000);
    const quickPrompts = Array.isArray(spec?.quickPrompts)
      ? spec.quickPrompts.slice(0, 6).map((q, i) => ({
          id: String(q?.id || "q" + (i + 1)).slice(0, 32),
          label: String(q?.label || "快捷任务").slice(0, 24),
          prompt: String(q?.prompt || "").slice(0, 1000),
        }))
      : [];

    const entry = {
      id,
      name,
      role,
      description,
      builtin: false,
      defaultOrcaAgent,
      allowedTools,
      artifactTypes,
      systemPrompt,
      quickPrompts,
      updatedAt: Date.now(),
    };
    const custom = loadCustom().filter((a) => a.id !== id);
    custom.push(entry);
    saveCustom(custom);
    return entry;
  }

  function remove(id) {
    const target = String(id || "").trim();
    if (BUILTIN_MATH_AGENTS.some((b) => b.id === target)) {
      throw new SecurityError("内置 Math Agent 不可删除", 400, "BUILTIN_PROTECTED");
    }
    const custom = loadCustom();
    const next = custom.filter((a) => a.id !== target);
    if (next.length === custom.length) return false;
    saveCustom(next);
    return true;
  }

  function exportPresetsJson(includeBuiltin = false) {
    const items = includeBuiltin ? list() : loadCustom();
    return JSON.stringify(
      {
        format: "mathboard-math-agents",
        schemaVersion: 2,
        exportedAt: Date.now(),
        items,
      },
      null,
      2,
    );
  }

  function importPresetsJson(jsonText) {
    const parsed = JSON.parse(String(jsonText || "{}"));
    const rows = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.items)
        ? parsed.items
        : null;
    if (!rows) {
      throw new SecurityError("无效的 Math Agent 配置 JSON", 400, "INVALID_AGENT_IMPORT");
    }
    const imported = [];
    for (const spec of rows) {
      if (!spec?.id || BUILTIN_MATH_AGENTS.some((b) => b.id === spec.id)) continue;
      imported.push(register(spec));
    }
    return { imported: imported.length, items: imported };
  }

  return {
    list,
    get,
    register,
    remove,
    exportPresetsJson,
    importPresetsJson,
    VALID_MCP_TOOLS,
    VALID_ARTIFACT_TYPES,
  };
}

module.exports = {
  createMathAgentRegistry,
  BUILTIN_MATH_AGENTS,
};
