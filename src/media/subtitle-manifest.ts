const withoutQuery = (value: string) => value.split(/[?#]/, 1)[0];

const derivativeBase = (value?: string) => {
  if (!value) { return undefined; }
  const clean = withoutQuery(value);
  const derivative = clean.replace(/-(poster|preview)\.[^./]+$/i, '');
  if (derivative !== clean) { return derivative; }
  return clean.replace(/\.[^./]+$/, '');
};

export const getSubtitleManifestBaseUrl = ({
  originalUrl,
  posterUrl,
  previewUrl,
}: {
  originalUrl: string
  posterUrl?: string
  previewUrl?: string
}) => derivativeBase(posterUrl) ||
  derivativeBase(previewUrl) ||
  derivativeBase(originalUrl) ||
  originalUrl;
