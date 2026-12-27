import { lazy, Suspense, type ComponentProps } from 'react';
import { observer } from 'mobx-react-lite';

const DraggableFileGrid = lazy(() => import('./DraggableFileGrid').then(m => ({ default: m.DraggableFileGrid })));

// Reading an attachment doesn't need drag sensors or a sortable list.
export const FileGrid = observer((props: ComponentProps<typeof DraggableFileGrid>) => {
  const { files, type, className, renderItem, preview } = props;
  const items = files.filter(file => file.previewType === type);
  if (!items.length) return null;
  const grid = (
    <div className={className}>
      {items.map((file, i) => <div key={`${file.name}-${i}`}>{renderItem?.(file)}</div>)}
    </div>
  );
  if (preview) return grid;
  return <Suspense fallback={grid}><DraggableFileGrid {...props} /></Suspense>;
});
