'use client';

import { PointerEventHandler, ReactNode, useState, useSyncExternalStore } from 'react';
import { Variant, motion, stagger } from 'framer-motion';
import { useAppState } from '@/app/AppState';
import usePrefersReducedMotion from '@/utility/usePrefersReducedMotion';

const IGNORE_CAN_START = true;
const emptyAnimationSnapshot = () => undefined;
const subscribeWithoutAnimation = () => () => undefined;

export type AnimationType = 'none' | 'scale' | 'left' | 'right' | 'bottom';

export interface AnimationConfig {
  type?: AnimationType
  duration?: number
  staggerDelay?: number
  scaleOffset?: number
  distanceOffset?: number
}

interface Props extends AnimationConfig {
  className?: string
  classNameItem?: string
  items: ReactNode[]
  itemKeys?: string[]
  canStart?: boolean
  animateFromAppState?: boolean
  // Keep route content visible while its media asset loads. This preserves
  // directional/scale motion without leaving a blank page during navigation.
  fade?: boolean
  // Fixed descendants need their ancestor's transform removed after motion
  // settles. The animation itself still uses the original identity-transform
  // target so its interpolation remains identical to upstream.
  removeTransformAfterAnimation?: boolean
  layoutItems?: boolean
  layoutDependency?: string | number | boolean
  animateOnFirstLoadOnly?: boolean
  staggerOnFirstLoadOnly?: boolean
  animationItemLimit?: number
  onAnimationComplete?: () => void
  onPointerDown?: PointerEventHandler<HTMLDivElement>
  onPointerMove?: PointerEventHandler<HTMLDivElement>
  onPointerOver?: PointerEventHandler<HTMLDivElement>
  onPointerLeave?: PointerEventHandler<HTMLDivElement>
}

function AnimateItems({
  className,
  classNameItem,
  items,
  itemKeys,
  canStart = true,
  type = 'scale',
  duration = 0.6,
  staggerDelay = 0.1,
  scaleOffset = 0.9,
  distanceOffset = 20,
  animateFromAppState,
  fade = true,
  removeTransformAfterAnimation = false,
  layoutItems = false,
  layoutDependency,
  animateOnFirstLoadOnly,
  staggerOnFirstLoadOnly,
  animationItemLimit,
  onAnimationComplete,
  onPointerDown,
  onPointerMove,
  onPointerOver,
  onPointerLeave,
}: Props) {
  const {
    hasLoadedWithAnimations,
    mediaNavigationAnimation,
  } = useAppState();

  const prefersReducedMotion = usePrefersReducedMotion();
  const animationStore = animateFromAppState ? mediaNavigationAnimation : undefined;
  const nextMediaAnimation = useSyncExternalStore(
    animationStore?.subscribe ?? subscribeWithoutAnimation,
    animationStore?.getSnapshot ?? emptyAnimationSnapshot,
    emptyAnimationSnapshot,
  );
  const [initialAnimation] = useState(nextMediaAnimation);

  const shouldAnimate = type !== 'none' &&
    !prefersReducedMotion &&
    !(animateOnFirstLoadOnly && hasLoadedWithAnimations);
  const shouldStagger = shouldAnimate &&
    !(staggerOnFirstLoadOnly && hasLoadedWithAnimations);

  const typeResolved = animateFromAppState
    ? (initialAnimation?.type ?? type)
    : type;

  const durationResolved = animateFromAppState
    ? (initialAnimation?.duration ?? duration)
    : duration;

  const hidden: Variant =
    (() => {
      switch (typeResolved) {
        case 'left': return {
          opacity: fade ? 0 : 1,
          transform: `translateX(${distanceOffset}px)`,
        };
        case 'right': return {
          opacity: fade ? 0 : 1,
          transform: `translateX(${-distanceOffset}px)`,
        };
        case 'bottom': return {
          opacity: fade ? 0 : 1,
          transform: `translateY(${distanceOffset}px)`,
        };
        default: return {
          opacity: fade ? 0 : 1,
          transform: `translateY(${distanceOffset}px) scale(${scaleOffset})`,
        };
      }})();

  const shown: Variant = {
    opacity: 1,
    transform: 'translateX(0) translateY(0) scale(1)',
    ...removeTransformAfterAnimation && {
      transitionEnd: { transform: 'none' },
    },
  };

  return (
    <motion.div
      className={className}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerOver={onPointerOver}
      onPointerLeave={onPointerLeave}
      initial={shouldAnimate ? 'hidden' : false}
      animate={canStart || IGNORE_CAN_START ? 'show' : 'hidden'}
      variants={shouldStagger && animationItemLimit === undefined
        ? {
          show: {
            transition: {
              delayChildren: stagger(staggerDelay),
            },
          },
        } : undefined}
      onAnimationComplete={() => {
        if (initialAnimation) { animationStore?.clear(initialAnimation); }
        onAnimationComplete?.();
      }}
    >
      {items.map((item, index) => {
        const shouldAnimateItem = shouldAnimate && (
          animationItemLimit === undefined || index < animationItemLimit
        );
        return <motion.div
          key={itemKeys ? itemKeys[index] : index}
          layout={layoutItems}
          layoutDependency={layoutDependency}
          className={classNameItem}
          animate={shouldAnimateItem ? undefined : 'settled'}
          variants={{
            hidden: shouldAnimateItem ? hidden : shown,
            show: shown,
            // Override a previously scheduled parent stagger on a history
            // restore without remounting the children.
            settled: {
              opacity: 1,
              transform: removeTransformAfterAnimation ? 'none' : shown.transform,
              transition: { duration: 0, delay: 0 },
            },
          }}
          transition={{
            duration: shouldAnimateItem ? durationResolved : 0,
            ease: 'easeOut',
            ...shouldStagger &&
              animationItemLimit !== undefined &&
              shouldAnimateItem && {
              delay: index * staggerDelay,
            },
          }}
        >
          {item}
        </motion.div>;
      })}
    </motion.div>
  );
};

export default AnimateItems;
