/** Shared scenery, light and haze colours for Cerea and its streamed outskirts.
 * Since 0.10 the greys lean neutral-to-warm (red at least equal to green): warm
 * daylight multiplied by grey-green surfaces is what read as an olive town.
 * See docs/COLOUR_AND_RESOLUTION.md. Sign and plate colours stay in their builders. */
export const ground={town:0x878479,meadow:0x7f875c,stubble:0xa69a64,crop:0x6f8650};
/** Squares (paved open ground) are pale stone, lighter than the asphalt. */
export const paving={road:0x52535a,square:0x9a8e84,verge:0xb7aea0,dash:0xe3dbc1,bay:0x77767a,bayLine:0xf0d7a0,bridgeRail:0x6c6a66,
 /** Pedestrian streets (#95): warm porphyry-like stone with pale cross-bands, unlike asphalt at any speed. */
 pedestrian:0xa8876f,pedestrianBand:0xd6c6aa};
/** Pedestrian-street furniture: dark iron bollards with pale caps, terracotta planters. */
export const pedestrianFurniture={bollard:0x3c3f42,bollardCap:0xd8d2c2,planter:0xa5654a};
export const features={water:0x668e94,bank:0xaea996,ballast:0x8a8378,rail:0xaaa9a8};
/** Four neighbourhood façades: ochre, cream, terracotta and grey stucco. */
export const facades=[0xd2a878,0xdcc8a6,0xca9680,0xc4beb2];
/** Shutters per façade: green persiane, walnut, slate blue, oxblood. */
export const shutters=['#556a4a','#6f513f','#4e5f6c','#7a4b3e'];
export const facadeTrim={plinth:'#a08b72',frame:'#e8dac1',glass:'#2f3d47',slat:'#2b2a28',mullion:'#c7b99b',doorGlass:'#7d8d96',simpleWindow:0x4c5a62};
export const props={trunk:0x685744,crown:0x5b7444,post:0x4a5054,lampHead:0xd3c8a5,tyre:0x293537,platePole:0x6b6d6e};
/** Procedural cars (#94): period paints, faded rather than saturated, plus shared trim. */
export const carModel={
 paints:[0xb5533f,0xe2d8bd,0x46705a,0x7fa3bd,0xcf9f45,0xe7e4dc,0x8d6953,0x9a4a5a],
 glass:0x3f5868,trim:0x3a3c3e,tyre:0x232628,hub:0xc9c6bd,headlamp:0xf1e3b0,taillamp:0xb23a2c,
};
/** Procedural people (#94): warm, slightly faded clothes and a few hats and bags. */
export const personModel={
 skins:[0xe8c19c,0xd1a27c,0xb07a55,0x8a5a3c],
 hair:[0x3b2e26,0x6b4a32,0x2a2725,0xb08a5a,0x9a9590],
 tops:[0x5f8193,0xa26754,0x7f6a8a,0xc9a24f,0x5d7c5a,0xd9cfb8,0xb3474a,0x3f5873],
 bottoms:[0x344451,0x5b4a3c,0x6d6f72,0x2f2f33,0x8b7a5e],
 shoes:[0x302f2b,0x5a3e2b,0x24282b],
 hats:[0x8f3b33,0x2f3d4d,0x6a5a45,0x3f5a48],
 bags:[0x7a4f32,0x2e2b29,0xa8834f],
 strap:0x3a2c22,eyeWhite:0xf4efe6,pupil:0x1d1b1a,mouth:0x7a3b33,
};
export const light={sun:0xffe6c0,sky:0xfff0dc,bounce:0x6f665a};
/** Haze from early/late light to midday; the fog uses the same colour as the horizon. */
export const haze={low:0xc9b29c,high:0xaeb8c0,initial:0xb3b6b4};
export const skyGradient={zenith:'#557e9b',glow:'#e5c69d',below:'#8f8676'};
export const cockpit={vinyl:0x26272a,trim:0x55575a,cloth:0x655d57,rubber:0x141516,chrome:0xb0afae};
