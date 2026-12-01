# Word Galaxy

基于 [designfuchen/word-atlas](https://github.com/designfuchen/word-atlas) 开源基础版改造的儿童英语词汇学习应用。

## 当前阶段
- 保留 Word Atlas 的核心页面、WebGL2 星图、词卡、发音、练习和 FSRS 间隔复习框架。
- 当前仅装载 100 个 A1 难度示例词，用于测试界面与交互；**这不是人教版 PEP 四年级正式词表**。
- 测试阶段简化为单义项、一个日常例句，隐藏词族、复杂搭配和同反义词。
- 插画、英美发音和界面音效暂时从 Word Atlas 公共素材站加载。
- 学习进度保存在本地浏览器，不要求孩子注册账号。

## 后续计划
1. 先完成首页、图鉴、词卡、练习的儿童友好化。
2. 核对人教版 PEP 四年级上下册实际单元词表，再按单元替换测试词库。
3. 将例句改成适合四年级孩子理解的短句，优先听音、看图、认读和简单拼写。

## 本地开发
需要 Node.js 20+。

```bash
npm install
npm run dev
```

## 构建
```bash
npm run build
```

GitHub Pages 使用 Actions 部署到 `/word-galaxy/`。

## 署名与授权
- 应用源代码及界面设计基于 Word Atlas，遵循 MIT License；保留原作者版权和授权声明。
- 复用的词库文本、插画与录音遵循 CC BY 4.0，署名：**Word Atlas contributors**。本仓库对测试词条内容做了筛选和简化，属于修改版本。
- 原项目说明其 AI 生成内容未逐条人工审校；本项目不会将其标注为官方教材词表。
- 依赖项和字体各自遵循其原有许可。

上游项目：https://github.com/designfuchen/word-atlas
