const crypto = require("node:crypto");
const { validateOperation } = require("./sessions.cjs");
const { SecurityError } = require("./security.cjs");

const MCP_PROTOCOL_VERSION = "2024-11-05";
const SERVER_INFO = {
  name: "excalidraw-mathboard-mcp",
  version: "2.0.0",
};

const MCP_TOOLS = [
  // ── 13 Core V2.0 Tools ──
  {
    name: "list_notebooks",
    description: "List synced MathBoard notebooks metadata and active document/page IDs.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_current_page",
    description:
      "Read active MathBoard page metadata, documentId, pageId, baseRevision, element versions, and element summaries.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "get_selected_elements",
    description:
      "Read ONLY currently selected canvas elements (formulas, ink, shapes, PDF region, interactive objects) plus elementVersions.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "capture_canvas",
    description:
      "Return latest captured PNG screenshot artifact metadata (or crop region metadata) of current canvas.",
    inputSchema: {
      type: "object",
      properties: {
        scope: { type: "string", enum: ["selection", "page"] },
      },
    },
  },
  {
    name: "read_formula",
    description:
      "Read structured LaTeX and MathObject v2 metadata for a specific formula elementId or all formulas on current page.",
    inputSchema: {
      type: "object",
      properties: {
        elementId: { type: "string" },
      },
    },
  },
  {
    name: "insert_formula",
    description:
      "Queue a LaTeX mathematical formula (upgraded to editable MathObject v2 via MathJax) into teacher confirmation queue.",
    inputSchema: {
      type: "object",
      required: ["latex"],
      properties: {
        latex: { type: "string" },
        x: { type: "number" },
        y: { type: "number" },
        label: { type: "string" },
        documentId: { type: "string" },
        pageId: { type: "string" },
        baseRevision: { type: "number" },
        operationId: { type: "string" },
      },
    },
  },
  {
    name: "insert_geometry",
    description:
      "Queue geometric shapes, axes, curves, segments, circles, polygons, and labels for preview and insertion.",
    inputSchema: {
      type: "object",
      required: ["primitives"],
      properties: {
        title: { type: "string" },
        primitives: { type: "array", minItems: 1, maxItems: 200 },
        documentId: { type: "string" },
        pageId: { type: "string" },
        baseRevision: { type: "number" },
        operationId: { type: "string" },
      },
    },
  },
  {
    name: "insert_graph",
    description:
      "Queue mathematical function graph (expression, domain, key curve primitives) for preview and insertion.",
    inputSchema: {
      type: "object",
      required: ["expression"],
      properties: {
        expression: { type: "string" },
        title: { type: "string" },
        domain: { type: "array", items: { type: "number" } },
        primitives: { type: "array" },
        operationId: { type: "string" },
      },
    },
  },
  {
    name: "insert_image",
    description: "Queue PNG or SVG image artifact insertion onto the canvas.",
    inputSchema: {
      type: "object",
      required: ["title"],
      properties: {
        title: { type: "string" },
        kind: { type: "string", enum: ["png", "svg"] },
        artifactId: { type: "string" },
        url: { type: "string" },
        width: { type: "number" },
        height: { type: "number" },
        operationId: { type: "string" },
      },
    },
  },
  {
    name: "insert_interactive",
    description:
      "Queue interactive HTML experiment, GeoGebra config, or video resource insertion.",
    inputSchema: {
      type: "object",
      required: ["title"],
      properties: {
        title: { type: "string" },
        kind: { type: "string", enum: ["html", "video", "geogebra", "web"] },
        artifactId: { type: "string" },
        url: { type: "string" },
        html: { type: "string" },
        width: { type: "number" },
        height: { type: "number" },
        operationId: { type: "string" },
      },
    },
  },
  {
    name: "create_page",
    description:
      "Queue creation of a new A4 sheet or infinite-canvas section with specified paper ruling.",
    inputSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        paper: { type: "string", enum: ["空白", "横线", "方格", "点阵"] },
        format: { type: "string" },
        landscape: { type: "boolean" },
        operationId: { type: "string" },
      },
    },
  },
  {
    name: "propose_canvas_changes",
    description:
      "Queue an atomic batch of unified CanvasOperation changes bound to documentId, pageId, baseRevision, and expectedElementVersions for preview and conflict-safe confirmation.",
    inputSchema: {
      type: "object",
      required: ["operations"],
      properties: {
        summary: { type: "string" },
        documentId: { type: "string" },
        pageId: { type: "string" },
        baseRevision: { type: "number" },
        taskId: { type: "string" },
        operations: { type: "array", minItems: 1, maxItems: 50 },
      },
    },
  },
  {
    name: "get_task_status",
    description: "Inspect status of an Orca Agent task or queued canvas confirmation batch.",
    inputSchema: {
      type: "object",
      properties: {
        taskId: { type: "string" },
        batchId: { type: "string" },
      },
    },
  },

  // ── Backward-compatible V1.0 Alias Tools ──
  {
    name: "get_canvas_context",
    description:
      "[V1 Alias] Read current MathBoard canvas state (mode, active page, formulas, text notes, ink summary, shapes, interactive objects, selected items).",
    inputSchema: {
      type: "object",
      properties: {
        includeScreenshotMeta: { type: "boolean" },
      },
    },
  },
  {
    name: "draw_geometry",
    description: "[V1 Alias of insert_geometry] Queue geometric shapes and axes for preview.",
    inputSchema: {
      type: "object",
      required: ["primitives"],
      properties: {
        title: { type: "string" },
        primitives: { type: "array", minItems: 1, maxItems: 200 },
      },
    },
  },
  {
    name: "modify_object",
    description:
      "Queue modifications (position, size, text, formula LaTeX, color, lock) to an existing canvas element by ID with version check.",
    inputSchema: {
      type: "object",
      required: ["targetId", "patch"],
      properties: {
        targetId: { type: "string" },
        expectedVersion: { type: "number" },
        patch: { type: "object" },
      },
    },
  },
  {
    name: "insert_courseware",
    description: "[V1 Alias] Queue insertion of HTML experiment, video, SVG/PNG figure, or PDF courseware.",
    inputSchema: {
      type: "object",
      required: ["title", "kind"],
      properties: {
        title: { type: "string" },
        kind: { type: "string", enum: ["html", "video", "svg", "png", "pdf", "web"] },
        artifactId: { type: "string" },
        url: { type: "string" },
        html: { type: "string" },
        width: { type: "number" },
        height: { type: "number" },
      },
    },
  },
  {
    name: "export_canvas",
    description: "Queue an export of current canvas or A4 page to PNG, SVG, PDF, or JSON artifact.",
    inputSchema: {
      type: "object",
      properties: {
        format: { type: "string", enum: ["png", "svg", "json", "pdf"] },
        saveArtifact: { type: "boolean" },
      },
    },
  },
];

