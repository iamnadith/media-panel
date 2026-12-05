import { RefObject, useEffect } from 'react';
import { isElementEntirelyInViewport } from '@/utility/dom';

export default function useScrollIntoView({
  ref,
  shouldScrollIntoView,
}: {
  ref?: RefObject<HTMLElement | null>
  shouldScrollIntoView?: boolean
}) {
  useEffect(() => {
    if (
      shouldScrollIntoView &&
      ref?.current &&
      !isElementEntirelyInViewport(ref.current)
    ) {
      ref.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [ref, shouldScrollIntoView]);
}
