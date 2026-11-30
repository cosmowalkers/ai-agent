import type { Metadata, Viewport } from "next";
import "./globals.css";
import { QueryProvider } from "@/providers/query-provider";
import { TooltipProvider } from "@/src/components/ui/tooltip";
import { ThemeProvider } from "@/providers/theme-provider";

const themeScript = `(function(){try{var t=localStorage.getItem('cow:theme');document.documentElement.dataset.theme=/^(dark|light)$/.test(t)?t:'system'}catch(e){}document.documentElement.classList.add('m-enter');setTimeout(function(){document.documentElement.classList.add('m-enter-done')},700)})()`;

export const metadata: Metadata = {
  metadataBase: new URL("https://cow.cosmowalkers.top"),
  title: { default: "Cow · 陪你聊日常的 AI 助手", template: "%s · Cow" },
  description: "和 Cow 分享日常、梳理想法，继续每一段对话。长期记忆由你管理。",
  alternates: { canonical: "/" },
  icons: { icon: "/cow.svg" },
  openGraph: {
    title: "Cow · 陪你聊日常的 AI 助手",
    description: "今天发生的小事，暂时理不清的想法，都可以和 Cow 说说。",
    type: "website", locale: "zh_CN", siteName: "Cow",
    images: [{ url: "/share.jpg", width: 1440, height: 900, alt: "Cow，陪你聊日常的 AI 助手" }],
  },
  other: { "page-type": "software", "site-kind": "software" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#edf0f2" },
    { media: "(prefers-color-scheme: dark)", color: "#080e11" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" data-type="software" data-radius="round" data-buttons="solid" data-motion="live" data-theme="system" suppressHydrationWarning>
      <head><link rel="stylesheet" href="/assets/motion/motion.css" /><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>
        <ThemeProvider><QueryProvider><TooltipProvider>
          <a className="skip-link" href="#main-content">跳至主要内容</a>
          {children}
        </TooltipProvider></QueryProvider></ThemeProvider>
      </body>
    </html>
  );
}
