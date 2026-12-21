# DC 网站版本记录

本仓管理 website、website_archive、server、deploy 和 .trae/documents。正式报告源文件、发布脚本和调研流程由工作流仓管理。网站仓保存已构建的展示数据，重新构建或通过后端调用发布脚本时仍需工作流仓的对应文件。

## 首次导入

2026-12-21 按归档文件时间和内容差异重建可对比的快照。提交时间是导入时间。早期版本只包含当时存档的文件，未补入后来的后端。压缩包按解压后的相对路径入库，排除了 SQLite 数据库、锁、系统文件和缓存。原始压缩包留在本机。

| 标签 | 来源 | 范围 |
| --- | --- | --- |
| archive/website-20261215-1712 | website.zip | 早期暗色版 |
| archive/poetic-dark-v1 | website_archive/poetic-dark-v1 | 以 website 路径保存的暗色版，便于对比 |
| archive/index-20261216-1158 | .trae-html-share-packages/website/index.html.zip | 增加管理页面和 API 客户端 |
| archive/admin-20261216-1341 | .trae-html-share-packages/website/admin.html.zip | 更新 admin.js 和 admin-api.js |
| archive/web-20261216-1528 | Web.zip | 增加后端和部署服务 |
| v1.0.0 | 2026-12-21 工作区 | 当前网站、构建数据、后端、部署、设计文档及暗色版目录 |

## 日常操作

在项目根目录使用下列命令。独立克隆后也可以直接使用 git。两个仓共用原工作区，分别使用 .dc-repos 下的独立历史和索引。备份时保留隐藏目录。避免在共享目录执行 git clean -x 或 -X，这会删除另一个仓的文件或本地数据。

```sh
./git-web status -sb
./git-web log --oneline --decorate
./git-web diff archive/poetic-dark-v1 v1.0.0 -- website/styles.css
./git-web archive --format=zip -o /tmp/dc-poetic-dark-v1.zip archive/poetic-dark-v1
```

先检查变动，按需暂存文件并提交。功能升级、兼容修复和不兼容调整分别递增次版本、补丁版本和主版本。版本标签使用 git tag -a，保留旧标签。网站与工作流独立编号。需要单独开发时，可在项目根目录运行 `git clone .dc-repos/web.git ../DC-web`。

## v1.1.0 · 2026-12-21

配合调研Bot2.1。周报、月报沿用 daily 筛选兼容旧数据，保留各自类别，入口改称周期简讯。首页无完整历史四卡时隐藏数字区和日期，保留已有完整数据。未修改线上内容、首页数字或重点深析。

## v1.2.0 · 2026-12-21

配合调研 Bot v2.2.0。阅读页标题上方显示 P0 显微镜或 P1 星环行星，文字同时说明文章定位。简讯按事件编号链接后续获批专题。更新 Bot 简介、流程演示和分级审稿说明，保留 v2.1.0 回顾。

49 篇存量报告中，依据已完成的队列记录或唯一匹配的历史规划补标 7 篇 P0 和 24 篇 P1。其余 18 篇不显示徽章，包括周期稿、旧 P2 和缺少明确记录的文章。已核对原文、原有展示字段、四卡和轮播均未改动。离线 DOM 验证覆盖正反翻页、简讯关联、流程筛选与演示。未进行真实浏览器视觉验收或线上部署。
