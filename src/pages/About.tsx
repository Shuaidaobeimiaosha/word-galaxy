import { ArrowUpRight, Database, Github, Heart } from "lucide-react";
import { useAtlas } from "../atlas/context";
import { REPO_URL } from "../config";

const BASE = "https://0xlei.tech/words/";

export function About() {
  const atlas = useAtlas();
  return (
    <div className="page about">
      <header className="about-hero">
        <img src={`${BASE}brand/og.webp`} alt="" />
        <div>
          <p className="eyebrow">关于 Word Galaxy</p>
          <h1 className="display">一词一画，探索英语。</h1>
          <p className="lede">
            Word Galaxy 把人教版 PEP 小学英语词汇变成一张可以探索的星图。当前载入 {atlas.count.toLocaleString()} 个去重词条，按年级、册次和单元归档。学会一个，就点亮一颗星。
          </p>
          <p className="lede">词库底稿覆盖三至六年级八册的 46 个教学单元，保留重复词的教材出处。词汇转录来自社区维护的数据集，仍需逐项对照教材附录校验；未核验前不标注为官方完整词表。学习记录保存在本地设备，无需注册。</p>
          <div className="about-actions">
            <a className="btn btn-primary" href={REPO_URL} target="_blank" rel="noreferrer">
              <Github size={18} /> 在 GitHub 上查看
            </a>
            <a className="btn btn-ghost" href="https://github.com/designfuchen/word-atlas/tree/main/data" target="_blank" rel="noreferrer">
              <Database size={18} /> 查看上游开放词库
            </a>
          </div>
        </div>
      </header>

      <div className="about-grid">
        <section className="panel">
          <h3 className="eyebrow">为什么记得住</h3>
          <ul className="feature-list">
            <li>
              <b>先看见。</b>每个词都有一幅画，画的就是第一句例句里发生的事。
            </li>
            <li>
              <b>再想起。</b>选义、看图补句、听音辨词、拼写，从认得走到会写。
            </li>
            <li>
              <b>刚好在快忘时重逢。</b>FSRS 是新版 Anki 用的开源记忆算法，只在你快要遗忘时安排复习。
            </li>
            <li>
              <b>分数诚实。</b>只算第一次作答。答错的词会换个题型再见一面，但不会抬高正确率。
            </li>
            <li>
              <b>进度只属于你。</b>没有账号，没有服务器，数据存在你的浏览器里，随时能导出。
            </li>
          </ul>
        </section>

        <section className="panel">
          <h3 className="eyebrow">快捷键</h3>
          <dl className="keys">
            <div>
              <dt>
                <kbd>⌘</kbd>
                <kbd>K</kbd> 或 <kbd>/</kbd>
              </dt>
              <dd>搜索任何词</dd>
            </div>
            <div>
              <dt>
                <kbd>1</kbd>–<kbd>4</kbd>
              </dt>
              <dd>选择答案</dd>
            </div>
            <div>
              <dt>
                <kbd>Enter</kbd>
              </dt>
              <dd>确认 / 继续</dd>
            </div>
            <div>
              <dt>
                <kbd>←</kbd> <kbd>→</kbd>
              </dt>
              <dd>词卡里切换上一个、下一个</dd>
            </div>
            <div>
              <dt>
                <kbd>Esc</kbd>
              </dt>
              <dd>关闭弹窗</dd>
            </div>
          </dl>
        </section>

        <section className="panel">
          <h3 className="eyebrow">内容从哪里来</h3>
          <p className="muted">
            当前测试词条来自 Word Atlas 开源词库，经过 A1 难度筛选，并简化为单一释义和一条日常例句。原始词库由 AI 生成且未逐条人工审校，因此仅作交互测试。后续将以人教版 PEP 四年级上下册教材词汇为准，逐单元核对并替换。
          </p>
          <p className="muted">当前版本不是官方教材词库。我们希望把英语学习做得更直观、更轻松，也更适合孩子每天使用。</p>
        </section>

        <section className="panel">
          <h3 className="eyebrow">给开发者</h3>
          <p className="muted">
            本项目基于 Word Atlas 开源代码改造。当前保留星图、词卡、发音、练习与 FSRS 复习框架，后续将逐步替换为适合四年级的教材词汇与短句。
          </p>
          <a className="link" href={`${REPO_URL}#readme`} target="_blank" rel="noreferrer">
            阅读文档 <ArrowUpRight size={14} />
          </a>
        </section>
      </div>
      <p className="colophon">
        <Heart size={14} /> 做给每一个好奇世界的探索者。
      </p>
    </div>
  );
}
