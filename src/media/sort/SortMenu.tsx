import IconSort from '@/components/icons/IconSort';
import SwitcherItemMenu from '@/components/switcher/SwitcherItemMenu';
import { getSortStateFromPath } from './path';
import IconCheck from '@/components/icons/IconCheck';
import { clsx } from 'clsx/lite';
import { useAppText } from '@/i18n/state/client';
import { COLOR_SORT_ENABLED } from '@/app/config';
import { selectOrderedSortAction, selectShuffleAction } from './shuffle-actions';
import type { MoreMenuSection } from '@/components/more/MoreMenu';

export default function SortMenu({
  isOpen,
  setIsOpen,
  isAscending,
  isTakenAt,
  isUploadedAt,
  isColor,
  isShuffle,
  descendingLabel,
  ascendingLabel,
  pathDescending,
  pathAscending,
  pathTakenAt,
  pathUploadedAt,
  pathColor,
  pathShuffle,
}: {
  isOpen?: boolean
  setIsOpen?: (isOpen: boolean) => void
} & ReturnType<typeof getSortStateFromPath>) {
  const appText = useAppText();

  const renderIcon = (isChecked: boolean) => isChecked
    ? <IconCheck size={13} className="translate-x-[-2px]" />
    : <span />;

  const renderLabel = (label: string, isSelected: boolean) => ({
    label,
    labelComplex: <span className={clsx(!isSelected && 'text-dim')}>
      {label}
    </span>,
  });
  
  const itemsSortOrder = [{
    ...renderLabel(
      descendingLabel,
      !isShuffle && !isAscending,
    ),
    icon: renderIcon(!isShuffle && !isAscending),
    action: () => selectOrderedSortAction(pathDescending),
  }, {
    ...renderLabel(
      ascendingLabel,
      !isShuffle && isAscending,
    ),
    icon: renderIcon(!isShuffle && isAscending),
    action: () => selectOrderedSortAction(pathAscending),
  }];

  const itemsSortType: MoreMenuSection['items'] = [{
    ...renderLabel(appText.sort.takenAt, isTakenAt),
    icon: renderIcon(isTakenAt),
    action: () => selectOrderedSortAction(pathTakenAt),
  }, {
    ...renderLabel(appText.sort.uploadedAtShort, isUploadedAt),
    icon: renderIcon(isUploadedAt),
    action: () => selectOrderedSortAction(pathUploadedAt),
  }];

  if (COLOR_SORT_ENABLED) {
    itemsSortType.push({
      ...renderLabel(appText.sort.color, isColor),
      icon: renderIcon(isColor),
      action: () => selectOrderedSortAction(pathColor),
    });
  }
  itemsSortType.push({
    ...renderLabel(appText.sort.shuffle, isShuffle),
    icon: renderIcon(isShuffle),
    ...(isShuffle ? { href: pathShuffle } : { action: () => selectShuffleAction(pathShuffle) }),
  });

  return (
    <SwitcherItemMenu
      {...{ isOpen, setIsOpen }}
      icon={<IconSort
        sort={isAscending ? 'asc' : 'desc'}
        className="shrink-0 translate-x-[0.5px] translate-y-[1px]"
      />}
      sections={[...(isShuffle ? [] : [{
        items: itemsSortOrder,
      }]), {
        items: itemsSortType,
      }]}
      align="start"
      side="top"
      sideOffset={12}
      ariaLabel="Sort Menu"
    />
  );
}
