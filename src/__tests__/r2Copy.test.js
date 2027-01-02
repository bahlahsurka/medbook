/** @jest-environment node */
// Copying an image inside R2: compared after copying, and never "done" by mistake.
import { R2Provider } from '../lib/media/MediaService';

const setup = (answers) => {
  const r2 = new R2Provider({ accountId: 'a', accessKeyId: 'b', secretAccessKey: 'c', bucket: 'bk' });
  const sent = [];
  r2._client = { send: async (c) => { sent.push([c.constructor.name, c.input]); const a = answers.shift(); if (a instanceof Error) throw a; return a; } };
  return { r2, sent };
};
const file = (ETag, ContentLength = 5) => ({ ETag, ContentLength });
const http = (httpStatusCode) => Object.assign(new Error('x'), { $metadata: { httpStatusCode } });

test('copies and compares', async () => {
  const { r2, sent } = setup([file('"1"'), {}, file('"1"')]);
  expect(await r2.copy('s/a.png', 'r/b.png')).toBe(true);
  expect(sent[1]).toEqual(['CopyObjectCommand', { Bucket: 'bk', Key: 'r/b.png', CopySource: 'bk/s/a.png' }]);
});
test('a missing original is false; a different copy or a bad connection throws', async () => {
  expect(await setup([http(404)]).r2.copy('s/a', 'r/b')).toBe(false);
  await expect(setup([file('"1"'), {}, file('"2"')]).r2.copy('s/a', 'r/b')).rejects.toThrow('differs');
  await expect(setup([http(500)]).r2.copy('s/a', 'r/b')).rejects.toThrow();
});
