'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { BookOpen, FilePlus2, FileSearch, Home, LogOut, Settings, ShieldCheck, Users } from 'lucide-react';
import { announceAuthChange, useMe } from './useMe';
import { api, Avatar } from './ui';

export default function Nav() {
  const path = usePathname();
  const router = useRouter();
  const { me, loading } = useMe();

  const links = [
    { href: '/', label: 'Home', icon: Home, show: true },
    { href: '/create', label: 'Protect a document', icon: FilePlus2, show: !!me },
    { href: '/check', label: 'Check a file', icon: FileSearch, show: true },
    { href: '/people', label: 'People', icon: Users, show: !!me },
    { href: '/about-crypto', label: 'How it works', icon: BookOpen, show: true },
  ].filter((l) => l.show);

  async function logout() {
    await api('/api/auth/logout', { body: {} });
    announceAuthChange();
    router.push('/');
    router.refresh();
  }

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center gap-4 px-4 py-3 sm:px-6">
        <Link href="/" className="flex items-center gap-2">
          <span className="grid h-9 w-9 place-items-center rounded-xl bg-emerald-600 text-white"><ShieldCheck className="h-5 w-5" /></span>
          <span className="text-lg font-bold tracking-tight text-slate-900">VeriTrust</span>
        </Link>
        <nav className="ml-auto flex flex-wrap items-center gap-1">
          {links.map(({ href, label, icon: Icon }) => {
            const active = href === '/' ? path === '/' : path.startsWith(href) || (href === '/check' && path.startsWith('/verify'));
            return (
              <Link key={href} href={href} title={label}
                className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${active ? 'bg-emerald-50 text-emerald-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'}`}>
                <Icon className="h-4 w-4" /><span className="hidden lg:inline">{label}</span>
              </Link>
            );
          })}
        </nav>
        <div className="flex items-center gap-2 border-l border-slate-200 pl-3">
          {loading ? <span className="h-8 w-20 animate-pulse rounded-lg bg-slate-100" /> : me ? (
            <>
              <Link href="/settings" title="Account settings" className="hidden items-center gap-2 rounded-lg px-2 py-1 hover:bg-slate-100 sm:flex">
                <Avatar name={me.name} color={me.color} size="sm" />
                <div className="leading-tight">
                  <div className="text-sm font-semibold text-slate-900">{me.name}</div>
                  <div className="text-[11px] text-slate-400">@{me.username}</div>
                </div>
              </Link>
              <Link href="/settings" title="Account settings" className={`rounded-lg p-2 transition ${path.startsWith('/settings') ? 'bg-emerald-50 text-emerald-700' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'}`}><Settings className="h-4 w-4" /></Link>
              <button onClick={logout} title="Log out" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"><LogOut className="h-4 w-4" /></button>
            </>
          ) : (
            <>
              <Link href="/login" className="rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">Log in</Link>
              <Link href="/signup" className="rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-700">Sign up</Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
