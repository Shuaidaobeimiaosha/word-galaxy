# Word Galaxy

基于 [designfuchen/word-atlas](https://github.com/designfuchen/word-atlas) 开源基础版改造的儿童英语词汇学习应用。

## 当前阶段
- 保留 Word Atlas 的核心页面、WebGL2 星图、词卡、发音、练习和 FSRS 间隔复习框架。
- 当前已导入人教版 PEP 2024 修订版三至六年级八册的词汇底稿：46 个教学单元、847 个去重词条、1,014 条单元归属记录。
- 单词按年级、册次、单元筛选；重复词只显示一颗星，但保留全部教材出处。当前先呈现中文释义，适龄短例句将在核验后分批补齐。
- 插画、英美发音和界面音效暂时从 Word Atlas 公共素材站加载。
- 学习进度保存在本地浏览器，不要求孩子注册账号。

## 后续计划
1. 对照人民教育出版社教材附录，逐册核验单词拼写、释义与单元归属。
2. 为所有词条补充适合小学生理解的短例句及翻译。
3. 完善缺少原版插画/音频词条的本地素材与发音回退。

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

PEP 词汇底稿来源及许可说明见 [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md)。
