# YenchiCloud 生产部署

向 `main` 推送后，GitHub Actions 的 CI 检查、构建前后台，并将通过检查的产物发布为 `deploy-<完整提交 SHA>` 预发布版本。GitHub 的 `production` 环境会验证两个域名的 `/deployment.json` 和 `/api/health`。连续推送时优先部署最新提交。

宝塔「计划任务」中的 **YenchiCloud · GitHub main 自动部署** 每三分钟运行 `/www/server/panel/pyenv/bin/python3 /root/yenchi-main-deploy.py`。脚本通过公开 HTTPS 读取 GitHub，在本机校验发布包的 SHA-256，沿用宝塔已注册的两个网站和 Docker 编排 `yenchi-cloud`。生产密钥由现有编排的本机环境文件提供。前端单独更新时会复用原 API 容器。

当前版本位于 `/www/yenchi-cloud-releases/current`。上一个成功版本保留在同目录；首次接入前的静态站备份在 `bootstrap/web`。发布检查失败会恢复原静态目录和 API 镜像。数据库迁移需要与前一版 API 兼容，发布脚本不会撤销已执行的迁移。

运营人员可在宝塔任务列表查看执行日志、立即执行或暂停。要回到先前代码，可将对应改动 revert 到 `main`，等待新一次 CI 和线上校验。维护部署脚本本身时，通过宝塔「文件」将审阅后的 `yenchi-main-deploy.py` 上传至 `/root/`。
