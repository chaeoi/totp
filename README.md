# totp

单页 TOTP 验证码工具。可粘贴或选择配置二维码，支持一次选择多张图片，也可粘贴 Base32 密钥或 `otpauth://totp/` 配置链接。纯密钥使用 6 位、30 秒、SHA-1。配置链接可指定 6 或 8 位、周期，以及 SHA-1、SHA-256 或 SHA-512。

二维码由随站发布的 jsQR 1.4.0 解码，HMAC 由浏览器 Web Crypto 计算。逐条导入的账户同时显示在当前页面，可单独复制验证码。账户及密钥仅保留在浏览器内存中。同一浏览器的同源页面可以从 SharedWorker 恢复条目。完全退出浏览器后清空。浏览器回收 SharedWorker 或不支持该能力时，刷新也会清空。页面加载完成后可以断网使用。

## 本地预览

在项目根目录执行以下命令，打开 `http://localhost:8782/`。

```sh
python3 -m http.server 8782 --directory public
```

## Cloudflare Pages

`public/` 是可直接部署的目录。使用具备 Cloudflare Pages 编辑权限的 API Token 时，将 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID` 提供给 Wrangler。

```sh
npx wrangler pages deploy public --project-name=totp --branch=main
```

Cloudflare Pages 根据 `public/_headers` 下发内容安全策略。二维码解码库的许可证随代码一同发布。
