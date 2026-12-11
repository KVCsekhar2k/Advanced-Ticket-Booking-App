import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { storePoster } from '../repositories/posters.js';
import { HttpError } from './errors.js';

export async function uploadPoster(input) {
  if (!Buffer.isBuffer(input) || !input.length) throw new HttpError(400,'Choose a JPEG, PNG or WebP image');
  let content;
  try {
    const image = sharp(input,{limitInputPixels:16_000_000});
    const {format} = await image.metadata();
    if (!['jpeg','png','webp'].includes(format)) throw new Error('Unsupported format');
    content = await image.rotate().resize({width:1200,height:1600,fit:'inside',withoutEnlargement:true})
      .webp({quality:85}).toBuffer();
  } catch {
    throw new HttpError(422,'Use a valid JPEG, PNG or WebP poster under 16 megapixels');
  }
  const id = createHash('sha256').update(content).digest('hex');
  await storePoster(id,content);
  return {url:'/api/posters/'+id};
}
