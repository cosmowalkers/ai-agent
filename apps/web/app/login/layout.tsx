import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "登录",
  robots: { index: false },
  alternates: { canonical: "/login" },
};

export default function LoginLayout({ children }: { children: React.ReactNode }) {
  return children;
}
