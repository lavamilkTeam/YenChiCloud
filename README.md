# Lavamilk 网站管理

官网管理后台，仓库：`git@github.com:lavamilkTeam/manage.git`。概览通过 SSH 自动发现宝塔站点、系统与容器服务、数据库位置和文件类型。

## 选型

| 层 | 选择 | 原因 |
| --- | --- | --- |
| 全栈框架 | Nuxt 4 | 延续官网 Vue 技术栈，统一页面、SSR、API 与构建 |
| 前端 | Vue 3 + Nuxt UI 4 | 管理界面组件、表格和表单可逐步接入 |
| 后端 | Nitro / H3 + Node.js 24 | 内置文件路由、服务端配置，部署为 Node 服务 |
| 语言 | TypeScript | 约束页面与 API 契约 |
| 验证 | ESLint、dependency-cruiser、Playwright | 类型、模块边界、生产服务和浏览器验证 |

前端使用 Node.js 工具链和 SSR，浏览器中的交互代码运行在浏览器。后端 API 运行在 Node.js。当前规模用一个 Nuxt 工程即可；出现多客户端共用复杂后端的需求时，再评估独立 NestJS 服务。

官方资料：[Nuxt 部署](https://nuxt.com/docs/4.x/getting-started/deployment)、[Nuxt UI](https://ui.nuxt.com/docs/getting-started/installation/nuxt)。

## 本地运行

需要 Node.js 24.15+（24 系列），使用 npm。

```sh
npm ci
cp .env.example .env
npm run dev
```

在 `.env` 设置 `NUXT_LOCAL_ADMIN=true`、目标 SSH 主机及端口，访问 <http://127.0.0.1:3100>。已有 `.env` 时保留原文件。使用当前用户已有的 SSH 密钥和已信任主机记录；连接失败会显示异常，不会自动忽略主机校验。远程需要 Linux、Python 3，以及对应服务的读取权限。`NUXT_INVENTORY_POSTGRES_URL` 可额外连接本地 PostgreSQL；数据库连接串只供服务端使用。

首次启动立即扫描，此后每 5 分钟扫描一次，可手动刷新。概览提供站点路径、systemd/Docker 服务、数据库主机/端口/存储位置、文件类别与大小，以及按表名和字段名推断的账号、文档、文本类别。只读取文件元数据与数据库结构，不读取账户记录或文档正文。扫描失败保留上一轮结果并标记异常；缓存随进程重启清空。

扫描范围、限制、配置和访问策略见 [架构文档](docs/architecture.md)。

```sh
npx playwright install chromium
npm run check:all
```

## 生产构建

```sh
npm run build
NITRO_HOST=127.0.0.1 NITRO_PORT=3100 node --env-file=.env .output/server/index.mjs
```

构建输出 `.output/`，以 Node 进程运行。生产使用独立管理员密码登录和 PostgreSQL 会话，关闭本机免登录模式。HTTPS、宝塔站点、部署密钥与每次 main 推送自动更新的配置见 [部署文档](docs/deployment.md)。

目录、接口及官网账户接入约束见 [架构文档](docs/architecture.md)。
