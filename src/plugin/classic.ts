// The head everybody starts with, measured on the 1842 engraving.
import { smooth, type Point } from '../core/layout';
import { FACE } from './art';
import type { Portrait } from './portrait';

/** The part of the head that holds the cells. */
const SKULL: Point[] = [
   [4100, 2470], [4118, 2400], [4140, 2280], [4142, 2180], [4128, 2050],
   [4100, 1920], [4075, 1820], [4040, 1660], [3990, 1480], [3930, 1330],
   [3850, 1190], [3740, 1050], [3640, 930], [3500, 810], [3370, 715],
   [3250, 632], [3110, 560], [2980, 512], [2850, 474], [2720, 436],
   [2600, 410], [2450, 395], [2300, 396], [2130, 406], [1950, 418],
   [1800, 432], [1650, 460], [1500, 508], [1380, 562], [1260, 622],
   [1150, 678], [1020, 742], [900, 815], [780, 905], [690, 1005],
   [620, 1125], [570, 1250], [500, 1370], [440, 1490], [395, 1610],
   [355, 1720], [316, 1820], [288, 1930], [270, 2050], [260, 2180],
   [250, 2350], [245, 2500], [252, 2640], [285, 2800], [336, 2960],
   [400, 3090], [470, 3230], [540, 3380], [620, 3520], [710, 3640],
   [790, 3740], [832, 3640], [900, 3606], [1000, 3600], [1100, 3586],
   [1200, 3542], [1300, 3488], [1400, 3440], [1500, 3372], [1620, 3340],
   [1720, 3350], [1745, 3200], [1728, 3000], [1735, 2840], [1775, 2715],
   [1850, 2622], [1955, 2562], [2080, 2538], [2205, 2563], [2300, 2635],
   [2352, 2730], [2362, 2800], [2352, 2930], [2420, 2760], [2490, 2660],
   [2610, 2602], [2800, 2540], [2960, 2500], [3110, 2510], [3230, 2580],
   [3350, 2606], [3470, 2570], [3620, 2460], [3760, 2380], [3900, 2320],
   [3990, 2350], [4060, 2420],
];

/** Skin: the whole bust, a little loose, like a misprinted colour. */
const SKIN: Point[] = [
   [4110, 2450], [4200, 2660], [4300, 2910], [4385, 3140], [4415, 3240],
   [4398, 3340], [4340, 3395], [4270, 3405], [4180, 3415], [4100, 3435],
   [4052, 3490], [4040, 3570], [4070, 3640], [4095, 3710], [4060, 3765],
   [4010, 3795], [4035, 3835], [4022, 3910], [3960, 3955], [3890, 4000],
   [3868, 4080], [3900, 4180], [3932, 4290], [3930, 4400], [3880, 4510],
   [3780, 4600], [3650, 4660], [3480, 4685], [3310, 4705], [3190, 4800],
   [3090, 4940], [3030, 5080], [3012, 5130], [3200, 5200], [3400, 5345],
   [3560, 5520], [3680, 5700], [3760, 5905], [420, 5905], [330, 5400],
   [380, 4910], [500, 4720], [690, 4460], [840, 4220], [896, 4010],
   [888, 3880], [820, 3740], [620, 3520], [300, 2800], [260, 2100],
   [500, 1370], [900, 815], [1650, 470], [2450, 410], [3250, 640],
   [3850, 1190], [4130, 2100],
];

/** The eyeball. */
const EYE: Point[] = [
   [3530, 2586], [3610, 2514], [3700, 2462], [3790, 2426], [3856, 2412],
   [3878, 2480], [3880, 2560], [3862, 2676], [3760, 2668], [3640, 2636],
];
/** The printed shade: where it runs, and its screen of dots. */
const SHADE = { left: 300, right: 3700, top: 3150, bottom: 5905,
   step: 82, dot: 47, angle: 0.4 };

/** Each part starts where the 1842 chart put its faculty. */
const HOME: Portrait['home'] = {
   project: [2650, 2270], person: [780, 2430], idea: [3450, 1460],
   lesson: [1380, 1830], tool: [3950, 2050], save: [1600, 2260],
   event: [3340, 2060], money: [2080, 2060], taste: [2900, 1050],
   goal: [2010, 900], day: [720, 1500],
};

/** Printed shade: dots that grow toward the nape, away from the light. */
function shadeDots(): string {
   const { left, right, top, bottom, step, dot, angle } = SHADE;
   const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
   const far = Math.hypot(right - left, bottom - top);
   let path = '';
   for (let u = -far; u < far; u += step) {
      for (let v = -far; v < far; v += step) {
         const x = Math.round(left + u * cos - v * sin);
         const y = Math.round(top + u * sin + v * cos);
         if (x < left || x > right || y < top || y > bottom) continue;
         const back = (right - x) / (right - left);
         const down = (y - top) / (bottom - top);
         const tone = Math.min(1, back * 0.72 + down * 0.62 - 0.34);
         if (tone <= 0) continue;
         const size = Math.round(dot * Math.sqrt(tone));
         path += `M${x - size} ${y}a${size} ${size} 0 1 0 ${size * 2} 0`
            + `a${size} ${size} 0 1 0 ${-size * 2} 0Z`;
      }
   }
   return path;
}

/** "The Symbolical Head", 1842, ready to be filled. */
export const CLASSIC: Portrait = {
   w: 4583, h: 5905, ink: FACE, skin: smooth(SKIN), shade: shadeDots(),
   skull: SKULL, eye: EYE, iris: { x: 3812, y: 2546, w: 52, h: 104 },
   mouth: [4110, 3800], home: HOME,
};