function createMcpToolExecutor({ getCanvasContext, actionQueue, artifacts, taskMgr }) {
  async function executeTool(name, rawArgs = {}, meta = {}) {
    const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
    const ctx = getCanvasContext();

    if (name === "list_notebooks") {
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              ok: true,
              notebooks: ctx
                ? [
                    {
                      documentId: ctx.documentId || ctx.page?.documentId || "active-notebook",
                      title: ctx.page?.title || "当前白板",
                      mode: ctx.mode,
                      activePageId: ctx.page?.id || "",
                      totalPages: ctx.page?.totalPages || 1,
                    },
                  ]
                : [],
            }),
          },
        ],
      };
    }

    if (name === "get_current_page" || name === "get_canvas_context") {
      if (!ctx) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ok: true,
                synced: false,
                message: "当前尚未收到白板页面同步的上下文，请先在画布侧打开 AI 工作台。",
              }),
            },
          ],
        };
      }
      const copy = { ...ctx };
      if (!args.includeScreenshotMeta && name === "get_canvas_context") {
        delete copy.screenshotArtifactId;
      }
      delete copy.screenshot;
      return {
        content: [{ type: "text", text: JSON.stringify({ ok: true, synced: true, context: copy }) }],
      };
    }

    if (name === "get_selected_elements") {
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              ok: true,
              documentId: ctx?.documentId || "",
              pageId: ctx?.page?.id || "",
              baseRevision: ctx?.baseRevision || 0,
              selection: ctx?.selection || [],
              elementVersions: ctx?.elementVersions || {},
            }),
          },
        ],
      };
    }

    if (name === "capture_canvas") {
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              ok: Boolean(ctx?.screenshotArtifactId),
              screenshotArtifactId: ctx?.screenshotArtifactId || null,
              updatedAt: ctx?.updatedAt || null,
            }),
          },
        ],
      };
    }

    if (name === "read_formula") {
      const formulas = Array.isArray(ctx?.formulas) ? ctx.formulas : [];
      const found = args.elementId
        ? formulas.filter((f) => f.id === args.elementId)
        : formulas;
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ ok: true, formulas: found }),
          },
        ],
      };
    }

    if (name === "get_task_status") {
      const task = args.taskId && taskMgr ? taskMgr.getTask(args.taskId) : null;
      const batch = args.batchId
        ? actionQueue.list().find((a) => a.id === args.batchId) || null
        : null;
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              ok: Boolean(task || batch),
              task,
              batch,
            }),
          },
        ],
      };
    }

    if (name === "propose_canvas_changes") {
      const rawOps = Array.isArray(args.operations) ? args.operations : [];
      const docId = args.documentId || ctx?.documentId || "active-notebook";
      const pageId = args.pageId || ctx?.page?.id || "active-page";
      const baseRevision = Number.isInteger(args.baseRevision)
        ? args.baseRevision
        : Number(ctx?.baseRevision || 0);
      const normalizedOps = rawOps
        .map((r) =>
          validateOperation({
            ...r,
            documentId: r.documentId || docId,
            pageId: r.pageId || pageId,
            baseRevision: Number.isInteger(r.baseRevision) ? r.baseRevision : baseRevision,
            taskId: r.taskId || args.taskId,
          }),
        )
        .filter(Boolean);
      if (!normalizedOps.length) {
        throw new SecurityError("propose_canvas_changes 包含无效操作", 400, "INVALID_TOOL_ARGS");
      }
      const batch = actionQueue.enqueue({
        sessionId: meta.sessionId || "",
        source: meta.source || "mcp",
        summary: String(args.summary || `AI 提议修改画布 (${normalizedOps.length} 项)`).slice(0, 160),
        operations: normalizedOps,
      });
      if (args.taskId && taskMgr) {
        taskMgr.transition(args.taskId, "waiting_approval", {
          operations: normalizedOps,
        });
      }
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              ok: true,
              status: "pending_confirmation",
              batchId: batch.id,
              operations: normalizedOps.map((o) => ({
                operationId: o.operationId,
                tool: o.tool,
              })),
              summary: batch.summary,
              message: "画布变更方案已生成并绑定版本基线，待教师确认后原子写入。",
            }),
          },
        ],
      };
    }

    let opInput = {
      tool: name,
      operationId: args.operationId || "op_" + crypto.randomBytes(8).toString("hex"),
      documentId: args.documentId || ctx?.documentId,
      pageId: args.pageId || ctx?.page?.id,
      baseRevision: Number.isInteger(args.baseRevision) ? args.baseRevision : ctx?.baseRevision,
      ...(args.expectedVersion !== undefined && args.targetId
        ? { expectedElementVersions: { [args.targetId]: Number(args.expectedVersion) } }
        : {}),
      args: { ...args },
    };

    if (["insert_courseware", "insert_interactive", "insert_image"].includes(name)) {
      if (opInput.args.url && !opInput.args.artifactId) {
        let parsedUrl;
        try {
          parsedUrl = new URL(opInput.args.url);
        } catch {
          throw new SecurityError("课件 URL 格式无效", 400, "INVALID_URL");
        }
        if (!["http:", "https:"].includes(parsedUrl.protocol)) {
          throw new SecurityError("课件 URL 仅支持 HTTP/HTTPS", 400, "INVALID_URL");
        }
      }
      if ((opInput.args.kind === "html" || !opInput.args.kind) && opInput.args.html && !opInput.args.artifactId) {
        const saved = artifacts.saveFromInput({
          name: `${opInput.args.title || "courseware"}.html`,
          type: "html",
          text: opInput.args.html,
          sessionId: meta.sessionId || "",
          source: `mcp-${name}`,
        });
        opInput.args.artifactId = saved.id;
        delete opInput.args.html;
      }
    }

    const op = validateOperation(opInput);
    if (!op) {
      throw new SecurityError(`MCP 工具 ${name} 参数无效`, 400, "INVALID_TOOL_ARGS");
    }

    const summaryBuilders = {
      insert_formula: () =>
        `插入公式 ${op.args.label || String(op.args.latex || "").slice(0, 32)}`,
      draw_geometry: () =>
        `绘制几何图：${op.args.title} (${(op.args.primitives || []).length} 个图元)`,
      insert_geometry: () =>
        `绘制几何图：${op.args.title} (${(op.args.primitives || []).length} 个图元)`,
      insert_graph: () => `绘制函数图像：${op.args.title || op.args.expression}`,
      create_page: () => `新建页面：${op.args.title} (${op.args.paper})`,
      modify_object: () => `修改对象 ${op.args.targetId}`,
      insert_courseware: () => `插入课件 (${op.args.kind})：${op.args.title}`,
      insert_image: () => `插入图像：${op.args.title}`,
      insert_interactive: () => `插入交互对象：${op.args.title}`,
      export_canvas: () => `导出画布 (${op.args.format})`,
    };

    const batch = actionQueue.enqueue({
      sessionId: meta.sessionId || "",
      source: meta.source || "mcp",
      summary: summaryBuilders[name] ? summaryBuilders[name]() : name,
      operations: [op],
    });

    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            ok: true,
            status: "pending_confirmation",
            batchId: batch.id,
            operationId: op.operationId,
            summary: batch.summary,
            message: "操作已加入教师确认预览队列，经教师点击确认后应用到画布。",
          }),
        },
      ],
    };
  }

  async function handleJsonRpc(msg, meta = {}) {
    if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") {
      return {
        jsonrpc: "2.0",
        id: msg?.id ?? null,
        error: { code: -32600, message: "Invalid Request" },
      };
    }
    const id = msg.id;
    const isNotification = id === undefined || id === null;
    try {
      if (msg.method === "initialize") {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion: MCP_PROTOCOL_VERSION,
            capabilities: { tools: { listChanged: false } },
            serverInfo: SERVER_INFO,
          },
        };
      }
      if (msg.method === "notifications/initialized" || msg.method === "notifications/cancelled") {
        return isNotification ? null : { jsonrpc: "2.0", id, result: {} };
      }
      if (msg.method === "ping") {
        return { jsonrpc: "2.0", id, result: {} };
      }
      if (msg.method === "tools/list") {
        return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
      }
      if (msg.method === "tools/call") {
        const name = String(msg.params?.name || "");
        const tool = MCP_TOOLS.find((t) => t.name === name);
        if (!tool) {
          return {
            jsonrpc: "2.0",
            id,
            error: { code: -32601, message: `Unknown tool: ${name}` },
          };
        }
        try {
          const result = await executeTool(name, msg.params?.arguments || {}, meta);
          return { jsonrpc: "2.0", id, result };
        } catch (err) {
          return {
            jsonrpc: "2.0",
            id,
            result: {
              isError: true,
              content: [{ type: "text", text: err.message || "Tool execution error" }],
            },
          };
        }
      }
      if (isNotification) return null;
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Method not found: ${msg.method}` },
      };
    } catch (err) {
      if (isNotification) return null;
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32603, message: err.message || "Internal error" },
      };
    }
  }

  return {
    MCP_TOOLS,
    executeTool,
    handleJsonRpc,
  };
}

module.exports = {
  MCP_TOOLS,
  MCP_PROTOCOL_VERSION,
  SERVER_INFO,
  createMcpToolExecutor,
};
