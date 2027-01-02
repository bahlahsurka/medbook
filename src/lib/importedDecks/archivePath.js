// Where an uploaded .apkg waits to be imported: its owner's folder, nowhere else.
const folder = (userId) => `imported-decks/${userId}/`;

export const archivePath = (userId, fileName) =>
  `${folder(userId)}${String(fileName).split(/[\\/]/).pop().replace(/[^A-Za-z0-9._-]/g, '_')}`;

export const isOwnArchivePath = (pathname, userId) =>
  !!userId && typeof pathname === 'string' && pathname.startsWith(folder(userId)) && !pathname.includes('..');

export function isOwnArchiveUrl(url, userId) {
  try {
    const { hostname, pathname } = new URL(url);
    return hostname.endsWith('.blob.vercel-storage.com') && isOwnArchivePath(decodeURIComponent(pathname.slice(1)), userId);
  } catch { return false; }
}
