// Four briefs the checks let through, for tests only: a pottery studio, a
// travel pouch, a Hungarian bakery, and the pouch again with a cold open.
// They show the bar D110 sets for a hook: an ordinary moment that makes a
// stranger think "wait, what?", filmed alone with a phone. No model wrote them.

import type { HookOpening, HookPatternId } from "./hooks";

export interface FixtureHook {
  pattern: HookPatternId;
  idea: string;
  hook: string;
  opening: HookOpening;
  script: string;
  caption: string;
  shots: { shot: string; seconds: number; why: string }[];
}

/** A hook as the model answers it: with the sources each part rests on. */
export const cited = (h: FixtureHook, cites: string[]) => ({
  ...h,
  cites,
  shots: h.shots.map((s) => ({ ...s, cites })),
});

/** A whole answer from these hooks: `offer` must be an F source. */
export const answerFrom = (
  hooks: readonly FixtureHook[],
  words: { audience: string; offer: string },
  ids: { audience: string; offer: string; hook: string[] },
) => ({
  audience: { text: words.audience, cites: [ids.audience] },
  offer: { text: words.offer, cites: [ids.offer] },
  hooks: hooks.map((h) => cited(h, ids.hook)),
});

export const POTTERY = {
  audience: "Home cooks in their thirties buying a gift that feels made by a person.",
  offer: "The Speckled Everyday Mug, made in the studio.",
};

export const POTTERY_HOOKS: readonly FixtureHook[] = [
  {
    pattern: "problem",
    idea: "Alone at breakfast, someone finds a stranger's thumbprint baked into their mug, and their own thumb fits it.",
    hook: "There is a thumbprint in this mug, and it isn't yours",
    opening: {
      first_frame: "A thumb slides down a mug handle and drops into a dent that fits it exactly.",
      question: "Whose thumb was that?",
      payoff_at: 2,
      on_screen_text: "Somebody was here before you",
      cta: "Comment which hand you drink with",
    },
    script:
      "Put your thumb here. Feel that? Somebody got there first. Every mug we make gets its handle pressed on by hand in the back room, so the print stays in the clay and goes through the kiln with it. Tomorrow morning you'll be drinking coffee holding hands with a potter.",
    caption:
      "Someone's thumb is in your breakfast.\nEach handle goes on by hand, and the print stays. Left hand or right?",
    shots: [
      {
        shot: "Your thumb finding the dent on a finished mug.",
        seconds: 2,
        why: "The odd fact, felt.",
      },
      {
        shot: "Pressing a wet handle on, close.",
        seconds: 6,
        why: "Shows where the print comes from.",
      },
      { shot: "Mugs in a row, each turned to its print.", seconds: 5, why: "No two are the same." },
      { shot: "Coffee poured, thumb back in place.", seconds: 6, why: "Ends on the ask." },
    ],
  },
  {
    pattern: "pov",
    idea: "At the kitchen cupboard with eyes shut, a hand tests mugs one by one, like picking a suspect out of a line-up.",
    hook: "Eyes closed: which of these was made by a person?",
    opening: {
      first_frame: "Fingers walk along a row of hanging cups, rejecting one after another.",
      question: "What is she feeling for?",
      payoff_at: 3,
      on_screen_text: "Find the human one. No peeking.",
      cta: "Try your own cupboard and tell us",
    },
    script:
      "No. No. Definitely a machine. No. Wait. This one has a lump where the handle joins. A factory would have thrown it out; we left it in, because that's how you know. Go to your cupboard, shut your eyes, and count how many of yours were made by somebody.",
    caption:
      "A line-up, but for crockery.\nShut your eyes and try it at home. How many of yours pass?",
    shots: [
      { shot: "Fingers walking along the cups.", seconds: 3, why: "A game from the first frame." },
      { shot: "The hand stops and goes back to one.", seconds: 4, why: "The answer lands." },
      { shot: "The join of the handle, very close.", seconds: 6, why: "Proof you can see." },
      { shot: "The cupboard door closing.", seconds: 4, why: "Hands the game to the viewer." },
    ],
  },
  {
    pattern: "silent_demo",
    idea: "On the baking counter, between flour and eggs, clay is weighed and kneaded as if it were tonight's bread.",
    hook: "Tonight's recipe serves one, for years",
    opening: {
      first_frame: "A grey lump slaps onto kitchen scales and the needle jumps.",
      question: "Is that going in the oven?",
      payoff_at: 3,
      on_screen_text: "Do not eat this one",
      cta: "Send us a message to order it baked",
    },
    script:
      "Knead until the air is out. Spin. Pull it up slowly, wetting your fingers. Leave it to dry overnight. Now bake it, much hotter than your oven goes, then glaze it and bake it again. Remove. Fill with tea. Do not share.",
    caption:
      "Looks like dough. Please don't lick the bowl.\nMessage us and we'll put one in the kiln.",
    shots: [
      {
        shot: "Clay landing on the scales beside the flour.",
        seconds: 2,
        why: "It looks like dinner.",
      },
      { shot: "Kneading, from above, like dough.", seconds: 5, why: "Keeps the joke going." },
      { shot: "The kiln door opening.", seconds: 5, why: "The turn: it was never bread." },
      { shot: "Tea poured into the result.", seconds: 5, why: "Shows the offer in use." },
    ],
  },
  {
    pattern: "contrarian",
    idea: "Wrapping a birthday present, somebody hunts through a shelf for the most crooked one on purpose.",
    hook: "Stop giving people perfect presents",
    opening: {
      first_frame: "Scissors race through wrapping paper towards something wobbling on the table.",
      question: "Why is she picking the wonky one?",
      payoff_at: 2.5,
      on_screen_text: "I want the crooked one",
      cta: "Tap the link and choose a wobble",
    },
    script:
      "Everybody owns twelve identical cups and remembers none of them. So when a friend turns thirty, don't look for the straightest one on our shelf. Look for the one that leans, the glaze that ran, the rim that isn't quite round. They will know which one it is without a name on it.",
    caption:
      "Perfect is easy to forget.\nPick the one that leans. The link shows this week's shelf.",
    shots: [
      { shot: "Scissors and paper, moving fast.", seconds: 2, why: "Starts mid-task." },
      { shot: "A hand passing over the straight ones.", seconds: 5, why: "Breaks the habit." },
      { shot: "The leaning one, spun slowly.", seconds: 6, why: "The flaw is the present." },
      { shot: "The ribbon pulled tight.", seconds: 5, why: "The gift is ready." },
    ],
  },
];

