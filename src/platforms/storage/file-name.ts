export const getFileNamePartsFromStorageUrl = (url: string) => {
  const [urlWithoutQuery] = url.split('?');
  const lastSlashIndex = urlWithoutQuery.lastIndexOf('/');
  const urlBase = lastSlashIndex >= 0
    ? urlWithoutQuery.slice(0, lastSlashIndex)
    : '';
  const fileName = lastSlashIndex >= 0
    ? urlWithoutQuery.slice(lastSlashIndex + 1)
    : urlWithoutQuery;
  const lastDotIndex = fileName.lastIndexOf('.');
  const fileNameBase = lastDotIndex >= 0
    ? fileName.slice(0, lastDotIndex)
    : fileName;
  const fileExtension = lastDotIndex >= 0
    ? fileName.slice(lastDotIndex + 1)
    : '';
  const fileId = fileNameBase.split('-').pop() ?? '';
  return {
    urlBase,
    fileName,
    fileNameBase,
    fileId,
    fileExtension,
  };
};
