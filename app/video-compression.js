import {videoDuration} from '../lib/media-duration.mjs';

export const MAX_PROOF_BYTES = 24 * 1024 * 1024;
const TARGET_BYTES = 17 * 1024 * 1024;
const MAX_SECONDS = 1800;

export async function compressProofVideo(file, onProgress) {
  const mime = file.type.split(';')[0] || ({mp4:'video/mp4',mov:'video/quicktime',webm:'video/webm'}[
    file.name.split('.').at(-1).toLowerCase()]);
  const original = file.size <= MAX_PROOF_BYTES ? new Uint8Array(await file.arrayBuffer()) : null;
  const originalSeconds = original ? videoDuration(original,mime) : 0;
  const canUploadOriginal = originalSeconds > 0 && originalSeconds <= MAX_SECONDS;
  try {
    const {BlobSource, BufferTarget, Conversion, Input, MATROSKA, MP4, Mp4OutputFormat,
      Output, QTFF, Quality, WEBM, WebMOutputFormat} = await import('mediabunny');
    if (typeof VideoEncoder === 'undefined' || typeof VideoDecoder === 'undefined') {
      throw new Error('Video compression is unavailable on this browser.');
    }
    const input = new Input({formats:[MP4,QTFF,WEBM,MATROSKA],source:new BlobSource(file)});
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error('Choose a file containing video.');
      const seconds = await track.computeDuration();
      if (!Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_SECONDS) {
        throw new Error('Choose a video up to 30 minutes long.');
      }
      const width = await track.getDisplayWidth(), height = await track.getDisplayHeight();
      const scale = Math.min(1,480 / Math.max(width,height));
      const even = value => Math.max(2, Math.floor(value * scale / 2) * 2);
      const bitrate = Math.min(280000, Math.floor(TARGET_BYTES * 8 / seconds));
      for (const format of [new Mp4OutputFormat(),new WebMOutputFormat()]) {
        try {
          const output = new Output({format,target:new BufferTarget()});
          const conversion = await Conversion.init({input,output,
            video:{width:even(width),height:even(height),quality:new Quality({bitrate}),
              allowTransformationMetadata:false,fit:'contain'},
            audio:{discard:true},
          });
          if (!conversion.isValid || !conversion.utilizedTracks.includes(track)) continue;
          conversion.onProgress = progress => onProgress(Math.min(99,Math.round(progress * 100)));
          await conversion.execute();
          const buffer = output.target.buffer;
          if (!buffer || buffer.byteLength > MAX_PROOF_BYTES) continue;
          const outputMime = format instanceof Mp4OutputFormat ? 'video/mp4' : 'video/webm';
          const encodedSeconds = videoDuration(buffer,outputMime);
          // The same parser on the server determines Bird Guide's target.
          if (encodedSeconds <= 0 || Math.abs(seconds - encodedSeconds) > 0.15) continue;
          if (canUploadOriginal && buffer.byteLength >= file.size) break;
          return new Blob([buffer],{type:outputMime});
        } catch {
          // Try the other container when the device's encoder rejects this codec.
        }
      }
    } finally {
      input.dispose();
    }
  } catch {
    // Browsers without compatible encoders can still send smaller original clips.
  }
  if (canUploadOriginal) return new Blob([file],{type:mime});
  throw new Error('This device could not compress the video. Try recording a lower-resolution MP4 under 24 MB.');
}
