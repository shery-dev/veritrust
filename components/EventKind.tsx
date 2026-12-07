'use client';
import { Activity, FileSearch, FilePlus2, History, KeyRound, RotateCcw, Unlock, UserPlus } from 'lucide-react';
import { Pill } from './ui';

type Tone = 'slate' | 'emerald' | 'sky' | 'violet' | 'amber' | 'rose';
const map: Record<string, { tone: Tone; icon: React.ElementType; label: string }> = {
  create: { tone: 'emerald', icon: FilePlus2, label: 'Protected' },
  amend: { tone: 'sky', icon: History, label: 'Updated' },
  check: { tone: 'amber', icon: FileSearch, label: 'File check' },
  restore: { tone: 'emerald', icon: RotateCcw, label: 'Restored' },
  decrypt: { tone: 'violet', icon: Unlock, label: 'Opened' },
  keygen: { tone: 'amber', icon: KeyRound, label: 'New key' },
  account: { tone: 'sky', icon: UserPlus, label: 'Account' },
  seed: { tone: 'slate', icon: Activity, label: 'Setup' },
};

export default function EventKind({ kind }: { kind: string }) {
  const m = map[kind] ?? map.seed;
  const Icon = m.icon;
  return (
    <span className="w-28 shrink-0">
      <Pill tone={m.tone}><Icon className="h-3 w-3" />{m.label}</Pill>
    </span>
  );
}
