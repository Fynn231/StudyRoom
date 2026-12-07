import { compose, type Score } from "./musicTracks.js";

self.onmessage = async ({ data }: MessageEvent<Score>) => {
  const samples = await compose(data);
  (self as unknown as Worker).postMessage(samples, [samples.buffer]);
};
