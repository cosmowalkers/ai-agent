import type { Metadata, Viewport } from "next";
import "./globals.css";
import { QueryProvider } from "@/providers/query-provider";
import { TooltipProvider } from "@/src/components/ui/tooltip";
import { ThemeProvider } from "@/providers/theme-provider";

const themeScript = `(function(){try{var t=localStorage.getItem('cow:theme');document.documentElement.dataset.theme=/^(dark|light)$/.test(t)?t:'system'}catch(e){}document.documentElement.classList.add('m-enter');setTimeout(function(){document.documentElement.classList.add('m-enter-done')},700)})()`;

export const metadata: Metadata = {
  metadataBase: new URL("https://cow.cosmowalkers.top"),
  title: { default: "父子模拟器 · 和儿子重新聊起来", template: "%s · 父子模拟器" },
  description: "和周野聊高考、学校、朋友、奶奶，以及那些父子之间没说出口的话。",
  alternates: { canonical: "/" },
  icons: { icon: "/cow.svg" },
  openGraph: {
    title: "父子模拟器 · 和儿子重新聊起来",
    description: "高考前两个月，从一句聊天开始，慢慢听懂你的儿子。",
    type: "website", locale: "zh_CN", siteName: "父子模拟器",
    images: [{ url: "/share.jpg", width: 1440, height: 900, alt: "父子模拟器，和儿子重新聊起来" }],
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
        <ThemeProvider><QueryProvider><TooltipProvider delayDuration={350}>
          <a className="skip-link" href="#main-content">跳至主要内容</a>
          {children}
        </TooltipProvider></QueryProvider></ThemeProvider>
      </body>
    </html>
  );
}
