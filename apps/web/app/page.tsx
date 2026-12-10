import Script from "next/script";
import { ArrowRight, ArrowUpRight, CornerDownLeft, MessageCircle, Plus } from "lucide-react";
import { CowBrand, CowMark } from "@/src/components/cow-brand";
import { ThemeToggle } from "@/providers/theme-provider";
import { LandingEntry } from "./_components/landing-entry";
import { LandingTypewriter } from "./_components/landing-typewriter";

export default function Home() {
  return (
    <>
      <Script src="/assets/motion/motion.js" strategy="afterInteractive" type="module" />
      <header className="site-header nav">
        <div className="wrap">
          <CowBrand />
          <nav aria-label="主导航">
            <a className="text-link blog-link" href="https://blog.cosmowalkers.top" target="_blank" rel="noreferrer">宇航编辑部 <ArrowUpRight size={14} /></a>
            <ThemeToggle />
            <LandingEntry className="button button-secondary">进入父子模拟器 <ArrowRight size={16} /></LandingEntry>
          </nav>
        </div>
      </header>
      <main id="main-content" className="landing-main">
        <section className="hero hero--split" data-enter aria-labelledby="hero-title">
          <div className="wrap landing-grid">
            <div className="hero-text">
              <span className="eyebrow"><span className="small-line" /> 父子之间，重新聊起来</span>
              <h1 id="hero-title" data-enter-whole>和儿子重新<br /><LandingTypewriter phrases={["听懂彼此", "好好说话", "聊聊日常", "找回默契"]} /></h1>
              <p className="hero-lead hero__lead">高考前两个月，周野有他的烦恼，爸爸也有没说出口的话。<br className="desktop-break" />从一句简单的聊天开始，慢慢找回理解。</p>
              <div className="hero-actions btn-row">
                <LandingEntry className="button button-primary">进入父子模拟器 <ArrowRight size={18} /></LandingEntry>
                <a className="text-link" href="https://blog.cosmowalkers.top" target="_blank" rel="noreferrer">读读我的博客 <ArrowUpRight size={16} /></a>
              </div>
              <p className="landing-note">一个爸爸、一个儿子，还有同住的妈妈陈岚和奶奶林秀兰。她们会成为父子聊天里的真实日常。</p>
            </div>
            <div className="hero__art chat-preview app-frame" role="img" aria-label="父子模拟器聊天预览：爸爸下班后和周野聊考试压力，也问候奶奶。">
              <div className="preview-top"><span><CowMark />周野</span><span className="preview-subtitle">父子聊聊</span><MessageCircle size={17} /></div>
              <div className="preview-body">
                <div className="preview-date">周三 · 晚上九点</div>
                <div className="preview-user">爸刚下班。今天模拟考怎么样？</div>
                <div className="preview-assistant"><CowMark /><div><p>还行吧，数学最后两道没做完。</p><p>你先歇会儿，奶奶刚还问你什么时候回家。</p></div></div>
                <div className="preview-user">好。你也别熬太晚，明天一起吃早饭。</div>

              </div>
              <div className="preview-composer" aria-hidden="true"><span>慢慢说，我在听。</span><span><Plus size={16} /><CornerDownLeft size={16} /></span></div>
            </div>
          </div>
        </section>
      </main>
    </>
  );
}
