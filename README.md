# Kerbramp

**An AI agent that finds what locks disabled people out of a web page, writes the repair, tests it, and hands you a patch to approve.**

Could a blind classmate use your college's page?

![The same clinic page twice. Before: red boxes mark a picture with no description, pale text, a skipped heading level, a field with no label and a button with no name. After: green boxes show the repairs that were kept.](docs/before-after.png)

*A real run on a clinic page we made up: 7 automatic checks failed before, 0 after. The AI's words were saved from an earlier run; every repair was tested in this one. A person still needs to test the page.*

### Why this is not a checker or an auto-fixer

| | A checker alone | A fixer that does not test | Kerbramp |
|---|---|---|---|
| **Who writes the repair?** | You do | The tool | Fixed rules and an AI model. You approve each one. |
| **Is the repair tested?** | There is no repair | No | Yes. It goes on a copy of the page, and the copy is scanned again. |
| **What if a repair makes a new barrier?** | Nobody has tried one | It stays in | It is undone, and the agent tries again. |
| **What do you get?** | A list | Changes nobody has checked | A patch for your own source, with only the repairs you approved. |

We counted it on [8 real pages](#results), and the results show where it did little or nothing too.

## Judges: open these in 2 minutes

- **Live link:** https://kerbramp.pages.dev (no sign-in)
- **One sample page:** open the live link and press **Watch it repair a page**
- **See it undo a repair:** press **Watch it catch its own mistake** (we planted that wrong answer on purpose)
- **Demo video:** https://drive.google.com/file/d/1VRtRPfFaDT5allEL5htnLCbKsuzk0xPE/view
- **Slides:** [AI Agent Hackathon 2026 - tharunreddy2075.pptx](https://github.com/Tharun2075/kerbramp/blob/main/AI%20Agent%20Hackathon%202026%20-%20tharunreddy2075.pptx)

**If the day's free AI units are used up,** the page says so, and fixed rules still repair what they can. Missing words, such as image descriptions, are left for you. A sample page that has a saved AI run can still be opened with it, and the page shows the date the AI wrote those repairs. The AI is back at midnight UTC (5:30 am in India).

AI proposes, a person approves.

## Problem

Meera is blind and uses a screen reader, a program that reads a page aloud. (She is an illustrative person, not a real case.) She opens a library page to look for a book. The search box is announced as "text field, no name". She cannot tell what to type there.

- 95.9% of home pages fail automatic accessibility checks, with 56.1 errors per page on average. Source: [WebAIM Million 2026](https://webaim.org/projects/million/).
- 1.3 billion people, 1 in 6, live with a significant disability. Source: [World Health Organization](https://www.who.int/news-room/fact-sheets/detail/disability-and-health).

Checkers already give site owners a list of errors. Many of those errors need words that are nowhere in the code: what a field asks for, what a button does, what a picture shows. That is where a list stops and the work starts.

## Solution

Give Kerbramp the address of a public page, or paste its HTML. The agent then

1. scans a copy of the page with axe-core, an independent open-source checker;
2. repairs what fixed rules can settle, such as pale text or a skipped heading level;
3. asks an AI model for the words that are missing, such as the name of a field;
4. puts the repairs on the copy in small groups and scans again;
5. undoes any repair that makes a new barrier, and tries again;
6. hands over what it cannot know as a question for a person.

You see every repair with what a screen reader is told before and after. Nothing the agent worked out is approved until you tick it. Many questions for a person can be answered in place: the agent checks your words on the page, and they count as approved. You download a patch with only the repairs you approved.

**Who it is for:** the person who looks after a website for a college, clinic, shop or public office. **Who gains:** everyone who uses that site with a screen reader, a keyboard or low vision.

**What the AI is for:** the right words. Fixed rules alone clear many barriers too, and the results below show that column beside the agent's.

## How it works

1. **Copy.** The page, from an address or pasted HTML, is copied into a sealed frame.
2. **Scan.** The checker counts the barriers.
3. **Propose.** Fixed rules and an AI model propose repairs.
4. **Test.** Repairs go on the copy in small groups and the page is scanned again. If a group fails, each repair is tried alone. A repair that makes a new barrier is undone.
5. **Repeat.** Barriers that are left go into the next round, three rounds at most.
6. **Approve.** A person approves the repairs. The result is a patch, and questions for a person.

**In the browser.** The page copy, the checker, the repair loop, the approval list and the patch all run in the visitor's own browser. A repair is data, never code: it can set an attribute, a text, a colour or a heading level.

**On the server** there are four small routes:

| Route | What it does |
|---|---|
| `GET /api/page?u=` | Fetches one public page. Private and internal addresses are refused. |
| `GET /api/image?u=` | Fetches one picture of that page, so that a model can describe it. |
| `POST /api/fix` | Takes the barriers with a little of the code around them, asks the AI model, and returns proposed repairs. The answer must fit a fixed format, or it is dropped. |
| `GET /api/saved` | Says which samples have a saved AI run, and its date. The saved answers come through `POST /api/fix`, clearly labelled as saved. |

**When the AI is not available** (the free daily units are used up) the fixed rules go on alone, and the screen says so. If the usage counter cannot be reached, no page address can be fetched, but pasted HTML still works with the fixed rules.

**Why the checker runs in a sealed frame.** The page comes from a stranger. Its copy is shown in a sandboxed frame with an origin of its own, so it cannot read Kerbramp's page or storage. The page's own scripts are blocked. Only our checker script may run there, and it answers through messages that are checked on arrival.

**The patch** is a normal unified diff. Every change is made at the exact place in the original source, so the lines nobody touched stay as they were.

## Results

Counted on 2026-12-27 with axe-core 4.14.1 and the same rules before and after: WCAG 2.0 and 2.1 levels A and AA, plus heading-order and empty-heading. Model for these counts: Gemma 4 26B. Each page was counted once with this version, so another run can differ a little. "After" is the count on the exported file, which is what a site owner gets.

| Page | Before | After | Fixed rules alone | Time | Rolled back | Left for a person |
|---|---|---|---|---|---|---|
| University of Delhi, home | 110 | 33 | 39 | 32 s | 3 | 354 |
| National Scholarship Portal, home | 21 | 1 | 11 | 14 s | 0 | 26 |
| Chumbak, shop home | 27 | 2 | 13 | 17 s | 0 | 184 |
| The Hindu, front page | 36 | 13 | 19 | 14 s | 0 | 61 |
| Craigslist Delhi, home | 4 | 1 | 2 | 6 s | 0 | 1 |
| AIIMS Delhi, home * | 44 | 33 | 41 | 19 s | 0 | 64 |
| Flipkart, home * | 18 | 2 | 3 | 4 s | 0 | 2 |
| The Indian Express, front page * | 6 | 6 | 6 | 11 s | 0 | 46 |

Barriers fell by half or more on 6 of 8 pages with the agent, and on 4 of 8 with fixed rules alone. Pages marked * were not used to tune the agent; an earlier version was also counted on them once. On the AIIMS page some styles did not load in our copy, so its colours are judged without them.

The model answered on all 8 pages, but not every question: 20 of the 28 groups of questions got a usable answer (every group on 4 pages, part of them on University of Delhi, The Hindu, AIIMS and The Indian Express). For the other 8 groups fixed rules did what they could and left the rest for a person. On three of those pages the wait ended at our 12-second limit for one answer.

**So what does the model add?** Better words, which a count cannot show.

### Are the words right?

This test uses the same runs. They held 98 places that lacked a good name. The model (Gemma 4 26B) wrote a name for 45 of them. For 16 of those, the fixed rules gave the same words. A second AI model, Claude Opus, scored the other 29 and was not told which was which. "Right" means the words say what the thing is or does; most of the rules' names were not false but too vague.

| Page | Names that differed | Model right | Rules right |
|---|---|---|---|
| The Hindu | 6 | 6 | 0 |
| AIIMS Delhi (colour fields that repeat) | 3 | 3 | 0 |
| Chumbak | 17 | 17 | 7 |
| Five other pages together | 3 | 1 | 0 |
| All | 29 | 27 | 7 |

The scorer was one AI model, not a panel of people. Each page has few names here, so read the single rows with care.

**Picture descriptions:** The model drafted a description for 20 pictures, on 5 of the 8 pages. Kerbramp marks every such draft for a person to check. We have not scored how good these drafts are.

**Keyboard:** checked on 3 pages; the Tab order was the same before and after on all of them (27, 234 and 491 stops), checked with real Tab presses.

**Our own page:** we ran the same checker on Kerbramp itself, with its standard rules, best-practice ones included: start, result, review, export and error screens, at 1440 and 390 pixels wide, light and dark. It found 0 problems on 20 screens. For some text it could not decide the contrast by itself. The before and after pictures of the visitor's page are left out, because they are broken on purpose.

**Our own tests:** 248 run, 247 passed, 1 not run (it needs live page addresses).

## AI tools used

**While Kerbramp runs**

| Model | Job |
|---|---|
| Gemma 4 26B (`@cf/google/gemma-4-26b-a4b-it`) on Cloudflare Workers AI | Writes names, labels and picture descriptions |

The code can also ask Gemini with a key of your own. The live site does not.

**While we built it**

| Tool | Job |
|---|---|
| Claude Code with Claude Opus and Claude Sonnet | Wrote the code, tests, this README and the slides; scored the names without knowing which side wrote them |
| Claude Fable | Study of the idea, build plan |
| ElevenLabs (voice "Eric", model eleven_v4) | The voice of the demo video |
| ACE-Step 1.5 | The music under the demo video |
| GPT Sol | Looked for weak points in the plan |
| Kimi, Amazon Ergo 1.0 and Gemini | Ideas and script lines for the video; practice judging of an earlier version |
| Gemini | Drew the first version of the logo; gathered background reading |
| Antigravity with Gemini Flash | Gathered known pitfalls of the platforms |
| Other models tried in tests, not used in the product | gpt-oss-20b; Gemini 3.1 Flash-Lite, 3.5, 3.6, 3.7 and 3.8 Flash; gpt-oss-120b; Llama 3.3 70B; Llama 4 Scout; Mistral Small 3.1; GLM 4.7 Flash |

Video: screens recorded from the running app in Chrome, cut together with FFmpeg, voice by ElevenLabs, music by ACE-Step 1.5, captions made from the script.

## Libraries and licences

| Part | Version | Licence | Used for |
|---|---|---|---|
| [axe-core](https://github.com/dequelabs/axe-core) | 4.14.1 | MPL-2.0, unmodified | the checker |
| [parse5](https://github.com/inikulin/parse5) | 8.1.1 | MIT | exact places in the HTML source |
| [entities](https://github.com/fb55/entities) | 9.0.0 | BSD-2-Clause | comes with parse5 |
| Bricolage Grotesque, Atkinson Hyperlegible, JetBrains Mono | | SIL OFL 1.1 | fonts |

For building and testing only, not shipped: esbuild (MIT), wrangler (MIT or Apache-2.0), playwright-core (Apache-2.0). Notices for the shipped parts are in `NOTICE`.

## Run it yourself

You need Node.js. The AI model needs a Cloudflare sign-in of your own. The AI is off by default; `AI_CALLS:on` below turns it on. When no model answers, the fixed rules go on alone.

```sh
npm ci

# terminal 1: the usage counter
cd counter && npx wrangler dev --var AI_CALLS:on

# terminal 2, in the main folder: the app
npx wrangler pages dev public --port 8788 --do COUNTER=Counter@kerbramp-counter
```

Open http://localhost:8788. Keep port 8788: the sealed frame accepts the checker script from that address only.

```sh
npm run test:server
npm run test:engine
npm run test:ui
```

## Limits

- Automated checks find only part of all barriers. A person still needs to test the page, best of all someone who uses a screen reader every day. We have not done that test.
- Kerbramp never runs on a live site. It works on a copy, and you put the patch in yourself.
- One page per run. A page that needs a sign-in, or draws itself with scripts, may not load or may look different in the copy.
- The model can write a wrong name that passes the checker. That is why a person approves.
- Links with the same code and an address that leads nowhere get one name, even when the words around them differ. Check those by hand.
- Drawings with masks inside masked groups, or with more than 20 references, are not shown to the model, so a person may need to describe them.
- Words hidden by scaling, by text-indent or by a see-through colour are still read as if they were visible.
- A very heavy drawing can hold a run for about ten seconds.

The product shows these lines, word for word:

> Your browser loads this page's own pictures and styles, as if you visited it.
>
> Public pages only, nothing personal: parts of the page go to an AI model and people may read them. For site owners, 18+.
>
> We keep no page, name or email. A scrambled form of your internet address is kept for up to 24 hours to limit use. Handled in line with DPDP.
>
> Results are automated checks, not a guarantee under the Consumer Protection Act.
>
> Fix text is generated by AI; Kerbramp is an AI system.
>
> Human oversight: a person approves every change (human-in-the-loop).

**What comes next.** In a later round we would test the repaired pages with people who use a screen reader every day, and let what they say decide the order of the rest: several pages of one site in one run, then a pull request to the site's own code, which a person still approves.
