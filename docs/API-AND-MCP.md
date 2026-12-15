# API 与 MCP 接口

以下路径来自 `orca/bridge.cjs`、`orca/mcp-tools.cjs` 和 `services/sync-server/server.cjs`。参数和返回会随实现变化，复杂对象字段以对应源码校验为准；未经许可不要把教师接口暴露给学生或公网。

## Bridge 访问规则

默认 HTTP `127.0.0.1:5005`；证书可读取时启用 HTTPS，默认 5447，监听地址由 `ORCA_BRIDGE_HTTPS_HOST` 决定。`/health` 不要求 Bearer，但仍受网络与学生角色检查；`POST /v1/auth/local-token` 仅限直接回环且角色 `teacher`、room mode 为 `local` 或 `host`，带转发链或远程代理来源会拒绝。其余请求使用 `Authorization: Bearer <token>`。学生、访客、只读角色被拒绝；非本机/LAN/Tailscale 的明文传输拒绝，远程浏览器 HTTPS Origin 需列入 `ORCA_ALLOWED_ORIGINS`。

**权限限制：** 目前 `enforceAccess` 未在 Bridge 各路由传入 `requiredScope`，因此已签发 Token 的 `scopes` 当前不能可靠地限制读写或管理接口。仅向可信教师设备签发 Token，并在网络层隔离；不要依赖可伪造的角色头或 scope 保障学生隔离。

## Bridge 路由

JSON 错误通常返回 `ok:false`、`code`、`error`；不存在的记录通常 404。除特别标明外，成功响应包含 `ok:true`。表中的 `{id}` 受源码正则格式约束。

| 方法与路径 | 功能、主要输入及返回 |
|---|---|
| GET `/health` | 服务状态、版本与鉴权要求。 |
| POST `/v1/auth/local-token` | 满足本机教师条件时返回主 Token；勿记录响应。 |
| POST `/v1/events/ticket` | 用 Bearer 签发一次性 SSE ticket，30 秒有效。 |
| GET `/v1/events?ticket=…` | SSE，ticket 使用一次；也可直接 Bearer 认证。先发 `ready`，后续包括任务、待确认操作、产物事件。 |
| GET `/v1/capabilities` | Orca 能力；`refresh=1` 刷新缓存。 |
| GET `/v1/network/diagnostics` | 网卡、TLS 状态与当前连接。 |
| GET `/v1/agents` | Agent 列表，可选 `environment`。 |
| GET `/v1/agents/{id}/models` | 模型列表；可选 `worktree`、`environment`、`refresh=1`。 |
| GET、POST `/v1/math-agents` | 教学预设列表；POST 注册预设并返回 `agent`。 |
| DELETE `/v1/math-agents/{id}` | 删除指定教学预设。 |
| GET `/v1/registry/export` | 返回 `json`；`all=1` 包含内置项。 |
| POST `/v1/registry/import` | 导入 `json` 字符串或预设对象，返回导入结果。 |
| GET、POST `/v1/nodes` | 列表或以 body 中 `hostUrl` 等信息创建/更新节点，返回 `node`。 |
| DELETE `/v1/nodes/{id}` | 删除非默认节点。 |
| POST `/v1/nodes/{id}/probe` | 探活并返回节点状态。 |
| POST `/v1/nodes/{id}/activate` | 切换当前节点。 |
| GET `/v1/providers` | Provider 描述和状态；配置存在不代表可执行。 |
| GET `/v1/tasks` | 按 `status`、`sessionId`、`nodeId` 过滤。 |
| GET `/v1/tasks/{id}` | 返回指定 task。 |
| POST `/v1/tasks/{id}/cancel` | 可传 `reason`，返回更新后的 task。 |
| GET `/v1/audit` | 审计记录，`limit` 默认为 100、最多 500。 |
| GET `/v1/tokens` | 返回已签发记录列表，不返回 Token 哈希。 |
| POST `/v1/tokens/issue` | 接受 `label`、`ttlMs`、`scopes`，返回一次性原始 Token 和记录。 |
| POST `/v1/tokens/revoke` | body 的 `id` 或 `token` 用于撤销，返回 `ok`。 |
| GET `/v1/sessions` | 会话列表，可选 `environment`。 |
| POST `/v1/sessions` | 创建会话/派发任务；可附 `canvasContext`，返回创建结果。 |
| GET `/v1/sessions/{id}` | 会话详情；可选 `environment`、`limit`。 |
| POST `/v1/sessions/{id}/messages` | 向会话发送消息；可附 `canvasContext`。 |
| GET `/v1/sessions/{id}/status` | 会话状态，可选 `environment`。 |
| GET、POST `/v1/canvas/context` | 读取或更新最新画布上下文；POST 可保存 PNG 截图产物。 |
| POST `/v1/canvas/export-result` | 接受格式、文件名和数据，按需保存产物并返回 `artifact`、`exportResult`。 |
| GET `/v1/actions` | 查询确认队列，可按 `sessionId`、`status` 过滤。 |
| POST `/v1/actions/enqueue` | 提交 `operations` 等信息，返回待确认 `action`。 |
| POST `/v1/actions/{id}/decision` | `decision` 为 `applied`、`rejected` 或 `undone`，可带 `note`。 |
| GET、POST `/v1/artifacts` | 按 `sessionId`、`type` 查询，或从数据/受限路径创建产物。 |
| GET `/v1/artifacts/{id}/content` | 返回产物原始内容。 |
| DELETE `/v1/artifacts/{id}` | 删除产物。 |
| GET `/v1/mcp/tools` | 返回工具列表和输入 Schema。 |
| GET `/v1/mcp/config` | 返回本机 stdio 桥接配置。 |
| POST `/mcp` | JSON-RPC；通知无响应时 HTTP 204。 |

