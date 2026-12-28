# BlockSave design system

**Direction:** the street sign and the work order. Large, clear, practical and friendly.

## Who it is for
- **Homeowners**, usually on a phone, deciding in under a minute whether to join.
- **Business owners**, not technical, checking between jobs. They need the answer first and the reason second.

## The street strip
One row of houses along a road. It is the price table, drawn as a street.

- One house per spot in the deal. A joined house is filled sign green with lit windows; an open spot is an outline.
- The amber price plate stands above the latest house to join. Houses that share a price stand over one bracket, labeled once: "3 to 4 homes, $131".
- State never depends on color alone: joined houses are filled, open ones are outlined, and the strip has a full text description.
- The same strip appears on the deal page, builder, flyer and email (as a table). On the route, the houses become numbered stops.
- House numbers mean something: they count homes, or give the stop order. They are never decoration.

## Color
| Token | Value | Use |
|---|---|---|
| `sign` | `#00603F` | Brand, joined houses, links, selected states |
| `asphalt` | `#1E2528` | Text, the road |
| `slate` | `#546168` | Secondary text |
| `fog` | `#EEF2F3` | Page background |
| `paper` | `#FFFFFF` | Work surfaces |
| `amber` | `#FFB81C` | **Only** live prices and the one main action on a screen |
| `curb` | `#C9D2D5` | Dividers |
| `control` | `#7C898F` | Input borders and open houses |
| `stop` | `#B3261E` | Errors, always with text |

Measured contrast: asphalt on fog 13.8, slate on fog 5.7, white on sign 7.7, asphalt on amber 9.0, control on white 3.6.
Amber on white is 1.7, so amber is always a filled plate with asphalt text, never colored text or an icon.

**Opportunity ramp (map):** `#7DB89E` `#579D80` `#2F8163` `#0B6447` `#00452D`. One hue, light to dark, checked for even steps.
The lightest step means wait. Numbers on the map match the list, so shade is never the only signal.
Low-data areas say so in words in the list.

## Type
- **Overpass** for headings, prices and street names. It descends from US highway lettering. Weights 700 to 900, tight leading.
- **Public Sans** for everything else.
- Tabular figures for prices, times and counts.
- Scale: 14, 16, 18, 22, 28, 40, 56. Body text is 16 and never below 14.
- Sentence case everywhere. No all-caps labels.

## Shape and layout
- Left aligned. Text stays under 70 characters per line.
- Corners are 4px on controls and 6px on sign plates, as on a real sign. Sections are separated by space and rules, not boxes.
- No shadows, except on things that float over the map.
- Touch targets are at least 44px.
- Business screens read like a job sheet: ruled rows, figures aligned right, the next action at the end of the row.

## Motion
One moment: when a neighbor joins, the house lights and the price plate moves and drops. 450ms. Nothing else moves on its own.
With reduced motion, the new state appears at once.

## Words
Open a block, join the block, confirmed block, neighborhood. Buttons say what happens: "Join for $98".
Never "block group", "chain", or anything that suggests blocking a person.
