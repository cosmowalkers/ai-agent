"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { readClientSession } from "@/auth/client-session";

export function LandingEntry({ children, className }: { children: React.ReactNode; className?: string }) {
  const [href, setHref] = useState("/login");
  useEffect(() => { if (readClientSession()) setHref("/chat"); }, []);
  return <Link className={className} href={href}>{children}</Link>;
}