export const POUCH = {
  audience: "People who travel with more than one cable.",
  offer: "The Flat Tech Pouch, which holds a charger and its cables.",
};

export const POUCH_HOOKS: readonly FixtureHook[] = [
  {
    pattern: "problem",
    idea: "At the gate, two strangers' chargers have married inside one backpack, and someone has to perform the divorce.",
    hook: "These two cables met in my backpack",
    opening: {
      first_frame: "A knot of cables is yanked out of a backpack and swings like a fish.",
      question: "How did it get this bad?",
      payoff_at: 2.5,
      on_screen_text: "They're a couple now",
      cta: "Comment how many cables you carry",
    },
    script:
      "I packed them on opposite sides. By the gate they were engaged. I have tried reasoning with them. So now each one gets its own loop, in this, and they are not allowed to speak until we land. Four per cent battery, and for once I know exactly where the plug is.",
    caption: "I only left them alone for one flight.\nHow many cables are in your bag right now?",
    shots: [
      { shot: "The knot coming out of the bag.", seconds: 2, why: "Everybody knows this knot." },
      { shot: "Pulling two plugs apart, slowly.", seconds: 5, why: "The joke, acted out." },
      { shot: "Each cable into its own loop.", seconds: 6, why: "What the pouch does." },
      { shot: "The pouch zipped shut, phone charging.", seconds: 5, why: "The result." },
    ],
  },
  {
    pattern: "pov",
    idea: "In a dark hotel room, somebody searches for a charger by sound, shaking each pocket next to one ear.",
    hook: "POV: it is 2 a.m. and the charger is in here somewhere",
    opening: {
      first_frame: "A phone torch sweeps across a suitcase while a hand shakes a sock.",
      question: "What is in the sock?",
      payoff_at: 3,
      on_screen_text: "Not the sock. Not the shoe.",
      cta: "Tap the link before the next trip",
    },
    script:
      "Shoe: no. Wash bag: no. Sock: why would it be in the sock. It was in the sock. This is the last night I do this. One flat pouch, one zip, and it lives in the same pocket every time, so I can find it without waking anybody up. Including me.",
    caption:
      "It was in the sock.\nOne place for the charger, and everyone sleeps. The link has the pouch.",
    shots: [
      { shot: "Torch light crossing the open suitcase.", seconds: 3, why: "Dark and moving." },
      { shot: "Shaking the sock by your ear.", seconds: 4, why: "The strange part." },
      { shot: "The pouch pulled from its pocket.", seconds: 5, why: "The answer." },
      { shot: "Lights out, phone charging.", seconds: 5, why: "Peace." },
    ],
  },
  {
    pattern: "tension",
    idea: "At the kitchen table, a tower of plugs, adapters and batteries is built one piece too high.",
    hook: "One more adapter and it all goes",
    opening: {
      first_frame: "A wobbling tower of plugs leans as a finger adds one more.",
      question: "Is it going to fall?",
      payoff_at: 3,
      on_screen_text: "This is my hand luggage",
      cta: "Send us a photo of your pile",
    },
    script:
      "Laptop brick. Phone brick. The brick for the thing I don't own any more. And there it goes. Everything you just saw hit the floor fits in here, flat, and I know because I have now picked it up twice. Watch the zip. It closes.",
    caption: "The brick for what? I no longer know.\nSend us your pile, we want to see it.",
    shots: [
      { shot: "The tower leaning, one more plug going on.", seconds: 3, why: "It will fall." },
      { shot: "It falls.", seconds: 2, why: "The promise kept." },
      { shot: "Each piece packed flat, from above.", seconds: 7, why: "What fits inside." },
      { shot: "The zip closing in one go.", seconds: 4, why: "Proof, then the ask." },
    ],
  },
];

