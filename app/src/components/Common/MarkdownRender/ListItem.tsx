import { Icon } from '@/components/Common/Iconify/icons';
import { notePreview } from '@/lib/notePreview';
import React from 'react';
import type { ExtraProps } from 'react-markdown';

interface ListItemProps extends ExtraProps {
  children: React.ReactNode;
  content: string;
  onChange: (newContent: string) => void;
  className?: string;
}

type MarkdownElement = NonNullable<ExtraProps['node']>;

// Source offsets keep identical task labels, links and inline formatting unambiguous.
function taskOffsets(node: MarkdownElement, content: string, offsets: number[]) {
  const start = node.position?.start?.offset;
  const classes = node.properties.className;
  if (start !== undefined && Array.isArray(classes) && classes.includes('task-list-item')) {
    const marker = /^(?:[-*+]|\d+[.)])[ \t]+\[[ xX]\]/.exec(content.slice(start, node.position?.end?.offset));
    if (marker) offsets.push(start + marker[0].length - 2);
  }
  for (const child of node.children) {
    if (child.type === 'element' && ['ul', 'ol', 'li'].includes(child.tagName)) {
      taskOffsets(child, content, offsets);
    }
  }
}

// Loose Markdown lists put the generated checkbox inside the opening paragraph.
function withoutCheckbox(child: React.ReactNode): React.ReactNode {
  if (!React.isValidElement<ExtraProps & { type?: string; children?: React.ReactNode }>(child)) return child;
  if (child.type === 'input' && child.props.type === 'checkbox') return null;
  if (child.props.node?.tagName === 'p') {
    return React.cloneElement(child, {}, React.Children.map(child.props.children, withoutCheckbox));
  }
  return child;
}

export function ListItem({ node, children, content, onChange, className }: ListItemProps) {
  const offsets: number[] = [];
  if (node) taskOffsets(node, content, offsets);
  if (!offsets.length) return <li className={className}>{children}</li>;

  const members = offsets.length > 1 ? offsets.slice(1) : offsets;
  const completed = members.filter(offset => content[offset] !== ' ').length;
  const allDone = completed === members.length;
  const mixed = !allDone && completed > 0;
  const icon = mixed ? 'ri:indeterminate-circle-line' : allDone ? 'lets-icons:check-fill' : 'ci:radio-unchecked';
  const label = notePreview(content.slice(offsets[0] + 2).split('\n', 1)[0]);
  const toggle = (event: React.MouseEvent) => {
    event.stopPropagation();
    const updated = content.split('');
    for (const offset of offsets) updated[offset] = allDone ? ' ' : 'x';
    onChange(updated.join(''));
  };

  return (
    <li className={`${className} !list-none`}>
      <div className="flex items-start gap-1 -ml-[15px]">
        <button type="button" className="keepmemo-checklist-toggle" role="checkbox"
          aria-checked={mixed ? 'mixed' : allDone} aria-label={label} onClick={toggle}>
          <Icon className={allDone || mixed ? 'text-primary' : 'text-desc'} icon={icon} width={20} height={20} />
        </button>
        <div className={`${allDone ? 'line-through text-desc' : ''} flex-1 min-w-0 md:mt-0 mt-[2px]`}>
          {React.Children.map(children, withoutCheckbox)}
        </div>
      </div>
    </li>
  );
}
