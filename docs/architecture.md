# 架构与边界

采用 Nuxt 4、Vue 3、Nuxt UI 4、TypeScript。Nitro 使用 node-server preset，SSR 和 API 同时由 Node.js 24 运行；浏览器端运行 Vue JavaScript。前后端同仓库、同源 HTTP、一次构建部署。依赖锁定在 package-lock.json。

## 目录与依赖

- `app/`：页面、样式、UI。只通过 HTTP 调用后端；可依赖 shared 的契约和 `packages/*-client` 公共入口。
- `server/api/`：Nitro HTTP 入口，依赖 shared 契约和 `packages/*-server` 公共入口；不得导入 app 或客户端模块。
- `shared/contracts/`：可序列化 HTTP 类型，不依赖 app、server、业务模块或外部库。
- `packages/`：有实际业务时新增模块，见该目录 README。跨模块只能引用根文件；lib 和 tests 私有。
- `tests/`：从 HTTP 和浏览器验证生产构建，不导入业务私有实现。

Nuxt 文件路由、组件自动注册、生成的 `.nuxt/` 和虚拟模块是框架约定的局部例外。业务模块必须显式导入，不加入 Nuxt 自动扫描。dependency-cruiser 检查显式导入，包括 Vue 脚本和类型导入，禁止依赖环、逆向依赖、跨模块私有导入、客户端导入服务端/Node 内置模块。自动生成代码不纳入源码检查。

## 当前接口

`GET /api/health` 返回 `{ status: 'ok', service: 'lavamilk-manage' }`，仅表示本管理进程存活，不代表官网或数据库状态。

`GET /api/inventory` 返回 `shared/contracts/inventory.ts` 的 `InventorySnapshot`；`POST /api/inventory/refresh` 返回 202 与当前快照，扫描异步执行。两者都要求服务端管理员授权，响应为 `Cache-Control: no-store`。刷新合并并发请求，最短间隔 30 秒；浏览器每 3 秒读取快照，服务端启动即扫描并每 5 分钟刷新。扫描有超时、输出体积和数量上限，达到限制会显示异常。失败保留各来源最后一次成功结果，标记 stale；不持久化快照。

## 管理员登录

统一账户库连接由 `packages/accounts-server/index.ts` 独立拥有，私有 pg 适配器不向页面导出。`server/plugins/accounts.ts` 管理连接生命周期；管理员授权后的 `/api/account-database` 返回共享契约中的连接状态，概览展示实际绑定状态。已配置账户库也参与 `/api/ready` 发布校验。表结构与后续平台接入边界见 [统一账户库](account-database.md)。

`packages/access-server/administrator.ts` 是服务器授权公共入口，拥有密码校验、登录限流、会话与 Origin 检查。其私有 PostgreSQL 适配器管理令牌哈希；路由只负责 HTTP，测试通过公共入口替换会话存储与时钟。`server/plugins/administrator.ts` 管理生命周期。生产关闭本机模式，使用独立管理员会话，不能复用官网普通用户。部署配置及显式建表见 [部署文档](deployment.md)。

## 扫描模块

- `packages/access-server/index.ts`：本机模式授权入口。默认关闭，`NUXT_LOCAL_ADMIN=true` 明确授权当前机器的本地操作员。校验 TCP 回环来源、准确 Host/Origin 和浏览器跨站信息，拒绝代理转发头。Nuxt 开发模式经 Unix socket 转发是局部例外：只在开发编译、无 TCP 地址的实际 Unix socket 上接受单一回环 `X-Forwarded-For`；生产构建不启用该例外。服务绑定 `127.0.0.1`，该策略不是公网管理员登录。
- `packages/inventory-server/index.ts`：公开创建扫描服务和快照/刷新能力；内部 SSH、PostgreSQL、归一化实现私有。时钟、远程扫描、本地 PostgreSQL 与脚本加载是可替换测试接口。
- `server/plugins/inventory.ts`：生命周期、定时扫描与 Nitro 服务端资源加载。Python 采集器作为 `assets:inventory` 打包，浏览器不可获取。路由只负责授权和 HTTP 响应，前端只读取共享契约。

远程 SSH 使用固定 `python3 -` 命令和 stdin 脚本，不把用户输入拼入 shell；强制已有主机信任、批处理认证、60 秒超时和 4 MB 输出上限。发现来源包括宝塔新旧 SQLite 登记库、Nginx 站点配置、systemd 服务、Docker 容器/挂载/端口。数据库位置区分远程主机、容器路径和本地 PostgreSQL 地址。Docker 的 MySQL 读取非系统 schema 的字段；容器 PostgreSQL 只读取默认数据库并明确提示范围，宝塔原生 PostgreSQL 最多读取 20 个业务库；发现的 SQLite 以只读模式检查表结构和用户身份字段。本地 PostgreSQL 在只读事务内读取系统目录，路径明确标为数据库进程内路径。

文件扫描覆盖宝塔站点目录、`/www/wwwroot` 项目及非数据库容器挂载。跳过符号链接、依赖/缓存目录、环境密钥文件和数据库存储目录，不等于全磁盘审计。最多 50 个根目录、30,000 个文件、12 层目录、约 45 秒；SQLite 最多 30 个文件。只传回数量、大小、少量路径示例。账号/文档/文本为表名与字段名推断，可同时属于多类；SQL 字段类型为实际数据库结构。用户列表按下述身份字段策略读取；不做内容语义识别或密码展示，无法确认的结构显示受限或其他类别。

