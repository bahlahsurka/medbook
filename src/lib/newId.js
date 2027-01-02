/** A new uuid. Database ids must be real uuids, also where randomUUID is missing (Safari before 15.4). */
export const newId = () => window.crypto?.randomUUID?.()
  || 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
