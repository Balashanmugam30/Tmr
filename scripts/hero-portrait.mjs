// The client master contains two 60 Hz samples per numbered WebP frame.
// Follow the changing headlamp / bonnet position before cropping, never stretch.
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const source = process.argv[2];
if (!source) throw new Error('Supply the TMR_Home_Hero_MASTER.mp4 path');
const output = resolve('public/hero-sequence-portrait-v1');
mkdirSync(output, { recursive: true });
const centres = [[0,.56],[70,.57],[160,.33],[235,.39],[320,.32],[405,.41],[490,.32],
  [585,.32],[690,.38],[725,.30],[780,.31],[850,.34],[959,.41]];
let centre = String(centres.at(-1)[1]);
for (let i = centres.length - 2; i >= 0; --i) {
  const [a, x] = centres[i], [b, y] = centres[i + 1];
  const t = '(n-' + a + ')/' + (b - a);
  centre = 'if(lt(n,' + b + '),' + x + '+(' + (y-x) + ')*(1-cos(PI*' + t + '))/2,' + centre + ')';
}
const filter = "select='not(mod(n,2))',crop=1216:2160:'iw*(" + centre + ")-ow/2':0,scale=900:1600:flags=lanczos";
const result = spawnSync('ffmpeg', ['-hide_banner','-loglevel','error','-n','-threads','4','-i',source,
  '-vf',filter,'-fps_mode','passthrough','-an','-c:v','libwebp','-quality','89','-compression_level','3',
  '-threads','5',output + '/frame-%04d.webp'], {stdio:'inherit'});
if (result.status !== 0) throw result.error ?? new Error('Portrait conversion failed');