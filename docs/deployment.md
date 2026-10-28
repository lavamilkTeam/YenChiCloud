# 宝塔自部署

本项目部署为 Node.js 24 服务，宝塔登记站点并由 Nginx 转发至 `127.0.0.1:3100`。管理服务使用独立系统用户，不能以 root 运行。构建由 GitHub Actions 执行，服务器只接收已验证的 `.output`。

## 管理员与数据库

生产设置 `NUXT_LOCAL_ADMIN=false`，`NUXT_ADMIN_ORIGIN` 为准确的 HTTPS 外部来源（含端口），`NUXT_ADMIN_USERNAME=admin`。`NUXT_ADMIN_PASSWORD_HASH` 保存随机盐和 scrypt 哈希，格式为 `saltHex:keyHex`，使用 Node `scrypt(password, saltHex, 64)`。密码从不写入代码。

`NUXT_DATABASE_URL` 指向宝塔 PostgreSQL 的独立管理库。先由库所有者执行 `ops/schema.sql`；应用使用仅有该表 SELECT/INSERT/DELETE 权限的角色。8 小时会话只保存随机令牌的 SHA-256，退出立即删除，过期记录登录时清理。密码登录有限流；修改密码哈希时需同时清空会话表。所有变更接口校验准确 Origin，Cookie 为 HttpOnly、SameSite=Strict，HTTPS 来源强制 Secure。Nginx 必须覆盖 Host 和 X-Real-IP，不允许外部直接连接 Node 端口。

`/api/health` 检查进程，`/api/ready` 验证管理员配置和实际 PostgreSQL 表查询。`/api/auth/session` 对未登录返回 authenticated=false；扫描 API 对未登录返回 401。前端路由跳转仅供交互，数据保护由服务端执行。

## 首次安装

1. 用宝塔安装 PostgreSQL、建立独立数据库、登记管理网站和 HTTPS 反代。不要覆盖官网站点。
2. `/opt/lavamilk-manage` 保存 releases、current 符号链接、权限 600 的生产 env、public-origin 文件及单独安装的 `deploy.py`。发布接收器和版本文件由 root 所有，应用用户只有读取权。
3. systemd 的 `lavamilk-manage.service` 使用非 root 用户，读取生产 env，执行 Node 24 的 `current/.output/server/index.mjs`，绑定回环地址，失败自动重启。
4. 将采集脚本单独安装为 root 所有文件。扫描 SSH 密钥限制为只执行该固定脚本，关闭交互、转发和 PTY；不得授予应用任意 root shell。生产扫描键与部署键分别管理。
5. 部署专用 Ed25519 公钥用 `restrict,command="/usr/bin/python3 /opt/lavamilk-manage/deploy.py"` 限制为发布接收器。仓库 Secrets 为 `MANAGE_DEPLOY_KEY` 和经可信现有 SSH 连接核验的 `MANAGE_KNOWN_HOSTS`。不要复用个人日常密钥。
6. 初始站点验证完成后，将仓库 Actions 变量 `MANAGE_DEPLOY_ENABLED` 设置为 `true`。配置完成前不会自动部署。保留现有 main 分支。

## 每次推送

push 与 PR 都执行 lint、模块边界、类型、授权/扫描测试、生产构建、部署回滚测试和桌面/手机浏览器测试。只有 main 的成功 push 或手动运行发布同一个校验产物；PR 不可读取部署密钥。发布任务串行执行，服务器锁与 run_number 拒绝迟到版本。

接收器限制包体积、路径和文件类型，检查 commit 与每个文件的 SHA-256，再原子切换 current 并重启单一服务。实际数据库就绪检查或匿名访问保护检查失败时恢复旧链接并重启。数据库 schema、生产 env、采集脚本和接收器不在自动发布包中。

当前成功记录在 `deployed.json`。回滚需在同一发布锁内恢复 previous release 的 current 链接、重启并检查 `/api/ready`；旧 release 保留。应用会话留在 PostgreSQL，发布不清空数据库。清理旧版本前先核对当前链接和必要回滚版本。

## 上线记录（2026-10-27）

目标域名：`manage.lavamilk.club`，服务器 `45.192.97.209`。通过宝塔界面安装 PostgreSQL 18.6，数据目录 `/www/server/pgsql/data`，仅监听回环地址 5432。已准备 `/opt/lavamilk-manage`、非 root 系统用户、systemd 单元和用途隔离的 SSH 密钥；生产配置文件不进仓库。

管理站已上线 https://manage.lavamilk.club ，HTTPS 使用 Let’s Encrypt 证书，续期后自动校验并重载 Nginx。`lavamilk-manage.service` 已启用，使用宝塔 PostgreSQL 的 `lavamilk_manage` 保存管理员会话。GitHub production 环境、部署 Secrets 和 `MANAGE_DEPLOY_ENABLED=true` 已配置；main 推送通过全部检查后自动发布，SSH 端口固定为 22。可在仓库 Actions 的 Check and deploy 查看构建与部署日志。

2026-10-28 官网账号与资料已迁入独立 `lavamilk_account`，新 GitHub 登录自动进入统一账户库。聊天、榜单与官网会话仍使用原 MySQL；CMS/FRP 保留原数据库。管理会话继续使用 `lavamilk_manage`。账户迁移记录见 [统一账户库](account-database.md)。现有 MySQL 和 PocketBase 备份在 `/www/backups/lavamilk/pgsql-preflight-20261027-151307`，目录仅 root 可读，包含校验清单。该备份是预检快照，正式切换前仍需停止写入并重做最终备份与数据核对。

`TEST_MANAGE_DATABASE_URL` 必须指向名字含 `_test` 的独立测试库。`npm run test:auth:postgres` 对生产构建执行真实 PostgreSQL 登录、注销、访问隔离和请求大小验证，CI 自动提供独立 PostgreSQL 服务。