/** The owner's format of 2026-12-18: an unrelated scene whose motion becomes the product. */
export const COLD_OPEN_HOOK: FixtureHook = {
  pattern: "cold_open",
  idea: "Dinner for one: spaghetti is twirled on a fork, and turns into a charging cable being wound away.",
  hook: "I have been practising for this",
  opening: {
    first_frame: "A fork spins in a bowl of spaghetti and the strands race round it.",
    question: "What has dinner got to do with it?",
    payoff_at: 9,
    on_screen_text: "Years of training",
    cta: "Comment your best twirl",
    bridge:
      "The turning fork fills the frame; on the same turn it is two fingers winding a white cable.",
  },
  script:
    "Some people play the piano. I twirl. Slowly at first, then all the way to the edge of the plate, without dropping one. Nobody asked when I would ever need it. Then I bought four chargers. Same wrist, same turn, and into its loop it goes. Dinner was the easy part.",
  caption: "It was never about the pasta.\nShow us your twirl in the comments.",
  shots: [
    { shot: "Fork spinning in the bowl, very close.", seconds: 3, why: "Motion, and no idea why." },
    { shot: "The twirl growing, from the side.", seconds: 6, why: "Lets the scene build." },
    { shot: "Same turn, now a cable round two fingers.", seconds: 4, why: "The bridge." },
    { shot: "The coil dropped into its loop, zip closed.", seconds: 5, why: "Where it was going." },
  ],
};

export const BAKERY_HU = {
  audience: "Környékbeli családok, akik reggel friss kenyeret visznek haza.",
  offer: "A 48 órán át kelesztett rozskenyér.",
};

