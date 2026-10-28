# 模型 API 与 Token 用量

网站管理是独立项目，与 lmBox 不互相导入源码。`packages/models-server/index.ts` 公开模型配置、模型目录、转发和用量查询，私有模块负责 PostgreSQL、SSE 观测和计量；`http.ts` 是有界 JSON 读取入口。浏览器只通过 HTTP 使用共享契约，不获取上游密钥。

## 管理与服务接口

- 管理员页面 `/models`；`GET/PUT /api/models` 查询和保存模型。ID 是客户端选择的公开别名，Base URL 和上游模型由管理员配置。支持启停和更换/清除密钥；列表只返回是否已配置密钥。
- `GET /api/models/usage?from=<ISO>&to=<ISO>` 查询半开区间 `[from,to)`，最长 366 天。页面按 UTC 日期选择，按模型和调用方汇总。
- 上述接口复用独立管理员会话与 Origin 校验，普通官网用户身份不能管理模型。
- 服务接口 `GET /api/model-gateway/v1/models` 与 `POST /api/model-gateway/v1/chat/completions` 兼容 Chat Completions。由 lmBox 服务端使用独立 Bearer 凭据访问，不给浏览器发放该凭据。服务端只允许选择已启用的 ID，不允许请求指定目标 URL；不跟随重定向。
- 首版一个服务凭据代表 `lmbox-web` 应用，用量按应用统计，不伪称已有终端用户分账、扣费、额度或多应用密钥管理。停用影响新请求，已运行的请求继续结算。

## 配置与部署

在独立管理库显式执行 `ops/models.sql`，不修改统一账户库。配置私有环境 `NUXT_MODELS_ENCRYPTION_KEY`（64 个十六进制字符）和 `NUXT_MODELS_GATEWAY_TOKEN`（至少 32 字符）；数据库沿用 `NUXT_DATABASE_URL`。上游密钥以 AES-256-GCM 加密存储，加密密钥须持久保存并单独备份；直接更换会导致旧密钥不能解密。配置值不能放 public 或提交到版本库。

lmBox 只配置管理站的网关 Base URL、模型别名及服务凭据，上游模型地址和密钥由管理站维护。两个项目独立构建发布。反向代理须关闭 SSE 缓冲并给予超过 200 秒的响应时间。

## 计量与失败语义

每次模型 HTTP 调用先登记唯一请求 ID，再调用上游；最多六路在途调用，单次 200 秒，不自动重试。多轮 Agent 工具循环中的每次模型调用各自计量；工具本身不额外算 token，但下一轮发给模型的工具结果由上游计入输入。

只认可上游 usage 中非负安全整数 `prompt_tokens`、`completion_tokens`、`total_tokens` 且总量等于两者之和。JSON 和 SSE 均支持，SSE 使用最后一次 usage 快照，不将重复快照相加；请求携带 `stream_options.include_usage=true`。cached/reasoning token 是输入/输出的子项，不重复计入总量。缺失或无效 usage 显示“未报告用量”，不按字符估算，也不标为真实零用量。

失败和取消单独记录；已收到有效 usage 的失败请求仍保留这些真实数字。进程退出或结算数据库失败留下 pending，页面显示“待结算”，不擅自推断为免费或已成功结算。账本只存模型、调用方、状态、时间、token，不保存提示词、工具内容或密钥。修改模型不会删除历史记录，数据库持久化保留跨重启统计。

## 验证

`npm run check` 与 `npm run test:e2e`。模块测试经公开入口覆盖密钥隐藏、授权、JSON/SSE 用量、工具帧、重复 usage、缺失 usage、失败、取消和并发上限；浏览器测试的模型数据明确使用夹具，不代表真实上游结果。生产部署前需执行迁移并使用实际数据库及模型联调。
