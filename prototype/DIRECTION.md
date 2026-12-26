# Direction: the ground, at night

One real place holds the whole forecast. The pitch is the page: the table is painted on it
and the clubs move on it, the season's paths run across it, the bracket and a club's points
are drawn on it, and the match is played on it. The camera travels; nothing is swapped out.

**Signature moment.** The floodlights come on over twenty crests, each covering as much
grass as its club's chance of the title. The favourite is a building, the last one is
lost between blades of grass.

**A choice first.** Match by match, straight to the end, or one club. The choice sits in the
top bar on every page and in the address, and can be changed at any time.

**Colour.** Ground #0A0B0D, panels #121417, hairlines #2B3036, text #F3F5F6 and #A3ACB4.
Yellow #FCEE0A marks only what the reader chose. Home side #E0752B, away side #4A90F0,
draw #8A949C, plain bars #C3CBD1, the same everywhere (`docs/design/night/ink.ts`).
Red #FF3B4E is danger: relegation, red cards. Club colours stay on shirts, crests and stands.

**Form.** Square corners with one 45 degree cut, bottom right. Chakra Petch. Small, dense
panels: 30 px controls for a mouse, 44 px for touch. No radius, glow, noise or invented
system text.

**Motion.** One camera, 1.2 to 2.2 s, interruptible from wherever it is. Panels wipe open
from the cut corner in 320 ms. One 160 ms slip, only for a goal or a new club. Reduced
motion cuts instead, and nothing is drawn while nothing changes.

**Kept from the first round.** The season threads of direction A, as the way a table shows
simulated seasons. Direction C (full club colour, giant type) was dropped by the owner.

**Truth.** A forecast shows chances and ranges; a drawn match or season always says it is one
possible one. No chance is printed as 0%. Voted awards say that they are votes. Missing data
is said in words.