SSE ticket 不是长期凭据，只能用一次。`/v1/events` 的有效 ticket 分支只检查学生角色，绕过常规 `enforceAccess` 网络检查；必须保护票据、TLS 和网络访问，不要依赖 ticket 本身作为网络隔离。

## Excalidraw MCP

`orca/mcp-server.cjs` 是 stdio 转发器：以 `ORCA_BRIDGE_URL` 指定 Bridge（默认本机 5005），从环境变量或 Bridge 数据目录读取 Token，转发 JSON-RPC 到 `/mcp`。协议版本与方法以 `mcp-tools.cjs` 为准。前 13 项为 V2，后 5 项为 V1 兼容项；以下逐项列出源码精确输入 Schema，数组/对象没有细分 `items` 或其他约束时表示源码本身没有声明。

读取工具返回 `content` 文本中的 JSON；无画布上下文时不会凭空取得页面。`list_notebooks` 当前只从最新上下文构建活动笔记摘要，不是完整同步笔记库；`capture_canvas` 返回最近截图产物 ID 和时间，并不现场重新截图。写入和导出类工具返回 `pending_confirmation`、`batchId`、操作 ID/摘要，须经教师确认；`get_task_status` 返回 task 和 batch，二者都不存在则 `ok:false`。

### 1. list_notebooks

List synced MathBoard notebooks metadata and active document/page IDs.

```json
{
  "type": "object",
  "properties": {}
}
```

### 2. get_current_page

Read active MathBoard page metadata, documentId, pageId, baseRevision, element versions, and element summaries.

```json
{
  "type": "object",
  "properties": {}
}
```

### 3. get_selected_elements

Read ONLY currently selected canvas elements (formulas, ink, shapes, PDF region, interactive objects) plus elementVersions.

```json
{
  "type": "object",
  "properties": {}
}
```

### 4. capture_canvas

Return latest captured PNG screenshot artifact metadata (or crop region metadata) of current canvas.

```json
{
  "type": "object",
  "properties": {
    "scope": {
      "type": "string",
      "enum": [
        "selection",
        "page"
      ]
    }
  }
}
```

### 5. read_formula

Read structured LaTeX and MathObject v2 metadata for a specific formula elementId or all formulas on current page.

```json
{
  "type": "object",
  "properties": {
    "elementId": {
      "type": "string"
    }
  }
}
```

### 6. insert_formula

Queue a LaTeX mathematical formula (upgraded to editable MathObject v2 via MathJax) into teacher confirmation queue.

```json
{
  "type": "object",
  "required": [
    "latex"
  ],
  "properties": {
    "latex": {
      "type": "string"
    },
    "x": {
      "type": "number"
    },
    "y": {
      "type": "number"
    },
    "label": {
      "type": "string"
    },
    "documentId": {
      "type": "string"
    },
    "pageId": {
      "type": "string"
    },
    "baseRevision": {
      "type": "number"
    },
    "operationId": {
      "type": "string"
    }
  }
}
```

