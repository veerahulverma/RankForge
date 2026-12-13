import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "RankForge", template: "%s · RankForge" },
  description: "SEO platform: keyword research with live keyword ideas, lists and exports.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

// Applies the saved colour mode before first paint so dark-mode users do not see a light flash.
// The theme preview (/preview) manages its own mode and is skipped.
const modeScript = `try{if(!/^\\/(preview|themes)/.test(location.pathname)){var m=localStorage.getItem('rf_mode')||'system';if(m==='dark'||(m==='system'&&matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark');document.documentElement.style.colorScheme='dark'}}}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="a" className="h-full antialiased" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: modeScript }} /></head>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
