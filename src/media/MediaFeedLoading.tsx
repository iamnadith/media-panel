import AppGrid from '@/components/AppGrid';
import Spinner from '@/components/Spinner';

export default function MediaFeedLoading({ layout }: { layout?: 'grid' | 'full' }) {
  return <AppGrid contentMain={<div role="status" aria-label="Loading media" className="relative">
    {layout !== 'full' && <div data-shuffle-reload-tiles className="grid grid-cols-2 gap-1 sm:grid-cols-4">
      {Array.from({ length: 8 }, (_, index) => <div key={index}
        className="aspect-[3/2] rounded-md bg-dim" />)}
    </div>}
    {layout !== 'grid' && <div data-shuffle-reload-hero className="aspect-video w-full rounded-md bg-dim" />}
    <Spinner size={20} color="dim" className="absolute left-1/2 top-7 -translate-x-1/2" />
  </div>} />;
}
