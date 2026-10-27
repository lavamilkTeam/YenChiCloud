# Repository instructions

代码工作必须先读取并遵守 `$code-boundary-standards`。
先读 `docs/architecture.md`，通过公共入口导入业务模块。
运行 `npm run check`；HTTP 或页面交互变更再运行 `npm run test:e2e`。
`npm run check:all` 包含全部检查，浏览器测试依赖已完成的生产构建。
不得把官网普通用户登录视为管理员权限。接入管理功能时必须先实现服务端管理员授权。
