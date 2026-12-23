# Third-Party Notices / 第三方声明

## dsh-mo-anything

本插件（dsh-multimodal-support）的图像生成/编辑与音频、视频生成/编辑能力为**功能性重写**：由本项目独立实现配置存储、工具契约、供应商适配与提示词体系，未将 dsh-mo-anything 作为运行时依赖，也未 vendor 其源码。协议行为、参数边界与提示词方言设计参考了 dsh-mo-anything（版本 0.5.4 系列）。

原项目信息：

- 项目：dsh-mo-anything
- 作者：CM-Silence
- 许可证：MIT License

MIT License 原文（依许可证要求保留版权与许可声明）：

MIT License

Copyright (c) 2026 CM-Silence

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

---

## pdfjs-dist（PDF.js）

本插件在 `vendor/pdfjs/` 下随包分发 **pdfjs-dist 6.3.289**（`pdf.min.mjs`、`pdf.worker.min.mjs`、`cmaps/`、`standard_fonts/`、`wasm/`、`image_decoders/`），用于在插件侧栏/会话中本地渲染 PDF 首页缩略图，不依赖任何外部 CDN。

- 项目：PDF.js（pdfjs-dist）
- 版权：Copyright 2024 Mozilla Foundation（随包文件头声明；及 PDF.js 贡献者）
- 许可证：Apache License 2.0
- 许可原文随 vendored 文件一并分发：`vendor/pdfjs/LICENSE`

PDF.js 以 Apache License 2.0 授权，本插件仅原样随包分发（未修改其源码），并按许可证要求保留版权、许可声明与 LICENSE 文件。