### 7. insert_geometry

Queue geometric shapes, axes, curves, segments, circles, polygons, and labels for preview and insertion.

```json
{
  "type": "object",
  "required": [
    "primitives"
  ],
  "properties": {
    "title": {
      "type": "string"
    },
    "primitives": {
      "type": "array",
      "minItems": 1,
      "maxItems": 200
    },
    "documentId": {
      "type": "string"
    },
    "pageId": {
      "type": "string"
    },
    "baseRevision": {
      "type": "number"
    },
    "operationId": {
      "type": "string"
    }
  }
}
```

### 8. insert_graph

Queue mathematical function graph (expression, domain, key curve primitives) for preview and insertion.

```json
{
  "type": "object",
  "required": [
    "expression"
  ],
  "properties": {
    "expression": {
      "type": "string"
    },
    "title": {
      "type": "string"
    },
    "domain": {
      "type": "array",
      "items": {
        "type": "number"
      }
    },
    "primitives": {
      "type": "array"
    },
    "operationId": {
      "type": "string"
    }
  }
}
```

### 9. insert_image

Queue PNG or SVG image artifact insertion onto the canvas.

```json
{
  "type": "object",
  "required": [
    "title"
  ],
  "properties": {
    "title": {
      "type": "string"
    },
    "kind": {
      "type": "string",
      "enum": [
        "png",
        "svg"
      ]
    },
    "artifactId": {
      "type": "string"
    },
    "url": {
      "type": "string"
    },
    "width": {
      "type": "number"
    },
    "height": {
      "type": "number"
    },
    "operationId": {
      "type": "string"
    }
  }
}
```

### 10. insert_interactive

Queue interactive HTML experiment, GeoGebra config, or video resource insertion.

```json
{
  "type": "object",
  "required": [
    "title"
  ],
  "properties": {
    "title": {
      "type": "string"
    },
    "kind": {
      "type": "string",
      "enum": [
        "html",
        "video",
        "geogebra",
        "web"
      ]
    },
    "artifactId": {
      "type": "string"
    },
    "url": {
      "type": "string"
    },
    "html": {
      "type": "string"
    },
    "width": {
      "type": "number"
    },
    "height": {
      "type": "number"
    },
    "operationId": {
      "type": "string"
    }
  }
}
```

### 11. create_page

Queue creation of a new A4 sheet or infinite-canvas section with specified paper ruling.

```json
{
  "type": "object",
  "properties": {
    "title": {
      "type": "string"
    },
    "paper": {
      "type": "string",
      "enum": [
        "空白",
        "横线",
        "方格",
        "点阵"
      ]
    },
    "format": {
      "type": "string"
    },
    "landscape": {
      "type": "boolean"
    },
    "operationId": {
      "type": "string"
    }
  }
}
```

### 12. propose_canvas_changes

Queue an atomic batch of unified CanvasOperation changes bound to documentId, pageId, baseRevision, and expectedElementVersions for preview and conflict-safe confirmation.

```json
{
  "type": "object",
  "required": [
    "operations"
  ],
  "properties": {
    "summary": {
      "type": "string"
    },
    "documentId": {
      "type": "string"
    },
    "pageId": {
      "type": "string"
    },
    "baseRevision": {
      "type": "number"
    },
    "taskId": {
      "type": "string"
    },
    "operations": {
      "type": "array",
      "minItems": 1,
      "maxItems": 50
    }
  }
}
```

### 13. get_task_status

Inspect status of an Orca Agent task or queued canvas confirmation batch.

```json
{
  "type": "object",
  "properties": {
    "taskId": {
      "type": "string"
    },
    "batchId": {
      "type": "string"
    }
  }
}
```

### 14. get_canvas_context

[V1 Alias] Read current MathBoard canvas state (mode, active page, formulas, text notes, ink summary, shapes, interactive objects, selected items).

```json
{
  "type": "object",
  "properties": {
    "includeScreenshotMeta": {
      "type": "boolean"
    }
  }
}
```

### 15. draw_geometry

[V1 Alias of insert_geometry] Queue geometric shapes and axes for preview.

```json
{
  "type": "object",
  "required": [
    "primitives"
  ],
  "properties": {
    "title": {
      "type": "string"
    },
    "primitives": {
      "type": "array",
      "minItems": 1,
      "maxItems": 200
    }
  }
}
```

### 16. modify_object

