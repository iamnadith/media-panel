import { clsx } from 'clsx/lite';
import { IconBaseProps } from 'react-icons';
import { FaPlus, FaRegImage } from 'react-icons/fa6';

export default function IconAddUpload({
  className,
  size = 18,
  ...props
}: IconBaseProps) {
  const numericSize = typeof size === 'number' ? size : 18;

  return (
    <span
      className={clsx(
        'relative inline-flex shrink-0 items-center justify-center',
        className,
      )}
      style={{
        width: size,
        height: size,
        ...props.style,
      }}
      aria-hidden={props['aria-hidden']}
    >
      <FaRegImage
        {...props}
        size={numericSize}
        className="translate-y-[0.5px]"
        style={undefined}
      />
      <FaPlus
        size={Math.max(7, Math.round(numericSize * 0.42))}
        className={clsx(
          'absolute right-[-1px] top-[-1px]',
          'rounded-full bg-invert p-[1px] text-gray-50 dark:text-gray-950',
        )}
        aria-hidden="true"
      />
    </span>
  );
}
