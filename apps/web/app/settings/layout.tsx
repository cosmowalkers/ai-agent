import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "家庭设置与记忆",
  robots: { index: false, follow: false },
  alternates: { canonical: "/settings" },
};

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