Queue modifications (position, size, text, formula LaTeX, color, lock) to an existing canvas element by ID with version check.

```json
{
  "type": "object",
  "required": [
    "targetId",
    "patch"
  ],
  "properties": {
    "targetId": {
      "type": "string"
    },
    "expectedVersion": {
      "type": "number"
    },
    "patch": {
      "type": "object"
    }
  }
}
```

### 17. insert_courseware

[V1 Alias] Queue insertion of HTML experiment, video, SVG/PNG figure, or PDF courseware.

```json
{
  "type": "object",
  "required": [
    "title",
    "kind"
  ],
  "properties": {
    "title": {
      "type": "string"
    },
    "kind": {
      "type": "string",
      "enum": [
        "html",
        "video",
        "svg",
        "png",
        "pdf",
        "web"
      ]
    },
    "artifactId": {
      "type": "string"
    },
    "url": {
      "type": "string"
    },
    "html": {
      "type": "string"
    },
    "width": {
      "type": "number"
    },
    "height": {
      "type": "number"
    }
  }
}
```

### 18. export_canvas

Queue an export of current canvas or A4 page to PNG, SVG, PDF, or JSON artifact.

```json
{
  "type": "object",
  "properties": {
    "format": {
      "type": "string",
      "enum": [
        "png",
        "svg",
        "json",
        "pdf"
      ]
    },
    "saveArtifact": {
      "type": "boolean"
    }
  }
}
```

## 内置教学 Agent

| ID | 预设用途 |
|---|---|
| MathText | 数学板书与逐步解题 |
| MathSketch | 几何图形和辅助线绘制 |
| MathVideo | 交互动画和微课制作 |
| MathGrader | 批改、错因诊断和变式 |
| MathGeometry | GeoGebra 动态几何 |
| MathGraph | 函数图像与性质 |
| MathOCR | 公式图像识别为 LaTeX |
| MathVerify | 推理核验和边界讨论 |
| MathExercise | 分层习题和提示 |
| MathLab | 交互仿真实验 |

## Sync Server

默认 `SYNC_HOST=127.0.0.1`、`SYNC_PORT=5006`。除健康接口外请求须 Bearer；令牌来自 `SYNC_AUTH_TOKEN` 或数据目录 `auth.json`。状态实际保存在 `state.json`、`ops.jsonl`，资源在 LocalFs；`DATABASE_URL` 和 S3 描述配置不代表已接入远端持久化。

| 方法与路径 | 功能、输入与返回 |
|---|---|
| `/health`、`/api/sync/health` | 健康信息、serverSeq、存储描述、pgConfigured；源码未限定方法。 |
| GET `/api/sync/status` | 可选 `documentId`；返回服务器序号、文档数量、冲突数量和文档摘要。 |
| POST `/api/sync/push` | 接受 `operation` 或 `operations`；逐项返回成功、重复命中或冲突。`operationId` 去重，重复返回原序号与版本。 |
| GET `/api/sync/pull` | `sinceSeq` 默认为 0，可选 `documentId`；返回后续操作、未解决冲突和文档。 |
| GET `/api/documents/{id}` | 返回文档；找不到时 404。 |
| GET `/api/documents/{id}/revisions` | 返回修订列表。 |
| POST `/api/assets/upload-init` | `assetId`、`mimeType`、`size`；返回存在状态和上传地址，可附 S3 配置描述。 |
| PUT `/api/assets/upload/{sha256}` | 上传字节，验证 SHA-256 后存入 LocalFs；上限 96 MiB。 |
| POST `/api/assets/upload-complete` | body 包含 `assetId`，检查本地文件存在并标记 verified。 |
| GET `/api/assets/{sha256}` | 下载本地对象。 |
| POST `/api/conflicts/{id}/resolve` | `resolution`、可选 `mergedSnapshot`；返回冲突记录。 |
| POST `/api/revisions/{id}/restore` | 还原指定修订并返回操作结果。 |

服务会把 `/api/sync/documents/...`、`/api/sync/assets/...`、`/api/sync/conflicts/...`、`/api/sync/revisions/...` 归一化为相应的 `/api/...` 路由；同步代理只转发 `/api/sync/` 前缀，因此经 A4 使用资源接口时应采用该前缀，不要直接照搬 upload-init 返回的无 sync 前缀地址。代理可能自动注入本机 Token，必须在服务器侧严格限制入口。
