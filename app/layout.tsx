import type { Metadata } from 'next';
import Nav from '@/components/Nav';
import './globals.css';

export const metadata: Metadata = {
  title: 'VeriTrust — Prove a document is genuine',
  description: 'Protect documents with digital signatures, detect any secret change, and restore the original.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: browser extensions (dark mode, translators, Grammarly…) often
    // inject attributes such as style="" into <html>/<body> before React loads. Only these two
    // elements' own attributes are exempted; mismatches inside the app are still reported.
    <html lang="en" suppressHydrationWarning>
      <body className="text-slate-800 antialiased" suppressHydrationWarning>
        <Nav />
        <main className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6">{children}</main>
        <footer className="border-t border-slate-200 py-6 text-center text-xs text-slate-400">
          VeriTrust · Information Security project · SHA-256 · HMAC · ECDSA / RSA-PSS · AES-256-GCM · RSA-OAEP
        </footer>
      </body>
    </html>
  );
}
