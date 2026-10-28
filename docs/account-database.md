# 统一账户库

目标 PostgreSQL 数据库与数据库角色均为 `lavamilk_account`，部署在宝塔管理的 PostgreSQL 18，地址 `127.0.0.1:5432`。仅服务器本机连接。`lavamilk_manage` 继续保存管理员会话；普通平台账号不自动获得管理站权限。

## 初始结构

由数据库所有者手动执行 `ops/accounts/001-initial.sql`，使用 `psql -v ON_ERROR_STOP=1`。脚本在事务和 advisory lock 内建表；重复执行会失败并回滚，不覆盖已有结构。后续变更必须添加新的迁移，不能修改已部署版本。应用与 GitHub 自动部署不执行 DDL。

| 表 | 用途 |
| --- | --- |
| account_schema | 已安装结构版本 |
| account_users | 跨平台 UUID、显示名、账号状态和时间 |
| account_identities | 登录来源与来源用户 ID，唯一绑定一个统一用户 |
| account_platforms | 平台标识、名称与状态 |
| account_memberships | 用户与平台的关联，各平台可分别启用或停用 |

不能用显示名或未验证邮箱合并账号；GitHub 等外部登录使用经过服务端验证的 provider + subject。稳定用户 UUID 才是各平台业务数据中的账户引用。账号删除受到外键限制，不自动级联清空身份记录。各平台角色与资源授权由对应服务校验，平台成员身份不等于管理员。

2026-10-28 官网原有 3 个账号、2 份资料已迁入本库，GitHub 登录与账号资料已接入。官网后端维护 website_accounts、website_account_schema 两张扩展表，继续使用基础表的统一用户 UUID。尚未开放公共密码注册或跨平台 SSO。未来密码注册需要另行实现标识验证、密码哈希、限流、恢复与会话协议，不能把数据库密码用作用户密码。聊天、榜单与 CMS 内容不属于该账户库。官网平台会话、聊天和榜单仍在 MySQL，PocketBase 和 FRP 未迁移。

## 连接

只在服务器 `/opt/lavamilk-manage/production.env` 配置 `NUXT_ACCOUNT_DATABASE_URL`；生产文件权限 600，不提交真实连接串。管理站目前只需要该库上述五张表的 SELECT 权限；注册服务上线时为其单独分配权限，不能将数据库端口或连接串交给浏览器。

`packages/accounts-server/index.ts` 提供 ready、status 和 close；pg 实现位于私有 lib。Nitro 插件持有连接池，`GET /api/account-database` 先验证管理员，只返回连接状态和数据库名称。检查只读取结构版本并验证列权限，不读取个人资料。未配置时不阻止现有管理站启动；一旦配置，`/api/ready` 要求账户库可连接且结构兼容，自动部署据此决定是否回滚。

完整验证：`npm run check:all`。真实数据库 HTTP 测试在名字含 `_test` 的专用测试库内创建随机隔离 schema，并在结束时移除；验证身份唯一性、跨平台关联、外键、匿名访问拒绝、结构失效与就绪恢复。

## 安装记录（2026-10-28）

通过宝塔创建数据库与同名非超级用户角色，随后以数据库所有者安装版本 1。初始账户数为 0，五张表均已建立，使用指定角色的本机密码连接验证通过。管理站角色只有表的 SELECT 权限，已移除数据库 CREATE 权限。服务器已配置独立账户连接串，管理会话仍使用原库。

安装前空库快照与原生产配置保存在 `/opt/lavamilk-manage/backups/20261027-164213-account`（目录名采用 UTC，权限仅 root）。如需要撤回绑定，恢复该目录内生产配置并重启管理服务；保留账户库及其数据。迁移文件 SHA-256：`0941a8b6d8f361bb3d20db4da2349886f3c6e967ed5a9f160e96ab33046f5476`。

官网迁移备份：`/www/backups/lavamilk/account-migration-20261028-132224`，包含恢复演练通过的最终 MySQL 备份及切换前配置。官网使用独立最小权限角色 `lavamilk_web_accounts`；管理站数据库角色仍只读。PostgreSQL 本机连接现已执行 peer/密码认证，旧 trust 放行规则已修正。
