# 业务模块

出现实际业务逻辑时，在本目录新增 `<name>/index.ts`（公共入口）、`<name>/lib/`（私有实现）和 `<name>/tests/`（通过公共入口测试）。目前基础健康接口由 Nitro 路由直接拥有，不建立空业务抽象。

模块根文件才是公共接口；跨模块禁止导入子目录。模块内部可互相调用；测试不能访问自身或其他模块的 lib。生产代码不能导入测试。客户端和服务端模块分别使用 `*-client`、`*-server` 后缀，浏览器禁止导入后端模块。共享 HTTP 类型放在 `shared/contracts`。

规则由根目录 `.dependency-cruiser.cjs` 执行，具体依赖方向见 `docs/architecture.md`。
