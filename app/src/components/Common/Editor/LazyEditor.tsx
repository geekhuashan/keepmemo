import { lazy, Suspense, type ComponentProps } from 'react';

// The mobile capture bar is a native textarea. Load Vditor only for rich editing.
const RichEditor = lazy(() => import('./index'));

export default function LazyEditor(props: ComponentProps<typeof RichEditor>) {
  return (
    <Suspense fallback={<div aria-busy="true" className="min-h-24" />}>
      <RichEditor {...props} />
    </Suspense>
  );
}
