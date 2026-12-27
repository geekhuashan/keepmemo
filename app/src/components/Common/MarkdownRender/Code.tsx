import { lazy, Suspense, type ComponentProps } from 'react';
import { Copy } from '../Copy';

const HighlightedCode = lazy(() => import('./HighlightedCode'));

export const Code = ({ className, children, ...props }: ComponentProps<'code'>) => {
  if (!children) return null;
  const language = /language-(\w+)/.exec(className || '')?.[1];
  const block = language || ((!className || className.includes('hljs')) && String(children).includes('\n'));
  if (!block) {
    return (
      <code className={`${className || ''} px-1 py-0.5 rounded bg-gray-100 dark:bg-gray-800`} {...props}>
        {children}
      </code>
    );
  }

  const text = String(children).replace(/\n$/, '');
  return (
    <div className="relative group">
      <Copy content={text} size={16} className="absolute right-2 top-2 opacity-0 group-hover:opacity-100 transition-opacity" />
      <Suspense fallback={<code>{children}</code>}>
        <HighlightedCode text={text} language={language || 'text'} />
      </Suspense>
    </div>
  );
};
