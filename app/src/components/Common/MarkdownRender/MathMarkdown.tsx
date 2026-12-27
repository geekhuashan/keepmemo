import ReactMarkdown, { type Options } from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';

export default function MathMarkdown({ remarkPlugins, rehypePlugins, ...props }: Options) {
  return (
    <ReactMarkdown
      {...props}
      remarkPlugins={[...(remarkPlugins ?? []), [remarkMath, { singleDollarTextMath: true }]]}
      rehypePlugins={[...(rehypePlugins ?? []), [rehypeKatex, {
        throwOnError: false,
        output: 'html',
        trust: true,
        strict: false
      }]]}
    />
  );
}
