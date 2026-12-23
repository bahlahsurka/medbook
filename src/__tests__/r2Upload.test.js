/** @jest-environment node */
import { createHash } from 'crypto';
import { S3Client } from '@aws-sdk/client-s3';
import { R2Provider } from '../lib/media/MediaService';

const md5 = (b) => createHash('md5').update(b).digest('hex');

// R2 takes one checksum per upload; the SDK already adds a CRC32.
test('an upload carries exactly one checksum and can’t overwrite', async () => {
  let headers;
  const provider = new R2Provider({ accountId: 'a', accessKeyId: 'k', secretAccessKey: 's', bucket: 'b' });
  provider._client = new S3Client({ region: 'auto', endpoint: 'https://r2.test', credentials: { accessKeyId: 'k', secretAccessKey: 's' },
    requestHandler: { handle: async (req) => { headers = req.headers; return { response: { statusCode: 200, headers: { etag: `"${md5('hi')}"` }, body: undefined } }; } } });
  await expect(provider.putIfAbsent('k', Buffer.from('hi'), { type: 'image/png', md5: md5('hi') })).resolves.toBe('stored');
  expect(Object.keys(headers).filter(h => /^(content-md5|x-amz-checksum-)/i.test(h))).toHaveLength(1);
  expect(headers['if-none-match']).toBe('*');
  await expect(provider.putIfAbsent('k', Buffer.from('hi'), { type: 'image/png', md5: md5('ho') })).rejects.toThrow('different checksum');
});
