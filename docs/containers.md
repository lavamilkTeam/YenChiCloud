# lmBox 用户容器部署

网站管理负责一用户一容器一命名卷，lmBox 公开宿主负责新对话时确保环境并转发 Agent 请求。当前链路适用于单操作员云端实例；不能把服务端固定 UUID 当成已经完成的多用户登录。

## 构建运行时镜像

在目标 Linux 架构上构建 lmBox，不能使用 macOS 产物代替：

```sh
npm ci
npm run web:agent:build
docker build --pull -f scripts/web-agent/Dockerfile -t lmbox-agent-runtime:latest dist-web-agent
docker network create --internal lmbox-users
```

镜像包含 Node 24、Rust `ai` CLI 和编译后的 Agent，不包含桌面模块、Docker CLI 或模型密钥。容器只监听内部网络 `3102`，命名卷初始化后归非 root 用户 `10001` 所有。

## 管理器配置

在管理器私有 `.env` 设置：

```sh
NUXT_CONTAINERS_IMAGE=lmbox-agent-runtime:latest
NUXT_CONTAINERS_NETWORK=lmbox-users
NUXT_CONTAINERS_MANAGER_URL=http://host.docker.internal:3100
NUXT_CONTAINERS_MODEL=default-agent
NUXT_CONTAINERS_SERVICE_TOKEN=<独立随机服务令牌>
NUXT_CONTAINERS_RUNTIME_SECRET=<独立随机运行时密钥>
NUXT_CONTAINERS_MEMORY_BYTES=1073741824
NUXT_CONTAINERS_NANO_CPUS=1000000000
NUXT_CONTAINERS_PIDS=256
```

两个秘密分别使用独立随机值，例如 `openssl rand -hex 32`，不要复用管理员密码、模型网关 token 或上游密钥。`NUXT_CONTAINERS_MODEL` 必须是模型后台已启用的模型 ID。

Linux 容器通过 `host-gateway` 访问 `NUXT_CONTAINERS_MANAGER_URL`。管理进程须监听该 Docker 网关可达的私有地址，并用主机防火墙禁止公网直接访问 Node 端口；仅监听 `127.0.0.1` 时容器无法连接。内部网络隔离外网，模型请求只能经管理器代理转发。

管理进程需要限定为容器编排所用的 Docker Socket 权限。Socket 权限等价于宿主机高权限，不能把 Socket 暴露给 lmBox 公开服务、浏览器或用户容器，也不要为了省事把用户容器设为 privileged。

## lmBox 公开宿主配置

在 lmBox 私有 `runtime.env` 同时设置以下三项：

```sh
LMBOX_CONTAINER_ENSURE_URL=https://manage.example.com/api/containers/v1/ensure
LMBOX_CONTAINER_SERVICE_TOKEN=<与管理器服务令牌相同>
LMBOX_CLOUD_USER_ID=<该操作员在统一账户库中的 UUID>
```

缺少任意一项时进程拒绝启动。新对话和切换对话的 `inspect` 会创建、启动或复用该 UUID 的容器；后续请求只发送到容器运行时，失败不会回退宿主机。公开宿主仍使用原有 HTTPS Basic 认证，UUID 只能由服务端配置。

更换 `NUXT_CONTAINERS_RUNTIME_SECRET` 后必须受控重建已有用户容器，因为运行时凭据在创建时写入容器环境。更换服务令牌只需同步管理器和公开宿主配置。

## 数据和上线边界

- 容器重建保留 `lmbox-data-*` 命名卷，删除卷会永久删除其中的工程和任务数据。备份和恢复按卷执行。
- 本功能没有把浏览器聊天历史迁移到服务端，也没有实现公开多用户登录、按会话解析用户身份或按用户模型额度。
- Docker 默认本地卷不提供可移植的磁盘容量配额。开放给不受信用户前，必须选择支持配额的卷驱动或独立文件系统并实测写入上限。
- 上线前在目标 Linux 服务器验证镜像启动、持久卷写权限、内部 DNS、管理器模型代理、容器停止后的恢复和重启后的数据保留。单元替身和 HTTP 测试不覆盖这些真实部署条件。

## 验证

```sh
npm run check
npm run test:e2e
docker ps --filter label=club.lavamilk.lmbox.managed=v1
docker volume ls --filter name=lmbox-data-
```

不要在日志或工单中粘贴容器环境、服务令牌、运行时凭据或模型密钥。
