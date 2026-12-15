# 已知限制与后续路线

源码包含 V2 IndexedDB、迁移前备份、mathpack、同步队列、数学输入、Agent Bridge、MCP 和教师确认队列；功能存在不代表已完成生产验收。

默认开启 mathliveV2、orcaV2、offlineSyncV2、opfsAssets，关闭 syncAutoPush。PostgreSQL schema 尚未连接同步服务；S3/R2/MinIO 适配器只提供配置描述，资源实际仍保存到本地文件，默认同步状态使用 JSON/JSONL。客户端角色头不应作为公网授权的唯一安全边界。

待实机验证：iPad 和 Apple Pencil 压感、倾斜及防误触；iOS Safari 长期后台休眠时 Service Worker 回收；Vercel 线上托管、证书信任和跨公网 Tailscale 多主机联调；断网恢复以及备份导入还原。

V2.1 建议接入并测试真实 PostgreSQL 与对象存储，完善恢复、冲突处理和教师学生隔离，并完成实机与生产环境验证。这些是建议，不能视为已实现。
