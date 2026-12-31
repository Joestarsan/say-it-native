# say-it-native: translate your app with AI, without the embarrassing mistakes

**An agent skill for app localization (i18n).** Claude Code, Codex, Cursor or another coding agent translates your app, a script checks every string, and a second AI reads the result like a native speaker. For Flutter `.arb` files and `.json` locale files: i18next, react-i18next, next-intl, FormatJS, ICU.

<p align="center"><img src=".github/media/board.webp" width="840" alt="A split-flap station board shows an app being translated from English to German. Episodes and Follow both became FOLGEN, Unfollow is too long. The board flips, and Follow becomes ABONNIEREN."></p>

**Tap Folgen to see the Folgen.** In German "Folgen" means "follow". It also means "episodes". The AI put a button that says "Folgen" on a podcast page full of "Folgen". Every word was correct, nobody would press it with a straight face.

A model does not notice things like that, because it sees one string at a time. So here it only translates. It does not get to decide whether it did well.

## Try it on your app now

One line in your project folder. It changes nothing, needs no account and no API key, only Node 20 or newer:

```bash
npx github:Joestarsan/say-it-native check
```

```
error  downloadsDelete  (plural)
       "{count, plural, one{Удалить выпуск} few{Удалить {count} выпуска} ...
       21 shows "Удалить выпуск": "one" also answers for 21, 31, 41 and more, write {count} in it
```

That is a button that says "delete episode" to somebody who has picked 21 of them.

## Install

Claude Code:

```bash
claude plugin install say-it-native --marketplace Joestarsan/say-it-native
```

Codex, Cursor and other agents that read `SKILL.md`:

```bash
npx skills add Joestarsan/say-it-native
```

Then ask in your own words:

- "Translate my app into German and Polish"
- "Add Spanish to this Flutter project"
- "The English texts changed, update the translations"
- "Are our translations any good?"
- "Make the German version say du everywhere"

There are no dependencies and no server. Your agent does the translating, the script works offline.

## What happened on 123 texts

I had an AI translate a small invented podcast app into German, Russian and Polish. It knew the rules and it tried hard.

| | Texts |
|---|---|
| Stopped by the script at the first try | 11 (3 of them because my own settings were too strict) |
| Changed by the translator, reading its own work again | 15 |
| Changed after that by a separate reader who knew nothing about the translation | 7 |

The "Folgen" button passed the script and was caught by reading. No script finds that. All files of that run are in [examples/larkcast-run](examples/larkcast-run), with the bad drafts.

## How it works

1. **A passport.** `init` writes `say-it-native.json`: formal or informal for every language, a small glossary, names that stay as they are, places with little room. You read it once and confirm. Nothing is written before that.
2. **The agent translates.** `todo de` gives it the missing and outdated texts with their descriptions, the glossary and the plural forms this language needs.
3. **The script judges.** `apply de batch.json` checks every text. One mistake, and the whole batch stays out.
4. **A second reader.** Another agent gets only the source and the translation and reads like a native who opens the app for the first time. Its edits go through the same check.

Your files keep their order, indentation and metadata. Only the changed strings change.

## What the script catches

| Rule | Example |
|---|---|
| `plural` | "1 file" for somebody who has 21, a missing `few` or `many` |
| `address` | "Sie" in an app that says "du", "vous" next to "tu", "вы" next to "ты" |
| `glossary` | "Episode" where you agreed on "Folge" |
| `two-names` | no glossary yet, and one thing has two names on two screens (a guess, so a warning) |
| `placeholders` | `{name}` is lost, translated or invented, also in one plural form only. The same for `%s` and tags |
| `digits` | the source says 30 days, the translation 60 |
| `leftover` | English that nobody translated |
| `keep` | your product name got translated |
| `length` | a button text longer than its place, measured on the longest form a user can see |
| `syntax` | a broken plural, or an ICU plural inside i18next braces |

The plural rule is [plural21](https://github.com/Joestarsan/plural21), built in.

"Sie" is harder than it looks: at the start of a sentence it can also be "they" or "it". The rule counts it there only when the English text says "you" and a fitting verb follows.

## Does it work?

In December 2026 I ran `check` on the German files of five open source AI and photo apps. All five mix formal and informal. In one of them 1143 texts say "Sie" and 171 say "du". In another one the check found nine delete dialogs that tell people it can not be undone, while the English text gives them 30 days to get everything back.

## The passport

```json
{
  "confirmed": true,
  "source": "en",
  "files": ["lib/l10n/app_{lang}.arb"],
  "style": "flutter",
  "about": "Larkcast is a podcast player for the phone. Short, warm, plain. Buttons are verbs.",
  "keep": ["Larkcast"],
  "maxLength": { "tab*": 13, "*Button": 14 },
  "languages": {
    "de": {
      "address": "informal",
      "glossary": { "episode": ["Folge*"], "queue": ["Warteschlange*"] },
      "keep": ["Downloads"],
      "ignore": { "prompts.*": ["address"] }
    }
  }
}
```

`files` takes any layout with `{lang}` in it, and one `*` for namespaces: `locales/{lang}/*.json`.

## Questions

**How do I translate a Flutter app with AI?** Install the skill, open your project in Claude Code, Codex or Cursor and say "translate this app into Spanish". It finds the `.arb` files, asks you about the tone and the main words, writes `app_es.arb` with all placeholders and plural forms, and has it read by a second agent.

**Does it work with React, Next.js or Vue?** Yes, if your texts are in `.json` files of i18next, react-i18next, next-intl, FormatJS or another library with ICU messages. vue-i18n has its own plural syntax with `|`, that one is not supported.

**Do I need an API key?** No. The agent you already use does the translating, within your plan.

**Can I use it only to check translations I already have?** Yes, `check` changes nothing. The exit code is 1 when something is wrong, so it can sit in CI.

**Which languages?** Any your agent can write. The check for formal and informal has word lists for eleven languages, see below.

## What it does not do

- It does not know whether a translation is beautiful, or right. The second reader is an AI too. For a contract, a medical text or a big launch, ask a human.
- Formal and informal is checked for German, French, Spanish, Italian, Dutch, Polish, Russian, Ukrainian, Czech, Turkish and Hungarian, by words that can not mean anything else. A bare verb like "Öffne" slips through. For other languages you write the words yourself in `breach`.
- Example prompts that a user says to an AI sound informal on purpose. Put them into `ignore`.
- `two-names` needs spaces between words, so it is silent for Chinese, Japanese and Thai, and it expects English as the source.
- Xcode `.xcstrings`, Android `strings.xml` and `.po` files are not supported. For numbers in `.xcstrings` use plural21.
- If you translate through Crowdin, Weblate or another service, make the changes there.

## Tests

`npm test` runs everything. Every rule has a text it must catch and a text it must leave alone.

MIT

If it found something in your app that made you laugh or cry, I would like to see it: open an issue. A star helps the next person find it.
