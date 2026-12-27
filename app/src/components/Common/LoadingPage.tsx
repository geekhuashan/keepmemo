import { isIOSApp } from '@/lib/iosLanguage';

export const LoadingPage = () => {
  const launching = isIOSApp && ['/', '/signin'].includes(window.location.pathname);
  return (
    <div role="progressbar" aria-label="KeepMemo" className="pointer-events-none fixed inset-0 flex items-center justify-center">
      {launching ? <img src="/logo.svg" width={64} height={64} alt="" /> :
        <span className="size-6 rounded-full border-2 border-current border-t-transparent opacity-40 motion-safe:animate-spin" />}
    </div>
  );
};
