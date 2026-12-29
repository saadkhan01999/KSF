/* The signed-in marketing partner (2.12.0): their profile, status, code, the
   commission policy and a few live counts, read once from /partner/me and
   shared by the portal's menu, header and pages. Pages call reload() after
   anything that changes them (a profile sent, a follow-up done). */

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../services/api';
import { useApp } from './AppContext';
import type { PartnerMe } from '../types/partner';

interface PartnerValue {
  me: PartnerMe | null;
  loading: boolean;
  failed: boolean;
  reload: () => Promise<void>;
}

const PartnerContext = createContext<PartnerValue>({ me: null, loading: false, failed: false, reload: async () => undefined });

export function PartnerProvider({ children }: { children: ReactNode }) {
  const { isMarketer, workspace } = useApp();
  const [me, setMe] = useState<PartnerMe | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    if (!isMarketer) { setLoading(false); return; }
    try {
      setMe(await api.get<PartnerMe>('/partner/me'));
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [isMarketer]);

  useEffect(() => { void reload(); }, [reload]);

  /* An approval, a suspension or a new commission arrives as a notice. The
     shell reads the unread count on every page change; when it moves, read
     the profile again so the menu and header follow. */
  const unread = workspace?.badges?.notifications;
  useEffect(() => { if (unread !== undefined) void reload(); }, [unread, reload]);

  const value = useMemo(() => ({ me, loading, failed, reload }), [me, loading, failed, reload]);
  return <PartnerContext.Provider value={value}>{children}</PartnerContext.Provider>;
}

export const usePartner = () => useContext(PartnerContext);