管理导航为首页、网站、数据库、用户；模型 API 从首页进入。`app/components/AdminShell.vue` 统一导航与管理员会话展示，`app/pages/index.vue` 通过 URL 查询参数保留栏目，列表支持搜索与 15 条分页。数据库列表显示名称、类型、主机/连接/数据位置；用户列表显示来源数据库和表，不按姓名或邮箱合并账户。

用户采集仍由 inventory-server 拥有，随管理员专用快照刷新。仅候选表名以独立的 user/users/account/accounts 段结尾且同时具有 ID 与名称或邮箱字段时读取；不把 session、identity 等账号相关表当成用户表。SQLite 查询模式、PostgreSQL 事务和 MySQL 事务均只读。查询显式投影 ID、名称、邮箱、状态、创建时间的固定字段别名，每字段最多 160 字符、每表最多 200 条（第 201 条检测截断），按 ID 排序；远程和本地来源各最多读取 10 张用户表。达到上限或权限不足有明确状态，不返回密码/哈希、令牌、任意 profile JSON、容器环境或 SQL 错误。Python 与 TypeScript 使用相同字段策略，归一化再次校验表结构与允许返回的字段。独立部署的受限 SSH 扫描器需要同步更新，旧扫描器以“尚未完成用户扫描”显示，不能把不支持当成无用户。

所有密钥与数据库 URL 放私有 runtimeConfig / 忽略提交的 `.env`，不放 public。归一化只返回契约字段，禁止返回 SSH 原始错误或容器环境变量。浏览器测试使用隔离扫描源，真实服务器验证另行执行，不由测试套件连接生产系统。

## 官网账户接入决策

官网目前提供 `/api/pig-king/auth/*` 和 `/api/pig-king/me/profile`，仅能操作当前登录用户，没有管理员用户列表、封禁或角色 API。现有 pig_session Cookie 的 Path 为 `/api/pig-king`，不能假设管理站域名和 `/api` 路径可以直接复用。

下一阶段先明确管理员身份、角色和会话，再由官网后端提供有授权检查的管理接口，管理站 Nitro 通过服务端适配器调用。保留官网对其 MySQL 数据的所有权；管理站不跨仓库导入官网私有源码，也不直接修改官网数据表。密钥只放服务端 runtimeConfig，禁止放入 public。所有写接口实现服务端授权、输入校验和 CSRF 防护。

## 验证

- `npm run check`：ESLint、dependency-cruiser、Nuxt 类型检查、模块公共接口测试、生产构建。
- `npx playwright install chromium`：首次安装浏览器。
- `npm run test:e2e`：启动本地生产服务，桌面/移动浏览器检查四栏导航、位置、用户来源与分页、轮询、刷新失败保留与恢复、无横向溢出，以及真实 HTTP 健康响应和授权拒绝。
- `npm run check:all`：构建检查与浏览器/HTTP 测试。
- `npm run test:auth:postgres`：使用 `TEST_MANAGE_DATABASE_URL` 指定的独立测试库验证生产 HTTP 登录与真实会话持久化，CI 提供 PostgreSQL 服务；本地未配置时明确跳过。

边界规则变更时临时添加非法私有导入，确认命中预期规则，再删除临时文件并复查。管理站只写独立管理库的会话表，不写官网业务数据库；真实验证只读取远程 MySQL/SQLite/PostgreSQL 与本地 PostgreSQL 的元数据及白名单用户身份字段。

## 模型网关

模型 API 管理、服务调用及 token 账本属于独立 `models-server` 模块，接口和部署配置见 [模型 API 与 Token 用量](models.md)。它只读写独立管理库的模型及用量表，不写统一账户库或官网业务表。

## lmBox 用户容器

`packages/containers-server/index.ts` 公开单用户容器确保、服务/运行时授权和分配模型校验；Docker Unix Socket 适配位于私有 `lib/docker.ts`。`POST /api/containers/v1/ensure` 仅接受 lmBox 服务端 Bearer 认证和 UUID 用户 ID，同用户并发合并。容器名、数据卷名由用户 ID 哈希派生，客户端不能指定镜像、宿主机路径或 Docker 参数。已停止容器启动，运行中复用，非本模块所有的同名容器拒绝操作。

容器以非 root 用户运行，挂载独立命名卷到 `/data`，禁特权、移除 capabilities、只读根文件系统并限制 CPU、内存和 PIDs；不发布端口、不挂 Docker Socket，只接入受控内部网络。管理器返回内部运行时地址和每用户 HMAC 运行时凭据，不返回环境变量或 Docker 原始错误。普通 Docker 本地卷没有统一磁盘配额，向不受信用户开放前必须另配支持配额的存储并验证。

`/api/containers/v1/model-gateway/v1/*` 校验每用户运行时凭据，通过 `models-server` 调用模型，只返回和接受管理器分配的模型。应用级网关 token 和上游模型密钥均不写入用户容器。当前公开 lmBox 实例仍由服务端配置单一操作员 UUID，此接口不等于多用户登录、账户会话或聊天持久化已经完成。镜像构建、网络、部署及上线边界见 [lmBox 用户容器部署](containers.md)。
