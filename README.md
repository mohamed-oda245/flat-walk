# A 360 view of one apartment, in Arabic

A 360 view of unit A31/A32 at Club Park, in Arabic: you drag to look around a room, and tap the gold circles to move to the next one. There is no walking here, no arrow keys and no free movement; it is a set of panoramas with hotspots between them, plus a plan view that shows where you are. Built for a buyer who cannot visit, and for an agent who wants to send one link instead of ten photos.

## What it is

- `index.html` and `walker.js`: the viewer, the room hotspots and the plan view.
- `assets/`: the room panoramas at 4096 px, plus the elevation placeholder.
- `unit.json` and `building.json`: the unit facts and the building layout the walk reads.
- `unit-facts.schema.json`: the shape of the unit facts, so a second unit can be described the same way.
- Works on a phone: the page is built for a thumb drag, not a mouse.

## What is simulated

- The photographs are the sample photography of this unit, and the unit facts are the listing's, not measured here.
- It is one unit. Nothing here generalises to the rest of the building.

## What it is not

- Not a survey, not a valuation and not an offer.
- No tests; it is a static page.
- The elevation is a placeholder, not a finished view.

Demo build by the5vs. Not delivered client work, and not affiliated with the developer.
