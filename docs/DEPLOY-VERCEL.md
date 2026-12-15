# Vercel 静态托管

## 构建和发布范围

使用 Node 22 和 `npm ci && npm run build`。A4 输出 `a4/dist`；无限画布非部署构建输出 `studio/preview`，部署构建 `node build.cjs --deploy` 输出仓库上级 `usr/share/nginx/html` 并对其他文件有副作用。建议将两种界面作为**两个独立站点**或独立域名发布：A4 HTML、脚本、Service Worker 和字体采用根路径，简单地把两个产物放进同一站点的子目录会造成资源和 SW scope 冲突。发布前检查 JavaScript 分包、字体、PDF worker、sw.js 和构建所依赖的外部资源。静态站点本身不提供房间持久化、Socket.IO、OCR、SymPy 或同步服务。

示意 `vercel.json`（域名为示例，占位符必须替换为自己控制的 HTTPS 服务；此处没有替仓库创建配置）：

```json
{
  "rewrites": [
    { "source": "/api/sync/:path*", "destination": "https://teacher.example.com/api/sync/:path*" },
    { "source": "/api/ocr/:path*", "destination": "https://teacher.example.com/api/ocr/:path*" },
    { "source": "/api/calc/:path*", "destination": "https://teacher.example.com/api/calc/:path*" }
  ],
  "headers": [
    { "source": "/sw.js", "headers": [{ "key": "Service-Worker-Allowed", "value": "/" }] }
  ]
}
```

目标可通过教师独立服务器、受控 Cloudflare Tunnel 或 Tailscale Funnel 提供；以上只是路由结构，公网连通性、流式请求及平台限制需实际验证。A4 服务严格校验 Host、Origin 和直连来源，Vercel 的代理来源并非原始浏览器，以上 rewrite **不保证**通过 A4 校验；需在服务端受控网关实现可核验的身份、访问控制和兼容路由，不要仅改写来源头绕过检查。Tailscale 普通私网地址不能假定 Vercel 平台可直接访问。同步接口与资产上传需单独测试路径和 Bearer 传递。

## 教师与学生隔离

本地 Orca Agent Bridge 限教师工作站或可信内网的授权教师设备使用。学生共享站点及只读访客必须从网络与服务端权限上禁止 Bridge、MCP 和同步写操作；不要将 Bridge rewrite 加入学生站点。浏览器直连远程 Bridge 必须使用 HTTPS、教师 Bearer Token 和受控 Origin；不要把 Token 放进前端产物、URL、Vercel 环境变量的客户端代码或分享链接。Bridge 当前没有对各路由严格执行 scope，Token 即使标为只读也不能当作学生可使用的授权。跨域、私网访问、TLS、推送及 Safari 实机都需单独验收。
