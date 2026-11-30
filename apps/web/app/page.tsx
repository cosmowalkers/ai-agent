import Script from "next/script";
import { ArrowRight, ArrowUpRight, CornerDownLeft, MessageCircle, Plus } from "lucide-react";
import { CowBrand, CowMark } from "@/src/components/cow-brand";
import { ThemeToggle } from "@/providers/theme-provider";
import { LandingEntry } from "./_components/landing-entry";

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
            <LandingEntry className="button button-secondary">登录 Cow <ArrowRight size={16} /></LandingEntry>
          </nav>
        </div>
      </header>
      <main id="main-content" className="landing-main">
        <section className="hero hero--split" data-enter aria-labelledby="hero-title">
          <div className="wrap landing-grid">
            <div className="hero-text">
              <span className="eyebrow"><span className="small-line" /> 日常，有话可聊</span>
              <h1 id="hero-title">陪你聊日常的<br /><span>AI 助手。</span></h1>
              <p className="hero-lead hero__lead">今天发生的小事，暂时理不清的想法，<br className="desktop-break" />都可以和 Cow 说说。</p>
              <div className="hero-actions btn-row">
                <LandingEntry className="button button-primary">登录 Cow <ArrowRight size={18} /></LandingEntry>
                <a className="text-link" href="https://blog.cosmowalkers.top" target="_blank" rel="noreferrer">读读我的博客 <ArrowUpRight size={16} /></a>
              </div>
              <p className="landing-note">一个 Cow，多段对话。你可以随时管理它的记忆。</p>
            </div>
            <div className="hero__art chat-preview app-frame" role="img" aria-label="Cow 日常聊天预览：分享偶遇小书店的经历，Cow 继续询问你的感受。">
              <div className="preview-top"><span><CowMark />Cow</span><span className="preview-subtitle">聊聊今天</span><MessageCircle size={17} /></div>
              <div className="preview-body">
                <div className="preview-date">一段日常对话</div>
                <div className="preview-user">今天下班绕了点路，发现了一家小书店。</div>
                <div className="preview-assistant"><CowMark /><div><p>听起来是个不错的偶遇。</p><p>你进去逛了逛，还是打算下次再去？</p></div></div>
                <div className="preview-user">进去待了一会儿，什么也没买，但心情好了很多。</div>

              </div>
              <div className="preview-composer" aria-hidden="true"><span>慢慢说，我在听。</span><span><Plus size={16} /><CornerDownLeft size={16} /></span></div>
            </div>
          </div>
        </section>
      </main>
    </>
  );
}
