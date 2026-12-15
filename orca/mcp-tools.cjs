const { validateOperation } = require("./sessions.cjs");
const { SecurityError } = require("./security.cjs");

const MCP_PROTOCOL_VERSION = "2024-11-05";
const SERVER_INFO = {
  name: "excalidraw-mathboard-mcp",
  version: "1.0.0",
};

const MCP_TOOLS = [
  {
    name: "get_canvas_context",
    description:
      "Read current MathBoard canvas state (mode, active page, formulas, text notes, ink summary, shapes, interactive objects, selected items, and screenshot artifact metadata).",
    inputSchema: {
      type: "object",
      properties: {
        includeScreenshotMeta: {
          type: "boolean",
          description: "Include latest captured page screenshot artifact metadata",
        },
      },
    },
  },
  {
    name: "insert_formula",
    description:
      "Queue a LaTeX mathematical formula to be rendered via MathJax and inserted onto the teacher canvas after preview confirmation.",
    inputSchema: {
      type: "object",
      required: ["latex"],
      properties: {
        latex: { type: "string", description: "LaTeX expression (without surrounding $$)" },
        x: { type: "number", description: "Optional target X coordinate" },
        y: { type: "number", description: "Optional target Y coordinate" },
        label: { type: "string", description: "Optional short label for preview" },
      },
    },
  },
  {
    name: "draw_geometry",
    description:
      "Queue geometric shapes, axes, curves, segments, circles, polygons, and labels for preview and insertion onto the canvas.",
    inputSchema: {
      type: "object",
      required: ["primitives"],
      properties: {
        title: { type: "string", description: "Diagram title shown in confirmation card" },
        primitives: {
          type: "array",
          minItems: 1,
          maxItems: 200,
          items: {
            type: "object",
            required: ["kind"],
            properties: {
              kind: {
                type: "string",
                enum: [
                  "segment",
                  "arrow",
                  "circle",
                  "ellipse",
                  "rect",
                  "polygon",
                  "point",
                  "text",
                  "axes",
                  "curve",
                ],
              },
              x: { type: "number" },
              y: { type: "number" },
              x1: { type: "number" },
              y1: { type: "number" },
              x2: { type: "number" },
              y2: { type: "number" },
              cx: { type: "number" },
              cy: { type: "number" },
              r: { type: "number" },
              rx: { type: "number" },
              ry: { type: "number" },
              width: { type: "number" },
              height: { type: "number" },
              points: {
                type: "array",
                items: { type: "array", items: { type: "number" } },
              },
              text: { type: "string" },
              label: { type: "string" },
              color: { type: "string" },
              fill: { type: "string" },
              dashed: { type: "boolean" },
              strokeWidth: { type: "number" },
              fontSize: { type: "number" },
            },
          },
        },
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
        title: { type: "string", description: "Page heading / section title" },
        paper: {
          type: "string",
          enum: ["空白", "横线", "方格", "点阵"],
          description: "Paper grid/ruling style",
        },
        format: { type: "string", description: "Paper size such as A4 or B5" },
        landscape: { type: "boolean", description: "Use landscape orientation" },
      },
    },
  },
  {
    name: "modify_object",
    description:
      "Queue modifications (position, size, text, formula LaTeX, color, lock) to an existing canvas element by ID.",
    inputSchema: {
      type: "object",
      required: ["targetId", "patch"],
      properties: {
        targetId: { type: "string", description: "Existing element ID on canvas" },
        patch: {
          type: "object",
          properties: {
            x: { type: "number" },
            y: { type: "number" },
            width: { type: "number" },
            height: { type: "number" },
            text: { type: "string" },
            latex: { type: "string" },
            strokeColor: { type: "string" },
            backgroundColor: { type: "string" },
            opacity: { type: "number" },
            locked: { type: "boolean" },
          },
        },
      },
    },
  },
  {
    name: "insert_courseware",
    description:
      "Queue insertion of an interactive HTML experiment, video, SVG/PNG figure, or PDF courseware object.",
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
    description:
      "Queue an export of the current canvas or A4 page to PNG, SVG, PDF, or Excalidraw/MathBoard JSON artifact.",
    inputSchema: {
      type: "object",
      properties: {
        format: { type: "string", enum: ["png", "svg", "json", "pdf"] },
        saveArtifact: { type: "boolean" },
      },
    },
  },
];

function createMcpToolExecutor({ getCanvasContext, actionQueue, artifacts }) {
  async function executeTool(name, rawArgs = {}, meta = {}) {
    const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
    if (name === "get_canvas_context") {
      const ctx = getCanvasContext();
      if (!ctx) {
        return {
          content: [
            {
              type: "text",
              text: JSON.stringify({
                ok: true,
                synced: false,
                message: "当前尚未收到白板页面同步的上下文，请先在画布侧发送消息或打开 AI 工作台。",
              }),
            },
          ],
        };
      }
      const copy = { ...ctx };
      if (!args.includeScreenshotMeta) delete copy.screenshotArtifactId;
      delete copy.screenshot;
      return {
        content: [{ type: "text", text: JSON.stringify({ ok: true, synced: true, context: copy }) }],
      };
    }

    let opInput = { tool: name, args: { ...args } };
    if (name === "insert_courseware") {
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
      if (opInput.args.kind === "html" && opInput.args.html && !opInput.args.artifactId) {
        const saved = artifacts.saveFromInput({
          name: `${opInput.args.title || "courseware"}.html`,
          type: "html",
          text: opInput.args.html,
          sessionId: meta.sessionId || "",
          source: "mcp-insert_courseware",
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
      create_page: () =>
        `新建页面：${op.args.title} (${op.args.paper})`,
      modify_object: () => `修改对象 ${op.args.targetId}`,
      insert_courseware: () =>
        `插入课件 (${op.args.kind})：${op.args.title}`,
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
            capabilities: {
              tools: { listChanged: false },
            },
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
        return {
          jsonrpc: "2.0",
          id,
          result: { tools: MCP_TOOLS },
        };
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