export const BAKERY_HU_HOOKS: readonly FixtureHook[] = [
  {
    pattern: "problem",
    idea: "Hajnali négykor valaki suttogva beszél egy vödörhöz a sötét pékségben, mert abban él a kovász.",
    hook: "Halkabban, még alszik",
    opening: {
      first_frame:
        "Egy kéz óvatosan felemeli a vödör fedelét, és valami buborékolva megmozdul alatta.",
      question: "Mi él abban a vödörben?",
      payoff_at: 2,
      on_screen_text: "Pszt. Felébred.",
      cta: "Írja meg, hogy hívná a kovászt",
    },
    script:
      "Jó reggelt. Megint túlnőttél a vödrön. Ő a kovászunk, és nálunk ő osztja be a napot: ha éhes, etetjük, ha lassú, várunk rá. Negyvennyolc órát kér egyetlen rozskenyérhez, és nem lehet vele alkudozni. Nevet viszont még nem kapott.",
    caption: "Ő az egyetlen kollégánk, aki vödörben lakik.\nÖn hogy hívná?",
    shots: [
      { shot: "A fedél felemelése, egészen közelről.", seconds: 3, why: "Rögtön mozog valami." },
      { shot: "A kovász megetetése liszttel.", seconds: 5, why: "Kiderül, ki lakik ott." },
      { shot: "A megformázott kenyér a kosárban.", seconds: 5, why: "Erre kell a két nap." },
      { shot: "A kész kenyér felvágása.", seconds: 5, why: "Ez lett belőle." },
    ],
  },
  {
    pattern: "contrarian",
    idea: "A konyhapulton valaki sztetoszkóppal hallgatja a frissen sült kenyeret, mint egy beteget.",
    hook: "A jó kenyér beszél, csak hagyni kell",
    opening: {
      first_frame: "Egy fül lassan közelít a gőzölgő héjhoz, amely hangosan pattog.",
      question: "Mit hallgat rajta?",
      payoff_at: 3,
      on_screen_text: "Csendet kérek, vizsgálat",
      cta: "Jöjjön be, és hallgassa meg",
    },
    script:
      "Mindenki azonnal bele akar vágni. Mi előbb meghallgatjuk. Ahogy hűl, a héja repedezni kezd, és ez a pattogás árulja el, hogy ropogós lesz. Tíz perc türelem, utána jöhet a kés. Ha reggel bejön hozzánk, a polcról is hallani fogja.",
    caption: "A beteg jól van, csak pattog.\nReggel nálunk Ön is meghallgathatja.",
    shots: [
      { shot: "A fül közelít a kenyérhez.", seconds: 3, why: "Furcsa, és mozog." },
      { shot: "A repedező héj, hanggal.", seconds: 6, why: "Maga a bizonyíték." },
      {
        shot: "Egy kéz elveszi a kést a kenyér mellől.",
        seconds: 4,
        why: "Szembemegy a szokással.",
      },
      { shot: "Az első szelet megtörése.", seconds: 5, why: "Megéri várni." },
    ],
  },
  {
    pattern: "tension",
    idea: "Zárás előtt egyetlen zsemle maradt a polcon, és két kéz indul el felé a pult két oldaláról.",
    hook: "Egy maradt. Ketten vagyunk.",
    opening: {
      first_frame: "Két kéz csúszik lassan a pulton az utolsó péksütemény felé.",
      question: "Ki éri el előbb?",
      payoff_at: 3,
      on_screen_text: "Az utolsó. Ne pislogjon.",
      cta: "Írjon, és félretesszük az Önét",
    },
    script:
      "Délután öt óra, a kosár üres, egy darab maradt. Ő is látja. Én is látom. A pék meg minket lát, és már nyúl a papírzacskóért, mert neki ebből elege van. Félbevágta. Holnap egy üzenettel kezdem, és akkor senkinek nem kell versenyeznie.",
    caption: "Döntetlen lett.\nHa nem szeretne párbajozni, írjon előre, és félretesszük.",
    shots: [
      { shot: "Két kéz a pulton, oldalról.", seconds: 3, why: "Mindjárt történik valami." },
      { shot: "Az üres kosár és az utolsó darab.", seconds: 4, why: "Ennyi a tét." },
      { shot: "A kés félbevágja.", seconds: 4, why: "A fordulat." },
      { shot: "Zacskók sorban, névvel.", seconds: 5, why: "Így egyszerűbb." },
    ],
  },
];
