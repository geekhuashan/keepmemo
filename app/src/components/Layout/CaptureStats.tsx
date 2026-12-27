import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { observer } from 'mobx-react-lite';
import { RootStore } from '@/store';
import { UserStore } from '@/store/user';
import { BlinkoStore } from '@/store/blinkoStore';
import { api } from '@/lib/trpc';
import dayjs from '@/lib/dayjs';

type Stats = Awaited<ReturnType<typeof api.analytics.captureStats.query>>;
const CaptureStats = createContext<{ today: string; stats?: Stats }>({ today: '' });
export const useCaptureStats = () => useContext(CaptureStats);

// The drawer and feed share the same timezone, rollover and request.
export const CaptureStatsProvider = observer(({ children }: { children: ReactNode }) => {
  const user = RootStore.Get(UserStore);
  const blinko = RootStore.Get(BlinkoStore);
  const [today, setToday] = useState(() => dayjs().format('YYYY-MM-DD'));
  useEffect(() => {
    const rollover = window.setTimeout(
      () => setToday(dayjs().format('YYYY-MM-DD')),
      dayjs().add(1, 'day').startOf('day').diff(dayjs()) + 200
    );
    return () => window.clearTimeout(rollover);
  }, [today]);

  const [stats, setStats] = useState<Stats>();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  useEffect(() => {
    if (!user.id || !blinko.isOnline) return;
    let current = true;
    api.analytics.captureStats
      .query({ timeZone })
      .then(value => {
        if (current) setStats(value);
      })
      .catch(() => {
        if (current) setStats(undefined);
      });
    return () => {
      current = false;
    };
  }, [user.id, blinko.isOnline, blinko.updateTicker, today, timeZone]);

  return <CaptureStats.Provider value={{ today, stats }}>{children}</CaptureStats.Provider>;
});
