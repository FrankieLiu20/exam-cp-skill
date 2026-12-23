# 把独立 PNG 排成多栏 PPTX

输入是已经裁好的 PNG，每张含完整的题目与解答，或一个公式块。脚本只负责摆放，不会识别 PDF、判断数学对错或自动去掉重复题。要求 Node.js 18 或更新版本。

## 准备清单

把 `manifest.json` 和图片放在同一目录。可以使用子目录，文件路径相对于清单。按预期阅读顺序列出图片。以下是一页三栏的最小示例。

```json
{
  "widthMm": 297, "heightMm": 210,
  "columns": 3, "marginMm": 6, "gutterMm": 5, "gapMm": 3,
  "sections": [
    {
      "pages": 1,
      "items": [
        {"id": "A00", "file": "formula.png"},
        {"id": "A01", "file": "q1.png"},
        {"id": "A02", "file": "q2.png"}
      ]
    }
  ]
}
```

每个 section 从新的一页开始。两个板块各占两页时，配置两组 `pages: 2`。总页数为各组页数之和。每组至少要有“页数 × 栏数”张图片。所有 ID 全局唯一，ID 会写入备注与图片名称。建议只写简短编号。

## 执行

在包含 `pack.cjs` 的目录下执行。仅计算位置时无需安装第三方库。

```sh
node pack.cjs manifest.json layout.json --plan
```

生成 PPTX 时在脚本目录或其上级项目安装 PptxGenJS 4。也可以将脚本复制到独立工作目录安装依赖。命令中的清单路径可改成绝对路径。

```sh
npm install --no-save --no-package-lock pptxgenjs@4.0.1
node pack.cjs manifest.json exam.pptx
```

生成 `exam.pptx` 和 `exam.layout.json`。同名输出存在时停止，换新文件名即可。坐标以每页左上角为原点，单位为毫米。脚本优先让最窄的一栏尽量宽，保持每个板块内的顺序和图片比例。每个图片对象可以在 PowerPoint 中独立移动。

## 核对

- 对照清单检查每页的 ID 顺序。PPT 备注中的编号方便回查。即使 ID 不同，也可能有重复内容。
- `marginMm` 为四周最小留白，`gutterMm` 为栏距，`gapMm` 为最小题间距。若左右页边距必须精确复刻样张，请用样张尺寸和坐标微调。
- 可在清单顶层增加 `"minWidthMm": 75`。最窄栏低于该值时停止输出，便于评估是否需要加页或拆题。宽度阈值要结合母版字号选择。
- 脚本为有效分辨率低于 300 dpi 的图片给出提示。分辨率高也可能字小。检查实际尺寸，重点试印最密的一栏。脚本只读取 PNG 头部尺寸，不替代成品渲染检查。
