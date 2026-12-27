import { useTheme } from 'next-themes';
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter';
import { vscDarkPlus, oneLight } from 'react-syntax-highlighter/dist/esm/styles/prism';

export default function HighlightedCode({ text, language }: { text: string; language: string }) {
  const { theme } = useTheme();
  return (
    <SyntaxHighlighter
      PreTag="div"
      language={language}
      customStyle={{ borderRadius: '16px' }}
      style={theme === 'light' ? oneLight : vscDarkPlus}
    >
      {text}
    </SyntaxHighlighter>
  );
}
