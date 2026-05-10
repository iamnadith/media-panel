import {
  ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';

export default function AnchorSections({
  sections,
  className,
  classNameSection,
  onSectionChange,
}: {
  sections: {
    id: string
    content: ReactNode
  }[]
  className?: string
  classNameSection?: string
  onSectionChange?: (section: string) => void
}) {
  const sectionRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [currentSection, setCurrentSection] = useState<string>(
    sections[0]?.id ?? '',
  );

  useEffect(() => {
    const updateCurrentSection = () => {
      if (sections.length === 0) { return; }

      const scrollBottom = window.scrollY + window.innerHeight;
      const documentBottom = document.documentElement.scrollHeight;
      if (documentBottom - scrollBottom <= 80) {
        const lastSectionId = sections[sections.length - 1]?.id;
        if (lastSectionId && lastSectionId !== currentSection) {
          setCurrentSection(lastSectionId);
          onSectionChange?.(lastSectionId);
        }
        return;
      }

      let activeSection = sections[0]?.id;
      let closestDistance = Number.POSITIVE_INFINITY;

      sections.forEach(({ id }) => {
        const element = sectionRefs.current[id];
        if (!element) { return; }
        const rect = element.getBoundingClientRect();
        const distance = Math.abs(rect.top - 140);
        if (rect.top <= 180 && distance < closestDistance) {
          closestDistance = distance;
          activeSection = id;
        }
      });

      if (activeSection && activeSection !== currentSection) {
        setCurrentSection(activeSection);
        onSectionChange?.(activeSection);
      }
    };

    updateCurrentSection();
    window.addEventListener('scroll', updateCurrentSection, { passive: true });
    window.addEventListener('resize', updateCurrentSection);

    return () => {
      window.removeEventListener('scroll', updateCurrentSection);
      window.removeEventListener('resize', updateCurrentSection);
    };
  }, [currentSection, onSectionChange, sections]);

  return (
    <div className={className}>
      {sections.map(({ id, content }) => (
        <div
          key={id}
          ref={element => {
            sectionRefs.current[id] = element;
          }}
          {...{ id, className: classNameSection }}
        >
          {content}
        </div>
      ))}
    </div>
  );
}
