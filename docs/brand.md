# KeepMemo 品牌说明

英文产品名为 KeepMemo，中文显示名为「先记着」，仓库名为 `keepmemo`。英文定位语为 *Capture first. Let it flow.*

## 标志

白色便签叠在深绿便签后面，前面的三笔 K 取自 KeepMemo 的首字母。缩小图标时仍需保留便签的错位、三笔之间的留白和薄荷绿底。小图标中不加文字。

![KeepMemo](../app/public/logo.svg)

| 用途 | 色值 |
| --- | --- |
| 背景和 K 的竖笔 | `#B3FBC0` |
| 前面的便签和深色字标 | `#013D25` |
| 后面的便签和 K 的上笔 | `#FFFFFF` |
| K 的下笔 | `#0DD557` |

## 使用与更新

- 应用、网页和启动画面共用 [主图标](../app/public/logo.svg)。带文字的横版组合使用 [深色字](../app/public/logo-dark-title.png) 或 [白色字](../app/public/logo-light-title.png)。
- iOS 桌面图标使用铺满画布的不透明底色，圆角由系统绘制。启动图与网页首帧都用 64 点的圆角标志。
- Android 自适应图标的图案放在 108 dp 画布中央直径 66 dp 的安全区内。单色图标把 K 和便签间隙镂空，颜色由系统提供。
- PWA 的普通图标使用圆角版本，`maskable` 图标使用独立的无圆角文件，图案保持在画布中央直径 80% 的安全区内。

修改 `app/public/logo.svg` 时请保留 400 × 400 的画布和 `tile`、`notes`、`front`、`letter` 元素。英文文字轮廓位于 `app/scripts/wordmark.svg`。安装工作区依赖后，在仓库根目录执行以下命令，连同生成的文件一并提交。

```sh
cd app
bun run icon
bun run icon:check
```

脚本会同步 Web、桌面端、iOS 和 Android 图标。只做核对时运行 `bun run icon:check`，该命令不会改写项目文件。
