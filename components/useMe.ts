'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from './ui';

export interface Me { id: string; username: string; email?: string | null; name: string; role: string; initials: string; color: string }

/** Tell every useMe() hook (e.g. the nav bar) that the login state changed. */
export const announceAuthChange = () => window.dispatchEvent(new Event('veriseal-auth'));

export function useMe() {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try { setMe((await api<{ user: Me | null }>('/api/auth/me')).user); } catch { setMe(null); } finally { setLoading(false); }
  }, []);
  useEffect(() => {
    refresh();
    window.addEventListener('veriseal-auth', refresh);
    return () => window.removeEventListener('veriseal-auth', refresh);
  }, [refresh]);
  return { me, loading, refresh };
}
