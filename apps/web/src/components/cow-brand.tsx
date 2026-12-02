import Link from "next/link";

export function CowMark({ className = "" }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={`cow-mark ${className}`} viewBox="0 0 40 40" fill="none">
      <path d="M12 13c-4 0-6-3-6-6 4 0 7 1 8 5m14 1c4 0 6-3 6-6-4 0-7 1-8 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M11 19c0-7 3-10 9-10s9 3 9 10v5c0 7-3 10-9 10s-9-3-9-10v-5Z" stroke="currentColor" strokeWidth="2" />
      <rect x="13" y="23" width="14" height="9" rx="4.5" fill="currentColor" fillOpacity=".12" />
      <path d="M16 18v2m8-2v2m-7 7h.01M23 27h.01" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function CowBrand({ href = "/", compact = false }: { href?: string; compact?: boolean }) {
  return (
    <Link className="cow-brand" href={href} aria-label="父子模拟器首页">
      <CowMark />
      {!compact && <span>父子模拟器<span className="brand-dot">.</span></span>}
    </Link>
  );
}
